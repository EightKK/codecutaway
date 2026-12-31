// クラス・ファイルの間の依存関係。依存関係図とネットワーク図で使用する。
import { COMMON, areasOf } from './areas.js';
import { FLOW, base, jp, kd } from './kinds.js';
import { components } from './layers.js';
import { G, S } from './model.js';

/** 関係の種類。[記号, 名称, 説明] */
export const KINDS = [
  ['call', '呼び出し', 'メソッド・関数の呼び出しと、画面の部品の使用'],
  ['api', 'API のリクエスト', '画面から、API を処理するクラスへのリクエスト'],
  ['imp', 'import・型の参照', 'TypeScript・Python の import と、Java の型の参照'],
  ['inh', '継承・実装', 'Java のクラスの継承と、インターフェースの実装'],
  ['db', 'テーブルの操作', 'テーブル・ビューの操作'],
];
export const KIND_NAME = Object.fromEntries(KINDS.map(([k, n]) => [k, n]));
const DEP = { x: 'inh', i: 'inh', r: 'imp', m: 'imp', t: 'imp' };
export const TABLES = 'テーブル';

/** 解析結果から、要素（クラス・ファイル・テーブル）と、要素の間の関係を求める。 */
export function depModel() {
  if (G.dep) {
    return G.dep;
  }
  const units = new Map();
  const byJava = new Map();
  const add = (u) => {
    if (!units.has(u.id)) {
      units.set(u.id, u);
      if (u.kind === 'class' && u.f) {
        byJava.set(u.f, u.id);
      }
    }
    return units.get(u.id);
  };
  const dirOf = (f) => f.split('/').slice(0, -1);
  const classOf = (name, f, l) =>
    add({
      id: 'c:' + name,
      kind: 'class',
      n: name.split('.').pop(),
      f,
      l,
      dir: f ? dirOf(f) : name.split('.').slice(0, -1),
    });
  const fileOf = (f, l) => {
    const c = byJava.get(f);
    return c ? units.get(c) : add({ id: 'f:' + f, kind: 'file', n: base(f), f, l, dir: dirOf(f) });
  };
  for (const [id, f, l] of G.r.deps?.u || []) {
    if (id[0] === 'c') {
      classOf(id.slice(2), f, l || 1);
    }
  }
  for (const n of G.r.nodes) {
    if (n.k === 'method' && !/\.py$/.test(n.f || '')) {
      const c = G.N.get(gid(n.id));
      classOf(n.g.split('$')[0], c?.f || n.f, c?.l || 1);
    }
  }
  for (const [id, f] of G.r.deps?.u || []) {
    if (id[0] === 'f') {
      fileOf(f, 1);
    }
  }
  const unitOf = (id) => {
    const n = G.N.get(id);
    if (!n || n.k === 'test') {
      return null;
    }
    if (n.k === 'col') {
      return unitOf(n.t);
    }
    if (n.k === 'table' || n.k === 'view') {
      return add({ id: n.id, kind: 'table', n: n.n, f: n.f, l: n.l, dir: [TABLES] }).id;
    }
    if ((n.k === 'method' || n.k === 'class') && !/\.py$/.test(n.f || '')) {
      const top = n.g.split('$')[0];
      return classOf(top, n.f, n.l).id;
    }
    if (n.k === 'apig') {
      return unitOf(G.mem.get(id)[0]);
    }
    if (n.k === 'api') {
      const e = G.out.get(id).find((x) => FLOW.has(x.k) && G.N.get(x.t).k !== 'api');
      return e ? unitOf(e.t) : null;
    }
    return n.f ? fileOf(n.f, 1).id : null;
  };
  const edges = new Map();
  const writes = new Map();
  const link = (s, t, k, c = 1) => {
    if (!s || !t || s === t) {
      return;
    }
    const key = s + '\n' + t;
    const e = edges.get(key) || edges.set(key, { s, t, k: {} }).get(key);
    e.k[k] = (e.k[k] || 0) + c;
  };
  for (const e of G.r.edges) {
    if (!FLOW.has(e.k)) {
      continue;
    }
    const s = G.N.get(e.s);
    const t = G.N.get(e.t);
    if (t.k === 'api') {
      // API を経由する関係は、呼び出し元と、API を処理するクラスの関係にする
      const from = unitOf(e.s);
      for (const o of G.out.get(t.id)) {
        if (s.k !== 'api' && FLOW.has(o.k)) {
          link(from, unitOf(o.t), 'api');
        }
      }
    } else if (s.k !== 'api') {
      const from = unitOf(e.s);
      link(from, unitOf(e.t), /^(table|view)$/.test(t.k) ? 'db' : 'call');
      if (from && t.k === 'table' && /[CUD]/.test(e.op || '')) {
        (writes.get(t.id) || writes.set(t.id, []).get(t.id)).push(from);
      }
    }
  }
  for (const n of G.r.nodes) {
    unitOf(n.id);
  }
  const l = G.r.deps?.u || [];
  const idOf = (i) => (l[i][0][0] === 'c' ? l[i][0] : fileOf(l[i][1], 1).id);
  for (const [s, t, k] of G.r.deps?.e || []) {
    link(idOf(s), idOf(t), DEP[k]);
  }
  // 同じ名前の要素は、フォルダの名前を付けて区別する
  const same = new Map();
  for (const u of units.values()) {
    (same.get(u.n) || same.set(u.n, []).get(u.n)).push(u);
  }
  for (const l of same.values()) {
    for (const u of l.length > 1 ? l : []) {
      if (u.kind !== 'table' && u.dir.length) {
        u.n = `${u.dir[u.dir.length - 1]}/${u.n}`;
      }
    }
  }
  for (const u of units.values()) {
    u.g = groupOf(u);
    u.path = u.dir.join('/');
  }
  return (G.dep = { units, edges: [...edges.values()], writes, unitOf, old: !G.r.deps });
}

