// 画面の URL と、画面の経路の照合。

const parts = (u) =>
  u
    .replace(/(.)\/$/, '$1')
    .split('/')
    .slice(1);
/** 実行時に決まる部分を含むか。 */
const wild = (s) => /[{*]/.test(s);

/** 経路のある画面の一覧から、URL に対応する画面を求める関数を作る。 */
export function routeFinder(nodes) {
  const pages = nodes
    .filter((x) => x.k === 'page' && x.route && !/\*$/.test(x.route))
    .map((x) => ({ n: x, s: x.route.split('/').slice(1) }));
  return (u) => {
    const us = parts(u);
    let b = null;
    let bs = -1;
    for (const p of pages) {
      if (p.s.length !== us.length) {
        continue;
      }
      let sc = 0;
      const ok = p.s.every((x, q) => {
        if (x[0] === ':') {
          sc += wild(us[q]) ? 2 : 1;
          return true;
        }
        if (x === us[q]) {
          sc += 3;
          return true;
        }
        return false;
      });
      if (ok && sc > bs) {
        b = p.n;
        bs = sc;
      }
    }
    return b;
  };
}
