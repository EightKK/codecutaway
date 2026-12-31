// 1つのメソッドの命令を解釈するための、スタック・変数・条件の管理。
import { parseDesc, sigTypes } from './classfile.js';
import { defineExternal } from './external.js';
import { defineInvoke } from './invoke.js';
import { CAP, DER, FILL, U, join, merge, setMergeCond, uni, wide } from './merge.js';
import { runCode } from './step.js';

/** メソッドの命令を順に実行し、呼び出しと値を記録する処理を用意する。 */
export function defineSimulate(cx) {
  cx.simulate = simulate;
  cx.mk = mk;
  cx.sq = 1;
  const { entOf, tableOf, recOf } = cx;

  function mk(t, extra) {
    if (t && t[0] === 'L') {
      const n = t.slice(1, -1);
      const tb = tableOf.get(n) || recOf.get(n) || entOf.get(n)?.t;
      if (tb) {
        return { t, K: new Set(['T:' + tb]), tc: n, rec: recOf.has(n) || entOf.has(n) ? 1 : 0, ...extra };
      }
    }
    return extra ? { t, ...extra } : { t };
  }

  function simulate(c, m, self) {
    const mx = Object.create(cx);
    mx.cx = cx;
    Object.assign(mx, { c, m, self });
    initFrame(mx);
    defineMerge(mx);
    defineStack(mx);
    defineConditions(mx);
    defineStore(mx);
    defineFlow(mx);
    defineInvoke(mx);
    defineExternal(mx);
    runCode(mx);
    return finishMethod(mx);
  }
  cx.simulate = simulate;
}

/** 引数・ローカル変数・スタックを用意する。 */
function initFrame(mx) {
  const { c, m, self, binds, C_, mk, entOf } = mx;

  const tv0 = self ? binds(self).get(c.name) : null;
  const tv = m.mt ? new Map([...(tv0 || []), ...Object.entries(m.mt)]) : tv0;
  const tyOf = (sg) => {
    const t = sg ? sigTypes(sg).out[0] : null;
    if (!t) {
      return null;
    }
    if (t.v) {
      return tv?.get(t.v) ? { o: tv.get(t.v), rt: tv.get(t.v) } : null;
    }
    if (t.a?.length && C_.has(t.o)) {
      const a = t.a.map((z) => (z.v ? tv?.get(z.v) : z.o === '*' ? null : z.o));
      return a.some(Boolean) ? { ga: { o: t.o, a } } : null;
    }
    if (!tv?.size) {
      return null;
    }
    return t.o === 'java/lang/Class' && t.a?.[0]?.v ? { cl: tv.get(t.a[0].v) } : null;
  };
  const psig = (() => {
    if (!tv?.size || !m.sig || m.sig.indexOf('(') < 0) {
      return null;
    }
    const s = m.sig.slice(m.sig.indexOf('(') + 1);
    const e = s.indexOf(')');
    return { a: sigTypes(s.slice(0, e)).out, r: s.slice(e + 1) };
  })();
  const info = {
    vals: [],
    sites: [],
    rets: [],
    muts: [],
    cws: [],
    unk: [],
    calls: [],
    ops: [],
    cols: [],
    sqls: [],
    events: [],
    ext: [],
    flds: Object.create(null),
    with: false,
  };
  const view = c.view;
  const cp = c.cp;
  const [s0, e0] = m.code;
  const D0 = parseDesc(m.d);
  mx.L = [];
  mx.S = [];
  let li = 0;
  if (!(m.acc & 8)) {
    mx.L[li++] = mk('L' + (self || c.name) + ';', { self: 1, e: { k: 'this' } });
  }
  D0.a.forEach((t, i) => {
    const pt = psig?.a[i];
    const bt = m.mt?.['#' + i] || (pt?.v ? tv.get(pt.v) : null);
    const x = mk(bt && t[0] === 'L' && t !== 'Ljava/lang/Class;' ? 'L' + bt + ';' : t);
    if (bt && t === 'Ljava/lang/Class;') {
      x.cl = bt;
      x.K = new Set(['T:' + entOf.get(bt).t]);
    } else if (bt) {
      x.rt = bt;
    }
    if (pt?.o === 'java/lang/Class' && pt.a?.[0]?.v && tv.get(pt.a[0].v)) {
      x.cl = tv.get(pt.a[0].v);
      if (entOf.has(x.cl)) {
        x.K = new Set(['T:' + entOf.get(x.cl).t]);
      }
    }
    x.e = { k: 'p', i, n: m.pn?.[i] || '' };
    if (m.sk && i in m.sk) {
      x.K = new Set(['S:' + m.sk[i]]);
      x.e = { k: 'c', v: m.sk[i] };
    }
    if ((!x.K || x.rec) && (t[0] === 'L' || t[0] === '[')) {
      x.V = new Set(['P:' + m.id + ':' + i]);
    }
    mx.L[li++] = x;
    if (wide(t)) {
      mx.L[li++] = FILL;
    }
  });
  const snaps = new Map();
  const exc = new Set((m.exc || []).map((x) => x));
  const lines = m.lines.slice().sort((a, b) => a[0] - b[0]);
  mx.lx = -1;
  mx.line = 0;
  mx.dead = false;
  Object.assign(mx, { tyOf, info, view, cp, s0, e0, D0, snaps, exc, lines });
}

