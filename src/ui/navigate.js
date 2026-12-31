// 要素の検索と、画面の切り替え。
import { detail } from './detail.js';
import { graph, paintSel } from './graph.js';
import { jp, title } from './kinds.js';
import { treeOf } from './map.js';
import { G, S, gidOf } from './model.js';
import { centerEl, setCenterEl, setDetailEl, shell, target, viewed } from './shell.js';

const ORD = {
  page: 0,
  table: 1,
  view: 1,
  api: 2,
  comp: 3,
  method: 4,
  func: 5,
  event: 6,
  module: 7,
  class: 3,
  col: 8,
  apig: 9,
};
export function search(q, lim, ok) {
  const ws = q.split(/\s+/);
  const res = [];
  for (const n of (G.all ??= [
    ...G.r.nodes,
    ...G.cols.filter((c) => !c.unk),
    ...[...G.mem.keys()].map((i) => G.N.get(i)).filter((x) => x.k === 'class'),
  ])) {
    const t = (n._s ??= [
      n.n,
      n.k === 'col' ? G.N.get(n.t).d : '',
      n.title,
      n.route,
      n.p,
      (n.d || '').split('\n')[0],
      n.k === 'method' ? '' : n.f,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase());
    if (!ws.every((w) => t.includes(w)) || (ok && !ok(n))) {
      continue;
    }
    const nm = title(n).toLowerCase();
    res.push([
      (nm === q || n.n.toLowerCase() === q ? -3 : nm.startsWith(q) ? 1 : nm.includes(q) ? 2 : 4) +
        (n.x ? 3 : 0) -
        (n.k === 'col' && ws.length > 1 && ws.some((w) => nm.includes(w) || jp(n).toLowerCase().includes(w))
          ? 1.5
          : 0) +
        ORD[n.k] / 10,
      n,
    ]);
  }
  return res
    .sort((a, b) => a[0] - b[0] || a[1].n.length - b[1].n.length)
    .slice(0, lim)
    .map((x) => x[1]);
}

export function go(id, line) {
  if (!G.N.has(id)) {
    return;
  }
  S.root = S.sel = S.cur = S.mapCur = id;
  viewed(id);
  S.pin = null;
  S.only = false;
  if (S.mode === 'path') {
    S.mode = 'route';
  }
  S.wide.clear();
  S.line = line || 0;
  S.dt = line ? 'src' : S.dt;
  S.tab = 'map';
  const x = '#' + encodeURIComponent(id);
  if (location.hash !== x) {
    history.pushState(null, '', x);
  }
  reveal(id);
  shell();
}

export function reveal(id) {
  const n = G.N.get(id);
  const sg = {
    page: ['page'],
    comp: ['front'],
    func: ['front'],
    module: ['front'],
    api: ['api'],
    method: ['java'],
    table: ['table'],
    view: ['table'],
    class: ['java'],
    apig: ['api'],
    col: ['table'],
  }[n.k];
  if (!sg) {
    return;
  }
  S.seg = sg[0];
  S.flt = '';
  const want = n.k === 'col' ? n.t : S.gran === 'class' ? gidOf(id) : id;
  const w = (t, p) => {
    for (const x of t.it) {
      if (x.n.id === want) {
        return [p];
      }
    }
    if (
      n.k === 'class' &&
      S.gran === 'method' &&
      p.endsWith('\u0001' + n.n) &&
      t.it.some((x) => gidOf(x.n.id) === id)
    ) {
      return [p];
    }
    for (const [k, c] of t.ch) {
      const r = w(c, p + '\u0001' + k);
      if (r) {
        return [p, ...r];
      }
    }
    return null;
  };
  for (const k of w(treeOf(S.seg), S.seg) || []) {
    S.open.add(k);
    S.open.delete('-' + k);
  }
  S.show = true;
}

export const shown = (id) => {
  const g = S.gran === 'class' ? gidOf(id) : id;
  return g;
};
export function setPanes(c, d) {
  setCenterEl(c);
  setDetailEl(d);
}

export function openAs(k, id) {
  S.cur = S.sel = id;
  viewed(id);
  S.tab = k;
  shell();
}

export function sel(id, line) {
  S.sel = id;
  if (S.tab === 'map' || S.tab === 'met') {
    S.cur = id;
    if (S.tab === 'map') {
      S.mapCur = id;
    }
    viewed(id);
    target();
  }
  S.line = line || 0;
  if (line) {
    S.dt = 'src';
  }
  paintSel();
  centerEl?.querySelector('.nd.sel')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  detail();
}

addEventListener('keydown', (e) => {
  if (
    e.key === 'Escape' &&
    S.pin &&
    G &&
    S.tab === 'map' &&
    !document.querySelector('dialog[open]') &&
    !/^(INPUT|SELECT)$/.test(document.activeElement?.tagName)
  ) {
    graph.unpin?.();
  }
});
