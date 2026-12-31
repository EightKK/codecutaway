// 分岐の合流点での、値の統合。

export const wide = (t) => t === 'J' || t === 'D';
export const U = Object.freeze({ u: 1 });
export const FILL = Object.freeze({ u: 1, w: 1 });
export const CAP = 240;
export const DER = { K: new Set(['D:']) }; // 副問い合わせなど、テーブルそのものではない値
export const uni = (a, b) => {
  if (!a || !a.size) {
    return b;
  }
  if (!b || !b.size) {
    return a;
  }
  if (a === b) {
    return a;
  }
  const s = new Set(a);
  for (const x of b) {
    if (s.size >= CAP) {
      break;
    }
    s.add(x);
  }
  return s;
};
// 三項演算子などで合流する値。直前に決まった条件があれば添える
export let mergeCond = null;
/** mergeCond を変更する（ほかのモジュールからは直接代入できないため）。 */
export function setMergeCond(value) {
  mergeCond = value;
}
const capAlt = (l) => (l.length > 24 ? [...l.slice(0, 23), { k: 'etc' }] : l);
const alt = (x, y) => {
  if (!x) {
    return y;
  }
  if (!y || x === y) {
    return x;
  }
  const l = [...(x.k === 'alt' && !x.c && !x.phi ? x.a : [x]), ...(y.k === 'alt' && !y.c && !y.phi ? y.a : [y])];
  return mergeCond ? { k: 'alt', c: mergeCond, a: [x, y] } : { k: 'alt', a: capAlt([...new Set(l)]) };
};
const mergeE = (a, b) => (a?.e !== b?.e ? alt(a?.e, b?.e) : a?.e);
export const merge = (a, b) => {
  if (a === b || !b || b === U) {
    return a || U;
  }
  if (!a || a === U) {
    return b;
  }
  if (a.w || b.w) {
    return a;
  }
  return {
    t: a.t === b.t ? a.t : undefined,
    K: uni(a.K, b.K),
    V: uni(a.V, b.V),
    lam: a.lam || b.lam,
    ins: uni(a.ins, b.ins),
    der: a.der || b.der,
    KS: uni(a.KS, b.KS),
    C: a.C && b.C && a.C !== b.C ? [...new Set([...a.C, ...b.C])].slice(0, 80) : a.C || b.C,
    iop: a.iop || b.iop,
    sa: a.sa || b.sa,
    e: mergeE(a, b),
    rec: a.rec || b.rec,
    nr: a.nr && b.nr,
    lo: a.lo && b.lo,
    st: a.st === b.st ? a.st : undefined,
    fl: a.fl === b.fl ? a.fl : undefined,
    ...(a.pf || b.pf ? { pf: join(a.pf, b.pf) } : {}),
    ...(a.tb || b.tb ? { tb: join(a.tb, b.tb) } : {}),
    ...(a.nm && a.nm === b.nm ? { nm: a.nm } : {}),
  };
};
export const join = (a, b) => (!a?.length ? b : !b?.length || a === b ? a : [...new Set([...a, ...b])].slice(0, 200));
