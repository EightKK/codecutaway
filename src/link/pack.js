// 値と条件を、保存用の形式に変換する。
import { parseDesc } from '../java/classfile.js';
import { binder, propOf } from '../java/orm-link.js';
import { sqlAssigns } from '../sql/assigns.js';

/** 設定値の追跡に必要な式・呼び出し・条件だけを、番号付きの表にまとめる。 */
/** 引数で渡した処理（ラムダ・メソッド参照）を、受け取ったメソッドが実行する箇所と対応させる。cb＝渡す側 [行, 呼び出し先, 引数の番号, 処理の内容 | 自分の引数の番号]、ci＝実行する側 [行, 引数の番号]。 */
export function callbacks(J, J2, host, hostOf, lnOf) {
  const at = new Map();
  const kid = new Map();
  for (const [id, inf] of J.infos) {
    for (const q of inf.sites) {
      if (q.lam) {
        for (const i of q.ids) {
          if (hostOf.get(i) === id) {
            at.set(i, { id, a: q.a });
            (kid.get(id) || kid.set(id, []).get(id)).push(i);
          }
        }
      }
    }
  }
  const par = (id, e, d = 0) => {
    if (e?.k !== 'p' || d > 9) {
      return -1;
    }
    if (!hostOf.has(id)) {
      return e.i;
    }
    const s = at.get(id);
    return s && e.i < s.a.length ? par(s.id, s.a[e.i], d + 1) : -1;
  };
  const body = (id, o = { c: [], l: [] }) => {
    for (const c of J.infos.get(id)?.calls || []) {
      const t = J2(c.id);
      if (t) {
        o.c.push([c.l, t.id]);
      }
    }
    o.l.push(...lnOf(id));
    for (const k of kid.get(id) || []) {
      body(k, o);
    }
    return o;
  };
  const ci = new Map();
  const cb = new Map();
  const put = (m, n, x) => (m.get(n) || m.set(n, []).get(n)).push(x);
  for (const [id, inf] of J.infos) {
    const n = J2(id);
    if (!n) {
      continue;
    }
    for (const q of inf.fcs || []) {
      const k = par(id, q.r);
      if (k >= 0) {
        put(ci, n, [q.l, k]);
      }
    }
    for (const q of inf.sites) {
      if (!q.lam) {
        q.a.forEach((e, k) => {
          if (e?.k !== 'lam' && e?.k !== 'p') {
            return;
          }
          for (const i of q.ids) {
            const t = J2(i);
            if (!t || t === n) {
              continue;
            }
            if (e.k === 'p') {
              const p = par(id, e);
              if (p >= 0) {
                put(cb, n, [q.l, t, k, p]);
              }
              continue;
            }
            if (!e.id) {
              continue;
            }
            if (hostOf.has(e.id)) {
              const b = body(e.id);
              put(cb, n, [q.l, t, k, [b.c, Math.min(...b.l), Math.max(...b.l)]]);
            } else {
              const g = J2(e.id);
              if (g) {
                put(cb, n, [q.l, t, k, [[[at.get(e.id)?.l || q.l, g.id]], -1, -1]]);
              }
            }
          }
        });
      }
    }
  }
  // 受け取った処理を実行するメソッドだけを残す
  const run = new Map();
  for (const [n, l] of ci) {
    for (const [, k] of l) {
      (run.get(n) || run.set(n, new Set()).get(n)).add(k);
    }
  }
  for (let ch = true; ch;) {
    ch = false;
    for (const [n, l] of cb) {
      for (const [, t, k, p] of l) {
        if (typeof p === 'number' && run.get(t)?.has(k) && !run.get(n)?.has(p)) {
          (run.get(n) || run.set(n, new Set()).get(n)).add(p);
          ch = true;
        }
      }
    }
  }
  for (const [n, l] of ci) {
    n.ci = [...new Map(l.map((x) => [x.join(), x])).values()];
  }
  for (const [n, l] of cb) {
    const o = l.filter(([, t, k]) => run.get(t)?.has(k)).map(([a, t, ...r]) => [a, t.id, ...r]);
    if (o.length) {
      n.cb = o.sort((x, y) => (x[3][0]?.length || 0) - (y[3][0]?.length || 0));
    }
  }
}

