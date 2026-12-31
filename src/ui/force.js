// ネットワーク図の配置の計算。要素の間の反発力と、接続の引力が釣り合う位置を求める。
//   反発力は、離れた要素を1つにまとめて近似する（Barnes–Hut 法）。

const THETA = 0.81;
const REPULSION = 70;
const DEPTH = 40;

/** 四分木。離れた範囲の要素の数と、重心を求めるために使用する。 */
class Tree {
  constructor(x, y) {
    const n = x.length;
    this.child = new Int32Array(n * 16 + 16).fill(-1);
    this.mass = new Float64Array(n * 4 + 4);
    this.cx = new Float64Array(n * 4 + 4);
    this.cy = new Float64Array(n * 4 + 4);
    this.x = x;
    this.y = y;
  }

  grow() {
    const wide = (a, fill) => {
      const b = new a.constructor(a.length * 2);
      if (fill) {
        b.fill(fill);
      }
      b.set(a);
      return b;
    };
    this.child = wide(this.child, -1);
    this.mass = wide(this.mass);
    this.cx = wide(this.cx);
    this.cy = wide(this.cy);
  }

  /** 節を1つ追加する。 */
  add() {
    if (this.size + 1 >= this.mass.length) {
      this.grow();
    }
    const i = this.size++;
    this.child.fill(-1, i * 4, i * 4 + 4);
    this.mass[i] = this.cx[i] = this.cy[i] = 0;
    return i;
  }

  build() {
    const { x, y } = this;
    let a = Infinity;
    let b = Infinity;
    let c = -Infinity;
    let d = -Infinity;
    for (let i = 0; i < x.length; i++) {
      a = Math.min(a, x[i]);
      b = Math.min(b, y[i]);
      c = Math.max(c, x[i]);
      d = Math.max(d, y[i]);
    }
    this.left = a;
    this.top = b;
    this.width = Math.max(c - a, d - b, 1) * 1.001;
    this.size = 0;
    this.add();
    for (let i = 0; i < x.length; i++) {
      this.put(i);
    }
  }

  /** 要素を加える。1つの節に要素が1つだけの場合は、child に「-2 - 要素の番号」を入れる。 */
  put(i) {
    const px = this.x[i];
    const py = this.y[i];
    let node = 0;
    let [l, t, w] = [this.left, this.top, this.width];
    for (let depth = 0; ; depth++) {
      this.mass[node]++;
      this.cx[node] += px;
      this.cy[node] += py;
      if (depth > DEPTH) {
        return;
      }
      w /= 2;
      const right = px >= l + w ? 1 : 0;
      const down = py >= t + w ? 1 : 0;
      l += right * w;
      t += down * w;
      const k = node * 4 + down * 2 + right;
      const v = this.child[k];
      if (v === -1) {
        this.child[k] = -2 - i;
        return;
      }
      if (v >= 0) {
        node = v;
        continue;
      }
      // 同じ場所に要素が2つある場合は、範囲を4つに分ける
      const j = -2 - v;
      const next = this.add();
      this.child[k] = next;
      this.mass[next] = 1;
      this.cx[next] = this.x[j];
      this.cy[next] = this.y[j];
      if (depth + 1 <= DEPTH) {
        const h = w / 2;
        this.child[next * 4 + (this.y[j] >= t + h ? 2 : 0) + (this.x[j] >= l + h ? 1 : 0)] = v;
      }
      node = next;
    }
  }

  /** 要素 i に働く反発力を加える。 */
  push(i, vx, vy, strength) {
    const { child, mass, cx, cy, x, y } = this;
    const px = x[i];
    const py = y[i];
    const stack = [0, this.width];
    let ax = 0;
    let ay = 0;
    const force = (dx, dy, m) => {
      const d = Math.max(dx * dx + dy * dy, 25);
      ax += (dx * m) / d;
      ay += (dy * m) / d;
    };
    while (stack.length) {
      const w = stack.pop();
      const node = stack.pop();
      const m = mass[node];
      const dx = px - cx[node] / m;
      const dy = py - cy[node] / m;
      if (w * w < THETA * (dx * dx + dy * dy)) {
        force(dx, dy, m);
        continue;
      }
      for (let k = node * 4; k < node * 4 + 4; k++) {
        const v = child[k];
        if (v >= 0) {
          stack.push(v, w / 2);
        } else if (v < -1 && -2 - v !== i) {
          force(px - x[-2 - v], py - y[-2 - v], 1);
        }
      }
    }
    vx[i] += ax * strength;
    vy[i] += ay * strength;
  }
}

