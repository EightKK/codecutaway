// SQL の構文解析と、テーブル・カラムの参照の取得。
import { CLIENT_COMMAND, myToPg, toPg } from './dialect.js';
import { fromMssql } from './mssql.js';
import { qualify } from './names.js';

export let raw = null;
const cache = new Map();
let tableNames = null;
let known = 0;
/** テーブルの名前の対応を設定する。以降の構文解析の結果では、スキーマを指定した参照を key に置き換える。 */
export const setTableNames = (names) => {
  tableNames = names;
  cache.clear();
};
/** そのまま解析し、できない場合は MySQL、Oracle・Db2、SQL Server の構文を変換して解析する。 */
export const parse = (t) => {
  if (tableNames && tableNames.size !== known) {
    known = tableNames.size;
    cache.clear();
  }
  let r = cache.get(t);
  if (r === undefined) {
    try {
      r = raw(t);
    } catch (e) {
      r = { err: e };
      const ms = fromMssql(t);
      const my = myToPg(ms);
      for (const q of [ms, my, toPg(ms), my === ms ? t : toPg(my)]) {
        if (q === t) {
          continue;
        }
        try {
          r = raw(q);
          break;
        } catch {
          /* 次の変換を試す */
        }
      }
    }
    if (tableNames && !r.err) {
      qualify(r, tableNames);
    }
    if (cache.size > 4000) {
      cache.clear();
    }
    cache.set(t, r);
  }
  if (r.err) {
    throw r.err;
  }
  return r;
};
export const setSqlParser = (fn) => {
  raw = fn;
  setTableNames(null);
};

export const DUMMY = /^(dual|sysdummy1|sysdummyu|sysdummye)$/i;
/** 代入先のカラム名。「別名.カラム」と書く方言にも対応する。 */
export const rname = (r) => {
  const i = r.indirection?.map((x) => x.String?.sval).filter(Boolean);
  return i?.length ? i[i.length - 1] : r.name;
};

export function splitSql(text) {
  const out = [];
  let i = 0;
  let s = 0;
  let line = 1;
  let sl = 1;
  let has = false;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (!has && /\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '-' && text[i + 1] === '-') {
      while (i < n && text[i] !== '\n') {
        i++;
      }
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const e = text.indexOf('*/', i + 2);
      const j = e < 0 ? n : e + 2;
      for (let k = i; k < j; k++) {
        if (text[k] === '\n') {
          line++;
        }
      }
      i = j;
      continue;
    }
    if (!has) {
      const from = text.lastIndexOf('\n', i - 1) + 1;
      if (!text.slice(from, i).trim()) {
        const end = text.indexOf('\n', i);
        if (CLIENT_COMMAND.test(text.slice(i, end < 0 ? n : end))) {
          i = end < 0 ? n : end;
          continue;
        }
      }
      has = true;
      s = i;
      sl = line;
    }
    if (ch === "'" || ch === '"') {
      i++;
      while (i < n) {
        if (text[i] === '\n') {
          line++;
        }
        if (text[i] === ch) {
          if (text[i + 1] === ch) {
            i++;
          } else {
            break;
          }
        }
        i++;
      }
      i++;
      continue;
    }
    if (ch === '$') {
      const m = /^\$(\w*)\$/.exec(text.slice(i, i + 64));
      if (m) {
        const e = text.indexOf(m[0], i + m[0].length);
        const j = e < 0 ? n : e + m[0].length;
        for (let k = i; k < j; k++) {
          if (text[k] === '\n') {
            line++;
          }
        }
        i = j;
        continue;
      }
    }
    if (ch === ';') {
      out.push({ text: text.slice(s, i), line: sl });
      has = false;
      i++;
      continue;
    }
    i++;
  }
  if (has && text.slice(s).trim()) {
    out.push({ text: text.slice(s), line: sl });
  }
  return out;
}