export function packValues(J, C, host, eps, annName, srcClass, colsOf, orm, tabN, links = [], py = null) {
  const cx = { J, C, host, eps, annName, srcClass, colsOf, orm, tabN, links, py };
  normalizeNames(cx);
  findRelevant(cx);
  defineEncoder(cx);
  markConditions(cx);
  packMethods(cx);
  return packApis(cx);
}

/** テーブルとカラムの名前を、定義の表記に合わせる。 */
function normalizeNames(cx) {
  const { J, colsOf, tabN } = cx;

  const I = J.infos;
  for (const inf of I.values()) {
    for (const q of inf.sqls) {
      if (q.frag) {
        continue;
      }
      for (const z of J.solve(q.v).k) {
        if (z[0] === 'S' && /\b(insert|update|merge)\b/i.test(z)) {
          const l = sqlAssigns(z.slice(2), colsOf);
          const at = (n) => {
            const k = l.nm?.[n];
            if (k !== undefined) {
              return q.by
                ? q.by(k)
                : q.pos?.[k]?.[0] || q.pos?.[+k.replace(/^p__/, '')]?.[0] || (q.src ? propOf(q.src, k) : null);
            }
            const pi = l.nm ? n - l.nm.slice(0, n + 1).filter((y) => y !== undefined).length : n;
            return q.pos?.[pi]?.[0] || q.ar?.[pi - 1];
          };
          const bind = binder(at);
          const pcs = (e, o = []) => {
            if (!e || typeof e !== 'object') {
              return o;
            }
            if (Array.isArray(e)) {
              e.forEach((y) => pcs(y, o));
              return o;
            }
            if (e.k === 'P' && q.pc?.[e.n - 1]) {
              o.push(...q.pc[e.n - 1]);
            } else {
              for (const k of ['a', 'r', 'c']) {
                pcs(e[k], o);
              }
            }
            return o;
          };
          for (const a of l) {
            inf.vals.push({
              t: a.t,
              q: a.c,
              op: a.op,
              l: q.l,
              c: [...(q.c || []), ...pcs(a.e)],
              st: { w: bind(a.w) },
              e: bind(a.e),
            });
          }
        }
      }
    }
  }
  for (const inf of I.values()) {
    for (const v of inf.vals) {
      if (v.tv && !v.t?.length) {
        v.t = [
          ...new Set(
            J.solve(v.tv)
              .k.filter((x) => /^[TN]:/.test(x))
              .map((x) => x.slice(2).toLowerCase().split('.').pop()),
          ),
        ];
      }
    }
  }
  // テーブルとカラムの名前を、定義の表記に合わせる
  for (const inf of I.values()) {
    for (const v of inf.vals) {
      if (typeof v.t === 'string') {
        const n = tabN(v.t);
        if (n) {
          v.t = n.n;
          if (v.q) {
            v.q = n.cols.find((c) => c.n.toLowerCase() === String(v.q).toLowerCase())?.n || v.q;
          }
        }
      } else if (Array.isArray(v.t)) {
        v.t = v.t.map((t) => tabN(t)?.n || t);
      }
    }
  }
  cx.I = I;
}

