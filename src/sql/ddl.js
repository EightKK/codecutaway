// PostgreSQL の DDL の解析。テーブル・ビュー・関数の定義を求める。
import { ddlToPg, plBlock, splitDialect } from './dialect.js';
import { exprText } from './expr.js';
import { lineage, updatable, verKey } from './lineage.js';
import { isMssql, splitMssql } from './mssql.js';
import { TableNames, isDefault } from './names.js';
import { collect, names, parse, raw, regexRefs, splitSql } from './parse.js';

/** 解析の途中で使用するテーブルの識別子「スキーマ + SEP + 名前」の区切り。 */
const SEP = '\u0001';
/** 変更を取り消すためのスクリプト。最新の定義には含めない。 */
const DOWN =
  /(^|\/)(U[\d._]+__[^/]*|down)\.\w+$|[._-](down|undo|rollback)\.\w+$|(^|\/)(down|undo|rollback)s?\/|(^|\/)(undo|rollback)[._-][^/]*$/i;
/** 1つのファイルに書かれた、変更を取り消すための部分。 */
const DOWN_PART = /^[ \t]*--[ \t]*(\+goose[ \t]+down|(\+[ \t]*)?migrate:?[ \t]*down)\b/im;
/** 番号の順に実行するマイグレーション。 */
const VERSIONED = /(^|\/)(V[\d._]+__|\d)[^/]*(\/[^/]*)?$/i;
const COMMAND =
  /\b(create|alter|drop|rename\s+table|comment\s+on|label\s+on|sp_(add|update)extendedproperty|sp_rename)\b/i;
