// ビューのカラムと、元になるカラムの対応の取得。
import { names } from './parse.js';

/** SELECT の各列が、どのテーブルのどの列から作られているかを求める。 */
export function lineage(sel, colsOf, ctes = new Map()) {
  if (!sel) {
    return [];
  }
  const scope0 = new Map(ctes);
  for (const c of sel.withClause?.ctes || []) {
    const q = c.CommonTableExpr;
    if (!q) {
      continue;
    }
    const names2 = names(q.aliascolnames);
    const first = q.ctequery?.SelectStmt;
    let r = sel.withClause.recursive && first?.larg ? lineage(first.larg, colsOf, scope0) : null;
    if (r) {
      scope0.set(q.ctename, r);
    }
    r = lineage(first, colsOf, scope0);
    scope0.set(
      q.ctename,
      r.map((x, i) => ({ ...x, n: names2[i] || x.n })),
    );
  }
  if (sel.larg) {
    const a = lineage(sel.larg, colsOf, scope0);
    const b = lineage(sel.rarg, colsOf, scope0);
    return a.map((x, i) => ({ n: x.n, src: [...new Set([...x.src, ...(b[i]?.src || [])])] }));
  }
  const from = new Map(); // 別名 → 列の一覧
  const add = (x) => {
    if (!x) {
      return;
    }
    if (x.RangeVar) {
      const r = x.RangeVar;
      const al = r.alias?.aliasname || r.relname;
      from.set(
        al,
        scope0.get(r.relname) || (colsOf(r.relname) || []).map((c) => ({ n: c, src: [r.relname + '.' + c] })),
      );
      if (!from.get(al).length) {
        from.get(al).any = scope0.has(r.relname) ? null : r.relname;
      }
    } else if (x.JoinExpr) {
      add(x.JoinExpr.larg);
      add(x.JoinExpr.rarg);
    } else if (x.RangeSubselect) {
      const r = x.RangeSubselect;
      const cn = names(r.alias?.colnames);
      from.set(
        r.alias?.aliasname || '?',
        lineage(r.subquery?.SelectStmt, colsOf, new Map([...scope0, ...[]])).map((c, i) => ({ ...c, n: cn[i] || c.n })),
      );
    }
  };
  (sel.fromClause || []).forEach(add);
  const look = (al, c) => {
    if (al) {
      const l = from.get(al);
      if (!l) {
        return [];
      }
      const h = l.find((x) => x.n === c);
      return h ? h.src : l.any ? [l.any + '.' + c] : [];
    }
    const h = [...from.values()].map((l) => l.find((x) => x.n === c)).filter(Boolean);
    if (h.length) {
      return h[0].src;
    }
    if (from.size === 1) {
      const l = [...from.values()][0];
      if (l.any) {
        return [l.any + '.' + c];
      }
    }
    return [];
  };
  const refs = (v, acc) => {
    if (!v || typeof v !== 'object') {
      return;
    }
    if (Array.isArray(v)) {
      v.forEach((z) => refs(z, acc));
      return;
    }
    for (const k in v) {
      if (k === 'ColumnRef') {
        const f = names(v[k].fields);
        look(f.length > 1 ? f[f.length - 2] : null, f[f.length - 1]).forEach((z) => acc.add(z));
      } else if (k === 'SelectStmt') {
        const save = [...from];
        for (const q of v[k].fromClause || []) {
          add(q);
        }
        refs(v[k].targetList, acc);
        from.clear();
        save.forEach(([a, b]) => from.set(a, b));
      } else {
        refs(v[k], acc);
      }
    }
  };
  const out = [];
  for (const t of sel.targetList || []) {
    const r = t.ResTarget;
    if (!r) {
      continue;
    }
    const fl = r.val?.ColumnRef?.fields;
    if (fl?.some((x) => x.A_Star)) {
      const f = names(fl);
      for (const [al, l] of from) {
        if (!f.length || f[f.length - 1] === al) {
          for (const c of l) {
            out.push({ n: c.n, src: c.src });
          }
        }
      }
      continue;
    }
    const acc = new Set();
    refs(r.val, acc);
    out.push({
      n: r.name || names(fl).pop() || (r.val?.FuncCall && names(r.val.FuncCall.funcname).pop()) || '?',
      src: [...acc],
    });
  }
  return out;
}

/** 1つのテーブルだけから作る単純なビューは、書き込みが元のテーブルに反映される。 */
export const updatable = (s) =>
  s &&
  !s.larg &&
  !s.groupClause &&
  !s.distinctClause &&
  !s.havingClause &&
  !s.limitCount &&
  !s.withClause &&
  s.fromClause?.length === 1 &&
  s.fromClause[0].RangeVar &&
  !/"(FuncCall)":\{"funcname":\[\{"String":\{"sval":"(count|sum|avg|min|max|array_agg|string_agg)"/.test(
    JSON.stringify(s.targetList),
  )
    ? s.fromClause[0].RangeVar.relname
    : null;
export const verKey = (p) => {
  const b = p.split('/').pop();
  const m = /^V([\d._]+?)__/.exec(b);
  return m
    ? [
        0,
        m[1]
          .split(/[._]/)
          .map((x) => x.padStart(8, '0'))
          .join('.'),
      ]
    : /^R__/.test(b)
      ? [2, b]
      : [1, b];
};