/** テーブルの操作と、引数の変更に関係するメソッドを求める。 */
function findRelevant(cx) {
  const { links, I } = cx;

  const callers = new Map();
  for (const [id, inf] of I) {
    for (const s of inf.sites) {
      for (const t of s.ids) {
        (callers.get(t) || callers.set(t, new Set()).get(t)).add(id);
      }
    }
  }
  // イベントや AOP で呼び出す処理は、引数を特定せずにたどる
  const jid = (i) => i.slice(2);
  const ax = new Map();
  for (const e of links) {
    if ((e.k === 'aop' || e.k === 'pub') && I.has(jid(e.s)) && I.has(jid(e.t))) {
      (ax.get(jid(e.s)) || ax.set(jid(e.s), new Set()).get(jid(e.s))).add(jid(e.t));
    }
  }
  for (const [a, ts] of ax) {
    for (const t of ts) {
      (callers.get(t) || callers.set(t, new Set()).get(t)).add(a);
    }
  }
  const up = new Set();
  {
    const q = [...I].filter(([, i]) => i.vals.length || i.fcs).map(([id]) => id);
    while (q.length) {
      const id = q.pop();
      if (up.has(id)) {
        continue;
      }
      up.add(id);
      for (const c of callers.get(id) || []) {
        q.push(c);
      }
    }
  }
  // テーブルの操作に届くメソッド。イベントや AOP で呼び出す処理は、引数を特定せずにたどる（ax）
  const call2 = new Map();
  for (const [id, inf] of I) {
    for (const t of [...inf.calls.map((c) => c.id), ...inf.sites.flatMap((q) => q.ids), ...(ax.get(id) || [])]) {
      (call2.get(t) || call2.set(t, new Set()).get(t)).add(id);
    }
  }
  const am = new Set();
  {
    const q = [...I].filter(([, i]) => i.dbs).map(([id]) => id);
    while (q.length) {
      const id = q.pop();
      if (am.has(id)) {
        continue;
      }
      am.add(id);
      for (const c of call2.get(id) || []) {
        q.push(c);
      }
    }
  }
  // 引数で受け取ったレコードや一覧を変更するメソッド
  const root = (e) => {
    for (let g = 0; e?.k === 'f' && g < 6; g++) {
      e = e.r;
    }
    return e?.k === 'p' || e?.k === 'this';
  };
  Object.assign(cx, { callers, ax, up, am, root });
}