export class Force {
  /** edges は [接続元, 接続先] の番号の一覧、groups は要素ごとのまとまりの番号。 */
  constructor(n, edges, groups) {
    this.n = n;
    this.edges = edges;
    this.groups = groups;
    this.gather = false;
    this.x = new Float64Array(n);
    this.y = new Float64Array(n);
    this.vx = new Float64Array(n);
    this.vy = new Float64Array(n);
    this.degree = new Int32Array(n);
    this.fixed = -1;
    this.alpha = 1;
    for (const [s, t] of edges) {
      this.degree[s]++;
      this.degree[t]++;
    }
    // 同じまとまりの要素が近くなるように、らせん状に並べた位置から始める。結果は毎回同じになる。
    [...Array(n).keys()]
      .sort((a, b) => groups[a] - groups[b] || a - b)
      .forEach((i, k) => {
        const r = 12 * Math.sqrt(k + 0.5);
        const a = k * Math.PI * (3 - Math.sqrt(5));
        this.x[i] = r * Math.cos(a);
        this.y[i] = r * Math.sin(a);
      });
    this.tree = new Tree(this.x, this.y);
  }

  get done() {
    return this.alpha < 0.002;
  }

  /** 位置を1段階進める。 */
  tick() {
    const { n, x, y, vx, vy, edges, degree, alpha } = this;
    if (n < 2) {
      this.alpha = 0;
      return;
    }
    for (const [s, t] of edges) {
      const dx = x[t] + vx[t] - x[s] - vx[s] || 0.01;
      const dy = y[t] + vy[t] - y[s] - vy[s] || 0.01;
      const d = Math.sqrt(dx * dx + dy * dy);
      const k = (((d - 45) / d) * alpha) / Math.min(degree[s], degree[t]);
      const b = degree[s] / (degree[s] + degree[t]);
      vx[t] -= dx * k * b;
      vy[t] -= dy * k * b;
      vx[s] += dx * k * (1 - b);
      vy[s] += dy * k * (1 - b);
    }
    this.tree.build();
    for (let i = 0; i < n; i++) {
      this.tree.push(i, vx, vy, REPULSION * alpha);
      vx[i] -= x[i] * 0.04 * alpha;
      vy[i] -= y[i] * 0.04 * alpha;
    }
    if (this.gather) {
      this.pull();
    }
    for (let i = 0; i < n; i++) {
      vx[i] *= 0.6;
      vy[i] *= 0.6;
      if (i !== this.fixed) {
        x[i] += vx[i];
        y[i] += vy[i];
      }
    }
    this.alpha *= 0.977;
  }

  /** まとまりごとの中心に寄せる。 */
  pull() {
    const { n, x, y, vx, vy, groups, alpha } = this;
    const c = this.centers();
    for (let i = 0; i < n; i++) {
      const [cx, cy] = c.get(groups[i]);
      vx[i] += (cx - x[i]) * 0.35 * alpha;
      vy[i] += (cy - y[i]) * 0.35 * alpha;
    }
  }

  /** まとまりごとの [中心の x, 中心の y, 要素の数]。 */
  centers() {
    const c = new Map();
    for (let i = 0; i < this.n; i++) {
      const g = this.groups[i];
      const o = c.get(g) || c.set(g, [0, 0, 0]).get(g);
      o[0] += this.x[i];
      o[1] += this.y[i];
      o[2]++;
    }
    for (const o of c.values()) {
      o[0] /= o[2];
      o[1] /= o[2];
    }
    return c;
  }
}

const AREA_GAP = 40; // 領域の間隔
const AREA_PAD = 26; // 領域の外周と要素の間隔

