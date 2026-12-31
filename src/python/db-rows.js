// 取得した行・関連・演算子の解析。
import { F } from './ast.js';
import { Cn, Qc, SQ, TB, UNK, X } from './common.js';
import { hook } from './db-common.js';

/** 行と、カラムの既定値を扱う。 */
export function defineRows(cx) {
  const { P, T, mk, Tx, strOf, posN, model, PT } = cx;

  P.pks = () => Object.fromEntries([...P.models.values()].filter((M) => M.t).map((M) => [M.t, M.pk]));
  P.ents = () => {
    const o = {};
    for (const [, M] of P.models) {
      if (M.t) {
        const l = (o[M.t] ||= []);
        for (const [p, x] of M.cols) {
          if (!l.some((z) => z[0] === p)) {
            l.push([p, x.c]);
          }
        }
        for (const [p, r] of M.rel) {
          if (r.fk && !l.some((z) => z[0] === p)) {
            l.push([p, r.fk]);
          }
        }
      }
    }
    return o;
  };
  /** 作成時に設定する既定値。 */
  P.synCols = (c, inf) => {
    const M = model(c);
    if (!M) {
      return;
    }
    for (const [n, x] of M.cols) {
      let v = null;
      if (x.now) {
        v = mk({ k: 'x', o: 'java/time/LocalDateTime', n: 'now', r: null, a: [] });
      } else if (x.df) {
        v = /^(lambda|identifier|attribute)$/.test(x.df.t) ? P.defCall(x.m, x.df) : null;
        if (!v) {
          v = P.evIn(x.m, x.df, c.env, c);
          if (v.t.some((t) => t.k === 'ext' || t.k === 'fn')) {
            v = null;
          }
        }
      } else if (x.sd) {
        const s = Tx(x.m, x.sd);
        v = /now\(\)|CURRENT_TIMESTAMP/i.test(s) ? mk({ k: 'now2' }) : null;
        if (v) {
          v.e = { k: 'x', o: 'java/time/LocalDateTime', n: 'now', r: null, a: [] };
        } else {
          const q = strOf(x.m, x.sd) ?? (x.sd.t === 'call' ? strOf(x.m, posN(x.sd)[0]) : null);
          if (q !== null && q !== undefined) {
            v = mk(Cn(q.replace(/^'(.*)'$/, '$1')));
          }
        }
      }
      if (v && v.e.k !== '?') {
        inf.flds[n] = [{ e: v.e, c: [] }];
      }
    }
  };

  // ---------- 列・関連の参照 ----------
  const rowE = (t, w) => {
    const r = X('selectFrom', null, [TB(t)]);
    return w?.length ? X('where', r, w) : r;
  };
  const eq = (q, v) => X('eq', q, [v]);
  P.rowE = rowE;
  const colT = (x) => (x.en ? [T.inst(x.en)] : x.an ? P.annT(x.m, x.an).filter((t) => t.k !== 'none') : PT(x.ty || ''));
  const fkCol = (M, R, r) =>
    r.fk ||
    [...M.cols.values()].find((x) => x.fk && (x.fk.split('.').slice(-2)[0] === R.t || x.fk.split('.')[0] === r.m.n))?.c;
  Object.assign(cx, { rowE, eq, colT, fkCol });
}

