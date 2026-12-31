// Django のモデル・フォームの操作の解析。
import { NEXT } from '../common/next.js';
import { Cn, Qc, SQ, TB, UNK, X, el, ix, req } from './common.js';
import { LK, hook } from './db-common.js';

/** Django・Tortoise の条件の書き方を扱う。 */
export function defineDjango(cx) {
  const { P, T, mk, cs, push, op, col, model, PT, scanModel, eq } = cx;

  const djEl = (v, t) =>
    mk(
      el(v.e),
      t.md === 'inst'
        ? [T.inst(t.m, 'db')]
        : t.md === 'dict'
          ? [T.row]
          : t.md === 'tup'
            ? [T.tup(t.f.map((c) => PT(c)))]
            : [],
      t.md === 'flat' ? { e: ix(0, v.e) } : {},
    );
  cx.djEl = djEl;

  // ---------- Django・Tortoise ----------
  /** 「関連__カラム__条件」の形の指定を、テーブルのカラムに対応付ける。 */
  const path = (m, p) => {
    let c = m;
    let M = model(m);
    const js = [];
    const ps = p.split('__');
    let x = null;
    let i = 0;
    for (; i < ps.length; i++) {
      const k = ps[i];
      const cx = M.cols.get(k) || (k === 'pk' ? [...M.cols.values()].find((z) => z.pk) : null);
      if (cx) {
        x = { t: cx.pt || M.t, c: cx.c, x: cx };
        i++;
        break;
      }
      const r = M.rel.get(k);
      if (!r) {
        break;
      }
      const R = scanModel(r.m);
      if (!R?.t) {
        break;
      }
      const nx = ps[i + 1];
      const f = r.fk;
      if (f && (nx === undefined || LK[nx] || nx === 'isnull' || nx === 'id' || nx === 'pk')) {
        x = { t: M.t, c: f, x: {} };
        i += nx === 'id' || nx === 'pk' ? 2 : 1;
        break;
      }
      if (r.m2m && r.jt) {
        js.push({ t: r.jt });
      }
      js.push({ t: R.t, on: f ? [eq(Qc(M.t, f), Qc(R.t, R.pk))] : r.rv ? [eq(Qc(R.t, r.rv), Qc(M.t, M.pk))] : [] });
      c = r.m;
      M = R;
      if (nx === undefined || LK[nx] || nx === 'isnull') {
        x = { t: R.t, c: R.pk, x: {} };
        i++;
        break;
      }
    }
    void c;
    return x
      ? {
          ...x,
          js,
          lk: ps.slice(i).filter((z) => LK[z] || z === 'isnull')[0] || 'exact',
          tr: ps.slice(i).filter((z) => !LK[z] && z !== 'isnull'),
        }
      : null;
  };
  const condK = (m, k, v, js) => {
    const x = path(m, k);
    if (!x) {
      return SQ(`${k} の条件`, [v.e]);
    }
    js.push(...x.js);
    col(x.t, x.c, P.fr().line || 1);
    const q = Qc(x.t, x.c);
    if (x.lk === 'isnull') {
      return X(v.e.k === 'c' && v.e.v === false ? 'isNotNull' : 'isNull', q, []);
    }
    const e = Fe(m, v, js);
    return X(
      LK[x.lk] || 'eq',
      q,
      x.lk === 'range' && v.items ? v.items.map((z) => z.e) : [v.e.k === 'c' && v.e.v === null ? v.e : e],
    );
  };
  /** F() で参照するカラム。 */
  const Fe = (m, v, js) => {
    if (v.F) {
      const x = path(m, v.F);
      if (x) {
        js?.push(...x.js);
        return Qc(x.t, x.c);
      }
    }
    if (v.Fb) {
      return { k: 'calc', n: v.Fb[0], a: [Fe(m, v.Fb[1], js), Fe(m, v.Fb[2], js)] };
    }
    return v.t.some((z) => z.k === 'inst' && model(z.c)?.t)
      ? {
          k: 'g',
          t: model(v.t.find((z) => z.k === 'inst' && model(z.c)?.t).c).t,
          c: model(v.t.find((z) => z.k === 'inst' && model(z.c)?.t).c).pk,
          r: v.e,
          p: 'id',
        }
      : v.e;
  };
  const Qe = (m, q, js) =>
    q.k === 'kw'
      ? (() => {
          const l = q.l.map(([k, v]) => condK(m, k, v, js));
          return l.length === 1 ? l[0] : { k: 'and', a: l };
        })()
      : q.k === 'not'
        ? { k: 'not', a: Qe(m, q.a[0], js) }
        : { k: q.k, a: q.a.filter((z) => !(z.k === 'kw' && !z.l.length)).map((z) => Qe(m, z, js)) };
  const conds = (m, A) => {
    const js = [];
    const w = [];
    for (const v of A.a) {
      if (v.Q) {
        if (!(v.Q.k === 'kw' && !v.Q.l.length)) {
          w.push(Qe(m, v.Q, js));
        }
      } else if (!v.t.some((x) => x.k === 'str')) {
        w.push(v.t.some((x) => x.k === 'Q') ? SQ('検索条件', [v.e]) : v.e);
      }
    }
    for (const [k, v] of A.kw) {
      w.push(condK(m, k, v, js));
    }
    for (const v of A.ks) {
      if (!v.kv?.size) {
        w.push(SQ('検索条件', [v.e]));
      }
    }
    return { w, js };
  };
  const addJ = (e, js, ts) => {
    for (const j of js) {
      if (j.t && !ts.includes(j.t)) {
        ts.push(j.t);
        e = X('join', e, [TB(j.t)]);
        if (j.on?.length) {
          e = X('on', e, j.on);
        }
      }
    }
    return e;
  };
  const djT = (v) => v?.t.find((x) => x.k === 'dj');
  const dj = (b, m, e, o = {}, ts) => mk(e, [T.dj({ m, md: 'inst', f: [], ...o })], { ts: ts || b.ts || [model(m).t] });
  /** 検索を実行したものとして記録する。 */
  const ranQ = (v, n) => {
    const t = djT(v);
    if (!t || v.ran) {
      return v;
    }
    v.ran = 1;
    const M = model(t.m);
    if (t.m.pseudo) {
      t.m.used = 1;
    }
    const l = n?.l || P.curL || 1;
    for (const x of v.ts || [M.t]) {
      op(x, 'R', l, x === M.t && t.md === 'inst' ? { ra: 1 } : {});
    }
    push('qr', { l, r: v.e, a: [], n: 'fetch', c: cs() });
    return v;
  };
  hook(P, 'used', (v) => {
    if (djT(v)) {
      ranQ(v, { l: v.ql });
    }
    return undefined;
  });
  Object.assign(cx, { path, Fe, conds, addJ, djT, dj, ranQ });
}

