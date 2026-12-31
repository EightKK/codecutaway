// 値の追跡で共通に使う、式の作成と判定。

export const S = (o) => (o || '').split('/').pop().replace(/\$/g, '.');
export const UN = { k: '?' };
/** 式の評価の、入れ子の深さの上限。Web Worker のスタックの上限を超えないようにする。 */
export const MAX_NEST = 300;
/** 後から属性を設定される可能性のある値を返す式の種類。 */
export const ALK = new Set(['m', 'p', 'x', 'el', 'nm', 'f', 'sel', 'alt']);
export const jq = (o) => o.startsWith('org/jooq/') || /\/jooq\/tables\//.test(o);
export const snake = (n) => n.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
export const SAME = new Set([
  'stream',
  'parallelStream',
  'toList',
  'iterator',
  'listIterator',
  'next',
  'previous',
  'findFirst',
  'findAny',
  'getFirst',
  'getLast',
  'sorted',
  'distinct',
  'limit',
  'skip',
  'filter',
  'peek',
  'boxed',
  'values',
  'entrySet',
  'getValue',
  'keySet',
  'reversed',
  'subList',
  'orElseThrow',
  'toArray',
  'removeFirst',
  'poll',
  'element',
  'takeWhile',
  'dropWhile',
  'iterate',
  'descendingIterator',
  'first',
  'last',
  'asLongStream',
]);
export const UNBOX =
  /^(longValue|intValue|shortValue|doubleValue|booleanValue|floatValue|byteValue|charValue|getAsLong|getAsInt|getAsDouble)$/;
export const TERM =
  /^(fetch|fetchOne|fetchSingle|fetchOptional|fetchAny|fetchInto|fetchOneInto|fetchSingleInto|fetchOptionalInto|fetchAnyInto|fetchLazy|fetchStream|fetchStreamInto|fetchSet|stream|collect|iterator|fetchArray|fetchOneRecord|fetchOneMap|fetchSingleMap|fetchOptionalMap|fetchAnyMap|fetchMaps|intoMap|intoMaps)$/;