/** 関連先の行と、属性の参照を扱う。 */
export function defineRelations(cx) {
  const { P, T, mk, Tx, posN, op, col, model, scanModel, rowE, eq, colT, fkCol } = cx;

  /** 関連先の行。 */
  const relV = (b, t, a, r, n) => {
    const M = model(t.c);
    const R = scanModel(r.m);
    if (!R?.t) {
      return null;
    }
    const l = n.l;
    let w = [];
    const own = (c) => ({ k: 'g', t: M.t, c, r: b.e, p: c });
    if (r.m2m || r.sec) {
      const jt =
        r.jt ||
        (r.sec && P.tbls?.get(r.sec)?.t) ||
        [...(P.tbls?.values() || [])].find((x) => x.m === r.secm && r.secm.top.get(r.sec)?.tbl === x)?.t;
      if (jt && t.o !== 'new') {
        op(jt, 'R', l);
      }
      const v = mk(rowE(R.t), [T.mgr(r.m), T.lst([T.inst(r.m, 'db')])], { m2m: { jt, r, M, R, b } });
      if (M.kind === 'sa') {
        if (t.o !== 'new') {
          op(R.t, 'R', l, { ra: 1 });
        }
        v.t = [T.lst([T.inst(r.m, 'db')])];
        v.cas = [b, t.c, r];
        v.m2m = null;
        v.jt = jt;
      }
      return v;
    }
    if (!r.many) {
      const f = r.rv ? null : fkCol(M, R, r);
      const bf = r.rv || (!f && fkCol(R, M, { m: t.c }));
      w = f ? [eq(Qc(R.t, R.pk), own(f))] : bf ? [eq(Qc(R.t, bf), own(M.pk))] : [];
      op(R.t, 'R', l, { ra: 1 });
      return mk(rowE(R.t, w), [T.inst(r.m, 'db')]);
    }
    const bf = r.rv || fkCol(R, M, { m: t.c });
    w = bf ? [eq(Qc(R.t, bf), own(M.pk))] : [];
    if (M.kind === 'sa') {
      if (t.o !== 'new') {
        op(R.t, 'R', l, { ra: 1 });
      }
      return mk(rowE(R.t, w), [T.lst([T.inst(r.m, 'db')])], { cas: [b, t.c, r] });
    }
    return mk(rowE(R.t, w), [T.mgr(r.m)], { bf: bf && { c: bf, e: own(M.pk) } });
  };
  const isMgr = (c) => P.extBase(c, /(^|\.)(Manager|BaseManager|QuerySet|BaseUserManager|UserManager|TreeManager)$/);
  const mgrOf = (c) => (c.dm?.size === 1 ? [...c.dm][0] : null);
  const QS =
    /^(filter|exclude|all|order_by|distinct|select_related|prefetch_related|only|defer|annotate|alias|aggregate|values|values_list|using|using_db|reverse|none|union|difference|intersection|select_for_update|get|first|last|latest|earliest|count|exists|create|get_or_create|update_or_create|bulk_create|bulk_update|update|delete|in_bulk|iterator|limit|offset|get_or_none|get_queryset|raw|extra|prefetch|group_by|a(get|create|first|last|count|exists|update|delete|get_or_create|update_or_create|bulk_create|bulk_update|aggregate))$/;
  const mstart = (m) => rowE(model(m).t);
  hook(P, 'attr', (b, a, n) => {
    for (const t of b.t) {
      if (t.k === 'cls' || t.k === 'inst') {
        const c = t.c;
        const M = scanModel(c);
        if (M && M.t) {
          if (c.pseudo) {
            c.used = 1;
          }
          if (t.k === 'cls') {
            if (
              M.kind !== 'sa' &&
              (a === 'objects' ||
                a === '_default_manager' ||
                a === '_base_manager' ||
                (c.at.has(a) && /Manager\b|as_manager|from_queryset/.test(Tx(c.m, c.at.get(a).v))))
            ) {
              let h = null;
              for (const k of P.mro(c)) {
                const v = k.at.get(a)?.v;
                if (v) {
                  const s = v.t === 'call' ? F(v, 'function') : v;
                  const r = P.deref(
                    P.refOf(
                      k.m,
                      /as_manager$/.test(Tx(k.m, s))
                        ? F(s, 'object')
                        : s.t === 'call'
                          ? posN(s)[0] || F(s, 'function')
                          : s,
                    ),
                  );
                  if (r?.k === 'cls') {
                    h = r.c;
                  }
                  break;
                }
              }
              if (h) {
                (h.dm ||= new Set()).add(c);
              }
              return mk(mstart(c), [T.mgr(c, h)]);
            }
            if (a === 'query' && M.kind === 'sa') {
              return cx.Qstart([mk(TB(M.t), [T.cls(c)])], 'q');
            }
            if (a === '__table__') {
              return mk(TB(M.t), [T.tbl(M.t)]);
            }
            if (a === 'c' || a === 'columns') {
              return b;
            }
          }
          let x = M.cols.get(a);
          if (!x && a === 'pk') {
            x = [...M.cols.values()].find((z) => z.pk);
          }
          if (x) {
            const tb = x.pt || M.t;
            if (P.lval !== n) {
              col(tb, x.c, n.l);
            }
            return t.k === 'cls'
              ? mk(Qc(tb, x.c), [T.col(tb, x.c, c, a)], { pt: colT(x) })
              : mk({ k: 'g', t: tb, c: x.c, r: b.e, p: a }, colT(x));
          }
          const r = M.rel.get(a);
          if (r && !r.q) {
            if (t.k === 'cls') {
              return mk({ k: 'T', t: scanModel(r.m)?.t || '' }, [T.other('rel', M.t + '.' + a, { c, r, a })]);
            }
            const v = relV(b, t, a, r, n);
            if (v) {
              return v;
            }
          }
          if (t.k === 'inst' && M.kind === 'dj') {
            const g = /^get_(\w+)_display$/.exec(a);
            if (g && M.cols.has(g[1])) {
              return mk({ k: 'g', t: M.t, c: M.cols.get(g[1]).c, r: b.e, p: g[1] }, [T.str]);
            }
          }
        }
      }
      if (t.k === 'tbl') {
        const d = P.tbls?.get(t.t) || [...P.models.values()].find((M) => M.t === t.t);
        if (a === 'c' || a === 'columns') {
          return b;
        }
        const x = d?.cols.get(a) || (d && [...d.cols.values()].find((z) => z.c === a));
        if (x) {
          col(t.t, x.c, n.l);
          return mk(Qc(t.t, x.c), [T.col(t.t, x.c, null, a)]);
        }
      }
      if (t.k === 'mgr' && t.h && a !== 'model') {
        const f = P.findM(t.h, a);
        if (f) {
          return mk({ k: 'lam', id: P.unit(f, t.h).id, cap: [], o: t.h.own, n: a }, [T.fn(f, T.inst(t.h))], {
            self: mk(b.e, [T.inst(t.h), t]),
          });
        }
      }
      if (t.k === 'dj' && a !== 'model') {
        const h = [...P.classes].find((k) => k.dm?.has(t.m) && k.fn.has(a) && isMgr(k));
        if (h) {
          return mk(UNK, [T.fn(h.fn.get(a), T.inst(h))], { self: mk(b.e, [T.inst(h), t]) });
        }
      }
      if (t.k === 'inst' && a === 'model' && isMgr(t.c)) {
        const m = mgrOf(t.c);
        if (m) {
          return mk({ k: 'cls', o: m.own }, [T.cls(m)]);
        }
      }
      if (t.k === 'col' && /^(property|expression|type)$/.test(a)) {
        return b;
      }
      if (t.k === 'dmp') {
        continue;
      }
      if (t.k === 'xi' && /SQLAlchemy$/.test(t.p)) {
        if (a === 'session') {
          return mk({ k: 'ses', n: '', lb: 'DBセッション' }, [T.cur]);
        }
        return mk(UNK, [T.ext('sqlalchemy.' + a)]);
      }
      if ((t.k === 'row' || t.k === 'cur') && a !== 'session') {
        if (t.k === 'row') {
          return mk({ k: 'f', o: '', n: a, r: b.e }, []);
        }
        if (/^(rowcount|lastrowid)$/.test(a)) {
          return mk(
            a === 'lastrowid' ? { k: 'x', o: 'org/jooq/DSLContext', n: 'nextval', r: null, a: [] } : SQ('処理件数'),
            [T.num],
          );
        }
        if (/^(connection|cursor|bind)$/.test(a)) {
          return b;
        }
      }
      if (t.k === 'sa' && a === 'c') {
        return mk(b.e, [T.other('sub', t.id, { s: t })], { q: b.q });
      }
      if (t.k === 'sub') {
        return mk({ k: 'f', o: '', n: a, r: b.e }, [T.cnd]);
      }
      if (t.k === 'rows' && a === 'items') {
        return b;
      }
    }
    return null;
  });
  Object.assign(cx, { isMgr, mgrOf, QS, mstart });
}