/** Django・Tortoise の検索のメソッドを扱う。 */
export function defineDjangoMethods(cx) {
  const djM = (b, m, name, A, n) => {
    const dq = Object.create(cx);
    dq.cx = cx;
    Object.assign(dq, { b, m, name, A, n });
    let handled = startDjango(dq);
    if (handled !== NEXT) {
      return handled;
    }
    handled = djangoQuery(dq);
    if (handled !== NEXT) {
      return handled;
    }
    handled = djangoResult(dq);
    if (handled !== NEXT) {
      return handled;
    }
    handled = djangoWrite(dq);
    if (handled !== NEXT) {
      return handled;
    }
    return djangoRaw(dq);
  };
  cx.djM = djM;
  cx.djM = djM;
}

/** Django のマネージャーの呼び出しを準備する。 */
function startDjango(dq) {
  const { b, m, name, A, n, djT, model, P, dj, conds, addJ } = dq;

  if (name === 'normalize_email' && A.a[0]) {
    return A.a[0];
  }
  const t = djT(b);
  const M = model(m);
  const l = n.l;
  if (!M?.t) {
    return null;
  }
  if (m.pseudo) {
    m.used = 1;
  }
  P.fr().line = l;
  const ts = (b.ts || [M.t]).slice();
  const nm = name.replace(/^a(?=(get|create|first|last|count|exists|update|delete|bulk|aggregate))/, '');
  const o0 = t ? { md: t.md, f: t.f } : {};
  const st = (e, o = {}, z = ts) => ({ ...dj(b, m, e, { ...o0, ...o }, z), ql: l });
  if (
    /^(all|get_queryset|using|using_db|only|defer|distinct|reverse|none|iterator|prefetch|as_manager|limit|offset)$/.test(
      nm,
    )
  ) {
    return st(b.e);
  }
  if (nm === 'order_by') {
    return st(X('orderBy', b.e, []));
  }
  if (nm === 'union') {
    return st(b.e);
  }
  if (nm === 'filter' || nm === 'exclude') {
    const { w, js } = conds(m, A);
    const e = addJ(b.e, js, ts);
    return st(
      w.length
        ? X('where', e, nm === 'exclude' ? [{ k: 'not', a: w.length === 1 ? w[0] : { k: 'and', a: w } }] : w)
        : e,
    );
  }
  Object.assign(dq, { M, l, ts, nm, st });
  return NEXT;
}

