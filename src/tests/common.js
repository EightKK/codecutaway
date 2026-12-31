// テストコードの解析で共通に使う、URL と API の照合。

export const simple = (n) => n.split('/').pop().replace(/\$/g, '.');
export const uniq = (l) => [...new Set(l)];
export const Q = '{?}';
export const W = '{x}';
export const cross = (a, b) => {
  const o = [];
  for (const x of a) {
    for (const y of b) {
      if (o.length < 40) {
        o.push(x + y);
      }
    }
  }
  return o;
};

// ---------- URL の対応付け ----------
export const wild = (s) => /[{*]/.test(s);
export const segRe = (s) =>
  new RegExp(
    '^' +
      s
        .split(/\{[^}]*\}/)
        .map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*') +
      '$',
  );
export const pathOf = (u) =>
  u
    .replaceAll(Q, W)
    .replace(/^(https?|lb|ws):\/\/[^/]*/, '')
    .replace(/^\{x\}(?=\/)/, '')
    .split(/[?#]/)[0]
    .replace(/\{x\}(?=\{x\})/g, '')
    .replace(/\/{2,}/g, '/')
    .replace(/(.)\/$/, '$1');
/** URL に一致する API。同じ評価のものが複数ある場合は、すべて返す。 */
export function matcher(eps, ctx) {
  const go = (p, m) => {
    const us = p.split('/').slice(1);
    if (!us.length || !us.some((s) => s && !wild(s))) {
      return [];
    }
    let best = [];
    let bs = 0;
    for (const e of eps) {
      if (e.segs.length !== us.length || (m !== 'ANY' && e.m !== 'ANY' && e.m !== m)) {
        continue;
      }
      let sc = 0;
      let lit = 0;
      let ok = true;
      for (let i = 0; i < us.length && ok; i++) {
        const a = e.segs[i];
        const b = us[i];
        const ew = wild(a);
        const uw = wild(b);
        if (!ew && !uw) {
          ok = a === b;
          sc += 3;
          lit++;
        } else if (ew && uw) {
          sc += 2;
        } else if (ew) {
          ok = segRe(a.replace(/\{[^}]*\}/g, '{x}')).test(b);
          sc += 1;
        } else {
          ok = segRe(b).test(a);
          sc += b === W ? 0.1 : 1;
        }
      }
      if (!ok || !lit) {
        continue;
      }
      if (sc > bs + 1e-6) {
        bs = sc;
        best = [e];
      } else if (Math.abs(sc - bs) < 1e-6) {
        best.push(e);
      }
    }
    return best;
  };
  return (u, m = 'ANY') => {
    const p = pathOf(u);
    if (!p.startsWith('/')) {
      return [];
    }
    let r = go(p, m);
    if (!r.length && ctx && p.startsWith(ctx + '/')) {
      r = go(p.slice(ctx.length), m);
    } else if (!r.length && ctx) {
      r = go(ctx + p, m);
    }
    return r;
  };
}