/** 属性への代入と、まとめた設定を扱う。 */
export function defineWrites(cx) {
  const { P, mk, cs, push, op, col, scanModel, fkCol } = cx;

  // 属性への代入
  hook(P, 'setCol', (o, t, a, v, n) => {
    if (t.k !== 'inst') {
      return null;
    }
    const M = scanModel(t.c);
    if (!M?.t) {
      return null;
    }
    let x = M.cols.get(a);
    let e = v.e;
    if (!x) {
      const r = M.rel.get(a);
      if (!r) {
        return null;
      }
      if (r.many) {
        for (const x of v.items || []) {
          cx.cascade(o, t.c, r, x, n);
        }
        return true;
      }
      const f = fkCol(M, scanModel(r.m) || {}, r);
      if (!f) {
        return true;
      }
      x = { c: f };
      e =
        v.t.some((z) => z.k === 'inst') && r.m.model?.t
          ? { k: 'g', t: r.m.model.t, c: r.m.model.pk, r: v.e, p: r.m.model.pk }
          : v.e;
    }
    write(o, t, M, x.pt || M.t, x.c, a, e, n.l);
    return true;
  });
  const write = (o, t, M, tb, c, a, e, l, x) => {
    const nw = t.o === 'new';
    push('muts', { r: o.e, k: 'set', t: tb, q: c, p: a, a: [e], l, c: cs() });
    col(tb, c, l, nw ? 'C' : 'U', { ent: 1, nr: nw });
    if (o.fi) {
      push('vals', { t: tb, q: c, op: o.fi, e, l, c: cs(), st: null });
    } else if (!nw) {
      push('vals', { t: tb, q: c, op: 'U', dirty: o.e, e, l, c: cs(), st: null, ...x });
      op(tb, 'U', l, t.o === 'db' ? {} : { guess: 1 });
      if (t.o === 'db') {
        col(tb, c, l, 'U');
      }
    }
  };
  /** 辞書やリクエストの内容を、一度に属性へ設定する。 */
  const writeAll = (o, d, n) => {
    for (const t of o.t) {
      if (t.k === 'inst') {
        const M = scanModel(t.c);
        if (!M?.t) {
          continue;
        }
        const from = d.t
          .flatMap((x) =>
            x.k === 'dmp'
              ? x.fs
                ? [
                    {
                      k: 'inst',
                      c: { own: '', at: new Map(), bases: [], bx: [], fn: new Map(), sub: new Map(), av: new Map() },
                    },
                  ]
                : x.of
              : [x],
          )
          .find((x) => x.k === 'inst');
        let ks = null;
        if (d.kv?.size && !d.kv.sp) {
          ks = [...d.kv].filter(([k]) => typeof k === 'string');
        } else if (from) {
          ks = P.dumpF(d.t, from.c).map((k) => [k, mk({ k: 'f', o: from.c.own, n: k, r: d.e })]);
        }
        if (ks) {
          for (const [k, v] of ks) {
            P.setCol(o, t, k, v, n);
          }
        } else {
          push('muts', { r: o.e, k: 'cp', q: 0, a: [d.e], l: n.l, c: cs() });
          if (t.o !== 'new') {
            op(M.t, 'U', n.l, t.o === 'db' ? {} : { guess: 1 });
            push('vals', { t: M.t, q: '?', op: 'U', dirty: o.e, e: d.e, l: n.l, c: cs(), st: null });
          }
        }
      }
    }
  };
  P.writeAll = writeAll;
  cx.writeAll = writeAll;
}