/** 分岐の合流で、値に条件を付けてまとめる。 */
function defineMerge(mx) {
  const { C_, s0, snaps } = mx;

  /** 分岐の飛び先に、飛ぶ直前の状態を残す。合流の時点で、どの分岐から来たかを区別する。 */
  const snap = (to) => {
    (snaps.get(to) || snaps.set(to, []).get(to)).push({ from: mx.p - s0, S: mx.S.slice(), L: mx.L.slice() });
  };
  // switch の結果になる値に、その case の条件を付ける。変更できるオブジェクトは、同一性を保つため対象にしない
  const tagE = (x, c) => {
    const e = x?.e;
    if (
      !e ||
      e._w ||
      x.w ||
      (e.k === 'q' && !e.t) ||
      !(
        /^(c|s|q|T|cls|cat|calc|f|m)$/.test(e.k) ||
        (e.k === 'x' && !/^java\/util\//.test(e.o)) ||
        (e.k === 'new' && C_.get(e.o)?.sup === 'java/lang/Record')
      )
    ) {
      return x;
    }
    return { ...x, e: { ...e, _w: c } };
  };
  const tagged = (st, l) => {
    if (!l.length) {
      return st;
    }
    const c = l.length > 1 ? { k: 'and', a: l.map((r) => r.c) } : l[0].c;
    const S1 = st.S.slice();
    const L1 = st.L.slice();
    let i = S1.length - 1;
    while (i >= 0 && S1[i].w) {
      i--;
    }
    if (i >= 0) {
      S1[i] = tagE(S1[i], c);
    }
    for (const r of l) {
      for (const j of r.set || []) {
        L1[j] = tagE(L1[j], c);
      }
    }
    return { ...st, S: S1, L: L1 };
  };
  const join2 = (a, b, c) => {
    if (!a) {
      return { S: b.S.slice(), L: b.L.slice() };
    }
    setMergeCond(c || null);
    const n = Math.max(a.L.length, b.L.length);
    const L2 = [];
    for (let i = 0; i < n; i++) {
      L2[i] = a.L[i] === b.L[i] ? a.L[i] : merge(a.L[i], b.L[i]);
    }
    const r = { S: a.S.length === b.S.length ? a.S.map((x, i) => merge(x, b.S[i])) : a.S, L: L2 };
    setMergeCond(null);
    return r;
  };
  /** 合流。内側の分岐から順に、条件を付けてまとめる。 */
  const meet = (list, cur, ends, pc) => {
    // switch の結果になる値は、先に case ごとにまとめて、その case の条件を付ける
    const arms =
      pc === undefined
        ? []
        : mx.sw
            .map((q) => ({ a: q.at, z: q.until || pc, c: q.c }))
            .filter((q) => q.a < pc && q.z <= pc && q.z > q.a)
            .sort((x, y) => x.z - x.a - (y.z - y.a));
    if (arms.length) {
      let l = list.slice();
      let es = ends.slice();
      const inA = (q, f) => f >= q.a && f < q.z;
      let last = null;
      if (cur && arms.some((q) => q.z === pc)) {
        last = { from: pc - 1, S: cur.S, L: cur.L };
        l.push(last);
      }
      for (const q of arms) {
        const g = l.filter((x) => inA(q, x.from));
        if (g.length < 2) {
          continue;
        }
        const e = es.filter((r) => r.at > q.a && r.at <= q.z && (r.then ?? r.at) >= q.a);
        if (!e.length) {
          continue;
        }
        es = es.filter((r) => !e.includes(r));
        const c0 = g.includes(last) ? last : null;
        const o = meet(
          g.filter((x) => x !== c0),
          c0,
          e,
        );
        let i = o.S.length - 1;
        const S1 = o.S.slice();
        while (i >= 0 && S1[i].w) {
          i--;
        }
        if (i >= 0 && S1[i]?.e?.k === 'alt' && S1[i].e.c && !S1[i].e._w) {
          S1[i] = { ...S1[i], e: { ...S1[i].e, _w: q.c } };
        }
        const n = { from: Math.max(...g.map((x) => x.from)), S: S1, L: o.L };
        l = [...l.filter((x) => !g.includes(x)), n];
        if (c0) {
          last = n;
        }
      }
      if (l.length !== list.length + (last ? 1 : 0)) {
        l.sort((x, y) => x.from - y.from);
        const c1 = last;
        return meet(
          l.filter((x) => x !== c1),
          c1,
          es,
        );
      }
    }
    let rest = list.slice();
    const take = (f) => {
      const t = rest.filter(f);
      rest = rest.filter((x) => !f(x));
      let r = null;
      for (const x of t) {
        r = join2(r, x);
      }
      return r;
    };
    for (const r of ends.sort((a, b) => b.at - a.at)) {
      if (!cur && !rest.some((x) => x.from >= r.at)) {
        continue;
      }
      const inner = take((x) => x.from >= r.at && !(r.fr || []).includes(x.from));
      if (inner) {
        cur = cur ? join2(inner, cur) : inner;
      }
      if (!cur) {
        continue;
      }
      const o = r.els ? take((x) => x.from >= r.then && x.from < r.at) : take((x) => (r.fr || []).includes(x.from));
      if (o) {
        cur = r.els ? join2(o, cur, r.ft) : join2(cur, o, r.c);
      }
    }
    const o = take(() => true);
    return o ? (cur ? join2(o, cur) : o) : cur;
  };
  Object.assign(mx, { snap, tagged, join2, meet });
}

/** 繰り返しで変わる変数の検出と、スタックの操作を用意する。 */
function defineStack(mx) {
  const { c, m, s0, mk, each } = mx;

  // ループの中で代入する変数
  const loops = new Map();
  const sto = [];
  each(c, m, (op, at) => {
    const q = at - 1 - s0;
    let j = -1;
    if (op >= 54 && op <= 58) {
      j = c.view.getUint8(at);
    } else if (op >= 59 && op <= 78) {
      j = (op - 59) & 3;
    } else if (op === 132) {
      j = c.view.getUint8(at);
    }
    if (j >= 0) {
      sto.push([q, j]);
    }
    const t =
      (op >= 153 && op <= 168) || op === 198 || op === 199
        ? q + c.view.getInt16(at)
        : op === 200
          ? q + c.view.getInt32(at)
          : q + 1;
    if (t <= q) {
      const l = loops.get(t) || loops.set(t, { end: q, phi: new Map() }).get(t);
      l.end = Math.max(l.end, q);
    }
  });
  const header = (pc) => {
    const l = loops.get(pc);
    if (!l) {
      return;
    }
    for (const j of new Set(sto.filter(([q]) => q >= pc && q <= l.end).map((x) => x[1]))) {
      const x = mx.L[j];
      if (!x || x.w || x === U || !x.e) {
        continue;
      }
      const e = { k: 'alt', phi: 1, a: [x.e] };
      l.phi.set(j, e);
      mx.L[j] = { ...x, e };
    }
  };
  const back = (t) => {
    const l = loops.get(t);
    if (l) {
      for (const [j, e] of l.phi) {
        const x = mx.L[j]?.e;
        if (x && x !== e && !e.a.includes(x)) {
          if (e.a.length < 23) {
            e.a.push(x);
          } else if (e.a.length === 23) {
            e.a.push({ k: 'etc' });
          }
        }
      }
    }
  };
  // try の中で代入した値は、例外の処理から見ると、代入の前か後か決まらない
  const tries = (m.tr || []).map(([a, b, h]) => ({ a, b, h, L: null, st: new Map() }));
  const push = (x, w) => {
    mx.S.push(x || U);
    if (w) {
      mx.S.push(FILL);
    }
  };
  const pushT = (t, x) => {
    if (t !== 'V') {
      push(x || mk(t), wide(t));
    }
  };
  const pop = () => {
    const x = mx.S.pop() || U;
    return x.w ? mx.S.pop() || U : x;
  };
  const popRaw = () => mx.S.pop() || U;
  const popArgs = (ts) => {
    const a = new Array(ts.length);
    for (let i = ts.length - 1; i >= 0; i--) {
      a[i] = pop();
    }
    return a;
  };
  Object.assign(mx, { loops, header, back, tries, push, pushT, pop, popRaw, popArgs });
}

/** 分岐の条件を扱う。 */
function defineConditions(mx) {
  const { info, view, s0 } = mx;

  // 分岐の条件。[until まで有効, 条件]
  mx.regs = [];
  mx.term = null;
  const sw = [];
  mx.sw = sw;
  const neg = (c) =>
    !c
      ? null
      : c.k === 'not'
        ? c.a
        : c.k === 'cmp'
          ? { k: 'cmp', o: { '==': '!=', '!=': '==', '<': '>=', '>=': '<', '>': '<=', '<=': '>' }[c.o], a: c.a }
          : c.k === 'or'
            ? { k: 'and', a: c.a.map(neg) }
            : c.k === 'and'
              ? { k: 'or', a: c.a.map(neg) }
              : { k: 'not', a: c };
  const CMP = ['==', '!=', '<', '>=', '>', '<='];
  const ZERO = { k: 'c', v: 0 };
  const jcond = (o, x, y) => {
    if (o >= 153 && o <= 158) {
      if (x.t === 'Z') {
        return o === 153 ? neg(x.e) : x.e;
      }
      if (x.e?.k === 'calc' && x.e.n === 'cmp') {
        return { k: 'cmp', o: CMP[o - 153], a: x.e.a };
      }
      return { k: 'cmp', o: CMP[o - 153], a: [x.e, ZERO] };
    }
    if (o >= 159 && o <= 166) {
      return { k: 'cmp', o: CMP[o >= 165 ? o - 165 : o - 159], a: [x.e, y.e] };
    }
    return { k: 'cmp', o: o === 198 ? '==' : '!=', a: [x.e, { k: 'c', v: null }] };
  };
  const branch = (pc, next, T, jc) => {
    if (T <= pc) {
      return;
    }
    let ft = neg(jc);
    const or = mx.regs.filter((r) => r.until === next && !r.els);
    if (or.length) {
      mx.regs = mx.regs.filter((r) => !or.includes(r));
      ft = { k: 'or', a: [...or.map((r) => r.jc), ft] };
      jc = { k: 'and', a: [...or.map((r) => r.c), jc] };
    }
    mx.regs.push({
      until: T,
      c: ft,
      jc,
      at: next,
      fr: [pc, ...or.flatMap((r) => r.fr || [])],
      then: Math.min(next, ...or.map((r) => r.then ?? next)),
    });
  };
  // 満たさないと例外になる条件（gds）と、先に実行した呼び出しのうち、この位置で有効なもの
  mx.gact = [];
  info.gds = [];
  const gUntil = () => {
    let u = Infinity;
    for (const r of mx.regs) {
      if (r.c && !/^(hasNext|next)$/.test(r.c.n || r.c.a?.n || '')) {
        u = Math.min(u, r.until);
      }
    }
    return u;
  };
  const gAdd = (g) => {
    g.u = gUntil();
    g.i = info.gds.push(g) - 1;
    mx.gact = [...mx.gact, g];
  };
  const nowCs = () => {
    const l = mx.regs.filter((r) => r.c);
    l.g = mx.gact;
    return l;
  };
  info.ops.push = (o) => {
    o.c = nowCs();
    return Array.prototype.push.call(info.ops, o);
  };
  // 実行順の番号（画面の部品を組み立てる処理で使用する）
  info.muts.push = (...l) => {
    l.forEach((o) => (o.sq ??= mx.cx.sq++));
    return Array.prototype.push.apply(info.muts, l);
  };
  mx.p = s0;
  const i1 = (o) => view.getInt8(o);
  const i2 = (o) => view.getInt16(o);
  const i4 = (o) => view.getInt32(o);
  const b1 = (o) => view.getUint8(o);
  const b2 = (o) => view.getUint16(o);
  Object.assign(mx, { jcond, branch, gAdd, nowCs, i1, i2, i4, b1, b2 });
}

/** ローカル変数と、メソッド参照を扱う。 */
function defineStore(mx) {
  const { m, s0, tries, flow } = mx;

  // 文字列の switch：equals で比べた文字列と、変換後の番号の対応
  const strs = new Map();
  mx.ld = null;
  const store = (i, x, w) => {
    if (x?.e?.k === 'c' && typeof x.e.v === 'number' && mx.regs.length) {
      let c = mx.regs[mx.regs.length - 1].c;
      if (c?.k === 'cmp' && c.a.some((z) => z?.k === 'c' && z.v === 0) && c.o === '!=') {
        c = c.a.find((z) => z?.k === 'x');
      }
      if (c?.k === 'x' && c.n === 'equals' && c.r && c.a[0]?.k === 'c' && typeof c.a[0].v === 'string') {
        const q = strs.get(i) || strs.set(i, { r: c.r, m: {} }).get(i);
        if (q.r === c.r) {
          q.m[x.e.v] = c.a[0].v;
        }
      }
    }
    for (const t of tries) {
      if (t.L && mx.p - s0 >= t.a && mx.p - s0 < t.b && x?.e) {
        (t.st.get(i) || t.st.set(i, []).get(i)).push(x);
      }
    }
    mx.L[i] = x;
    if (w) {
      mx.L[i + 1] = FILL;
    }
    for (const r of mx.regs) {
      if (r.c?.k === 'case') {
        (r.set ||= new Set()).add(i);
      }
    }
  };
  // jOOQ や JDBC のメソッド参照。引数は、受け取った側が後から渡す
  const pending = [];
  const evalRef = (x, fill) => {
    x.done = 1;
    const d = parseDesc(x.r.d);
    const stat = x.op === 184;
    let cap = x.a.slice();
    let recv = null;
    const keep = mx.line;
    mx.line = x.line;
    if (!stat) {
      recv = cap.length ? cap.shift() : fill;
    }
    mx.external(
      x.r,
      x.op,
      d.a.map((t, i) => cap[i] || fill || U),
      recv,
      false,
    );
    mx.line = keep;
  };
  const flowTo = (val, v) => {
    if (val && (val.K || val.V)) {
      flow.push([val, v, m.id]);
    } else if (val?.der) {
      flow.push([DER, v, m.id]);
    }
  };
  Object.assign(mx, { strs, store, pending, evalRef, flowTo });
}

/** 引数の変更と、列への書き込みを扱う。 */
function defineFlow(mx) {
  const { m, info, flow } = mx;

  /** Map のキーの一覧から作った列の場合は、その Map を返す（values.keySet().stream().map(k -> field(name(k))) など）。 */
  function mapKeys(e) {
    for (let g = 0; e && g < 8; g++) {
      if (e.k !== 'x' || !/^java\/util\//.test(e.o)) {
        return null;
      }
      if (e.n === 'keySet') {
        return e.r;
      }
      e = e.r;
    }
    return null;
  }
  /** 引数で受け取ったレコードや一覧に値を設定した場合は、呼び出し元の値にも反映する。 */
  function mutate(x, ks, col) {
    if (!x || x === U || !ks.length) {
      return;
    }
    x.K = uni(x.K, new Set(ks));
    for (const v of x.V || []) {
      if (v.startsWith('P:')) {
        flow.push([{ K: new Set(ks) }, 'M:' + v.slice(2), m.id]);
        if (col) {
          col.pp = 1;
        }
      }
    }
  }
  /** 列への書き込み。列が引数などで渡される場合は、後で値の流れから求める。 */
  function wr(x, op, ins) {
    if (!x) {
      return;
    }
    const own = (x.C || []).map((q) => q.t + '.' + q.c);
    (x.C || []).forEach((q) => {
      q.w = op;
    });
    const k = x.K ? new Set([...x.K].filter((z) => z[0] === 'C' && !own.includes(z.slice(2)))) : null;
    if ((k && k.size) || x.V) {
      info.cws.push({ v: { K: k || undefined, V: x.V }, op, l: mx.line, t: ins });
    } else if (!own.length) {
      info.unk.push({ v: ins || U, op, l: mx.line });
    }
  }
  Object.assign(mx, { mapKeys, mutate, wr });
}

/** 値の決まらなかった参照を処理し、結果をまとめる。 */
function finishMethod(mx) {
  const { m, info, pending, evalRef, strJ } = mx;

  for (const x of pending) {
    if (!x.done) {
      evalRef(x, U);
    }
  }
  // Map の内容を写して返すだけのメソッドは、引数と同じ値とみなす
  if (
    strJ &&
    /^\(Ljava\/util\/Map;\)Ljava\/util\/\w*Map;$/.test(m.d) &&
    info.rets.length === 1 &&
    info.rets[0].e?.k === 'new' &&
    /^java\/util\//.test(info.rets[0].e.o) &&
    info.sites.some((q) => q.lam)
  ) {
    info.rets[0].e = { k: 'p', i: 0, n: m.pn?.[0] || '' };
  }
  return info;
}

/** すべてのメソッドを、結果が変わらなくなるまで解析する。 */
export function runSimulation(cx) {
  const {
    classes,
    opt,
    C_,
    tableOf,
    recOf,
    tabCols,
    tabName,
    hasCol,
    strJ,
    putT,
    statV,
    sinks,
    specQ,
    findDecl,
    canSpec,
    spec,
    flow,
    infos,
    errors,
    simulate,
  } = cx;

  // フレームワークから直接呼び出されるメソッドは、先に用意する
  for (const c of classes) {
    if (c.acc & 0x600 || /\$\d+$/.test(c.name) || !C_.has(c.sup)) {
      continue;
    }
    const act = /Action(Bean|Impl)?$/.test(c.name);
    for (let k = C_.get(c.sup), g = 0; k && g < 12; k = C_.get(k.sup), g++) {
      for (const q of k.methods.slice()) {
        if (
          canSpec(q) &&
          (/^(execute|perform|handleRequest|handleRequestInternal|onSubmit|formBackingObject|showForm|referenceData|processFormSubmission|doSubmitAction|doGet|doPost|doPut|doDelete|service|onModuleLoad|executeInternal)$/.test(
            q.n,
          ) ||
            q.anns.some((a) => /Mapping$|\/ws\/rs\/|UiHandler$/.test(a.t)) ||
            (act && q.acc & 1 && /^\(\)(V|Ljava\/lang\/String;)$/.test(q.d) && !/^(get|is|toString)/.test(q.n))) &&
          findDecl(c.name, q.n + q.d) === q
        ) {
          spec(c.name, q);
        }
      }
    }
  }
  if (strJ) {
    for (const c of classes) {
      if (
        tableOf.has(c.name) ||
        recOf.has(c.name) ||
        (opt.only && !opt.only.has(c.name)) ||
        !c.fields.some(
          (f) => f.acc & 8 && /^Lorg\/jooq\/(Field|TableField|Table|Condition|Name|SelectField);$/.test(f.d),
        )
      ) {
        continue;
      }
      const m = c.methods.find((x) => x.n === '<clinit>' && x.code);
      if (m) {
        try {
          infos.set(m.id, simulate(c, m));
        } catch {
          infos.delete(m.id);
        }
      }
    }
  }
  for (const c of classes) {
    if (tableOf.has(c.name) || recOf.has(c.name) || (opt.only && !opt.only.has(c.name))) {
      continue;
    }
    for (const m of c.methods) {
      if (m.code && !m.spec && !infos.has(m.id)) {
        try {
          infos.set(m.id, simulate(c, m));
        } catch (e) {
          errors.push({ id: m.id, c: c.name, l: m.lines[0]?.[1] || 1, m: String(e?.message || e) });
        }
      }
    }
  }
  let sq = 0;
  const runSpec = () => {
    for (; sq < specQ.length; sq++) {
      const m = specQ[sq];
      if (opt.only && !opt.only.has(m.o)) {
        continue;
      }
      try {
        infos.set(m.id, simulate(C_.get(m.spec.o), m, m.o !== m.spec.o ? m.o : undefined));
      } catch (e) {
        errors.push({ id: m.id, c: m.spec.o, l: m.lines[0]?.[1] || 1, m: String(e?.message || e) });
      }
    }
  };
  runSpec();
  if (sinks.size) {
    // 引数をそのまま別のメソッドに渡す場合も、テーブル名を受け取る引数とみなす
    for (let go = true, g = 0; go && g < 12; g++) {
      go = false;
      for (const [x, v] of flow) {
        const k = sinks.get(v);
        if (!k) {
          continue;
        }
        for (const q of x.V || []) {
          if (q.startsWith('P:') && !sinks.has(q)) {
            sinks.set(q, k);
            go = true;
          }
        }
      }
    }
    const re = new Set();
    for (const [x, v, id] of flow) {
      if (id && sinks.get(v) === 'T' && x.K && [...x.K].some((z) => z.startsWith('S:'))) {
        re.add(id);
      }
    }
    cx.sinkOn = true;
    const own = new Map();
    for (const c of classes) {
      for (const m of c.methods) {
        if (re.has(m.id) && m.n !== '<clinit>') {
          own.set(m.id, [c, m]);
        }
      }
    }
    for (let i = flow.length - 1; i >= 0; i--) {
      if (own.has(flow[i][2])) {
        flow.splice(i, 1);
      }
    }
    for (const [id, [c, m]] of own) {
      try {
        infos.set(id, m.spec ? simulate(C_.get(m.spec.o), m, m.o !== m.spec.o ? m.o : undefined) : simulate(c, m));
      } catch (e) {
        errors.push({ id, c: c.name, l: m.lines[0]?.[1] || 1, m: String(e?.message || e) });
      }
    }
    runSpec();
  }
  // 条件だけを組み立てるメソッドなど、文の中で決まらない列は、同じクラスで使うテーブルから求める
  if (strJ) {
    const by = new Map();
    const top = (id) => id.slice(0, id.indexOf('.')).replace(/\$.*$/, '');
    for (const [id, i] of infos) {
      if (i.tbs) {
        const k = top(id);
        by.set(k, join(by.get(k), i.tbs));
      }
    }
    for (const [id, i] of infos) {
      for (const q of i.pf || []) {
        if (q.t) {
          continue;
        }
        const l = [
          ...new Set(
            (by.get(top(id)) || []).filter((x) => x.t && (!q.al || x.a === q.al) && hasCol(x.t, q.c)).map((x) => x.t),
          ),
        ];
        if (l.length === 1) {
          putT(q, l[0]);
        } else if (!q.al && !l.length) {
          const g = [...tabCols].filter(([, c]) => c.has(q.c));
          if (g.length === 1) {
            putT(q, tabName.get(g[0][0]));
          }
        }
      }
      for (const q of i.pf || []) {
        if (!q.t && q.e) {
          q.e.t = q.al || '';
        }
      }
      if (i.pf) {
        i.cols = i.cols.filter((q) => q.t);
      }
    }
    for (const x of statV.values()) {
      for (const q of x.pf || []) {
        if (!q.t && q.e && !q.e.t) {
          q.e.t = q.al || '';
        }
      }
    }
  }
}

/** 変数へ流れる値を伝え、結果をまとめる。 */
export function solveFlow(cx) {
  const {
    entOf,
    C_,
    isSub,
    mIndex,
    tableOf,
    jooqTables,
    recOf,
    recCol,
    strJ,
    findDecl,
    targets,
    swm,
    statics,
    flow,
    infos,
    errors,
  } = cx;

  // 変数へ流れる値を、変化がなくなるまで伝える
  const vars = new Map();
  const out = new Map();
  const work = new Set();
  const add = (v, k) => {
    let s = vars.get(v);
    if (!s) {
      vars.set(v, (s = new Set()));
    }
    if (s.size >= CAP || s.has(k)) {
      return false;
    }
    s.add(k);
    return true;
  };
  for (const [val, v] of flow) {
    if (val.K) {
      for (const k of val.K) {
        if (k.length < 20000 && add(v, k)) {
          work.add(v);
        }
      }
    }
    if (val.V) {
      for (const s of val.V) {
        if (s !== v) {
          (out.get(s) || out.set(s, new Set()).get(s)).add(v);
        }
      }
    }
  }
  while (work.size) {
    const v = work.values().next().value;
    work.delete(v);
    for (const t of out.get(v) || []) {
      for (const k of vars.get(v)) {
        if (add(t, k)) {
          work.add(t);
        }
      }
    }
  }
  const solve = (x) => {
    if (!x) {
      return { k: [], via: false };
    }
    const k = new Set(x.K || []);
    let via = false;
    for (const v of x.V || []) {
      for (const q of vars.get(v) || []) {
        if (!k.has(q)) {
          k.add(q);
          via = true;
        }
      }
    }
    return { k: [...k], via };
  };

  return {
    strJ,
    errors,
    statics,
    swm,
    recOfT: entOf,
    recCol,
    classes: C_,
    infos,
    tableOf,
    recOf,
    jooqTables,
    solve,
    targets,
    findDecl,
    isSub,
    mIndex,
  };
}