/** 式を番号に置き換えて保存する処理を用意する。 */
function defineEncoder(cx) {
  const { J, C, tabN, I, callers, root } = cx;

  const spread = (f, g) => {
    const o = new Set();
    const q = [...I].filter(([, i]) => i.muts.some((m) => f(m.r))).map(([id]) => id);
    while (q.length) {
      const id = q.pop();
      if (o.has(id)) {
        continue;
      }
      o.add(id);
      for (const c of callers.get(id) || []) {
        if (I.get(c).sites.some((s) => s.ids.includes(id) && (s.a.some(g) || g(s.r)))) {
          q.push(c);
        }
      }
    }
    return o;
  };
  const own = (e) => e?.k === 'p' || e?.k === 'this';
  const mut = spread(own, own);
  const mutF = spread((e) => e?.k === 'f' && root(e), root); // mutF：属性の一覧・Map を変更するメソッド
  const x = [];
  const ix = new Map();
  const key = new Map();
  const need = new Set();
  const need2 = [];
  const stat = {};
  const recs = {};
  const en = {};
  const sw = {};
  const cls = {};
  const tc = {};
  const ents = {};
  const np = {};
  const want = (id) => {
    if (!need.has(id) && I.has(id)) {
      need.add(id);
      need2.push(id);
    }
  };
  const recOf = (o) => {
    if (o in recs) {
      return;
    }
    const c = C.get(o);
    if (c?.sup === 'java/lang/Record') {
      recs[o] = c.fields.filter((f) => !(f.acc & 8)).map((f) => f.n);
    }
  };
  const later = [];
  const leaf = (k) => {
    let i = key.get(k);
    if (i === undefined) {
      i = x.length;
      key.set(k, i);
      x.push(JSON.parse(k));
    }
    return i;
  };
  const enc = (e) => {
    if (!e) {
      return -1;
    }
    if (ix.has(e)) {
      return ix.get(e);
    }
    let i;
    if (e.k === 'c') {
      i = leaf(JSON.stringify(['c', typeof e.v === 'string' ? e.v.slice(0, 400) : e.v]));
    } else if (e.k === 'p') {
      i = leaf(JSON.stringify(['p', e.i, e.n]));
    } else if (e.k === 'this') {
      i = leaf('["this"]');
    } else if (e.k === 'q') {
      i = leaf(JSON.stringify(['q', e.t, e.c]));
    } else if (e.k === 'T') {
      if (e.tv) {
        const l = [...new Set(J.solve(e.tv).k.filter((x) => x[0] === 'T'))];
        e.t = l.length === 1 ? l[0].slice(2) : '';
        delete e.tv;
        e.t = tabN(e.t)?.n || e.t;
      }
      i = e.t ? leaf(JSON.stringify(['T', e.t])) : -1;
    } else if (e.k === 'cls') {
      i = leaf(JSON.stringify(['cls', e.o]));
    } else if (e.k === 's') {
      i = leaf(JSON.stringify(['s', e.o, e.n]));
      const k = e.o + '.' + e.n;
      if (/SwitchMap/.test(e.n)) {
        sw[k] = J.swm.get(k) || {};
      } else if (!(k in stat)) {
        stat[k] = -1;
        const v = J.statics.get(k);
        if (v && !(C.get(e.o)?.fields.find((f) => f.n === e.n)?.acc & 0x10)) {
          /* final でない値は、後から変わる */
        } else if (v) {
          if (v.k === 'new' && C.get(e.o)?.sup === 'java/lang/Enum') {
            const l = v.a?.slice(2).find((z) => z?.k === 'c' && typeof z.v === 'string' && /[^\x00-\x7f]/.test(z.v));
            en[k] = l ? l.v : '';
          } else {
            later.push([k, v]);
          }
        } else if (C.get(e.o)?.sup === 'java/lang/Enum' && C.get(e.o).fields.find((f) => f.n === e.n)?.acc & 0x4000) {
          en[k] = '';
        }
      }
    }
    if (i !== undefined) {
      ix.set(e, i);
      return i;
    }
    i = x.length;
    ix.set(e, i);
    x.push(null);
    const A = (l) => (l || []).map(enc);
    let v;
    switch (e.k) {
      case 'f':
        recOf(e.o);
        v = ['f', e.o, e.n, enc(e.r)];
        break;
      case 'ses':
        v = ['ses', e.n, e.lb];
        break;
      case 'rq':
        v = ['rq', e.s, e.p];
        break;
      case 'wdg':
        v = ['wdg', e.n];
        break;
      case 'us':
        v = ['us', enc(e.r)];
        break;
      case 'ix':
        v = ['ix', e.i, enc(e.r)];
        break;
      case 'm':
        e.id.forEach(want);
        v = ['m', e.id, enc(e.r), A(e.a)];
        break;
      case 'x':
        v = ['x', e.o, e.n, enc(e.r), A(e.a)];
        break;
      case 'new':
        recOf(e.o);
        if (C.has(e.o) && !recs[e.o]) {
          cls[e.o] = 1;
          if (e.id) {
            want(e.id);
          }
        } else if (e.id && I.get(e.id)?.dl) {
          want(e.id);
        }
        v = ['new', e.o, A(e.a), e.id];
        break;
      case 'nm':
        v = ['nm', enc(e.r), e.names, e.map || undefined, e.t, e.jd ? 1 : 0];
        break;
      case 'g':
        v = ['g', e.t, e.c, enc(e.r), e.p];
        break;
      case 'arr':
        v = ['arr', A(e.a)];
        if (e.z) {
          v.push(1);
        }
        break;
      case 'calc':
        v = ['calc', e.n, A(e.a)];
        break;
      case 'alt':
        v = ['alt', enc(e.c), A(e.a)];
        if (e.phi) {
          v.push(1);
        } else if (!e.c && e.a.some((z) => z?._w)) {
          v.push(
            0,
            e.a.map((z) => enc(z?._w)),
          );
        }
        break;
      case 'cat':
        v = ['cat', e.r, A(e.a)];
        break;
      case 'lam':
        if (e.id) {
          want(e.id);
        }
        recOf(e.o);
        v = ['lam', e.id, A(e.cap), e.o, e.n, e.inst, e.nw, e.g ? [e.g.t, e.g.c] : 0];
        if (e.cid && I.get(e.cid)?.dl) {
          want(e.cid);
          v.push(e.cid);
        }
        break;
      case 'el':
        v = ['el', enc(e.r)];
        break;
      case 'sel':
        v = ['sel', e.i, enc(e.r)];
        break;
      case 'etc':
        v = ['etc'];
        break;
      case 'is':
        v = ['is', e.o, enc(e.a)];
        break;
      case 'not':
        v = ['not', enc(e.a)];
        break;
      case 'cmp':
        v = ['cmp', e.o, A(e.a)];
        break;
      case 'and':
      case 'or':
        v = [e.k, A(e.a)];
        break;
      case 'case':
        v = ['case', enc(e.e), e.v, e.x];
        break;
      default:
        v = ['?'];
    }
    x[i] = v;
    return i;
  };
  Object.assign(cx, { mut, mutF, x, need2, stat, recs, en, sw, cls, tc, ents, np, want, later, enc });
}