/** 検索の式の組み立てを扱う。 */
function djangoQuery(dq) {
  const { b, m, A, M, model, l, ts, nm, st, S1, scanModel, path, col, cx } = dq;

  if (nm === 'select_related' || nm === 'prefetch_related') {
    for (const v of A.a) {
      const s = S1(v);
      if (!s) {
        continue;
      }
      let c = m;
      for (const p of s.split('__')) {
        const r = model(c)?.rel.get(p);
        if (!r) {
          break;
        }
        const R = scanModel(r.m);
        if (!R) {
          break;
        }
        if (r.jt && !ts.includes(r.jt)) {
          ts.push(r.jt);
        }
        if (R.t && !ts.includes(R.t)) {
          ts.push(R.t);
        }
        c = r.m;
      }
    }
    return st(b.e);
  }
  if (nm === 'select_for_update') {
    let e = X('forUpdate', b.e, []);
    if (A.kw.has('skip_locked')) {
      e = X('skipLocked', e, []);
    }
    return st(e);
  }
  const colsA = (l0) =>
    l0.flatMap((v) => {
      const s = v.F || S1(v);
      const x = s && path(m, s.replace(/^-/, ''));
      if (x) {
        col(x.t, x.c, l);
        for (const j of x.js) {
          if (!ts.includes(j.t)) {
            ts.push(j.t);
          }
        }
        return [[s, Qc(x.t, x.c)]];
      }
      return s ? [[s, SQ(s)]] : [];
    });
  if (nm === 'values' || nm === 'values_list') {
    const c = colsA(A.a);
    if (!c.length) {
      return st(b.e, { md: nm === 'values' ? 'dict' : 'tup', f: [] });
    }
    const w = cx.unw(b.e);
    let e = X(
      'from',
      X(
        'select',
        null,
        c.map((x) => x[1]),
      ),
      [TB(M.t)],
    );
    if (w.length) {
      e = X('where', e, w);
    }
    e = { k: 'nm', r: e, names: c.map((x) => x[0]), jd: 1 };
    return st(e, { md: nm === 'values' ? 'dict' : A.kw.has('flat') ? 'flat' : 'tup', f: c.map((x) => x[0]) });
  }

  return NEXT;
}

/** 集計と、検索の実行を扱う。 */
function djangoResult(dq) {
  const { b, m, A, n, djT, M, l, P, ts, nm, st, cx, ranQ, mk, T, djM, djEl } = dq;

  if (nm === 'annotate' || nm === 'alias' || nm === 'extra' || nm === 'group_by') {
    for (const v of [...A.kw.values(), ...A.a]) {
      cx.agg(v, m, ts, l);
    }
    return st(b.e);
  }
  if (nm === 'aggregate') {
    const v0 = st(b.e);
    for (const v of [...A.kw.values(), ...A.a]) {
      cx.agg(v, m, v0.ts, l);
    }
    ranQ(v0, n);
    return mk(UNK, [T.dct([T.num])], { kv: new Map([...A.kw].map(([k, v]) => [k, mk(cx.aggE(v, m), [T.num])])) });
  }
  if (nm === 'count') {
    ranQ(st(b.e), n);
    return mk({ k: 'x', o: 'org/jooq/DSLContext', n: 'fetchCount', r: null, a: [b.e] }, [T.num]);
  }
  if (nm === 'exists') {
    let e = b.e;
    if (A.kw.size || A.a.length) {
      e = djM(b, m, 'filter', A, n).e;
    }
    ranQ(st(e), n);
    return mk({ k: 'x', o: 'org/jooq/DSLContext', n: 'fetchExists', r: null, a: [e] }, [T.bool]);
  }
  if (/^(get|first|last|latest|earliest|get_or_none)$/.test(nm)) {
    const v =
      (nm === 'get' || nm === 'get_or_none') && (A.a.length || A.kw.size || A.ks.length)
        ? djM(b, m, 'filter', A, n)
        : st(b.e);
    v.ran = 0;
    ranQ(v, n);
    return { ...djEl(v, djT(v)), t: djEl(v, djT(v)).t };
  }
  if (nm === 'in_bulk') {
    ranQ(st(b.e), n);
    return mk(b.e, [T.dct([T.inst(m, 'db')])]);
  }
  if (nm === 'create' || nm === 'create_user' || nm === 'create_superuser') {
    const A1 =
      b.bf && !A.kw.has(b.bf.c)
        ? { ...A, kw: new Map([...A.kw, [[...M.cols].find(([, x]) => x.c === b.bf.c)?.[0] || b.bf.c, mk(b.bf.e)]]) }
        : A;
    const v = P.construct0(m, A1, n);
    return cx.save(v, m, n, 'new');
  }

  return NEXT;
}

