// SQL が登録・更新するカラムと、設定する値の取得。
import { DUMMY, collect, names, parse, regexRefs, rname } from './parse.js';

/** INSERT・UPDATE で、カラムに設定する値を式で返す。引数は {k:'P', n:番号}。 */
function assigns(ast, colsOf = () => []) {
  const J = 'org/jooq/DSLContext';
  const out = [];
  const X = (n, r, a) => ({ k: 'x', o: J, n, r, a });
  const F = (n, a) => ({ k: 'x', o: 'sql', n, r: null, a });
  const T = (t) => ({ k: 'T', t });
  const OPS = { __proto__: null, '=': '==', '<>': '!=', '<': '<', '>': '>', '<=': '<=', '>=': '>=' };
  /** FROM 句のテーブル。別名 → テーブル名、または副問い合わせ。 */
  const scope = (from, up, ctes) => {
    const m = new Map();
    const on = [];
    const go = (x) => {
      if (!x) {
        return;
      }
      if (Array.isArray(x)) {
        x.forEach(go);
        return;
      }
      if (x.RangeVar) {
        const c = ctes?.get(x.RangeVar.relname);
        m.set(x.RangeVar.alias?.aliasname || x.RangeVar.relname, c || x.RangeVar.relname);
      } else if (x.JoinExpr) {
        go(x.JoinExpr.larg);
        go(x.JoinExpr.rarg);
        if (x.JoinExpr.quals) {
          on.push(x.JoinExpr.quals);
        }
      } else if (x.RangeSubselect) {
        m.set(x.RangeSubselect.alias?.aliasname || '', {
          q: x.RangeSubselect.subquery?.SelectStmt,
          cols: names(x.RangeSubselect.alias?.colnames),
        });
      }
    };
    go(from);
    return { m, on, up, ctes };
  };
  const withs = (w, ctes) => {
    const m = new Map(ctes || []);
    for (const c of w?.ctes || []) {
      m.set(c.CommonTableExpr.ctename, {
        q: c.CommonTableExpr.ctequery?.SelectStmt,
        cols: names(c.CommonTableExpr.aliascolnames),
      });
    }
    return m;
  };
  const tabs = (sc) => [...sc.m.values()].filter((z) => typeof z === 'string' && !DUMMY.test(z));
  const outNames = (q) =>
    (q?.targetList || []).map((x) => x.ResTarget?.name || names(x.ResTarget?.val?.ColumnRef?.fields).pop());
  const col = (f, sc, d) => {
    const n = names(f);
    const c = n.pop();
    const al = n.pop();
    if (/^(nextval|currval)$/i.test(c) && al) {
      return X('nextval', null, []);
    }
    if (!al && /^(sysdate|systimestamp|localtimestamp|current_timestamp|current_date)$/i.test(c)) {
      return X('currentTimestamp', null, []);
    }
    for (let z = sc; z; z = z.up) {
      if (al === 'excluded' && z.exc) {
        return z.exc.get(c) || F('excluded.' + c, []);
      }
      if (al) {
        const t = z.m.get(al);
        if (typeof t === 'string') {
          return { k: 'q', t, c };
        }
        if (t) {
          return sub(t, c, z, d);
        }
        continue;
      }
      const l = [...z.m.values()];
      const h = l.filter((t) =>
        typeof t === 'string' ? (colsOf(t) || []).includes(c) : (t.cols?.length ? t.cols : outNames(t.q)).includes(c),
      );
      const t = h.length === 1 ? h[0] : l.length === 1 && !z.up ? l[0] : null;
      if (typeof t === 'string') {
        return { k: 'q', t, c };
      }
      if (t) {
        return sub(t, c, z, d);
      }
    }
    return F('カラム ' + (al ? al + '.' : '') + c, []);
  };
  const sub = (t, c, sc, d) => {
    const i = (t.cols?.length ? t.cols : outNames(t.q)).indexOf(c);
    if (i < 0 || d > 6) {
      return F('カラム ' + c, []);
    }
    return { k: 'sel', i, r: query(t.q, { m: new Map(), on: [], up: null, ctes: sc.ctes }, d + 1) };
  };
  const query = (q, up, d) => {
    if (!q) {
      return null;
    }
    if (q.op && q.op !== 'SETOP_NONE' && q.larg) {
      return query(q.larg.SelectStmt || q.larg, up, d);
    }
    const sc = scope(q.fromClause, up, withs(q.withClause, up?.ctes));
    if (q.valuesLists?.length) {
      return X(
        'select',
        null,
        (q.valuesLists[0].List?.items || []).map((v) => ex(v, sc, d + 1)),
      );
    }
    let r = X(
      'select',
      null,
      (q.targetList || []).map((v) => ex(v.ResTarget?.val, sc, d + 1)),
    );
    const t = tabs(sc);
    if (t.length) {
      r = X('from', r, t.map(T));
    }
    const w = [q.whereClause, ...sc.on].filter(Boolean);
    return w.length
      ? X(
          'where',
          r,
          w.map((z) => ex(z, sc, d + 1)),
        )
      : r;
  };
  const ex = (v, sc, d = 0) => {
    if (!v || d > 12) {
      return null;
    }
    const E = (z) => ex(z, sc, d + 1);
    const k = Object.keys(v)[0];
    const n = v[k];
    switch (k) {
      case 'ParamRef':
        return { k: 'P', n: n.number };
      case 'A_Const':
        return {
          k: 'c',
          v: n.isnull
            ? null
            : n.sval
              ? (n.sval.sval ?? '')
              : n.ival
                ? (n.ival.ival ?? 0)
                : n.fval
                  ? +n.fval.fval
                  : n.boolval
                    ? !!n.boolval.boolval
                    : '',
        };
      case 'ColumnRef':
        return col(n.fields, sc, d);
      case 'TypeCast':
        return E(n.arg);
      case 'ResTarget':
        return E(n.val);
      case 'SetToDefault':
        return F('既定値', []);
      case 'SQLValueFunction':
        return X('currentTimestamp', null, []);
      case 'CoalesceExpr':
        return F('coalesce', n.args.map(E));
      case 'MinMaxExpr':
        return F(n.op === 'IS_LEAST' ? 'least' : 'greatest', n.args.map(E));
      case 'FuncCall': {
        const f = names(n.funcname).pop();
        const a = (n.args || []).map(E);
        if (/^(now|clock_timestamp|statement_timestamp|transaction_timestamp)$/.test(f)) {
          return X('currentTimestamp', null, []);
        }
        if (/^gen_random_uuid|^uuid_generate/.test(f)) {
          return X('randomUUID', null, []);
        }
        return F(
          n.agg_star
            ? 'count'
            : /^(nvl|ifnull)$/.test(f) || (f === 'value' && a.length > 1)
              ? 'coalesce'
              : f === 'nextval'
                ? 'nextval'
                : f,
          a,
        );
      }
      case 'SubLink': {
        const q = query(n.subselect?.SelectStmt, sc, d + 1);
        return n.subLinkType === 'EXPR_SUBLINK'
          ? X('fetchValue', null, [q])
          : n.subLinkType === 'EXISTS_SUBLINK'
            ? X('fetchExists', null, [q])
            : X('in', E(n.testexpr), [q]);
      }
      case 'CaseExpr': {
        const l = (n.args || []).map((z) => z.CaseWhen);
        let r = n.defresult ? E(n.defresult) : { k: 'c', v: null };
        for (const w of l.reverse()) {
          const c = E(w.expr);
          r = { k: 'alt', c: n.arg ? { k: 'cmp', o: '==', a: [E(n.arg), c] } : c, a: [E(w.result), r] };
        }
        return r;
      }
      case 'BoolExpr':
        return n.boolop === 'NOT_EXPR'
          ? { k: 'not', a: E(n.args[0]) }
          : { k: n.boolop === 'OR_EXPR' ? 'or' : 'and', a: n.args.map(E) };
      case 'NullTest':
        return X(n.nulltesttype === 'IS_NULL' ? 'isNull' : 'isNotNull', E(n.arg), []);
      case 'A_Expr': {
        const o = names(n.name).pop();
        if (n.kind === 'AEXPR_IN') {
          return X(o === '<>' ? 'notIn' : 'in', E(n.lexpr), (n.rexpr?.List?.items || []).map(E));
        }
        if (n.kind === 'AEXPR_OP_ANY') {
          return X('in', E(n.lexpr), [E(n.rexpr)]);
        }
        const a = [E(n.lexpr), E(n.rexpr)];
        if (OPS[o]) {
          return { k: 'cmp', o: OPS[o], a };
        }
        if (/^[-+*/%]$/.test(o)) {
          return { k: 'calc', n: o, a: n.lexpr ? a : [a[1]] };
        }
        if (o === '||') {
          return { k: 'cat', r: '\u0001\u0001', a };
        }
        return F(o, a);
      }
      default:
        return F('式', []);
    }
  };
  const ands = (w, sc) =>
    !w ? [] : w.BoolExpr?.boolop === 'AND_EXPR' ? w.BoolExpr.args.map((z) => ex(z, sc)) : [ex(w, sc)];
  const stmt = (s, ctes) => {
    const i = s?.InsertStmt;
    const u = s?.UpdateStmt;
    const wc = (i || u || s?.SelectStmt)?.withClause;
    const cm = withs(wc, ctes);
    for (const c of wc?.ctes || []) {
      stmt(c.CommonTableExpr.ctequery, cm);
    }
    if (i) {
      const t = i.relation.relname;
      const q = i.selectStmt?.SelectStmt;
      const vs = q?.valuesLists?.[0]?.List?.items;
      const sc = { m: new Map(), on: [], up: null, ctes: cm };
      const r = !vs && q ? query(q, sc, 0) : null;
      const cs = i.cols?.length ? i.cols.map((c) => c.ResTarget.name) : colsOf(t) || [];
      const exc = new Map();
      cs.forEach((c, k) => {
        const e = vs ? ex(vs[k], sc) : r ? { k: 'sel', i: k, r } : null;
        if (!e) {
          return;
        }
        exc.set(c, e);
        out.push({ t, c, op: 'C', e, w: [] });
      });
      const on = i.onConflictClause;
      const s2 = { m: new Map([[i.relation.alias?.aliasname || t, t]]), on: [], up: null, exc, ctes: cm };
      for (const c of on?.targetList || []) {
        out.push({ t, c: rname(c.ResTarget), op: 'U', e: ex(c.ResTarget.val, s2), w: ands(on.whereClause, s2) });
      }
    }
    if (u) {
      const t = u.relation.relname;
      const sc = scope(u.fromClause, null, cm);
      sc.m.set(u.relation.alias?.aliasname || t, t);
      const w = [...ands(u.whereClause, sc), ...sc.on.map((z) => ex(z, sc))];
      for (const c of u.targetList || []) {
        const v = c.ResTarget.val;
        const m = v?.MultiAssignRef;
        let e;
        if (m) {
          const src = m.source?.SubLink ? query(m.source.SubLink.subselect?.SelectStmt, sc, 0) : null;
          e = src ? { k: 'sel', i: m.colno - 1, r: src } : ex(m.source?.RowExpr?.args?.[m.colno - 1], sc);
        } else {
          e = ex(v, sc);
        }
        out.push({ t, c: rname(c.ResTarget), op: 'U', e, w });
      }
    }
    const g = s?.MergeStmt;
    if (g) {
      const t = g.relation.relname;
      const sc = scope([g.sourceRelation], null, withs(g.withClause, ctes));
      sc.m.set(g.relation.alias?.aliasname || t, t);
      const w = ands(g.joinCondition, sc);
      for (const q0 of g.mergeWhenClauses || []) {
        const q = q0.MergeWhenClause;
        if (q?.commandType === 'CMD_UPDATE') {
          for (const c of q.targetList || []) {
            out.push({ t, c: rname(c.ResTarget), op: 'U', e: ex(c.ResTarget.val, sc), w });
          }
        }
        if (q?.commandType === 'CMD_INSERT') {
          (q.targetList || []).forEach((c, k) =>
            out.push({ t, c: rname(c.ResTarget), op: 'C', e: ex(q.values?.[k], sc), w: [] }),
          );
        }
      }
    }
  };
  if (ast.sel) {
    const q = ast.sel;
    let l = q;
    while (l.larg) {
      l = l.larg.SelectStmt || l.larg;
    }
    const cols = [];
    for (const x of l.targetList || []) {
      const f = x.ResTarget?.val?.ColumnRef?.fields;
      if (f?.some((z) => z.A_Star)) {
        return {
          r: query({ ...q, targetList: null }, null, 0),
          names: null,
          t: tabs(scope(l.fromClause, null, withs(q.withClause)))[0],
        };
      }
      cols.push(x.ResTarget?.name || names(f).pop() || names(x.ResTarget?.val?.FuncCall?.funcname).pop() || '');
    }
    return { r: query(q, null, 0), names: cols };
  }
  for (const s of ast.stmts || []) {
    stmt(s.stmt);
  }
  return out;
}