/** 状態を確認する条件と、保存の対象を求める。 */
function markConditions(cx) {
  const { C, I, up, am, want, enc } = cx;

  const cs = (l) =>
    (l || [])
      .filter((r) => !r.loop && r.c && !/^(hasNext|next)$/.test(r.c.n || r.c.a?.n || ''))
      .map((r) => enc(r.c))
      .filter((i) => i >= 0);
  // 区分値の状態を確認する条件（満たさないと例外になるもの）
  const rel = (e, d = 0) => {
    if (!e || typeof e !== 'object' || d > 12) {
      return false;
    }
    if (e.k === 's') {
      return C.get(e.o)?.sup === 'java/lang/Enum';
    }
    if (e.k === 'm' || e.k === 'lam' || (e.k === 'x' && e.n === 'isPresent')) {
      return true;
    }
    if (e.k === 'cmp' && e.a.some((z) => z?.k === 'p') && !e.a.some((z) => z?.k === 'c')) {
      return true;
    }
    return (
      rel(e.r, d + 1) ||
      rel(e.e, d + 1) ||
      rel(e.c, d + 1) ||
      (Array.isArray(e.a) ? e.a.some((z) => rel(z, d + 1)) : rel(e.a, d + 1))
    );
  };
  const gEnd = (inf) => {
    const l = inf?.gret;
    if (!l?.length) {
      return [];
    }
    return [...l[0].filter((g) => l.every((z) => z.includes(g))), ...(inf.gcs || [])];
  };
  const gHas = new Set();
  const gUse = (g) => (g.c ? (g.ok ??= rel(g.c)) : gHas.has(g.q.ids[0]));
  for (let ch = true; ch;) {
    ch = false;
    for (const [id, inf] of I) {
      if (!gHas.has(id) && gEnd(inf).some(gUse)) {
        gHas.add(id);
        ch = true;
      }
    }
  }
  const m = {};
  up.forEach(want);
  am.forEach(want);
  Object.assign(cx, { cs, gEnd, gUse, m });
}

/** メソッドごとの呼び出し・操作・条件を保存する。 */
function packMethods(cx) {
  const { need2, later } = cx;

  while (need2.length || later.length) {
    packMethod(cx);
  }
}