/** 業務・機能の分類。names が空の場合は、フォルダの構成から業務を判定できない。 */
export function areaModel() {
  if (!G.area) {
    const { units, edges, writes } = depModel();
    G.area = areasOf(units, edges, writes);
    // 複数の業務が更新するテーブル。[テーブル, [業務, 更新する要素の一覧][]] の一覧
    G.area.shared = [...writes]
      .map(([t, ids]) => [
        t,
        [...groupBy(new Set(ids), (id) => G.area.of.get(id))].filter(([a]) => G.area.names.includes(a)),
      ])
      .filter(([, l]) => l.length > 1)
      .sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1));
    G.area.shared.forEach(([, l]) => l.sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1)));
  }
  return G.area;
}
const groupBy = (list, key) => {
  const m = new Map();
  for (const x of list) {
    (m.get(key(x)) || m.set(key(x), []).get(key(x))).push(x);
  }
  return m;
};
/** 業務の間の依存。「依存元\n依存先」ごとの、クラス・ファイル・テーブルの組。共通部品と、分類できない要素は含めない。 */
export function areaPairs(kinds) {
  const { of, names } = areaModel();
  const on = new Set(names);
  return groupBy(
    edgesOf(kinds, (id) => on.has(of.get(id))),
    (e) => `${of.get(e.s)}\n${of.get(e.t)}`,
  );
}
/** 業務の色。要素が多い順に割り当て、9番目以降は同じ色にする。 */
export const areaColor = (a) => {
  const i = a === COMMON ? -1 : areaModel().names.indexOf(a);
  return i >= 0 && i < 8 ? `--a-${i + 1}` : '--k-oth';
};

const gid = (id) => G.gid.get(id) || id;

/** 構造図で表示できる要素の ID。型だけのファイルなど、呼び出しがない要素は null。 */
const groupOf = (u) => {
  if (G.N.has(u.id)) {
    return u.id;
  }
  const n = G.byFile.get(u.f)?.find((x) => G.gid.has(x.id));
  return n ? gid(n.id) : null;
};

/** 種類の名称と色。 */
export function kindOf(u) {
  const page = u.kind === 'file' && G.byFile.get(u.f)?.find((n) => n.k === 'page' || n.k === 'comp');
  const n = page || G.N.get(u.g);
  if (n) {
    return kd(n);
  }
  return u.kind === 'class' ? ['Java', 'oth'] : /\.py$/.test(u.f) ? ['Python', 'oth'] : ['モジュール', 'func'];
}
export const nameOf = (u) => u.n + (u.g && jp(G.N.get(u.g)) ? `（${jp(G.N.get(u.g))}）` : '');

/** 選択した種類の関係だけにする。keep は、対象にする要素の条件。 */
export const edgesOf = (kinds, keep = () => true) =>
  depModel().edges.filter((e) => Object.keys(e.k).some((k) => kinds.has(k)) && keep(e.s) && keep(e.t));

/** 循環する要素の一覧。要素が多い順に返す。 */
export function cyclesOf(ids, edges) {
  const at = new Map(ids.map((id, i) => [id, i]));
  const comp = components(
    ids.length,
    edges.map((e) => [at.get(e.s), at.get(e.t)]),
  );
  const m = new Map();
  ids.forEach((id, i) => (m.get(comp[i]) || m.set(comp[i], []).get(comp[i])).push(id));
  return [...m.values()].filter((l) => l.length > 1).sort((a, b) => b.length - a.length);
}

