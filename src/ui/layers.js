// 依存関係図の配置の計算。循環を検出し、依存の向きに沿って要素を列に並べる。

/** 強連結成分。互いに到達できる要素に、同じ番号を付けて返す。edges は [接続元, 接続先] の番号の一覧。 */
export function components(n, edges) {
  const out = Array.from({ length: n }, () => []);
  for (const [s, t] of edges) {
    out[s].push(t);
  }
  const comp = new Int32Array(n).fill(-1);
  const order = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const stack = [];
  let count = 0;
  let time = 0;
  for (let root = 0; root < n; root++) {
    if (order[root] >= 0) {
      continue;
    }
    const work = [[root, 0]];
    while (work.length) {
      const top = work[work.length - 1];
      const [v] = top;
      if (!top[1]) {
        order[v] = low[v] = time++;
        stack.push(v);
      }
      if (top[1] < out[v].length) {
        const w = out[v][top[1]++];
        if (order[w] < 0) {
          work.push([w, 0]);
        } else if (comp[w] < 0) {
          low[v] = Math.min(low[v], order[w]);
        }
        continue;
      }
      if (!out[v].length) {
        top[1] = 1;
      }
      work.pop();
      if (work.length) {
        const [p] = work[work.length - 1];
        low[p] = Math.min(low[p], low[v]);
      }
      if (low[v] === order[v]) {
        let w;
        do {
          w = stack.pop();
          comp[w] = count;
        } while (w !== v);
        count++;
      }
    }
  }
  return comp;
}

/** 逆向きの接続が少なくなる順序を求める。edges は [接続元, 接続先, 重み] の一覧。 */
export function orderCycle(ids, edges) {
  const left = new Set(ids);
  const head = [];
  const tail = [];
  while (left.size) {
    const o = new Map([...left].map((i) => [i, [0, 0]]));
    for (const [s, t, w] of edges) {
      if (left.has(s) && left.has(t)) {
        o.get(s)[0] += w;
        o.get(t)[1] += w;
      }
    }
    const sinks = [...o].filter(([, [a]]) => !a).map(([i]) => i);
    const next = sinks.length ? sinks : [[...o].sort((a, b) => b[1][0] - b[1][1] - (a[1][0] - a[1][1]))[0][0]];
    for (const i of next) {
      left.delete(i);
      if (sinks.length) {
        tail.unshift(i);
      } else {
        head.push(i);
      }
    }
  }
  return [...head, ...tail];
}

/**
 * 要素を列に並べる。edges は [接続元, 接続先, 重み] の一覧。
 * 戻り値の x は列の番号、y は縦の位置（中央）。paths は接続ごとの通過点 [[列, 縦の位置], …]。
 */
export function layered(n, edges, { height = 48, gap = 14 } = {}) {
  const comp = components(n, edges);
  const inside = new Map();
  for (const e of edges) {
    if (comp[e[0]] === comp[e[1]]) {
      (inside.get(comp[e[0]]) || inside.set(comp[e[0]], []).get(comp[e[0]])).push(e);
    }
  }
  const rank = new Int32Array(n);
  for (const l of inside.values()) {
    orderCycle([...new Set(l.flatMap(([s, t]) => [s, t]))], l).forEach((i, k) => {
      rank[i] = k;
    });
  }
  // 循環の中の逆向きの接続を反転し、循環のないグラフにする
  const dag = edges.map(([s, t]) => (comp[s] === comp[t] && rank[s] > rank[t] ? [t, s, 1] : [s, t, 0]));
  const out = Array.from({ length: n }, () => []);
  const inn = Array.from({ length: n }, () => []);
  for (const [s, t] of dag) {
    out[s].push(t);
    inn[t].push(s);
  }
  const col = new Int32Array(n);
  const rest = Int32Array.from(inn, (l) => l.length);
  const queue = [...rest.keys()].filter((i) => !rest[i]);
  for (const v of queue) {
    for (const w of out[v]) {
      col[w] = Math.max(col[w], col[v] + 1);
      if (!--rest[w]) {
        queue.push(w);
      }
    }
  }
  // 依存元がない要素は、依存先の隣の列に置く
  for (let v = 0; v < n; v++) {
    if (!inn[v].length && out[v].length) {
      col[v] = Math.min(...out[v].map((w) => col[w])) - 1;
    }
  }
  // 離れた列への接続は、途中の列に通過点を置く
  const cols = [];
  const items = Array.from({ length: n }, (_, i) => ({ c: col[i], h: height, a: [], b: [], y: 0 }));
  const point = (o) => (items.push(o), o);
  const paths = dag.map(([s, t]) => {
    const l = [items[s]];
    for (let c = col[s] + 1; c < col[t]; c++) {
      l.push(point({ c, h: 2, gap: 5, a: [], b: [], y: 0 }));
    }
    l.push(items[t]);
    for (let i = 1; i < l.length; i++) {
      l[i - 1].b.push(l[i]);
      l[i].a.push(l[i - 1]);
    }
    return l;
  });
  for (const o of items) {
    (cols[o.c] ??= []).push(o);
  }
  const mean = (l, k) => l.reduce((a, o) => a + o[k], 0) / l.length;
  const number = (l) =>
    l.forEach((o, i) => {
      o.i = i / l.length;
    });
  cols.forEach(number);
  for (let pass = 0; pass < 12; pass++) {
    const side = pass % 2 ? 'b' : 'a';
    for (const l of pass % 2 ? cols.slice().reverse() : cols) {
      const key = new Map(l.map((o) => [o, o[side].length ? mean(o[side], 'i') : o.i]));
      l.sort((p, q) => key.get(p) - key.get(q));
      number(l);
    }
  }
  const pack = (l, want) => {
    let y = -Infinity;
    let before = null;
    const at = l.map((o) => {
      y = Math.max(want(o), before ? y + (before.gap && o.gap ? o.gap : gap) + o.h / 2 : -Infinity);
      const v = y;
      y = v + o.h / 2;
      before = o;
      return v;
    });
    // 下に寄った分を、列の全体で戻す
    const d = l.reduce((a, o, i) => a + at[i] - want(o), 0) / l.length;
    l.forEach((o, i) => {
      o.y = at[i] - d;
    });
  };
  cols.forEach((l) => pack(l, () => 0));
  for (let pass = 0; pass < 16; pass++) {
    for (const l of pass % 2 ? cols.slice().reverse() : cols) {
      pack(l, (o) => {
        const q = [...o.a, ...o.b];
        return q.length ? mean(q, 'y') : o.y;
      });
    }
  }
  const top = Math.min(...items.map((o) => o.y - o.h / 2));
  return {
    comp,
    x: col,
    y: items.slice(0, n).map((o) => o.y - top),
    paths: paths.map((l, i) => {
      const q = l.map((o) => [o.c, o.y - top]);
      return dag[i][2] ? q.reverse() : q;
    }),
  };
}