/** 登録・更新・削除を扱う。 */
function djangoWrite(dq) {
  const { b, m, A, n, M, l, P, ts, nm, S1, path, col, cx, ranQ, mk, T, djM, op, setV, valsOf, push, cs, Fe } = dq;

  if (nm === 'get_or_create' || nm === 'update_or_create') {
    const d = A.kw.get('defaults');
    const kw = new Map([...A.kw].filter(([k]) => k !== 'defaults' && k !== 'create_defaults'));
    const q = djM(b, m, 'filter', { a: [], kw, ks: A.ks }, n);
    ranQ(q, n);
    const all = new Map([
      ...[...kw].filter(([k]) => !k.includes('__')),
      ...(d?.kv ? [...d.kv].filter(([k]) => typeof k === 'string') : []),
    ]);
    const v = P.construct0(m, { a: [], kw: all, ks: d && !d.kv ? [d] : [] }, n);
    cx.save(v, m, n, 'new');
    if (nm === 'update_or_create') {
      op(M.t, 'U', l);
      setV(M.t, 'U', d ? valsOf(d, M.t) : [['?', mk(UNK)]], cx.unw(q.e), l);
    }
    const y = mk({ k: 'alt', c: null, a: [el(q.e), v.e] }, [T.inst(m, 'db')]);
    return P.tup([y, mk(SQ('新規に登録したか'), [T.bool])]);
  }
  if (nm === 'bulk_create') {
    const v = A.a[0] ? P.el(A.a[0]) : mk(UNK);
    cx.save({ ...v, t: [T.inst(m, 'new')] }, m, n, 'new');
    if (A.kw.has('update_conflicts') || A.kw.has('update_fields')) {
      op(M.t, 'U', l);
      for (const f of A.kw.get('update_fields')?.items || []) {
        const s = S1(f);
        if (s && M.cols.has(s)) {
          col(M.t, M.cols.get(s).c, l, 'U');
        }
      }
    }
    return A.a[0] || v;
  }
  if (nm === 'bulk_update') {
    const v = A.a[0] ? P.el(A.a[0]) : mk(UNK);
    op(M.t, 'U', l);
    for (const f of (A.a[1] || A.kw.get('fields'))?.items || []) {
      const s = S1(f);
      const x = s && path(m, s);
      if (x) {
        col(M.t, x.c, l, 'U');
        push('vals', {
          t: M.t,
          q: x.c,
          op: 'U',
          e: { k: 'g', t: M.t, c: x.c, r: v.e, p: s },
          l,
          c: cs(),
          st: { w: [] },
        });
      }
    }
    return mk(SQ('処理件数'), [T.num]);
  }
  if (nm === 'update') {
    const w = cx.unw(b.e);
    const js = [];
    op(M.t, 'U', l);
    for (const x of ts) {
      if (x !== M.t) {
        op(x, 'R', l);
      }
    }
    const vs = [...A.kw].map(([k, v]) => [path(m, k)?.c || k, { ...v, e: Fe(m, v, js) }]);
    for (const d of A.ks) {
      if (!d.kv?.size) {
        vs.push(['?', d]);
      }
    }
    setV(M.t, 'U', vs, w, l);
    push('qr', {
      l,
      r: w.length ? X('where', X('update', null, [TB(M.t)]), w) : X('update', null, [TB(M.t)]),
      a: [],
      n: 'fetch',
      c: cs(),
    });
    return mk(SQ('処理件数'), [T.num]);
  }
  if (nm === 'delete') {
    const w = cx.unw(b.e);
    op(M.t, 'D', l);
    for (const x of ts) {
      if (x !== M.t) {
        op(x, 'R', l);
      }
    }
    push('qr', {
      l,
      r: w.length ? X('where', X('deleteFrom', null, [TB(M.t)]), w) : X('deleteFrom', null, [TB(M.t)]),
      a: [],
      n: 'fetch',
      c: cs(),
    });
    return mk(SQ('処理件数'), [T.num]);
  }

  return NEXT;
}