assigns.select = (sel, colsOf) => assigns({ sel }, colsOf);

/** 列の参照を、別名からテーブルに対応付ける。 */
function colRefs(a, colsOf) {
  const out = a.cols.slice();
  const ts = [...new Set([...a.al.values()])].filter((t) => !a.cte.has(t));
  for (const [al, c] of a.cr) {
    if (al === 'excluded') {
      continue;
    }
    if (al) {
      const t = a.al.get(al);
      if (t && !a.cte.has(t)) {
        out.push({ t, c, op: 'R' });
      }
    } else if (c === '*') {
      ts.forEach((t) => out.push({ t, c, op: 'R' }));
    } else {
      const h = ts.filter((t) => (colsOf(t) || []).includes(c));
      if (h.length === 1) {
        out.push({ t: h[0], c, op: 'R' });
      }
    }
  }
  return out;
}

/** アプリの SQL 文字列。断片は SELECT を付けて解析し、だめなら語の並びで探す。 */
const numbered = (text) => {
  let n = 0;
  const nm = [];
  const q = text.replace(/'(?:[^']|'')*'|\{(\d+)\}|(?<![\w:]):([a-zA-Z_][\w.]*)|\?/g, (z, i, k) => {
    if (z[0] === "'") {
      return z;
    }
    if (i !== undefined) {
      return '$' + (+i + 1);
    }
    nm[++n] = k;
    return '$' + n;
  });
  return { q, nm };
};
export function sqlAssigns(text, colsOf) {
  const { q, nm } = numbered(text);
  try {
    const l = assigns(parse(q), colsOf);
    l.nm = nm;
    return l;
  } catch {
    return [];
  }
}

