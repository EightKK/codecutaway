// SQL 文字列と SQLAlchemy の検索の解析。
import { Qc, SQ, TB, UNK, X, el, ix } from './common.js';
import { ONE, SCAL, SQLRE, hook } from './db-common.js';

/** SQL 文字列の実行を扱う。 */
export function defineSql(cx) {
  const { P, T, mk, cs, push } = cx;

  // ---------- SQL 文字列 ----------
  const conv = (s) =>
    s
      .replace(
        /\b(from|join|into|update|table)(\s+)(user|order|group|table|check|column|end|default|desc|limit)\b(?!\s*\.|")/gi,
        '$1$2"$3"',
      )
      .replace(/(^|[\s,(=])(user|order|group)\./gi, '$1"$2".')
      .replace(
        /(=|<>|!=|<|>|\bin\s*\(|\bi?like|\bbetween|\band|\blimit|\boffset|\bthen|\belse|\breturn)(\s*)('?)(%?)\u0002(\d+)\u0003%?\3(?=\s|\)|,|;|$|:)/gi,
        (z, a, b, q, p, i) => (/^and$/i.test(a) && !q ? z : `${a}${b || ' '}:h__${i}`),
      )
      .replace(/\bvalues\s*\(([^()]*)\)/gi, (z) => z.replace(/'?\u0002(\d+)\u0003'?/g, ':h__$1'))
      .replace(/\u0002\d+\u0003/g, '{?}')
      .replace(/%\((\w+)\)s/g, ':$1')
      .replace(/%s|%d/g, '?')
      .replace(/%%/g, '%')
      .replace(/\$(\d+)\b/g, ':p__$1')
      .replace(/\bin\s+(\?|:\w+|\{\?\})/gi, 'in ($1)')
      .replace(/@(\w+)\b(?=\s*[,)=]|\s*$)/g, ':$1');
  P.conv = conv;
  P.isSql = (s) => SQLRE.test(s);
  /** SQL を実行する。texts は SQL の候補、pv は引数。 */
  const runSql = (texts, pv, many, n, x = {}) => {
    const l = P.uniq(texts.map((s) => conv(s)).filter((s) => SQLRE.test(s) || /\{\?\}\s*$/.test(s)));
    let p = pv;
    if (p && many) {
      p = P.el(p);
    }
    const pe = p?.e;
    const items = p?.items;
    for (let i = 0; i < l.length; i++) {
      if (/\bvalues\s*(\?|\{\?\})\s*(on\s+conflict|returning|;|$)/i.test(l[i])) {
        const c = /\(([^()]+)\)\s*values/i.exec(l[i]);
        const k = items?.length || (c ? c[1].split(',').length : 1);
        l[i] = l[i].replace(/\bvalues\s*(\?|\{\?\})/i, `values (${Array(k).fill('?').join(', ')})`);
      }
    }
    const by = (k) => {
      let m = /^h__(\d+)$/.exec(k);
      if (m) {
        return P.holes[+m[1]];
      }
      m = /^p__(\d+)$/.exec(k);
      if (m) {
        return at(+m[1] - 1);
      }
      return p?.kv?.get(k)?.e || (pe ? { k: 'f', o: '', n: k, r: pe } : null);
    };
    const at = (i) =>
      items ? items[i]?.e || (p.dyn && items.length ? items[items.length - 1].e : null) : pe ? ix(i, pe) : null;
    const ar = items && !p.dyn ? items.map((v) => v.e) : pe ? Array.from({ length: 60 }, (_, i) => at(i)) : [];
    if (l.length) {
      push('sqls', { v: { K: new Set(l.map((s) => 'S:' + s)) }, by, ar, l: n.l, c: cs(), n: 'sql', ...x });
    }
    const s0 = l[0] || '';
    let e = null;
    if (P.emit && !P.fr().dry && /^\W*(select|with)\b|\breturning\b/i.test(s0)) {
      const m = /\breturning\b/i.test(s0) && !/^\W*(select|with)/i.test(s0);
      if (!m) {
        try {
          e = P.selRow(s0, (i, nm) => {
            const k = nm?.[i];
            if (k !== undefined) {
              return by(k);
            }
            const pi = nm ? i - nm.slice(0, i + 1).filter((y) => y !== undefined).length : i;
            return ar[pi - 1] || null;
          });
        } catch {
          e = null;
        }
      } else {
        const t = /\b(?:into|update|from)\s+"?([\w.]+)"?/i.exec(s0)?.[1].split('.').pop();
        if (t && P.tableNm(t)) {
          e = X('insertInto', null, [TB(P.tableNm(t))]);
        }
      }
    }
    return mk(e || SQ('SQL の実行結果'), [T.rows([[T.row]], 1, 'sql')], { sqlr: 1 });
  };
  P.runSql = runSql;
  P.tableNm = (t) => P.tables().get(t.toLowerCase()) || null;
  const sqlOf = (v) => {
    if (!v) {
      return null;
    }
    const s = P.strs(v).filter((x) => SQLRE.test(x));
    return s.length ? s : null;
  };
  const isP = (v) => v?.e.k === 'p' && !v.items;
  const setQ = (q) => {
    const u = P.fr().u;
    const k = JSON.stringify(q);
    if (u.q0 !== k) {
      u.q0 = k;
      P.touch();
    }
    u.q = q;
  };
  /** SQL を実行する処理か。引数で受け取った SQL を実行する関数は、呼び出し元で SQL を対応付ける。 */
  const doSql = (v, pv, many, n) => {
    if (isP(v)) {
      if (!P.fr().u.f.mod) {
        setQ({ s: v.e.i, a: pv ? (isP(pv) ? pv.e.i : -2) : -1, many: many ? 1 : 0 });
      }
      if (pv && !isP(pv)) {
        P.fr().u.qa = pv;
      }
      return mk({ k: 'm', id: [], r: null, a: [] }, [T.rows([[T.row]], 1, 'sql')]);
    }
    const s = sqlOf(v);
    return s ? runSql(s, pv, many, n) : null;
  };
  hook(P, 'after', (us, v, a0, n) => {
    const u = us[0];
    if (us.length > 1 || !u.q) {
      return null;
    }
    const s = a0[u.q.s];
    const p = u.q.a >= 0 ? a0[u.q.a] : null;
    if (!s) {
      return null;
    }
    const r = doSql(s, p && !(p.e.k === 'c' && p.e.v === null) ? p : null, u.q.many, n);
    return r ? { ...v, e: r.e, sqlr: 1, t: v.t.length ? v.t : [] } : null;
  });
  hook(P, 'textFile', (p) => {
    const q = p
      .replace(/\u0002\d+\u0003|\{\?\}/g, '')
      .replace(/^[./]+/, '')
      .replace(/\/+/g, '/');
    if (!/\.sql$/.test(q)) {
      return null;
    }
    const f =
      P.others.find((x) => x.path.endsWith('/' + q) || x.path === q) ||
      P.others.find((x) => x.path.endsWith('/' + q.split('/').pop()));
    return f?.text || null;
  });
  Object.assign(cx, { runSql, sqlOf, isP, doSql });
}

/** SQLAlchemy の検索の式を扱う。 */
export function defineSqlAlchemy(cx) {
  const { P, T, mk, model, scanModel, eq, colT, fkCol } = cx;

  // ---------- SQLAlchemy ----------
  /** 検索の対象から、検索の式を作る。 */
  const entOf = (v) => {
    const c = v.t.find((x) => x.k === 'cls' && scanModel(x.c)?.t);
    if (c) {
      return { t: [T.inst(c.c, 'db')], e: TB(model(c.c).t), tb: model(c.c).t, m: c.c };
    }
    const q = v.t.find((x) => x.k === 'col');
    if (q) {
      return { t: v.pt || (q.m && colT(model(q.m).cols.get(q.p) || {})) || [], e: v.e, tb: q.t };
    }
    const b = v.t.find((x) => x.k === 'tbl');
    if (b) {
      return { t: [T.row], e: TB(b.t), tb: b.t, tbl: 1 };
    }
    return { t: v.t.filter((x) => !/^(cnd|xi|ext)$/.test(x.k)), e: v.e, tb: null };
  };
  const Qstart = (vs, x) => {
    const en = vs.filter((v) => !v.star).map(entOf);
    const ts = P.uniq(en.map((z) => z.tb).filter(Boolean));
    let e =
      en.length === 1 && (en[0].m || en[0].tbl)
        ? X('selectFrom', null, [en[0].e])
        : X(
            'select',
            null,
            en.map((z) => z.e),
          );
    if (!(en.length === 1 && (en[0].m || en[0].tbl))) {
      ts.forEach((t, i) => {
        e = X(i ? 'crossJoin' : 'from', e, [TB(t)]);
      });
    }
    return mk(e, [T.sa({ op: 'R', ts, l: en.map((z) => z.t), x, en: en.map((z) => (z.m ? 1 : 0)) })], {
      q: { ent: ts.filter((t) => en.some((z) => z.tb === t && (z.m || z.tbl))) },
    });
  };
  cx.Qstart = Qstart;
  const saT = (v) => v?.t.find((x) => x.k === 'sa');
  const main = (t) => t.ts[0];
  const mdl = (t) =>
    t
      ? P.classes.find((c) => c.model && c.model.t === t && !c.model.abs) || P.pseudos.find((c) => c.model.t === t)
      : null;
  const with_ = (b, t, e, o, q) =>
    mk(e, [o ? T.sa({ ...t, ...o, k: undefined, id: undefined }) : t], {
      q: { ...(b.q || { ent: t.en?.some(Boolean) ? t.ts.slice(0, 1) : [] }), ...q },
    });
  const joinT = (b, t, A, ty) => {
    const a = A.a[0];
    if (!a) {
      return b;
    }
    const r = a.t.find((x) => x.k === 'rel');
    let tb;
    let on = A.a[1] ? [A.a[1].e] : [];
    if (r) {
      const M = model(r.c);
      const R = scanModel(r.r.m);
      tb = R?.t;
      const f = fkCol(M, R, r.r);
      const bf = fkCol(R, M, { m: r.c });
      on = f ? [eq(Qc(M.t, f), Qc(R.t, R.pk))] : bf ? [eq(Qc(R.t, bf), Qc(M.t, M.pk))] : [];
    } else {
      const z = entOf(a);
      tb = z.tb;
      if (tb && !on.length) {
        const M = mdl(main(t))?.model;
        const R = mdl(tb)?.model;
        if (M && R) {
          const f = fkCol(M, R, { m: mdl(tb) });
          const bf = fkCol(R, M, { m: mdl(main(t)) });
          on = f ? [eq(Qc(M.t, f), Qc(R.t, R.pk))] : bf ? [eq(Qc(R.t, bf), Qc(M.t, M.pk))] : [];
        }
      }
      const s = saT(a);
      if (s) {
        return with_(b, t, b.e, { ts: P.uniq([...t.ts, ...s.ts]) });
      }
    }
    if (!tb) {
      return b;
    }
    let e = X(ty, b.e, [TB(tb)]);
    if (on.length) {
      e = X('on', e, on);
    }
    return with_(b, t, e, { ts: P.uniq([...t.ts, tb]) });
  };
  Object.assign(cx, { entOf, saT, main, mdl, with_, joinT });
}

/** 検索・更新の実行と、設定する値を扱う。 */
export function defineQueryRun(cx) {
  const { P, T, mk, cs, push, op, col, eq, entOf, saT, main, mdl } = cx;

  /** 実行した検索・更新を記録し、結果を返す。 */
  const runQ = (v, n, pv) => {
    const t = saT(v);
    const l = n.l;
    const E = new Set(v.q?.ent || (t.en?.some(Boolean) ? [t.ts[0]] : []));
    if (t.op === 'R') {
      for (const x of t.ts) {
        op(x, 'R', l, E.has(x) ? { ra: 1 } : {});
      }
      push('qr', { l, r: v.e, a: [], n: 'fetch', c: cs() });
      return mk(v.e, [T.rows(t.l, t.x !== 'q' ? 1 : t.l.length > 1 || !t.en?.[0] ? 1 : 0, t.x)], { cnt: v.cnt });
    }
    const tb = main(t);
    op(tb, t.op, l);
    for (const x of t.ts.slice(1)) {
      op(x, 'R', l);
    }
    const w = v.q?.w || [];
    if (t.op === 'D' || t.op === 'U') {
      push('qr', { l, r: v.e, a: [], n: 'fetch', c: cs() });
    }
    if (t.op !== 'D') {
      let vs = v.q?.vals;
      if (pv && !vs?.length) {
        vs = valsOf(pv.items && !pv.kv ? P.el(pv) : pv, tb);
      }
      setV(tb, t.op, vs, w, l);
      if (v.q?.up) {
        setV(tb, 'U', v.q.up, [], l, 1);
      }
    }
    const rt = v.q?.ret;
    return mk(
      rt
        ? X(
            'returning',
            X(t.op === 'C' ? 'insertInto' : 'selectFrom', null, [TB(tb)]),
            rt.map((z) => z.e).filter((z) => z.k === 'q'),
          )
        : SQ('処理件数'),
      [
        rt
          ? T.rows(
              rt.map((z) => entOf(z).t),
              1,
              's',
            )
          : T.other('res', 'x', {}),
      ],
      { ins: t.op === 'C' ? tb : null },
    );
  };
  const setV = (tb, o, vs, w, l, soft) => {
    if (o === 'U' && soft) {
      op(tb, 'U', l);
    }
    if (!vs?.length) {
      if (vs) {
        return;
      }
      push('vals', { t: tb, q: '?', op: o, e: UNK, l, c: cs(), st: { w } });
      return;
    }
    for (const [c, v] of vs) {
      if (c !== '?') {
        col(tb, c, l, o);
      }
      push('vals', { t: tb, q: c, op: o, e: v.e, l, c: cs(), st: { w } });
    }
  };
  P.setV = setV;
  const cname = (tb, k) => {
    const M = mdl(tb)?.model;
    return M?.cols.get(k)?.c || M?.rel.get(k)?.fk || k;
  };
  /** 辞書・モデルの内容を、[カラム, 値] の一覧にする。 */
  const valsOf = (v, tb) => {
    if (v.items && !v.kv) {
      return v.items.flatMap((x) => valsOf(x, tb));
    }
    const o = [];
    for (const [k, x] of v.kv || []) {
      if (typeof k === 'string') {
        o.push([cname(tb, k), x]);
      } else {
        const c = k.t.find((z) => z.k === 'col');
        if (c) {
          o.push([c.c, x]);
        }
      }
    }
    if (o.length && !v.kv.sp) {
      return o;
    }
    const f = [v, ...(v.kv?.sp || [])]
      .flatMap((x) => x.t)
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
    const cols = mdl(tb)?.model?.cols;
    const src = v.kv?.sp?.[0] || v;
    if (f && cols) {
      for (const k of P.fieldsOf(f.c)) {
        if (cols.has(k) && !o.some((z) => z[0] === cols.get(k).c)) {
          o.push([cols.get(k).c, mk({ k: 'f', o: f.c.own, n: k, r: src.e })]);
        }
      }
    }
    return o.length ? o : [['?', v]];
  };
  const kwVals = (A, tb) => [
    ...[...A.kw].map(([k, v]) => [cname(tb, k), v]),
    ...A.a.flatMap((x) => valsOf(x, tb)),
    ...A.ks.filter((x) => !x.kv?.size || x.kv.sp).flatMap((x) => valsOf(x, tb)),
  ];
  const byKw = (A, tb) =>
    [...A.kw].map(([k, v]) => {
      const c = cname(tb, k);
      col(tb, c, P.fr().line || 1);
      return eq(Qc(tb, c), v.e);
    });
  const CH = { where: 1, filter: 1, having: 1 };
  Object.assign(cx, { runQ, valsOf, setV, cname, kwVals, byKw, CH });
}

/** SQLAlchemy のメソッドの連なりを扱う。 */
export function defineSqlAlchemyChain(cx) {
  const {
    P,
    T,
    mk,
    S1,
    cs,
    push,
    op,
    scanModel,
    eq,
    Qstart,
    entOf,
    saT,
    main,
    mdl,
    with_,
    joinT,
    runQ,
    valsOf,
    setV,
    cname,
    kwVals,
    byKw,
    CH,
  } = cx;

  const saChain = (b, t, name, A, n) => {
    const tb = main(t);
    const l = n.l;
    P.fr().line = l;
    if (CH[name]) {
      const w = A.a.map((x) => x.e);
      if (!w.length) {
        return b;
      }
      return with_(b, t, X(name === 'having' ? 'having' : 'where', b.e, w), null, { w: [...(b.q?.w || []), ...w] });
    }
    if (name === 'filter_by') {
      const w = byKw(A, t.jm || tb);
      return with_(b, t, X('where', b.e, w), null, { w: [...(b.q?.w || []), ...w] });
    }
    if (/^(join|outerjoin|join_from|leftjoin|innerjoin)$/.test(name)) {
      return joinT(
        b,
        t,
        name === 'join_from' ? { ...A, a: A.a.slice(1) } : A,
        name === 'outerjoin' ? 'leftJoin' : 'join',
      );
    }
    if (name === 'with_for_update') {
      let e = X('forUpdate', b.e, []);
      if (A.kw.has('skip_locked')) {
        e = X('skipLocked', e, []);
      } else if (A.kw.has('nowait')) {
        e = X('noWait', e, []);
      }
      return with_(b, t, e);
    }
    if (name === 'select_from') {
      const z = A.a[0] && entOf(A.a[0]);
      if (z?.tb && !t.ts.includes(z.tb)) {
        return with_(b, t, X('from', b.e, [TB(z.tb)]), { ts: P.uniq([z.tb, ...t.ts]) });
      }
      const s = A.a[0] && (saT(A.a[0]) || A.a[0].t.find((x) => x.k === 'sub')?.s);
      return s ? with_(b, t, b.e, { ts: P.uniq([...s.ts, ...t.ts]) }) : b;
    }
    if (/^(with_entities|with_only_columns|add_columns|add_entity)$/.test(name)) {
      const q = Qstart(A.a, t.x);
      const u = saT(q);
      return mk(
        b.q?.w?.length ? X('where', q.e, b.q.w) : q.e,
        [
          T.sa({
            op: 'R',
            ts: P.uniq([...t.ts, ...u.ts]),
            l: /^add/.test(name) ? [...t.l, ...u.l] : u.l,
            x: t.x,
            en: u.en,
          }),
        ],
        { q: { ...b.q, ent: q.q.ent } },
      );
    }
    if (
      /^(order_by|group_by|limit|offset|distinct|options|execution_options|slice|correlate|prefix_with|populate_existing|enable_eagerloads|yield_per|params|autoflush|enable_assertions|reset_joinpoint|suffix_with|fetch|unique|enable_baked_queries|cte|subquery|alias|as_scalar|scalar_subquery|label|exists|union|union_all|intersect|except_|lateral|correlate_except|with_hint|compile)$/.test(
        name,
      )
    ) {
      if (/^(options)$/.test(name)) {
        for (const a of A.a) {
          for (const r of a.rel || []) {
            const R = scanModel(r.r.m);
            if (R?.t) {
              return with_(b, t, b.e, { ts: P.uniq([...t.ts, R.t]) });
            }
          }
        }
      }
      if (/^(union|union_all|intersect|except_)$/.test(name)) {
        return with_(b, t, b.e, { ts: P.uniq([...t.ts, ...A.a.flatMap((x) => saT(x)?.ts || [])]) });
      }
      if (name === 'exists') {
        return {
          ...with_(b, t, { k: 'x', o: 'org/jooq/DSLContext', n: 'fetchExists', r: null, a: [b.e] }),
          t: [t, T.bool],
        };
      }
      const J = { order_by: 'orderBy', group_by: 'groupBy', limit: 'limit', offset: 'offset' }[name];
      return J
        ? with_(
            b,
            t,
            X(
              J,
              b.e,
              A.a.map((x) => x.e),
            ),
          )
        : b;
    }
    if (name === 'values') {
      return with_(b, t, b.e, null, { vals: [...(b.q?.vals || []), ...kwVals(A, tb)] });
    }
    if (name === 'returning') {
      return with_(b, t, b.e, null, { ret: A.a });
    }
    if (name === 'on_conflict_do_update' || name === 'on_duplicate_key_update') {
      const s = A.kw.get('set_');
      return with_(b, t, b.e, null, { up: s ? valsOf(s, tb) : [...A.kw].map(([k, v]) => [cname(tb, k), v]) });
    }
    if (name === 'on_conflict_do_nothing') {
      return b;
    }
    if (name === 'from_select') {
      const s = A.a[1] && saT(A.a[1]);
      return with_(
        b,
        t,
        b.e,
        { ts: P.uniq([...t.ts, ...(s?.ts || [])]) },
        {
          vals: (A.a[0]?.items || []).map((x) => [
            x.t.find((z) => z.k === 'col')?.c || cname(tb, S1(x) || '?'),
            mk(UNK),
          ]),
        },
      );
    }
    // Query を直接実行するメソッド
    if (t.x === 'q' || t.x === 's') {
      if (name === 'count') {
        runQ(b, n);
        return mk({ k: 'x', o: 'org/jooq/DSLContext', n: 'fetchCount', r: null, a: [b.e] }, [T.num]);
      }
      if (name === 'update' && t.op === 'R') {
        const vs = A.a[0] ? valsOf(A.a[0], tb) : kwVals(A, tb);
        const w = b.q?.w || [];
        op(tb, 'U', l);
        setV(tb, 'U', vs, w, l);
        push('qr', {
          l,
          r: w.length ? X('where', X('update', null, [TB(tb)]), w) : X('update', null, [TB(tb)]),
          a: [],
          n: 'fetch',
          c: cs(),
        });
        return mk(SQ('処理件数'), [T.num]);
      }
      if (name === 'delete' && t.op === 'R') {
        const w = b.q?.w || [];
        op(tb, 'D', l);
        push('qr', {
          l,
          r: w.length ? X('where', X('deleteFrom', null, [TB(tb)]), w) : X('deleteFrom', null, [TB(tb)]),
          a: [],
          n: 'fetch',
          c: cs(),
        });
        return mk(SQ('処理件数'), [T.num]);
      }
      if (/^(get|get_or_404)$/.test(name) && A.a[0]) {
        const M = mdl(tb)?.model;
        const e = X('where', b.e, [eq(Qc(tb, M?.pk || 'id'), A.a[0].e)]);
        return P.rowsM(runQ(with_(b, t, e), n), 'first', A, n);
      }
      if (
        /^(paginate|all|first|one|one_or_none|scalar|first_or_404|one_or_404|scalars|yield_per|iterate)$/.test(name) ||
        ONE.test(name)
      ) {
        const r = runQ(b, n);
        return name === 'paginate' ? mk(r.e, [T.lst(r.t[0].l[0])], {}) : P.rowsM(r, name.replace(/_or_404$/, ''), A, n);
      }
    }
    return null;
  };
  cx.saChain = saChain;
}

/** 検索結果のメソッドを扱う。 */
export function defineResults(cx) {
  const { P, T, mk } = cx;

  /** 検索結果のメソッド。 */
  P.rowsM = (b, name, A, n) => {
    const t = b.t.find((x) => x.k === 'rows');
    if (!t) {
      return null;
    }
    const E = () => (t.tp ? [T.tup(t.l)] : t.l[0] || []);
    const e1 = el(b.e);
    void n;
    if (t.x === 'sql') {
      if (SCAL.test(name)) {
        return mk(ix(0, b.e), []);
      }
      if (name === 'scalars') {
        return mk(ix(0, b.e), [T.lst([])]);
      }
      if (ONE.test(name)) {
        return mk(e1, [T.row]);
      }
      if (
        /^(fetchall|all|fetchmany|mappings|dictfetchall|unique|partitions|tuples|iter_rows|fetch_all|fetch)$/.test(name)
      ) {
        return name === 'mappings' || name === 'unique' ? b : mk(b.e, [T.lst([T.row])]);
      }
      if (name === 'keys') {
        return mk(SQ('列名'), [T.lst([T.str])]);
      }
      return null;
    }
    if (name === 'scalars') {
      return mk(
        t.l.length > 1 || (t.tp && t.x !== 'q') ? (t.l[0]?.some((z) => z.k === 'inst') ? b.e : ix(0, b.e)) : b.e,
        [T.rows([t.l[0] || []], 0, 'o')],
      );
    }
    if (SCAL.test(name)) {
      return mk(t.l[0]?.some((z) => z.k === 'inst') ? e1 : ix(0, b.e), t.l[0] || []);
    }
    if (ONE.test(name)) {
      return mk(e1, E());
    }
    if (/^(all|fetchall|fetchmany|partitions|tuples|columns|to_list)$/.test(name)) {
      return mk(b.e, [T.lst(E())]);
    }
    if (/^(unique|mappings|yield_per|freeze)$/.test(name)) {
      return b;
    }
    return null;
  };
  hook(P, 'elOf', (v) => {
    if (v.last) {
      return P.elOf(v.last);
    }
    const t = v.t.find((x) => /^(rows|dj|sa)$/.test(x.k));
    if (!t) {
      return null;
    }
    if (t.k === 'rows') {
      return mk(el(v.e), t.x === 'sql' ? [T.row] : t.tp ? [T.tup(t.l)] : t.l[0] || []);
    }
    if (t.k === 'sa') {
      return mk(el(v.e), t.l.length === 1 ? t.l[0] : [T.tup(t.l)]);
    }
    return cx.djEl(v, t);
  });
}