/** SQL の直接実行と、多対多の関連の変更を扱う。 */
function djangoRaw(dq) {
  const { b, m, A, n, M, l, nm, col, mk, T, op, push, cs, sqlOf, runSql } = dq;

  if (nm === 'raw') {
    const s = sqlOf(A.a[0]);
    if (s) {
      const v = runSql(s, A.a[1], 0, n);
      return mk(v.e, [T.lst([T.inst(m, 'db')])]);
    }
  }
  if (b.m2m && /^(add|remove|set|clear|through)$/.test(nm)) {
    const { jt, r, M: M1, b: o } = b.m2m;
    if (jt) {
      const w = nm === 'add' ? 'C' : nm === 'set' ? 'CD' : 'D';
      for (const q of w) {
        op(jt, q, l);
      }
      if (r.ja && nm !== 'clear') {
        for (const [c, e] of [
          [r.ja, { k: 'g', t: M1.t, c: M1.pk, r: o.e, p: M1.pk }],
          [r.jb, A.a[0] ? { k: 'g', t: M.t, c: M.pk, r: A.a[0].e, p: M.pk } : UNK],
        ]) {
          if (/C/.test(w)) {
            col(jt, c, l, 'C');
            push('vals', { t: jt, q: c, op: 'C', e, l, c: cs(), st: null });
          }
        }
      }
    }
    return mk(UNK);
  }
  return null;
}

/** モデルの登録・更新を扱う。 */
export function defineSave(cx) {
  const { P, T, cs, push, op, col, model, path, Fe, djM } = cx;

  P.djM = djM;
  const unw = (e) => {
    const w = [];
    for (let x = e, g = 0; x && g < 60; g++) {
      if (x.k === 'nm') {
        x = x.r;
        continue;
      }
      if (x.k !== 'x') {
        break;
      }
      if (x.n === 'where') {
        w.unshift(...x.a);
      }
      x = x.r;
    }
    return w;
  };
  cx.unw = unw;
  const agg = (v, m, ts, l) => {
    const go = (z) => {
      if (!z) {
        return;
      }
      if (z.F) {
        const x = path(m, z.F);
        if (x) {
          col(x.t, x.c, l);
          for (const j of x.js) {
            if (!ts.includes(j.t)) {
              ts.push(j.t);
            }
          }
        }
      }
      (z.ag || []).forEach(go);
    };
    go(v);
  };
  cx.agg = agg;
  const aggE = (v, m) => (v.agn ? { k: 'x', o: 'sql', n: v.agn, r: null, a: (v.ag || []).map((z) => Fe(m, z)) } : v.e);
  cx.aggE = aggE;
  /** モデルの登録・更新。 */
  const save = (v, c, n, how) => {
    const M = model(c);
    const l = n.l;
    if (!M?.t) {
      return v;
    }
    const t = v.t.find((x) => x.k === 'inst' && x.c === c);
    const o = how || t?.o || '';
    if (o === 'new' || o === 'add') {
      op(M.t, 'C', l, o === 'add' ? { guess: 1 } : {});
      push('vals', { op: 'C', all: 1, e: v.e, t: [M.t], l, c: cs(), st: null });
      for (const x of new Set([...M.cols.values()].filter((x) => x.now || (x.df && !x.pk)).map((x) => x.c))) {
        col(M.t, x, l, 'C');
      }
      const k = v.kwv;
      if (k) {
        for (const [p] of k) {
          const x = M.cols.get(p)?.c || M.rel.get(p)?.fk;
          if (x) {
            col(M.t, x, l, 'C');
          }
        }
      }
      v.saved = 1;
      return { ...v, t: [T.inst(c, 'new')] };
    }
    if (o === 'db' || o === 'exact') {
      op(M.t, 'U', l);
      for (const x of M.cols.values()) {
        if (x.now === 2) {
          col(M.t, x.c, l, 'U');
          push('vals', {
            t: M.t,
            q: x.c,
            op: 'U',
            e: { k: 'x', o: 'java/time/LocalDateTime', n: 'now', r: null, a: [] },
            l,
            c: cs(),
            st: null,
          });
        }
      }
    } else {
      op(M.t, 'C', l, { guess: 1 });
      push('vals', { op: 'C', all: 1, e: v.e, t: [M.t], l, c: cs(), st: null });
      op(M.t, 'U', l, { guess: 1 });
    }
    return v;
  };
  cx.save = save;
}

