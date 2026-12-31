// 設定値の追跡。API などを起点に呼び出しをたどり、カラムに設定する値と条件を求める。
import { callMethods } from './calls.js';
import { ALK, ETC, LOOP, MAX_NEST, NIL, UN, addends, alts, cv, fixed, hasLoop, nPar } from './common.js';
import { fieldMethods } from './fields.js';
import { moveMethods } from './moves.js';
import { rangeMethods } from './range.js';
import { reachMethods } from './reach.js';
import { recordMethods } from './records.js';
import { responseMethods } from './response.js';
import { textMethods } from './text.js';

export class Values {
  constructor(v, names) {
    this.v = v;
    this.x = v.x;
    this.names = names;
    this.fid = 0;
    this.nest = 0;
    this.docs = new Map();
  }

  frame(m, a, th, el) {
    return { id: ++this.fid, m, a: a || [], th, el, memo: new Map() };
  }

  /** 条件の式。後から設定した値ではなく、判定した時点の値で評価する。 */
  conds(l, fr, d = 0) {
    if (!l.length) {
      return [];
    }
    const k = this.raw;
    this.raw = 1;
    try {
      return l.map((j) => this.E(j, fr, d));
    } finally {
      this.raw = k;
    }
  }

  // ---------- 式の評価 ----------
  E(i, fr, d = 0) {
    if (i == null || i < 0) {
      return UN;
    }
    const mk = this.raw ? -2 - i : i;
    const c = fr.memo.get(mk);
    if (c) {
      return c;
    }
    // d は、別の呼び出しの値を調べるときに小さい値から数え直すため、入れ子の全体の深さも制限する
    if (d > 60 || this.nest > MAX_NEST || --this.budget < 0) {
      return UN;
    }
    fr.memo.set(mk, UN);
    let r;
    this.nest++;
    try {
      r = this.e1(this.x[i], fr, d + 1, i) || UN;
    } finally {
      this.nest--;
    }
    if (ALK.has(this.x[i][0])) {
      r = this.alias(r, i, fr);
    }
    fr.memo.set(mk, r);
    return r;
  }