/** 領域ごとに要素を配置し、領域どうしが重ならないように並べる。groups の番号が同じ要素を、1つの領域に置く。 */
export class AreaForce {
  constructor(n, edges, groups) {
    this.n = n;
    this.groups = groups;
    this.x = new Float64Array(n);
    this.y = new Float64Array(n);
    this.degree = new Int32Array(n);
    this.fixed = -1;
    this.packed = false;
    const local = new Int32Array(n);
    const ids = new Map();
    groups.forEach((g, i) => {
      const l = ids.get(g) || ids.set(g, []).get(g);
      local[i] = l.length;
      l.push(i);
    });
    const inside = new Map([...ids.keys()].map((g) => [g, []]));
    const between = new Map();
    for (const [s, t] of edges) {
      this.degree[s]++;
      this.degree[t]++;
      const [a, b] = [groups[s], groups[t]];
      if (a === b) {
        inside.get(a).push([local[s], local[t]]);
      } else {
        const k = a < b ? `${a} ${b}` : `${b} ${a}`;
        between.set(k, (between.get(k) || 0) + 1);
      }
    }
    // 要素の多い領域を中央に置いた状態から始める。結果は毎回同じになる。
    this.areas = [...ids]
      .sort((a, b) => b[1].length - a[1].length || a[0] - b[0])
      .map(([g, l], k) => {
        const r = 260 * Math.sqrt(k);
        const a = k * Math.PI * (3 - Math.sqrt(5));
        const force = new Force(
          l.length,
          inside.get(g),
          l.map(() => 0),
        );
        return { g, ids: l, force, x: r * Math.cos(a), y: r * Math.sin(a), r: 0 };
      });
    const most = Math.max(1, ...between.values());
    this.links = this.areas.flatMap((a, i) =>
      this.areas.slice(0, i).map((b) => {
        const c = between.get(a.g < b.g ? `${a.g} ${b.g}` : `${b.g} ${a.g}`) || 0;
        return [a, b, Math.sqrt(c / most)];
      }),
    );
    this.local = local;
    this.spread();
  }

  get alpha() {
    return Math.max(0, ...this.areas.map((a) => a.force.alpha));
  }

  /** 移動中の要素がある領域だけを、再び計算する。 */
  set alpha(v) {
    if (this.fixed >= 0) {
      this.areaOf(this.fixed).force.alpha = v;
    }
  }

  get done() {
    return this.packed && this.areas.every((a) => a.force.done);
  }

  areaOf(i) {
    return this.areas.find((a) => a.g === this.groups[i]);
  }

  tick() {
    for (const a of this.areas) {
      const own = this.fixed >= 0 && this.groups[this.fixed] === a.g;
      a.force.fixed = own ? this.local[this.fixed] : -1;
      if (own) {
        a.force.x[a.force.fixed] = this.x[this.fixed] - a.x;
        a.force.y[a.force.fixed] = this.y[this.fixed] - a.y;
      }
      if (!a.force.done) {
        a.force.tick();
      }
    }
    this.spread();
  }

  /** 領域の大きさと位置を求め、要素の位置に反映する。 */
  spread() {
    for (const a of this.areas) {
      const { x, y, n } = a.force;
      let r = 0;
      for (let i = 0; i < n; i++) {
        r = Math.max(r, Math.hypot(x[i], y[i]));
      }
      a.r = r + AREA_PAD;
    }
    if (!this.packed) {
      const last = this.areas.every((a) => a.force.done);
      for (let i = 0; i < (last ? 400 : 4); i++) {
        this.pack(last ? 0 : 0.06);
      }
      this.packed = last;
    }
    for (const a of this.areas) {
      a.ids.forEach((i, k) => {
        this.x[i] = a.x + a.force.x[k];
        this.y[i] = a.y + a.force.y[k];
      });
    }
  }

  /** 関係の多い領域を近付け、重なる領域を離す。k が 0 の場合は、重なりの解消だけを行う。 */
  pack(k) {
    for (const [a, b, w] of this.links) {
      const dx = b.x - a.x || 0.1;
      const dy = b.y - a.y || 0.1;
      const d = Math.hypot(dx, dy);
      const over = d - (a.r + b.r + AREA_GAP);
      const f = (over < 0 ? over * 0.5 : over * w * k * 0.5) / d;
      const m = a.r * a.r + b.r * b.r;
      const pa = (2 * b.r * b.r) / m;
      a.x += dx * f * pa;
      a.y += dy * f * pa;
      b.x -= dx * f * (2 - pa);
      b.y -= dy * f * (2 - pa);
    }
    for (const a of k ? this.areas : []) {
      // 横長の画面に合わせて、縦方向を強く中央に寄せる
      a.x *= 1 - k * 0.12;
      a.y *= 1 - k * 0.3;
    }
  }
}