export const names = (l) => (l || []).map((x) => x.String?.sval ?? x.String?.str ?? '').filter(Boolean);
export function collect(ast, acc = { refs: [], funcs: new Set(), cte: new Set(), cols: [], al: new Map(), cr: [] }) {
  const rel = (r, op) => {
    if (r?.relname) {
      acc.refs.push({ t: r.relname, s: r.schemaname, op });
      acc.al.set(r.alias?.aliasname || r.relname, r.relname);
    }
  };
  const wcol = (r, l, op) => {
    for (const x of l || []) {
      if (x.ResTarget?.name) {
        acc.cols.push({ t: r?.relname, c: rname(x.ResTarget), op });
      }
    }
  };
  const go = (x) => {
    if (!x || typeof x !== 'object') {
      return;
    }
    if (Array.isArray(x)) {
      x.forEach(go);
      return;
    }
    for (const k in x) {
      const v = x[k];
      if (k === 'RangeVar') {
        rel(v, 'R');
      } else if (k === 'InsertStmt') {
        rel(v.relation, 'C');
        if (v.cols) {
          wcol(v.relation, v.cols, 'C');
        } else {
          acc.cols.push({ t: v.relation?.relname, c: '*', op: 'C' });
        }
        wcol(v.relation, v.onConflictClause?.targetList, 'U');
        if (v.onConflictClause?.action === 'ONCONFLICT_UPDATE') {
          rel(v.relation, 'U');
        }
        go({ ...v, relation: null });
      } else if (k === 'UpdateStmt') {
        rel(v.relation, 'U');
        wcol(v.relation, v.targetList, 'U');
        go({ ...v, relation: null });
      } else if (k === 'DeleteStmt') {
        rel(v.relation, 'D');
        go({ ...v, relation: null });
      } else if (k === 'TruncateStmt') {
        (v.relations || []).forEach((r) => rel(r.RangeVar, 'D'));
      } else if (k === 'MergeStmt') {
        for (const w of v.mergeWhenClauses || []) {
          const q = w.MergeWhenClause;
          const o = { CMD_INSERT: 'C', CMD_UPDATE: 'U', CMD_DELETE: 'D' }[q?.commandType];
          if (o) {
            rel(v.relation, o);
            wcol(v.relation, q.targetList, o);
          }
        }
        go({ ...v, relation: null });
      } else if (k === 'RefreshMatViewStmt') {
        rel(v.relation, 'U');
      } else if (k === 'CommonTableExpr') {
        acc.cte.add(v.ctename);
        go(v);
      } else if (k === 'ColumnRef') {
        const f = v.fields || [];
        const n = names(f);
        acc.cr.push(
          f.some((z) => z.A_Star)
            ? [n[n.length - 1] || null, '*']
            : [n.length > 1 ? n[n.length - 2] : null, n[n.length - 1]],
        );
      } else if (k === 'FuncCall') {
        const f = names(v.funcname);
        acc.funcs.add(f[f.length - 1]);
        go(v);
      } else {
        go(v);
      }
    }
  };
  go(ast);
  acc.refs = acc.refs.filter((r) => !acc.cte.has(r.t) && !DUMMY.test(r.t));
  return acc;
}

const RX =
  /\b(from|join|into|update|delete\s+from|truncate(?:\s+table)?|merge\s+into)\s+(?:only\s+)?((?:"?[\w$\u0080-\uffff]+"?\.)?"?[\w$\u0080-\uffff]+"?)/gi;
export function regexRefs(text) {
  const refs = [];
  let m;
  RX.lastIndex = 0;
  while ((m = RX.exec(text))) {
    const op = /^(from|join)/i.test(m[1]) ? 'R' : /^(into|merge)/i.test(m[1]) ? 'C' : /^update/i.test(m[1]) ? 'U' : 'D';
    const p = m[2].replace(/"/g, '').split('.');
    const s = p.length > 1 ? p[0] : undefined;
    let t = p[p.length - 1].toLowerCase();
    if (tableNames && s) {
      t = tableNames.ref(t, s);
    }
    refs.push({ t, s, op });
  }
  return refs;
}