/** 起点から、依存の向き（dir が正）または逆向きに到達する要素。deep でない場合は、直接の関係だけを対象にする。 */
export function reach(start, edges, dir, deep) {
  const next = new Map();
  for (const e of edges) {
    const [a, b] = dir > 0 ? [e.s, e.t] : [e.t, e.s];
    (next.get(a) || next.set(a, []).get(a)).push(b);
  }
  const seen = new Set();
  const queue = [start];
  for (const id of queue) {
    for (const t of next.get(id) || []) {
      if (t !== start && !seen.has(t)) {
        seen.add(t);
        if (deep) {
          queue.push(t);
        }
      }
    }
  }
  return seen;
}

// ---------- フォルダの階層 ----------

/** フォルダの表示名。Java のソースのフォルダは、パッケージ名にする。 */
export function dirName(path) {
  const m = /^(.*?)\/?src\/main\/(?:java|kotlin)\/(.+)$/.exec(path);
  return m ? [m[2].replace(/\//g, '.'), m[1]] : [path || '（最上位のフォルダ）', ''];
}

/** フォルダの階層。途中に分岐のないフォルダは、1つにまとめる。 */
export function treeOf(units) {
  const root = { key: '', ch: new Map(), ids: [], n: 0 };
  for (const u of units) {
    let t = root;
    t.n++;
    for (const p of u.dir) {
      const key = t.key ? `${t.key}/${p}` : p;
      t = t.ch.get(p) || t.ch.set(p, { key, ch: new Map(), ids: [], n: 0 }).get(p);
      t.n++;
    }
    t.ids.push(u.id);
  }
  const fold = (t) => {
    while (t.key && t.ch.size === 1 && !t.ids.length) {
      t = [...t.ch.values()][0];
    }
    t.ch = new Map([...t.ch.values()].map(fold).map((c) => [c.key, c]));
    return t;
  };
  return fold(root);
}
const idsIn = (t) => [...t.ids, ...[...t.ch.values()].flatMap(idsIn)];

/** 開いたフォルダに応じて表示する要素。まとめて表示するフォルダは kind が dir、直下のファイルだけの場合は own。 */
export function itemsOf(tree, open) {
  const out = [];
  const files = (ids, up) => ids.forEach((id) => out.push({ id, kind: 'unit', ids: [id], up }));
  const walk = (t, up) => {
    if (t !== tree && !open.has(t.key)) {
      out.push({ id: 'd:' + t.key, kind: 'dir', key: t.key, ids: idsIn(t), up });
      return;
    }
    t.ch.forEach((c) => walk(c, t.key));
    const own = t.key + '/.';
    if (!t.ch.size || t.ids.length < 2 || open.has(own)) {
      files(t.ids, t.ch.size && t.ids.length > 1 ? own : t.key);
    } else {
      out.push({ id: 'd:' + own, kind: 'own', key: own, dir: t.key, ids: t.ids, up: t.key });
    }
  };
  walk(tree, null);
  return out;
}

/** 最初に開くフォルダ。小規模な場合はすべて開き、大規模な場合は要素の数が一定の範囲に収まるまで、大きいフォルダから開く。 */
export function firstOpen(tree, limit = 24, all = 40) {
  const open = new Set();
  const dirs = (t) => [t, ...[...t.ch.values()].flatMap(dirs)];
  if (tree.n <= all) {
    dirs(tree).forEach((t) => open.add(t.key).add(t.key + '/.'));
    return open;
  }
  const list = dirs(tree)
    .filter((t) => t !== tree && t.ch.size)
    .sort((a, b) => b.n - a.n);
  for (const t of list) {
    const next = new Set(open).add(t.key);
    if (itemsOf(tree, next).length <= limit) {
      open.add(t.key);
    }
  }
  return open;
}

/** 依存関係図とネットワーク図の、画面の状態。 */
export function depState() {
  if (S.dep?.g !== G) {
    S.dep = {
      g: G,
      open: null,
      scope: null,
      only: null,
      kinds: new Set(KINDS.map(([k]) => k)),
      tb: false,
      deep: false,
      sel: null,
    };
    S.net = {
      g: G,
      kinds: new Set(KINDS.map(([k]) => k)),
      tb: true,
      alone: false,
      common: false,
      by: 'area',
      deep: false,
      sel: null,
    };
    S.area = { kinds: new Set(KINDS.map(([k]) => k)), sel: null };
  }
  return S;
}