/** フォームとシリアライザーを扱う。 */
export function defineForms(cx) {
  const { P, T, mk, Tx, strOf, cs, push, kwV, op, col, model, authUser, scanModel, rowE, fkCol, Fe, save } = cx;

  P.save = save;
  const metaM = (c) => {
    if (c.mm !== undefined) {
      return c.mm;
    }
    c.mm = null;
    for (const k of P.mro(c)) {
      const a = k.sub.get('Meta')?.at.get('model');
      if (a?.v) {
        const r = P.deref(P.refOf(k.m, a.v));
        if (r?.k === 'cls' && scanModel(r.c)?.t) {
          c.mm = r.c;
          break;
        }
        if (/get_user_model|User$/.test(Tx(k.m, a.v))) {
          c.mm = authUser();
          break;
        }
      }
    }
    return c.mm;
  };
  P.metaM = metaM;
  const metaF = (c) => {
    for (const k of P.mro(c)) {
      const a = k.sub.get('Meta')?.at.get('fields');
      if (!a?.v) {
        continue;
      }
      const o = [];
      const w = (n) => {
        if (/^(list|tuple)$/.test(n.t)) {
          o.push(...n.c.map((x) => strOf(k.m, x)).filter(Boolean));
        } else if (n.t === 'binary_operator') {
          n.c.forEach(w);
        } else if (/UserCreationForm\.Meta\.fields$/.test(Tx(k.m, n))) {
          o.push('username');
        }
      };
      w(a.v);
      if (P.extBase(c, /UserCreationForm$/) && o.length) {
        o.push('password');
      }
      if (o.length) {
        return o;
      }
    }
    return null;
  };
  /** フォーム・シリアライザーの内容による登録・更新。 */
  const formSave = (b, c, n, how, A) => {
    const m = metaM(c);
    const M = m && model(m);
    if (!M) {
      return null;
    }
    const o = how || (b.kwv?.has('instance') || b.pos0 ? 'U' : 'C');
    const l = n.l;
    if (m.pseudo) {
      m.used = 1;
    }
    const fs = (metaF(c) || [...M.cols.keys()].filter((k) => !M.cols.get(k).pk && !M.cols.get(k).now))
      .map((k) => [k, M.cols.get(k) || (M.rel.get(k)?.fk ? { c: M.rel.get(k).fk } : null)])
      .filter((x) => x[1] && !x[1].pk && !x[1].now && !A?.kw.has(x[0]) && !roF(c).has(x[0]));
    for (const q of o) {
      op(M.t, q, l);
      for (const [k, x] of fs) {
        col(M.t, x.c, l, q);
        push('vals', { t: M.t, q: x.c, op: q, e: req('body', k), l, c: cs(), st: q === 'U' ? { w: [] } : null });
      }
      if (A) {
        for (const [k, v] of A.kw) {
          const x = M.cols.get(k)?.c || M.rel.get(k)?.fk;
          if (x) {
            col(M.t, x, l, q);
            push('vals', { t: M.t, q: x, op: q, e: Fe(m, v), l, c: cs(), st: null });
          }
        }
      }
      for (const x of M.cols.values()) {
        if ((q === 'C' && x.now) || x.now === 2) {
          push('vals', {
            t: M.t,
            q: x.c,
            op: q,
            e: { k: 'x', o: 'java/time/LocalDateTime', n: 'now', r: null, a: [] },
            l,
            c: cs(),
            st: null,
          });
        }
      }
    }
    return mk({ k: 'el', r: rowE(M.t) }, [T.inst(m, 'db')]);
  };
  P.formSave = formSave;
  /** シリアライザーで検査した後の、リクエストの内容。 */
  const vdata = (c, A, n) => {
    const m = metaM(c);
    const M = m && model(m);
    const ro = new Set();
    const fs = new Set();
    for (const k of P.mro(c)) {
      const a = k.sub.get('Meta')?.at.get('read_only_fields');
      for (const x of a?.v?.c || []) {
        ro.add(strOf(k.m, x));
      }
      for (const [f, x] of k.at) {
        if (x.v?.t === 'call') {
          if (kwV(k.m, x.v, 'read_only')) {
            ro.add(f);
          } else {
            fs.add(f);
          }
        }
      }
    }
    for (const f of metaF(c) || (M ? [...M.cols.keys()] : [])) {
      fs.add(f);
    }
    const l = [...fs].filter((f) => !ro.has(f) && !(M?.cols.get(f) && (M.cols.get(f).pk || M.cols.get(f).now)));
    const kw = [...(A?.kw || [])];
    let e = req('body');
    if (kw.length) {
      const b0 = e;
      e = { k: 'new', o: 'java/util/HashMap', a: [] };
      push('muts', { r: e, k: 'cp', q: l, a: [b0], l: n.l, c: [] });
      for (const [k, v] of kw) {
        push('muts', { r: e, k: 'put', a: [Cn(k), v.e], l: n.l, c: [] });
      }
    }
    const ks = P.uniq([...l, ...kw.map((x) => x[0])]);
    return mk(
      e,
      l.length || kw.length
        ? [T.other('dmp', 'vd:' + c.own + ks.join(), { of: [], ex: [], inc: null, fs: ks }), T.dct([])]
        : [T.dct([])],
    );
  };
  P.vdata = vdata;
  /** 親の一覧に追加した子の行。親と同時に登録する。 */
  const cascade = (b, m, r, v, n) => {
    const M = model(m);
    const R = scanModel(r.m);
    if (!R?.t) {
      return;
    }
    const l = n.l;
    if (r.sec || r.m2m) {
      const jt = r.jt || jtOf(r);
      if (jt) {
        op(jt, 'C', l);
      }
    }
    const t = v.t.find((x) => x.k === 'inst' && x.c === r.m);
    if (t?.o !== 'new' || v.saved) {
      return;
    }
    const f = r.rv || fkCol(R, M, { m });
    save(v, r.m, n, 'new');
    if (f && !r.sec) {
      col(R.t, f, l, 'C');
      push('vals', { t: R.t, q: f, op: 'C', e: { k: 'g', t: M.t, c: M.pk, r: b.e, p: M.pk }, l, c: cs(), st: null });
    }
  };
  cx.cascade = cascade;
  const jtOf = (r) =>
    (r.sec && P.tbls?.get(r.sec)?.t) ||
    [...(P.tbls?.values() || [])].find((x) => x.m === r.secm && r.secm?.top.get(r.sec)?.tbl === x)?.t;
  const roF = (c) => {
    const o = new Set();
    for (const k of P.mro(c)) {
      for (const x of k.sub.get('Meta')?.at.get('read_only_fields')?.v?.c || []) {
        o.add(strOf(k.m, x));
      }
      for (const [f, x] of k.at) {
        if (x.v?.t === 'call' && kwV(k.m, x.v, 'read_only')) {
          o.add(f);
        }
      }
    }
    return o;
  };
  const FORM =
    /(^|\.)(ModelForm|UserCreationForm|UserChangeForm|ModelSerializer|HyperlinkedModelSerializer|Serializer|BaseSerializer|ListSerializer|SQLAlchemyAutoSchema|SQLAlchemySchema)$/;
  P.isForm = (c) => P.extBase(c, FORM);
  Object.assign(cx, { metaM, formSave, vdata });
}