/** 1つのメソッドの呼び出し・操作・条件を保存する。 */
function packMethod(cx) {
  const { later, stat, enc, need2, I, gUse, want, cs, up, mut, mutF, gEnd, tc, colsOf, J, am, ax, host, m } = cx;

  if (later.length) {
    const [k, v] = later.pop();
    stat[k] = enc(v);
    return;
  }
  const id = need2.pop();
  const inf = I.get(id);
  const o = {};
  if (!inf) {
    return;
  }
  const gx = new Map();
  const gd = [];
  const gi = (l) => {
    const r = [];
    for (const g of l || []) {
      if (!gUse(g)) {
        continue;
      }
      let i = gx.get(g);
      if (i === undefined) {
        gx.set(g, (i = gd.length));
        gd.push(null);
        gd[i] = g.c ? [enc(g.c)] : (want(g.q.ids[0]), [g.q.ids[0], g.q.a.map(enc), enc(g.q.r)]);
      }
      r.push(i);
    }
    return r;
  };
  const v = inf.vals.map((q) => ({
    op: q.op || 'CU',
    l: q.l,
    t: q.t,
    q: q.q,
    all: q.all,
    pojo: q.pojo,
    dirty: q.dirty ? enc(q.dirty) : undefined,
    f: q.f ? enc(q.f) : undefined,
    e: enc(q.e),
    c: cs(q.c),
    w: (q.st?.w || []).map(enc),
  }));
  v.forEach((q, i) => {
    const g = gi(inf.vals[i].c?.g);
    if (g.length) {
      q.g = g;
    }
  });
  if (v.length) {
    o.v = v;
  }
  const s = [];
  for (const q of inf.sites) {
    const s0 = s.length;
    const g = (f) => q.ids.filter(f);
    const put = (l, x) =>
      l.length && s.push([l, q.a.map(enc), enc(q.r), q.l, cs(q.c), q.lam ? (q.el.r ? enc(q.el) : -2) : -1, ...x]);
    put(
      g((t) => up.has(t) || mut.has(t)),
      [],
    );
    put(
      g((t) => mutF.has(t) && !up.has(t) && !mut.has(t)),
      [1],
    );
    const gl = gi(q.c?.g);
    if (gl.length) {
      for (let i = s0; i < s.length; i++) {
        s[i][6] ??= 0;
        s[i][7] = gl;
      }
    }
  }
  {
    const g = gi(gEnd(inf));
    if (g.length) {
      o.ge = g;
    }
  }
  if (inf.fcs) {
    o.fc = inf.fcs.map((q) => {
      const g = gi(q.c?.g);
      return g.length ? [enc(q.r), q.a.map(enc), q.l, cs(q.c), g] : [enc(q.r), q.a.map(enc), q.l, cs(q.c)];
    });
  }
  if (s.length) {
    o.s = s;
    s.forEach((q) => q[0].forEach(want));
  }
  if (inf.rets.length) {
    o.r = inf.rets.slice(0, 12).map((q) => [enc(q.e), cs(q.c)]);
  }
  if (inf.muts.length) {
    o.u = inf.muts.map((q) => [enc(q.r), q.k, q.t || 0, q.q || 0, q.a.map(enc), cs(q.c), q.l]);
  }
  const fk = Object.keys(inf.flds || {});
  if (fk.length) {
    o.f = Object.fromEntries(fk.map((k) => [k, inf.flds[k].slice(0, 6).map((q) => [enc(q.e), cs(q.c)])]));
  }
  for (const q of inf.vals) {
    if (q.pojo) {
      for (const t of q.t || []) {
        tc[t] = colsOf(t) || [];
      }
    }
  }
  if (inf.dbs) {
    const h = new Map();
    for (const q of inf.dbs) {
      const v = [q.l, q.op, q.e ? enc(q.e) : -1, q.t, q.n, cs(q.c)];
      h.set(JSON.stringify(v), v);
    }
    o.db = [...h.values()];
  }
  if (inf.qr) {
    o.qy = inf.qr.map((q) => [q.l, enc(q.r), q.a.map(enc), q.n, cs(q.c)]);
  }
  {
    const y = [];
    for (const q of inf.sqls) {
      if (!q.frag) {
        for (const z of J.solve(q.v).k) {
          if (z[0] === 'S' && /\b(select|delete|update|with)\b/i.test(z)) {
            y.push([q.l, z.slice(2).replace(/\s+/g, ' ').trim().slice(0, 3000), cs(q.c)]);
          }
        }
      }
    }
    if (y.length) {
      o.sy = y.slice(0, 12);
    }
  }
  if (am.has(id)) {
    const l = inf.sites.map((q) => [q.ids.filter((t) => am.has(t)), q]).filter((z) => z[0].length);
    const key = (z) => JSON.stringify(z.slice(1, 5));
    const at = new Map(s.map((z, i) => [key(z), i]));
    if (l.length) {
      o.qs = l.map(([t, q]) => {
        const z = [t, q.a.map(enc), enc(q.r), q.l, cs(q.c), q.lam ? (q.el.r ? enc(q.el) : -2) : -1];
        const i = at.get(key(z));
        return i !== undefined && s[i][5] === z[5] ? [t, i] : z;
      });
    }
    const cov = new Set(l.flatMap((z) => z[0]));
    const x2 = new Set([
      ...inf.calls.map((c) => c.id).filter((t) => am.has(t) && !cov.has(t)),
      ...[...(ax.get(id) || [])].filter((t) => am.has(t)),
    ]);
    if (x2.size) {
      o.ax = [...x2];
    }
    x2.forEach(want);
    l.forEach((z) => z[0].forEach(want));
  }
  if (inf.dl) {
    o.dl = [inf.dl.id, inf.dl.a.map(enc)];
    want(inf.dl.id);
  }
  if (gd.length) {
    o.gd = gd;
  }
  const h = host(id);
  if (h !== id) {
    o.h = h;
  }
  m[id] = o;
}