/** 要素がないことが分かっている一覧の要素。「不明」とは区別する。 */
export const NIL = { k: 'arr', a: [], nil: 1 };
export const EMP = { k: '?', none: 1 };
export const ETC = { k: '?', none: 1, more: 1 };
export const alts = (l) => {
  const o = [];
  for (const e of l) {
    if (!e) {
      continue;
    }
    for (const x of e.k === 'alt' && !e.c ? e.a : [e]) {
      if (!o.includes(x)) {
        o.push(x);
      }
    }
  }
  return o.length === 1 ? o[0] : o.length ? { k: 'alt', a: o.length > 60 ? [...o.slice(0, 59), ETC] : o } : UN;
};
/** 検索の結果など、NULL の可能性がある値。 */
export const mayb = (e) => {
  const y = cv(e);
  return ['s', 'cat', 'new', 'acc', 'now', 'gen'].includes(y?.k) ? { ...y, mb: 1 } : e;
};
/** ループの前回の値。 */
export const LOOP = { k: 'loop' };
/** ループの中で前回の値に加算している場合は、加算する値を返す。 */
export const hasLoop = (e, d = 0) => {
  const y = cv(e);
  return y?.k === 'loop' || (y?.k === 'alt' && d < 8 && y.a.some((x) => hasLoop(x, d + 1))) || !!addends(e);
};
export const addends = (e, d = 0) => {
  const y = cv(e);
  if (!y || d > 6) {
    return null;
  }
  if (y === LOOP) {
    return [];
  }
  if (y.k === 'calc' && y.n === '+') {
    for (const [p, q] of [
      [0, 1],
      [1, 0],
    ]) {
      const l = addends(y.a[p], d + 1);
      if (l) {
        return [...l, y.a[q]];
      }
    }
    return null;
  }
  if (y.k === 'x' && y.r) {
    const l = /^(add|plus|setScale|stripTrailingZeros)$/.test(y.n) && addends(y.r, d + 1);
    return l ? (/^(add|plus)$/.test(y.n) && y.a.length === 1 ? [...l, y.a[0]] : l) : null;
  }
  if (y.k === 'alt') {
    let o = null;
    for (const z of y.a) {
      const l = addends(z, d + 1);
      if (l) {
        o = [...(o || []), ...l];
      }
    }
    return o;
  }
  return null;
};
/** AOP・イベントで呼び出すメソッドの引数。 */
export const joinArgs = (id) =>
  (/\((.*)\)/.exec(id)?.[1].match(/\[*(L[^;]*;|[BCDFIJSZ])/g) || []).map((t) =>
    /JoinPoint;$/.test(t)
      ? { k: 'ses', n: '', lb: '呼び出したメソッド' }
      : t[0] === 'L'
        ? {
            k: 'ses',
            n: '',
            lb: /^Lpy\//.test(t) ? t.slice(4, -1) : /Event;$/.test(t) ? 'イベント' : t.slice(1, -1).split(/[/$]/).pop(),
          }
        : { k: 'par', n: '' },
  );
export const nPar = (id) => (/\((.*)\)/.exec(id)?.[1].match(/\[*(L[^;]*;|[BCDFIJSZ])/g) || []).length;
/** 「…がない場合は」のように、述語に続けて条件の文を作る。 */
export const WHEN = (t) =>
  t +
  (/[\w)]$/.test(t) ? ' ' : '') +
  (/(ない|ある|空|むか|含む|否)$/.test(t) && !/空$/.test(t) ? '場合は' : 'の場合は');
/** 属性の変更を求めている途中の目印。 */
export const PL = [];
/** 自分自身への加算を、累計にまとめる。 */
export const tally = (l, init) => {
  const ad = [];
  const rest = [];
  for (const e of l) {
    const z = addends(e);
    if (z) {
      for (const x of z) {
        if (!ad.includes(x)) {
          ad.push(x);
        }
      }
    } else {
      rest.push(e);
    }
  }
  return ad.length
    ? { k: 'acc', i: alts(init ? [init, ...rest] : rest.length ? rest : [{ k: 'c', v: 0 }]), a: ad }
    : null;
};
/** 定数だけの条件は、結果が決まる。 */
export const fixed = (c) => {
  c = cv(c);
  if (!c) {
    return null;
  }
  if (c.k === 'not') {
    const v = fixed(c.a);
    return v === null ? null : !v;
  }
  if (c.k === 'c') {
    return typeof c.v === 'boolean' ? c.v : c.v === 1 ? true : c.v === 0 ? false : null;
  }
  if (c.k === 'and' || c.k === 'or') {
    const l = c.a.map(fixed);
    const s = c.k === 'or';
    return l.includes(s) ? s : l.every((x) => x === !s) ? !s : null;
  }
  if (c.k === 'case') {
    const e = cv(c.e);
    if (e?.k !== 's' || e.j === undefined) {
      return null;
    }
    return c.v ? c.v.includes(e.n) : !(c.x || []).includes(e.n);
  }
  if (c.k === 'x' && c.n === 'equals' && c.r && c.a.length === 1) {
    c = { k: 'cmp', o: '==', a: [c.r, c.a[0]] };
  }
  if (c.k !== 'cmp' || !c.a) {
    return null;
  }
  const [x, y] = c.a.map(cv);
  const eq = c.o === '==' ? 1 : c.o === '!=' ? 0 : -1;
  if (!x || !y) {
    return null;
  }
  if (x.k === 's' && y.k === 's' && x.j !== undefined && y.j !== undefined && eq >= 0) {
    return (x.o === y.o && x.n === y.n) === !!eq;
  }
  if ((x.mb && x.k === 'c') || (y.mb && y.k === 'c')) {
    return null;
  }
  if (x.k === 'c' && y.k === 'c') {
    if (
      eq >= 0 &&
      typeof x.v !== typeof y.v &&
      [x.v, y.v].some((z) => typeof z === 'boolean') &&
      [x.v, y.v].some((z) => z === 0 || z === 1)
    ) {
      return (+x.v === +y.v) === !!eq;
    }
    if (eq >= 0 && (x.v === null || y.v === null || typeof x.v === typeof y.v)) {
      return (x.v === y.v) === !!eq;
    }
    if (typeof x.v === 'number' && typeof y.v === 'number') {
      return { __proto__: null, '<': x.v < y.v, '>': x.v > y.v, '<=': x.v <= y.v, '>=': x.v >= y.v }[c.o] ?? null;
    }
    return null;
  }
  if (
    y.k === 'c' &&
    y.v === null &&
    eq >= 0 &&
    !x.mb &&
    ['s', 'now', 'cat', 'new', 'gen', 'ctx', 'acc'].includes(x.k)
  ) {
    return !eq;
  }
  return null;
};
export const cv = (e) => (e?.k === 'm' && e.v ? cv(e.v) : e);

export function unionRange(a, b) {
  const neg = (r) => ({ n: 1 - r.n, s: r.s });
  return neg(bothRange(neg(a), neg(b)));
}

export function bothRange(a, b) {
  if (!a) {
    return b;
  }
  if (!b) {
    return a;
  }
  if (a.n && b.n) {
    return { n: 1, s: new Set([...a.s, ...b.s]) };
  }
  if (!a.n && !b.n) {
    return { n: 0, s: new Set([...a.s].filter((x) => b.s.has(x))) };
  }
  const [p, m] = a.n ? [b, a] : [a, b];
  return { n: 0, s: new Set([...p.s].filter((x) => !m.s.has(x))) };
}