/** 検索の条件の演算と比較を扱う。 */
export function defineOperators(cx) {
  const { P, T, mk, op, scanModel, saT, runQ } = cx;

  // ---------- 呼び出しの対応付け ----------
  hook(P, 'bin', (o, a, b) => {
    if (a.Q && b.Q) {
      return mk(UNK, [T.other('Q', '', {})], { Q: { k: o === '|' ? 'or' : 'and', a: [a.Q, b.Q] } });
    }
    if ((o === '&' || o === '|') && [...a.t, ...b.t].some((x) => x.k === 'Q')) {
      return mk({ k: o === '|' ? 'or' : 'and', a: [a.e, b.e] }, [T.other('Q', '', {})]);
    }
    if (a.F || b.F || a.Fb || b.Fb) {
      return mk({ k: 'calc', n: o, a: [a.e, b.e] }, [T.num], { Fb: [o, a, b] });
    }
    const c = (v) => v.t.some((x) => x.k === 'cnd' || x.k === 'col');
    if ((o === '&' || o === '|') && (c(a) || c(b))) {
      return mk({ k: o === '&' ? 'and' : 'or', a: [a.e, b.e] }, [T.cnd]);
    }
    if (c(a) || c(b)) {
      return mk({ k: 'calc', n: o, a: [a.e, b.e] }, [T.cnd]);
    }
    return null;
  });
  hook(P, 'unary', (o, v) => {
    if (o !== '~') {
      return null;
    }
    if (v.Q) {
      return mk(UNK, v.t, { Q: { k: 'not', a: [v.Q] } });
    }
    return mk({ k: 'not', a: v.e }, [T.cnd]);
  });
  hook(P, 'compare', (o, a, b) => {
    const q = a.t.find((x) => x.k === 'col' || x.k === 'cnd');
    const r = b.t.find((x) => x.k === 'col' || x.k === 'cnd');
    if (!q && !r) {
      return null;
    }
    const k = { '==': 'eq', '!=': 'ne', '<': 'lt', '>': 'gt', '<=': 'le', '>=': 'ge' }[o];
    if (!k) {
      return null;
    }
    if (!q) {
      return mk(X({ lt: 'gt', gt: 'lt', le: 'ge', ge: 'le' }[k] || k, b.e, [a.e]), [T.cnd]);
    }
    if (b.e.k === 'c' && b.e.v === null) {
      return mk(X(k === 'eq' ? 'isNull' : 'isNotNull', a.e, []), [T.cnd]);
    }
    return mk(X(k, a.e, [b.e]), [T.cnd]);
  });
  const COLM = {
    in_: 'in',
    notin_: 'notIn',
    not_in: 'notIn',
    like: 'like',
    ilike: 'like',
    not_ilike: 'ne',
    notlike: 'ne',
    contains: 'contains',
    icontains: 'contains',
    startswith: 'like',
    endswith: 'like',
    between: 'between',
    is_: 'eq',
    is_not: 'ne',
    isnot: 'ne',
    op: 'eq',
    regexp_match: 'like',
    match: 'like',
    is_distinct_from: 'ne',
    bool_op: 'eq',
  };
  hook(P, 'preCall', (b, name, n) => {
    const t = b.t.find((x) => x.k === 'col' || x.k === 'cnd');
    if (t && !b.t.some((x) => x.k === 'sa')) {
      const A = P.args(n);
      if (/^(is_|is_not|isnot)$/.test(name) && A.a[0]?.e.k === 'c' && A.a[0].e.v === null) {
        return mk(X(name === 'is_' ? 'isNull' : 'isNotNull', b.e, []), [T.cnd]);
      }
      if (COLM[name]) {
        const s = A.a[0] && saT(A.a[0]);
        if (s) {
          runQ(A.a[0], n);
        }
        return mk(
          X(COLM[name], b.e, A.a[0]?.items && /in/i.test(name) ? A.a[0].items.map((x) => x.e) : A.a.map((x) => x.e)),
          [T.cnd],
        );
      }
      if (
        /^(desc|asc|label|nullslast|nullsfirst|nulls_last|nulls_first|cast|collate|astext|as_string|as_integer|over|filter|distinct|self_group|with_variant)$/.test(
          name,
        )
      ) {
        return b;
      }
      if (/^(any|has)$/.test(name)) {
        return mk(A.a[0]?.e, [T.cnd]);
      }
    }
    const r = b.t.find((x) => x.k === 'rel');
    if (r && /^(any|has|contains|is_|of_type|and_)$/.test(name)) {
      const A = P.args(n);
      const R = scanModel(r.r.m);
      if (R?.t) {
        op(R.t, 'R', n.l);
      }
      return mk(A.a[0]?.e || SQ('関連する行の条件'), [T.cnd]);
    }
    return null;
  });
  const TXM =
    /^(commit|rollback|flush|refresh|expunge|expire|close|begin|begin_nested|expire_all|expunge_all|autocommit|savepoint|ping|dispose)$/;
  cx.TXM = TXM;
}