/** API の引数、レコード、定数を保存する。 */
function packApis(cx) {
  const { J, eps, annName, orm, py, x, stat, recs, en, sw, cls, tc, ents, np, m } = cx;

  // API の引数とリクエストの対応
  const api = {};
  for (const e of eps) {
    if (!e.meth) {
      continue;
    }
    const d = parseDesc(e.meth.d).a;
    if (e.args || e.argx) {
      api[e.an.id] = [
        e.mid,
        d.map((t, i) => (e.argx ? e.argx[i] : e.args[i] === 'form' ? ['query', ''] : null)),
        e.th ? 1 : 0,
      ];
      continue;
    }
    api[e.an.id] = [
      e.mid,
      d.map((t, i) => {
        const as = e.meth.pa?.[i] || [];
        const a = as.map((z) => [annName(z), z.a.value ?? z.a.name]);
        const f = (n) => a.find((z) => z[0] === n);
        const n = e.meth.pn?.[i] || '';
        return f('RequestBody')
          ? ['body', '']
          : f('PathVariable')
            ? ['path', f('PathVariable')[1] || n]
            : f('RequestParam')
              ? ['query', f('RequestParam')[1] || n]
              : f('RequestHeader')
                ? ['header', f('RequestHeader')[1] || n]
                : f('RequestPart')
                  ? ['part', f('RequestPart')[1] || n]
                  : ['query', ''];
      }),
    ];
  }
  for (const o in recs) {
    if (!recs[o]) {
      delete recs[o];
    }
  }
  for (const k in stat) {
    if (stat[k] < 0) {
      delete stat[k];
    }
  }
  for (const E of orm.ent.values()) {
    if (E.np) {
      np[E.t] = 1;
    }
    const l = (ents[E.t] ||= []);
    for (const p of E.props) {
      if (p.c && !l.some((x) => x[0] === p.p)) {
        l.push([p.p, p.c]);
      }
    }
  }
  if (py) {
    for (const t in py.ents) {
      const l = (ents[t] ||= []);
      for (const x of py.ents[t]) {
        if (!l.some((y) => y[0] === x[0])) {
          l.push(x);
        }
      }
    }
  }
  if (J.strJ) {
    for (const t of J.jooqTables) {
      if (!(t.name in tc)) {
        tc[t.name] = t.cols.map((c) => c.n);
      }
    }
  }
  return {
    x,
    m,
    st: stat,
    recs,
    en,
    sw,
    api,
    cls,
    tc,
    ents,
    np,
    ui: J.ui,
    ...(py ? { py: { fl: py.fl, pk: py.pk } } : {}),
  };
}
