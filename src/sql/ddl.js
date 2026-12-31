// PostgreSQL の DDL の解析。テーブル・ビュー・関数の定義を求める。
import { ddlToPg, plBlock, splitDialect } from './dialect.js';
import { lineage, updatable, verKey } from './lineage.js';
import { isMssql, splitMssql } from './mssql.js';
import { collect, names, parse, raw, regexRefs, splitSql } from './parse.js';

export function analyzeDdl(files) {
  files = files.slice().sort((a, b) => {
    const x = verKey(a.path);
    const y = verKey(b.path);
    return x[0] - y[0] || (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0);
  });
  const tables = new Map();
  const funcs = new Map();
  const errors = [];
  const isDdl = /^\s*(create|alter|comment|drop)\b/i;
  const get = (r) => tables.get(r.relname);
  for (const f of files) {
    if (
      !/\b(create\s+(or\s+replace\s+)?((no\s+)?force\s+|(non)?editionable\s+|global\s+temporary\s+|column\s+)*(table|view|materialized|function|unlogged|trigger|procedure|package)|alter\s+table|comment\s+on|label\s+on|sp_(add|update)extendedproperty)\b/i.test(
        f.text,
      )
    ) {
      continue;
    }
    const own = isMssql(f.text) ? splitMssql(f.text) : splitDialect(f.text);
    // 文末の「;」がない DDL は、行頭の命令で分ける
    const cutUp = (l) =>
      l.flatMap((st) => {
        if (own || !/^\s*(create\s+table|alter|comment)\b/i.test(st.text)) {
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
    for (const st of own || cutUp(splitSql(f.text.replace(/\$\{\w+\}/g, (z) => 'x'.repeat(z.length))))) {
      st.text = st.text.replace(/^(\s|--[^\n]*(\n|$)|\/\*[\s\S]*?\*\/)+/, (z) => {
        st.line += z.split('\n').length - 1;
        return '';
      });
      if ((!st.pg && !isDdl.test(st.text)) || /^create\s+(role|policy|extension|schema)/i.test(st.text)) {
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
          /^\s*(create\s+(or\s+replace\s+)?((no\s+)?force\s+|(non)?editionable\s+)*(table|view|materialized|trigger)|comment)/i.test(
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
      const t = tables.get(b.table);
      if (t) {
        t.trg.push({ io: b.io, n: b.name, f: b.name, ev: b.ev });
      }
      funcs.set(b.name, {
        n: b.name,
        nv: b.nv,
        nw: Object.keys(b.nv),
        refs: regexRefs(b.body),
        file: path,
        line: st.line,
      });
      return;
    }
    for (const x of b.items) {
      const v = { n: x.name, nv: {}, nw: [], refs: regexRefs(x.body), file: path, line: st.line };
      funcs.set(x.name, v);
      funcs.set(b.name + '.' + x.name, v);
    }
  }
  function col(c) {
    const ty = names(c.typeName?.names)
      .filter((x) => x !== 'pg_catalog')
      .join('.');
    const mod = (c.typeName?.typmods || []).map((x) => (x.A_Const?.ival ? (x.A_Const.ival.ival ?? 0) : '')).join(',');
    const o = { n: c.colname, ty: ty + (mod ? `(${mod})` : '') + (c.typeName?.arrayBounds ? '[]' : ''), c: '' };
    for (const k of c.constraints || []) {
      const t = k.Constraint?.contype;
      if (t === 'CONSTR_NOTNULL') {
        o.nn = 1;
      }
      if (t === 'CONSTR_PRIMARY') {
        o.pk = 1;
        o.nn = 1;
      }
      if (t === 'CONSTR_FOREIGN') {
        o.fk = k.Constraint;
      }
      if (t === 'CONSTR_GENERATED') {
        o.gen = 1;
      }
    }
    return o;
  }
  function cons(t, k) {
    if (!k) {
      return;
    }
    if (k.contype === 'CONSTR_PRIMARY') {
      for (const n of names(k.keys)) {
        const c = t.cols.find((x) => x.n === n);
        if (c) {
          c.pk = 1;
          c.nn = 1;
        }
      }
    }
    if (k.contype === 'CONSTR_FOREIGN') {
      t.fks.push({ cols: names(k.fk_attrs), t: k.pktable?.relname, r: names(k.pk_attrs), n: k.conname });
    }
    if (k.contype === 'CONSTR_UNIQUE') {
      t.idx.push({ n: k.conname, u: 1, cols: names(k.keys) });
    }
  }
  function ddl(s, path, st) {
    if (s.CreateStmt) {
      const v = s.CreateStmt;
      const r = v.relation;
      if (v.partbound) {
        return;
      }
      const t = {
        name: r.relname,
        schema: r.schemaname || '',
        comment: '',
        cols: [],
        fks: [],
        idx: [],
        trg: [],
        file: path,
        line: st.line,
        end: st.line + st.text.split('\n').length - 1,
        part: v.partspec ? 1 : 0,
      };
      for (const e of v.tableElts || []) {
        if (e.ColumnDef) {
          const c = col(e.ColumnDef);
          if (c.fk) {
            t.fks.push({ cols: [c.n], t: c.fk.pktable?.relname, r: names(c.fk.pk_attrs) });
            delete c.fk;
          }
          t.cols.push(c);
        }
      }
      for (const e of v.tableElts || []) {
        cons(t, e.Constraint);
      }
      tables.set(t.name, t);
    } else if (s.AlterTableStmt) {
      const t = get(s.AlterTableStmt.relation || {});
      if (!t) {
        return;
      }
      for (const c of s.AlterTableStmt.cmds || []) {
        const q = c.AlterTableCmd;
        if (q?.def?.Constraint) {
          cons(t, q.def.Constraint);
        }
        if (q?.subtype === 'AT_AddColumn' && q.def?.ColumnDef) {
          t.cols.push(col(q.def.ColumnDef));
        }
        if (q?.subtype === 'AT_DropColumn') {
          t.cols = t.cols.filter((x) => x.n !== q.name);
        }
      }
    } else if (s.CommentStmt) {
      const v = s.CommentStmt;
      const p = names(v.object?.List?.items);
      if (v.objtype === 'OBJECT_TABLE' || v.objtype === 'OBJECT_VIEW' || v.objtype === 'OBJECT_MATVIEW') {
        const t = tables.get(p[p.length - 1]);
        if (t) {
          t.comment = v.comment || '';
        }
      }
      if (v.objtype === 'OBJECT_COLUMN') {
        const t = tables.get(p[p.length - 2]);
        const c = t?.cols.find((x) => x.n === p[p.length - 1]);
        if (c) {
          c.c = v.comment || '';
        }
      }
    } else if (s.ViewStmt || (s.CreateTableAsStmt && s.CreateTableAsStmt.objtype === 'OBJECT_MATVIEW')) {
      const r = s.ViewStmt?.view || s.CreateTableAsStmt.into.rel;
      const q = s.ViewStmt?.query || s.CreateTableAsStmt.query;
      const a = collect(q);
      const al = names(s.ViewStmt?.aliases || s.CreateTableAsStmt?.into?.colNames);
      const cols = lineage(q.SelectStmt, (n) => tables.get(n)?.cols.map((c) => c.n)).map((x, i) => ({
        n: al[i] || x.n,
        ty: '',
        c: '',
        src: x.src,
      }));
      const old = tables.get(r.relname);
      tables.set(r.relname, {
        name: r.relname,
        schema: r.schemaname || '',
        comment: old?.comment || '',
        view: s.ViewStmt ? 1 : 2,
        upd: s.ViewStmt ? updatable(q.SelectStmt) : null,
        cols,
        fks: [],
        idx: [],
        trg: old?.view ? old.trg : [],
        file: path,
        line: st.line,
        end: st.line + st.text.split('\n').length - 1,
        refs: a.refs,
        fn: [...a.funcs],
      });
    } else if (s.DropStmt) {
      if (/^OBJECT_(TABLE|VIEW|MATVIEW)$/.test(s.DropStmt.removeType)) {
        for (const o of s.DropStmt.objects || []) {
          tables.delete(names(o.List?.items).pop());
        }
      }
    } else if (s.RenameStmt) {
      const v = s.RenameStmt;
      const t = get(v.relation || {});
      if (!t) {
        return;
      }
      if (v.renameType === 'OBJECT_COLUMN') {
        const c = t.cols.find((x) => x.n === v.subname);
        if (c) {
          c.n = v.newname;
        }
      } else if (/^OBJECT_(TABLE|VIEW|MATVIEW)$/.test(v.renameType)) {
        tables.delete(t.name);
        t.name = v.newname;
        tables.set(t.name, t);
      }
    } else if (s.IndexStmt) {
      const v = s.IndexStmt;
      const t = get(v.relation || {});
      if (t) {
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
        refs,
        file: path,
        line: st.line,
      });
    } else if (s.CreateTrigStmt) {
      const v = s.CreateTrigStmt;
      const t = get(v.relation || {});
      if (t) {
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
  for (const t of tables.values()) {
    if (t.view) {
      const src = t.cols.map((c) => (c.src?.length === 1 && c.src[0].split('.')) || null);
      t.cols.forEach((c, i) => {
        if (!src[i]) {
          return;
        }
        const b = tables.get(src[i][0])?.cols.find((x) => x.n === src[i][1]);
        if (b) {
          c.ty = c.ty || b.ty;
          c.c = c.c || b.c;
        }
      });
    }
  }
  for (const x of [...tables.values(), ...funcs.values()]) {
    if (x.refs) {
      const seen = new Set();
      x.refs = x.refs.filter((r) => tables.has(r.t) && !seen.has(r.t + r.op) && seen.add(r.t + r.op));
    }
  }
  return { tables, funcs, errors };
}