  e1(n, fr, d, i) {
    const E = (j) => this.E(j, fr, d);
    const L = (l) => l.map(E);
    switch (n[0]) {
      case 'c':
        return { k: 'c', v: n[1] };
      case 'T':
        return { k: 'T', t: n[1] };
      case 'cls':
        return { k: 'cls', o: n[1] };
      case 'ses':
        return { k: 'ses', n: n[1], lb: n[2] };
      case 'rq':
        return { k: 'req', s: n[1], p: n[2] };
      case 'wdg':
        return { k: 'wid', n: n[1] };
      case 'us': {
        const y = E(n[1]);
        const z = cv(y);
        return z.k === 'obj' ? { ...z, eu: 1 } : y;
      }
      case 'ix':
        return this.ixv(E(n[2]), n[1]);
      case 'q':
        return { k: 'q', t: n[1], c: n[2] };
      case 'p':
        return (
          fr.a[n[1]] ||
          (fr.el && fr.a.length <= n[1]
            ? fr.el.key && n[1] === fr.a.length && nPar(fr.m) >= n[1] + 2
              ? fr.el.key
              : fr.el
            : { k: 'par', n: n[2] })
        );
      case 'this':
        return fr.th || { k: 'this' };
      case 's': {
        const k = n[1] + '.' + n[2];
        if (k in this.v.en) {
          return { k: 's', o: n[1], n: n[2], j: this.v.en[k] };
        }
        const s = this.v.st[k];
        if (s !== undefined) {
          const f = (this.sf ??= this.frame('', []));
          const r = this.E(s, f, d);
          if (r.k !== '?') {
            return r;
          }
        }
        return { k: 's', o: n[1], n: n[2] };
      }
      case 'f':
        return this.field(E(n[3]), n[2], n[1]);
      case 'g':
        return this.col(E(n[3]), n[1], n[2], n[4]);
      case 'nm': {
        const r = this.row(E(n[1]));
        return r ? { ...r, nm: n[2], mp: n[3], all: r.all || n[4], jd: n[5] } : UN;
      }
      case 'P':
        return UN;
      case 'etc':
        return ETC;
      case 'arr':
        if (n[2]) {
          return NIL;
        }
        return n[1].length ? { k: 'arr', a: L(n[1]) } : { k: 'obj', x: i, fr, b: null, pr: null, o: 'java/util/Array' };
      case 'new':
        if (/^java\/(util\/(Date|GregorianCalendar)|sql\/(Date|Timestamp|Time))$/.test(n[1])) {
          return n[2].length ? E(n[2][0]) : { k: 'now' };
        }
        return this.v.cls?.[n[1]] && !(n[1] in this.v.recs)
          ? { k: 'obj', x: i, fr, o: n[1], id: n[3], a: L(n[2]) }
          : /^java\/util\/|MapSqlParameterSource$/.test(n[1])
            ? {
                k: 'obj',
                x: i,
                fr,
                b: n[2].length === 1 ? E(n[2][0]) : null,
                pr: n[2].length === 2 ? L(n[2]) : null,
                o: n[1],
              }
            : this.v.x && /\/tables\/records\//.test(n[1])
              ? { k: 'obj', x: i, fr, o: n[1] }
              : this.rec(n[1], L(n[2]), n[3], d);
      case 'calc': {
        const a = L(n[2]);
        return a.length === 1 && n[1] === '-' && a[0].k === 'c'
          ? { k: 'c', v: -a[0].v }
          : a.length === 2 &&
              n[1] === '+' &&
              cv(a[0]).k === 'acc' &&
              cv(a[0]).a.length === 1 &&
              cv(a[1]).k === 'c' &&
              cv(cv(a[0]).a[0]).v === cv(a[1]).v
            ? a[0]
            : { k: 'calc', n: n[1], a };
      }
      case 'cat':
        return { k: 'cat', r: n[1], a: L(n[2]) };
      case 'alt': {
        if (n[3]) {
          return this.phi(n, i, fr, d);
        }
        if (n[4]) {
          const l = n[2].filter((j, q) => n[4][q] < 0 || fixed(E(n[4][q])) !== false);
          return alts(L(l.length ? l : n[2]));
        }
        const a = L(n[2]);
        if (n[1] >= 0) {
          const c = E(n[1]);
          const [x, y] = a;
          if (
            this.v.py &&
            (cv(x) === cv(y) ||
              (cv(x).k === 'req' && cv(y).k === 'req' && cv(x).s === cv(y).s && cv(x).p.join() === cv(y).p.join()))
          ) {
            return x;
          }
          if (x.k === 'c' && y.k === 'c' && x.v === 1 && y.v === 0) {
            return c;
          }
          if (x.k === 'c' && y.k === 'c' && x.v === 0 && y.v === 1) {
            return { k: 'not', a: c };
          }
          const z = fixed(c);
          if (z !== null) {
            return z ? x : y;
          }
          return { k: 'alt', c, a };
        }
        return alts(a);
      }
      case 'lam':
        return { k: 'lam', id: n[1], cap: L(n[2]), o: n[3], n: n[4], inst: n[5], nw: n[6], g: n[7], cid: n[8] };
      case 'el':
        return this.content(E(n[1]), d);
      case 'sel': {
        const r = this.row(E(n[2]));
        return r?.sel?.[n[1]] ? this.pick(r, r.sel[n[1]]) : UN;
      }
      case 'm':
        return this.call(n[1], E(n[2]), L(n[3]), d);
      case 'x': {
        const o = n[3] >= 0 ? E(n[3]) : null;
        const y = this.ext(n[1], n[2], o, L(n[4]), d, i, fr);
        return this.fl && n[2] === 'map' && n[1] === 'java/util/Optional' && o?.k === 'm' && o.v
          ? { k: 'm', id: o.id, r: o.r, a: o.a, v: y, mp: 1 }
          : y;
      }
      case 'not':
        return { k: 'not', a: E(n[1]) };
      case 'cmp':
        return { k: 'cmp', o: n[1], a: L(n[2]) };
      case 'and':
      case 'or':
        return { k: n[0], a: L(n[1]) };
      case 'is':
        return { k: 'is', o: n[1], a: E(n[2]) };
      case 'case': {
        const e = E(n[1]);
        const q = this.x[n[1]];
        let nm = (v) => v;
        if (q?.[0] === 'x' && q[3] >= 0 && this.x[q[3]]?.[0] === 's') {
          const t = this.v.sw[this.x[q[3]][1] + '.' + this.x[q[3]][2]];
          if (t) {
            nm = (v) => t[v] || v;
            const o = this.x[q[4][0]];
            const sj = o?.[0] === 'x' ? E(o[3]) : e;
            return { k: 'case', e: sj, v: n[2]?.map(nm), x: n[3]?.map(nm) };
          }
        }
        return { k: 'case', e, v: n[2], x: n[3] };
      }
      default:
        return UN;
    }
  }

  /** ループの中で変わる変数。初期値と、ループの中で代入する値をまとめる。 */
  phi(n, i, fr, d) {
    const on = (fr.ph ??= new Set());
    if (on.has(i)) {
      return LOOP;
    }
    if (on.size > 3) {
      return UN;
    }
    const keep = fr.memo;
    on.add(i);
    fr.memo = new Map([...on].map((j) => [j, LOOP]));
    const a = n[2].map((j) => this.E(j, fr, d));
    fr.memo = keep;
    on.delete(i);
    const l = [];
    const ad = [];
    const put = (e, k = 0) => {
      const y = cv(e);
      if (y === LOOP || y.k === 'loop') {
        return;
      }
      if (y.k === 'alt' && k < 8) {
        y.a.forEach((x) => put(x, k + 1));
        return;
      }
      const z = addends(e);
      if (!z) {
        if (!l.includes(e)) {
          l.push(e);
        }
      } else {
        for (const x of z) {
          if (!ad.includes(x)) {
            ad.push(x);
          }
        }
      }
    };
    for (const e of a) {
      const y = cv(e);
      if (y.k === 'alt' && !hasLoop(y)) {
        l.push(e);
      } else {
        put(e);
      }
    }
    return ad.length ? { k: 'acc', i: alts(l), a: ad } : alts(l);
  }
}

Object.assign(
  Values.prototype,
  fieldMethods,
  callMethods,
  recordMethods,
  reachMethods,
  rangeMethods,
  moveMethods,
  responseMethods,
  textMethods,
);