const DDL = /^\s*(create|alter|comment|drop|rename\s+table)\b/i;
const PATH = /^\s*set\s+(?:session\s+|local\s+)?search_path\s*(?:=|to)\s*["']?([\w$]+)/i;

/** 文の先頭のコメントを除く。 */
const bare = (s) => s.replace(/^(\s|--[^\n]*(\n|$)|\/\*[\s\S]*?\*\/)+/, '');
const canon = (s) => (isDefault(s) ? '' : s);
/** カラムの型。 */
const typeText = (t) => {
  const mod = (t?.typmods || []).map((x) => (x.A_Const?.ival ? (x.A_Const.ival.ival ?? 0) : '')).join(',');
  return (
    names(t?.names)
      .filter((x) => x !== 'pg_catalog')
      .join('.') +
    (mod ? `(${mod})` : '') +
    (t?.arrayBounds ? '[]' : '')
  );
};
const TABLE = /^OBJECT_(TABLE|VIEW|MATVIEW)$/;

/** 名前から、解析の途中のテーブルを探す。 */
class TableIndex {
  constructor(tables) {
    this.tables = tables;
  }
  all(name) {
    return [...this.tables.keys()].filter((k) => k.slice(k.indexOf(SEP) + 1) === name);
  }
  /** 参照に対応する識別子。1つに決まらない場合は null。 */
  find(name, schema, current = '') {
    const at = (s) => (this.tables.has(canon(s) + SEP + name) ? canon(s) + SEP + name : null);
    const hit = at(schema || current) || (schema ? null : at(''));
    if (hit) {
      return hit;
    }
    const l = this.all(name);
    return l.length === 1 && (!schema || !this.tables.get(l[0]).schema) ? l[0] : null;
  }
}

export function analyzeDdl(files) {
  files = files.slice().sort((a, b) => {
    const x = verKey(a.path);
    const y = verKey(b.path);
    return x[0] - y[0] || (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0);
  });
  const tables = new Map(); // スキーマ + SEP + 名前 → 定義
  const funcs = new Map();
  const errors = [];
  let schema = ''; // SET search_path で指定したスキーマ
  const own = new TableIndex(tables);
  const pkName = new Map(); // 定義 → 主キーの制約の名前
  /** 参照の識別子。定義がまだない場合は、最後に対応付ける。 */
  const idOf = (r) => own.find(r.relname, r.schemaname, schema) || canon(r.schemaname || schema) + SEP + r.relname;
  /** 変更の対象のテーブル。同じ名前のテーブルが複数のスキーマにあり、1つに決まらない場合は「要確認」に表示する。 */
  const target = (r, f, st) => {
    const id = own.find(r.relname, r.schemaname, schema);
    if (!id && !r.schemaname && own.all(r.relname).length > 1) {
      errors.push({ f, l: st.line, m: `テーブル「${r.relname}」は複数のスキーマにあるため、特定できません` });
    }
    return tables.get(id);
  };
  for (const f of files) {
    if (DOWN.test(f.path) || !COMMAND.test(f.text)) {
      continue;
    }
    const cut = DOWN_PART.exec(f.text);
    const text = cut ? f.text.slice(0, cut.index) : f.text;
    schema = '';
    const conv = isMssql(text) ? splitMssql(text) : splitDialect(text);
    // 文末の「;」がない DDL は、行頭の命令で分ける
    const cutUp = (l) =>
      l.flatMap((st) => {
        if (conv || !DDL.test(st.text)) {
          return [st];
        }
        try {
          raw(st.text);
          return [st];
        } catch {
          const p = st.text.split(
            /\n(?=\s*(?:\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/\s*)?(?:create|alter\s+table|comment\s+on|drop|insert\s+into|update\s+\S+\s+set|delete\s+from)\b)/i,
          );
          if (p.length < 2) {
            return [st];
          }
          let l0 = st.line;
          return p.map((t) => {
            const q = { text: t, line: l0 };
            l0 += t.split('\n').length;
            return q;
          });
        }
      });
    const list = conv || cutUp(splitSql(text.replace(/\$\{\w+\}/g, (z) => 'x'.repeat(z.length))));
    // 削除だけのファイルは、番号の順に実行するマイグレーションの場合だけ反映する
    if (!VERSIONED.test(f.path) && list.every((st) => !DDL.test(bare(st.text)) || /^drop\b/i.test(bare(st.text)))) {
      continue;
    }
    for (const st of list) {
      const t0 = bare(st.text);
      st.line += st.text.slice(0, st.text.length - t0.length).split('\n').length - 1;
      st.text = t0;
      schema = PATH.exec(st.text)?.[1] ?? schema;
      if ((!st.pg && !DDL.test(st.text)) || /^create\s+(role|policy|extension|schema)/i.test(st.text)) {
        continue;
      }
      if (st.pg) {
        try {
          for (const q of st.pg) {
            for (const s of raw(q).stmts || []) {
              ddl(s.stmt, f.path, st);
            }
          }
        } catch (e) {
          errors.push({ f: f.path, l: st.line, m: String(e.message || e).slice(0, 160) });
        }
        continue;
      }
      let ast;
      try {
        ast = raw(st.text);
      } catch (e) {
        const pb = plBlock(st.text);
        if (pb) {
          block(pb, f.path, st);
          continue;
        }
        const l = ddlToPg(st.text);
        let ok = l !== null;
        for (const q of l || []) {
          try {
            for (const s of raw(q).stmts || []) {
              ddl(s.stmt, f.path, st);
            }
          } catch {
            ok = false;
          }
        }
        if (
          !ok &&
          /^\s*((create|alter)\s+(or\s+replace\s+)?((no\s+)?force\s+|(non)?editionable\s+)*(table|view|materialized|trigger)|comment)/i.test(
            st.text,
          )
        ) {
          errors.push({ f: f.path, l: st.line, m: String(e.message || e).slice(0, 160) });
        }
        continue;
      }
      for (const s of ast.stmts || []) {
        try {
          ddl(s.stmt, f.path, st);
        } catch (e) {
          errors.push({ f: f.path, l: st.line, m: String(e?.message || e).slice(0, 160) });
        }
      }
    }
  }
  /** Oracle・Db2 のトリガー・プロシージャ・パッケージ。 */
  function block(b, path, st) {
    if (b.kind === 'trigger') {
      const t = target({ relname: b.table, schemaname: b.schema }, path, st);
      if (t) {
        t.trg.push({ io: b.io, n: b.name, f: b.name, ev: b.ev });
      }
      funcs.set(b.name, {
        n: b.name,
        nv: b.nv,
        nw: Object.keys(b.nv),
        refs: scoped(regexRefs(b.body)),
        file: path,
        line: st.line,
      });
      return;
    }
    for (const x of b.items) {
      const v = { n: x.name, nv: {}, nw: [], refs: scoped(regexRefs(x.body)), file: path, line: st.line };
      funcs.set(x.name, v);
      funcs.set(b.name + '.' + x.name, v);
    }
  }
  /** カラムを追加する。カラムに付けた制約は、テーブルの制約と同じ形式で登録する。 */
  function addCol(t, c) {
    const o = { n: c.colname, ty: typeText(c.typeName), c: '' };
    t.cols.push(o);
    const key = [{ String: { sval: c.colname } }];
    for (const { Constraint: k } of c.constraints || []) {
      if (k?.contype === 'CONSTR_NOTNULL') {
        o.nn = 1;
      } else if (k?.contype === 'CONSTR_GENERATED') {
        o.gen = 1;
      } else if (k?.contype === 'CONSTR_DEFAULT') {
        o.df = exprText(k.raw_expr);
      } else if (k?.contype === 'CONSTR_FOREIGN') {
        cons(t, { ...k, fk_attrs: key });
      } else if (k) {
        cons(t, { ...k, keys: key });
      }
    }
    if (!o.df) {
      delete o.df;
    }
  }
  function cons(t, k) {
    if (k?.contype === 'CONSTR_PRIMARY') {
      for (const n of names(k.keys)) {
        const c = t.cols.find((x) => x.n === n);
        if (c) {
          c.pk = 1;
          c.nn = 1;
        }
      }
      pkName.set(t, k.conname);
    }
    if (k?.contype === 'CONSTR_FOREIGN') {
      t.fks.push({
        cols: names(k.fk_attrs),
        t: k.pktable && idOf(k.pktable),
        r: names(k.pk_attrs),
        ...(k.conname ? { n: k.conname } : {}),
      });
    }
    if (k?.contype === 'CONSTR_UNIQUE') {
      t.idx.push({ n: k.conname, u: 1, cols: names(k.keys) });
    }
    if (k?.contype === 'CONSTR_CHECK') {
      t.ck.push({ n: k.conname, x: k.raw_expr });
    }
  }
  /** 制約を削除する。名前のない制約は、PostgreSQL が付ける名前で探す。 */
  function dropCons(t, name) {
    const nm = t.name;
    const hit = (x, suffix) => (x.n || [nm, ...(x.cols || columnsIn(x.x)), suffix].join('_')) === name;
    if (name === (pkName.get(t) || `${nm}_pkey`) || name === 'primary key') {
      t.cols.forEach((c) => delete c.pk);
      pkName.delete(t);
    }
    t.idx = t.idx.filter((x) => !hit(x, 'key'));
    t.fks = t.fks.filter((x) => !hit(x, 'fkey'));
    t.ck = t.ck.filter((x) => !hit(x, 'check'));
  }
  /** カラムの名前を変更し、インデックス・制約・外部キー・ビューの参照元に反映する。 */
  function renameCol(t, id, from, to) {
    const c = t.cols.find((x) => x.n === from);
    if (!c) {
      return;
    }
    c.n = to;
    const sub = (l) => l.map((x) => (x === from ? to : x));
    for (const x of [...t.idx, ...t.fks]) {
      x.cols = sub(x.cols);
    }
    for (const x of t.ck) {
      eachColumn(x.x, (f) => {
        if (f.sval === from) {
          f.sval = to;
        }
      });
    }
    for (const o of tables.values()) {
      for (const k of o.fks) {
        if (k.t === id) {
          k.r = sub(k.r);
        }
      }
      for (const x of o.cols) {
        x.src &&= x.src.map((z) => (z === `${id}.${from}` ? `${id}.${to}` : z));
      }
    }
  }
  /** カラムを削除し、そのカラムを使用するインデックスと制約も削除する。 */
  function dropCol(t, id, name) {
    t.cols = t.cols.filter((x) => x.n !== name);
    t.idx = t.idx.filter((x) => !x.cols.includes(name));
    t.fks = t.fks.filter((x) => !x.cols.includes(name));
    t.ck = t.ck.filter((x) => !columnsIn(x.x).includes(name));
    for (const o of tables.values()) {
      o.fks = o.fks.filter((k) => k.t !== id || !k.r.includes(name));
    }
  }
  /** テーブルの名前またはスキーマを変更し、ほかのテーブルからの参照に反映する。 */
  function moveTable(t, id, name, sch) {
    const to = canon(sch) + SEP + name;
    tables.delete(id);
    t.name = name;
    t.schema = sch;
    tables.set(to, t);
    const ref = (x) => (x === id ? to : x);
    for (const o of tables.values()) {
      o.fks.forEach((k) => (k.t = ref(k.t)));
      o.refs?.forEach((r) => (r.t = ref(r.t)));
      if (o.upd) {
        o.upd = ref(o.upd);
      }
      for (const c of o.cols) {
        c.src &&= c.src.map((x) => (x.startsWith(id + '.') ? to + x.slice(id.length) : x));
      }
    }
  }
  function alterTable(t, id, q) {
    const c = t.cols.find((x) => x.n === q.name);
    switch (q.subtype) {
      case 'AT_AddColumn':
        if (!q.missing_ok || !t.cols.some((x) => x.n === q.def.ColumnDef.colname)) {
          addCol(t, q.def.ColumnDef);
        }
        break;
      case 'AT_DropColumn':
        dropCol(t, id, q.name);
        break;
      case 'AT_AddConstraint':
        cons(t, q.def?.Constraint);
        break;
      case 'AT_DropConstraint':
        dropCons(t, q.name);
        break;
      case 'AT_AlterColumnType':
        if (c) {
          c.ty = typeText(q.def.ColumnDef.typeName);
        }
        break;
      case 'AT_SetNotNull':
        if (c) {
          c.nn = 1;
        }
        break;
      case 'AT_DropNotNull':
        delete c?.nn;
        break;
      case 'AT_ColumnDefault':
        if (c && q.def) {
          c.df = exprText(q.def);
        } else {
          delete c?.df;
        }
        break;
    }
  }
  function dropObject(v) {
    for (const o of v.objects || []) {
      const l = names(o.List?.items);
      const n = l.pop();
      if (TABLE.test(v.removeType)) {
        const id = own.find(n, l.at(-1), schema);
        tables.delete(id);
        if (v.behavior === 'DROP_CASCADE') {
          for (const t of tables.values()) {
            t.fks = t.fks.filter((k) => k.t !== id);
          }
        }
      } else if (v.removeType === 'OBJECT_INDEX') {
        for (const [id, t] of tables) {
          if (!l.length || id.startsWith(canon(l.at(-1)) + SEP)) {
            t.idx = t.idx.filter((x) => x.n !== n);
          }
        }
      } else if (v.removeType === 'OBJECT_TRIGGER') {
        const t = tables.get(own.find(l.pop(), l.at(-1), schema));
        if (t) {
          t.trg = t.trg.filter((x) => x.n !== n);
        }
      }
    }
  }
  function ddl(s, path, st) {
    const end = st.line + st.text.split('\n').length - 1;
    if (s.CreateStmt) {
      const v = s.CreateStmt;
      const r = v.relation;
      const id = canon(r.schemaname || schema) + SEP + r.relname;
      if (v.partbound || (v.if_not_exists && tables.has(id))) {
        return;
      }
      const t = {
        name: r.relname,
        schema: r.schemaname || schema,
        comment: '',
        cols: [],
        fks: [],
        idx: [],
        trg: [],
        ck: [],
        file: path,
        line: st.line,
        end,
        part: v.partspec ? 1 : 0,
      };
      for (const e of v.tableElts || []) {
        if (e.ColumnDef) {
          addCol(t, e.ColumnDef);
        }
      }
      for (const e of v.tableElts || []) {
        cons(t, e.Constraint);
      }
      tables.set(id, t);
    } else if (s.AlterTableStmt) {
      const t = target(s.AlterTableStmt.relation || {}, path, st);
      if (t) {
        const id = idOf(s.AlterTableStmt.relation);
        for (const c of s.AlterTableStmt.cmds || []) {
          alterTable(t, id, c.AlterTableCmd);
        }
      }
    } else if (s.CommentStmt) {
      const v = s.CommentStmt;
      const p = names(v.object?.List?.items);
      const column = v.objtype === 'OBJECT_COLUMN' && p.pop();
      if (column || TABLE.test(v.objtype)) {
        const t = target({ relname: p.at(-1), schemaname: p.at(-2) }, path, st);
        const c = t && column && t.cols.find((x) => x.n === column);
        if (c) {
          c.c = v.comment || '';
        } else if (t && !column) {
          t.comment = v.comment || '';
        }
      }
    } else if (s.ViewStmt || (s.CreateTableAsStmt && s.CreateTableAsStmt.objtype === 'OBJECT_MATVIEW')) {
      const r = s.ViewStmt?.view || s.CreateTableAsStmt.into.rel;
      const id = canon(r.schemaname || schema) + SEP + r.relname;
      const old = tables.get(id);
      if (old && s.CreateTableAsStmt?.if_not_exists) {
        return;
      }
      const q = localize(s.ViewStmt?.query || s.CreateTableAsStmt.query);
      const a = collect(q);
      const al = names(s.ViewStmt?.aliases || s.CreateTableAsStmt?.into?.colNames);
      const cols = lineage(q.SelectStmt, (n) => tables.get(n)?.cols.map((c) => c.n)).map((x, i) => ({
        n: al[i] || x.n,
        ty: '',
        c: '',
        src: x.src,
      }));
      tables.set(id, {
        name: r.relname,
        schema: r.schemaname || schema,
        comment: old?.comment || '',
        view: s.ViewStmt ? 1 : 2,
        upd: s.ViewStmt ? updatable(q.SelectStmt) : null,
        cols,
        fks: [],
        idx: [],
        trg: old?.view ? old.trg : [],
        ck: [],
        file: path,
        line: st.line,
        end,
        refs: a.refs,
        fn: [...a.funcs],
      });
    } else if (s.DropStmt) {
      dropObject(s.DropStmt);
    } else if (s.AlterObjectSchemaStmt) {
      const v = s.AlterObjectSchemaStmt;
      const t = TABLE.test(v.objectType) && target(v.relation, path, st);
      if (t) {
        moveTable(t, idOf(v.relation), t.name, v.newschema);
      }
    } else if (s.RenameStmt) {
      const v = s.RenameStmt;
      if (v.renameType === 'OBJECT_INDEX') {
        for (const x of [...tables.values()].flatMap((t) => t.idx)) {
          if (x.n === v.relation?.relname) {
            x.n = v.newname;
          }
        }
        return;
      }
      const t = v.relation && target(v.relation, path, st);
      if (!t) {
        return;
      }
      if (v.renameType === 'OBJECT_COLUMN') {
        renameCol(t, idOf(v.relation), v.subname, v.newname);
      } else if (v.renameType === 'OBJECT_TABCONSTRAINT') {
        for (const x of [...t.idx, ...t.fks, ...t.ck]) {
          if (x.n === v.subname) {
            x.n = v.newname;
          }
        }
        if (pkName.get(t) === v.subname) {
          pkName.set(t, v.newname);
        }
      } else if (TABLE.test(v.renameType)) {
        moveTable(t, idOf(v.relation), v.newname, t.schema);
      }
    } else if (s.IndexStmt) {
      const v = s.IndexStmt;
      const t = target(v.relation || {}, path, st);
      if (t && !(v.if_not_exists && t.idx.some((x) => x.n === v.idxname))) {
        t.idx.push({
          n: v.idxname,
          u: v.unique ? 1 : 0,
          cols: (v.indexParams || []).map((x) => x.IndexElem?.name || '(式)'),
        });
      }
    } else if (s.CreateFunctionStmt) {
      const v = s.CreateFunctionStmt;
      const n = names(v.funcname).pop();
      let body = '';
      let lang = '';
      for (const o of v.options || []) {
        const d = o.DefElem;
        if (d.defname === 'as') {
          body = names(d.arg?.List?.items)[0] || d.arg?.String?.sval || '';
        }
        if (d.defname === 'language') {
          lang = d.arg?.String?.sval || '';
        }
      }
      let refs = [];
      if (lang === 'sql') {
        try {
          refs = collect(parse(body)).refs;
        } catch {
          refs = regexRefs(body);
        }
      } else {
        refs = regexRefs(body.replace(/--.*$/gm, ''));
      }
      funcs.set(n, {
        n,
        nv: Object.fromEntries(
          [...body.matchAll(/\bnew\.(\w+)\s*:=\s*([^;]+);/gi)]
            .filter((m) => !/^old\./i.test(m[2]))
            .map((m) => [m[1].toLowerCase(), m[2].trim()]),
        ),
        nw: [...new Set([...body.matchAll(/\bnew\.(\w+)\s*:?=(?!=)/gi)].map((m) => m[1].toLowerCase()))],
        refs: scoped(refs),
        file: path,
        line: st.line,
      });
    } else if (s.CreateTrigStmt) {
      const v = s.CreateTrigStmt;
      const t = target(v.relation || {}, path, st);
      if (t) {
        t.trg = t.trg.filter((x) => x.n !== v.trigname);
        t.trg.push({
          io: (v.timing || 0) & 64 ? 1 : 0,
          n: v.trigname,
          f: names(v.funcname).pop(),
          ev: [
            [4, 'INSERT'],
            [16, 'UPDATE'],
            [8, 'DELETE'],
          ]
            .filter(([b]) => (v.events || 0) & b)
            .map((x) => x[1])
            .join('・'),
        });
      }
    }
  }
  /** ビューの問合せのテーブルの参照を、識別子に置き換える。 */
  function localize(q) {
    const cte = new Set();
    const rels = [];
    walk(q, (x) => {
      if (x.ctename) {
        cte.add(x.ctename);
      }
      if (typeof x.relname === 'string') {
        rels.push(x);
      }
    });
    for (const r of rels) {
      if (r.schemaname || !cte.has(r.relname)) {
        const id = idOf(r);
        r.alias ||= { aliasname: r.relname };
        r.relname = id;
        delete r.schemaname;
      }
    }
    return q;
  }
  /** 関数の中の参照。名前だけの参照は、関数を定義したときのスキーマを対象にする。 */
  function scoped(refs) {
    return refs.map((r) => ({ t: canon(r.s || schema) + SEP + r.t, op: r.op }));
  }
  return finish(tables, funcs, errors, own);
}

/** 構文木のすべての要素を順に処理する。 */
function walk(x, f) {
  if (Array.isArray(x)) {
    x.forEach((y) => walk(y, f));
  } else if (x && typeof x === 'object') {
    f(x);
    Object.values(x).forEach((y) => walk(y, f));
  }
}
const eachColumn = (ast, f) =>
  walk(ast, (x) => {
    const s = x.ColumnRef?.fields?.at(-1)?.String;
    if (s) {
      f(s);
    }
  });
function columnsIn(ast) {
  const s = new Set();
  eachColumn(ast, (x) => s.add(x.sval));
  return [...s];
}

/** テーブルの識別子を、解析結果で使用する名前に置き換える。 */
function finish(tables, funcs, errors, own) {
  const list = [...tables.values()];
  const tableNames = new TableNames();
  const used = new Set();
  const keys = tableNames.defineAll(list);
  const key = new Map(
    [...tables.keys()].map((id, i) => {
      // 引用符で大文字と小文字を区別した、同じスキーマのテーブル
      const k = used.has(keys[i]) ? list[i].name : keys[i];
      used.add(k);
      return [id, k];
    }),
  );
  /** 定義より前に書かれた参照は、ここで対応付ける。 */
  const nameOf = (id) => {
    const i = id.indexOf(SEP);
    const [s, n] = [id.slice(0, i), id.slice(i + 1)];
    return key.get(id) || key.get(own.find(n, s)) || (s && own.all(n).length ? `${s}.${n}` : n);
  };
  const out = new Map();
  for (const [id, t] of tables) {
    t.name = key.get(id);
    out.set(t.name, t);
  }
  for (const t of list) {
    for (const k of t.fks) {
      k.t &&= nameOf(k.t);
    }
    if (t.upd) {
      t.upd = nameOf(t.upd);
    }
    for (const c of t.cols) {
      c.src &&= c.src.map((x) => {
        const i = x.indexOf('.', x.indexOf(SEP));
        return nameOf(x.slice(0, i)) + x.slice(i);
      });
    }
    t.ck = t.ck.map((x) => ({ ...(x.n ? { n: x.n } : {}), x: exprText(x.x) }));
    if (!t.ck.length) {
      delete t.ck;
    }
  }
  for (const t of list) {
    for (const c of t.cols) {
      if (c.src?.length === 1) {
        const i = c.src[0].lastIndexOf('.');
        const b = out.get(c.src[0].slice(0, i))?.cols.find((x) => x.n === c.src[0].slice(i + 1));
        if (b) {
          c.ty ||= b.ty;
          c.c ||= b.c;
        }
      }
    }
  }
  for (const x of [...list, ...funcs.values()]) {
    if (x.refs) {
      const seen = new Set();
      x.refs = x.refs
        .map((r) => ({ ...r, t: nameOf(r.t) }))
        .filter((r) => out.has(r.t) && !seen.has(r.t + r.op) && seen.add(r.t + r.op));
    }
  }
  return { tables: out, funcs, errors, names: tableNames };
}