/** SELECT の結果を表す式と、列の名前。 */
export function sqlSelect(text, colsOf) {
  const { q, nm } = numbered(text);
  try {
    const a = parse(q).stmts?.[0]?.stmt?.SelectStmt;
    if (!a) {
      return null;
    }
    const r = assigns.select(a, colsOf);
    return r.r ? { ...r, nm } : null;
  } catch {
    return null;
  }
}

export function sqlRefs(text, colsOf = () => []) {
  const q = text
    .replace(/\{\s*(?:\?\s*=\s*)?call\s+([\w.$"]+)\s*(\([\s\S]*\))?\s*\}/gi, (z, n, a) => `select ${n}${a || '()'}`)
    .replace(/^\s*call\s+/i, 'select ')
    .replace(/\{\d+\}|\{\?\}|(?<![\w:]):[a-zA-Z_]\w*|#\{[^}]*\}|\$\{[^}]*\}|\?/g, ' null ');
  for (const t of /^\s*(insert|update|delete|merge|replace)\b/i.test(q)
    ? [q]
    : [q, 'select ' + q, 'select * from ' + q]) {
    try {
      const a = collect(parse(t));
      return { refs: a.refs, cols: colRefs(a, colsOf), funcs: [...a.funcs], ok: !/\{\?\}|\$\{/.test(text) };
    } catch {
      /* 次の形で試す */
    }
  }
  return { refs: regexRefs(text), cols: [], funcs: [], ok: false };
}
