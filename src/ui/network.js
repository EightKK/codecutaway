// ネットワーク図。クラス・ファイル・テーブルの全体を、点と線で表示する。
import { mutualList, openPair, sharedTables } from './area-pane.js';
import { COMMON, REST, areaName } from './areas.js';
import { cycleList, hubList, kindBoxes, many, oldNote, tag, unitPane } from './dep-pane.js';
import { TABLES, areaColor, areaModel, depModel, depState, dirName, edgesOf, kindOf, nameOf, reach } from './deps.js';
import { h, num } from './dom.js';
import { AreaForce, Force } from './force.js';
import { layout } from './layout.js';
import { S } from './model.js';
import { openTab, target, viewed } from './shell.js';

const FRAME = 12; // 1回の描画までに、配置の計算に使う時間（ミリ秒）

export function netTab(bodyEl) {
  depState();
  const { unitOf, units } = depModel();
  const q = S.net;
  const canvas = h('canvas', { tabindex: 0, role: 'img', 'aria-label': 'ネットワーク図' });
  const box = h('div', { cls: 'nw' }, canvas);
  const center = h('div', { cls: 'center' });
  const pane = h('div', { cls: 'detail' });
  const cx = { q, units, canvas, box, center, pane, hover: -1 };
  const cur = q.want || (S.cur && unitOf(S.cur));
  q.want = null;
  if (cur && cur !== q.cur) {
    q.cur = q.sel = cur;
  }
  if (q.sel && units.get(q.sel)?.kind === 'table') {
    q.tb = true;
  }
  cx.pick = (id) => {
    q.sel = id;
    const g = id && units.get(id).g;
    if (g) {
      q.cur = id;
      S.cur = g;
      viewed(g);
      target();
    }
    if (id && !cx.at.has(id)) {
      rebuild(cx);
      return;
    }
    if (id) {
      center1(cx, cx.at.get(id));
    }
    side(cx);
    cx.paint();
  };
  bodyEl.replaceChildren(layout('map two', null, center, pane, null, () => cx.paint()));
  center.append(tools(cx), box);
  rebuild(cx);
  pointer(cx);
  const size = new ResizeObserver(() => (canvas.isConnected ? cx.paint() : size.disconnect()));
  size.observe(box);
}

/** 対象の要素と関係を求め、配置の計算を始める。 */
function rebuild(cx) {
  const { q, units } = cx;
  const show = (id) => q.tb || units.get(id).kind !== 'table';
  const kinds = new Set([...q.kinds, ...(q.tb ? ['db'] : [])]);
  const { of, common, names } = areaModel();
  const by = q.by === 'area' && !names.length ? 'none' : q.by;
  // 共通部品は、選択している場合を除いて図に表示しない。右のペインの依存先と依存元には含める
  const hidden = (id) => !q.common && common.has(id) && id !== q.sel;
  const all = edgesOf(kinds, show);
  const edges = all.filter((e) => !hidden(e.s) && !hidden(e.t));
  const linked = new Set(all.flatMap((e) => [e.s, e.t]));
  const every = [...units.keys()].filter((id) => show(id) && (q.alone || linked.has(id) || id === q.sel));
  const ids = every.filter((id) => !hidden(id));
  const at = new Map(ids.map((id, i) => [id, i]));
  const dirs = new Map();
  const groups = ids.map((id) => {
    const p = by === 'area' ? of.get(id) : units.get(id).path;
    return dirs.get(p) ?? dirs.set(p, dirs.size).get(p);
  });
  const pairs = edges.map((e) => [at.get(e.s), at.get(e.t)]);
  const force = new (by === 'area' ? AreaForce : Force)(ids.length, pairs, groups);
  force.gather = by === 'dir';
  const key = ids.join('\n') + '\n\n' + pairs.join(' ') + by;
  const out = every.length - ids.length;
  Object.assign(cx, { kinds, all, every, edges, ids, at, pairs, force, by, groups });
  Object.assign(cx, { dirs: [...dirs.keys()], view: null, moved: false });
  if (q.kept?.key === key) {
    // 画面を切り替えても、計算済みの配置を使用する
    cx.force = q.kept.force;
    cx.view = q.kept.view;
    cx.moved = true;
  }
  q.kept = { key, force: cx.force, view: cx.view };
  cx.color = ids.map((id) => (by === 'area' ? areaColor(of.get(id)) : `--k-${kindOf(units.get(id))[1]}`));
  cx.radius = ids.map((_, i) => 4 + Math.min(14, Math.sqrt(cx.force.degree[i]) * 1.6));
  cx.info.textContent = `要素 ${num(ids.length)} 件　関係 ${num(edges.length)} 件${out ? `（共通部品 ${num(out)} 件を除く）` : ''}`;
  side(cx);
  run(cx);
}

/** 操作を止めないように、描画の合間に分けて配置を計算する。 */
function run(cx) {
  const { force, canvas } = cx;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  cx.paint = () => {
    if (!cx.wait) {
      cx.wait = requestAnimationFrame(() => {
        cx.wait = 0;
        paint(cx);
      });
    }
  };
  const step = () => {
    if (!canvas.isConnected || cx.force !== force) {
      return;
    }
    const t = performance.now();
    while (!force.done && performance.now() - t < FRAME) {
      force.tick();
    }
    if (!cx.moved) {
      fit(cx);
    }
    if (!still || force.done) {
      paint(cx);
    }
    canvas.dataset.done = force.done ? 1 : 0;
    cx.running = !force.done;
    if (!force.done) {
      requestAnimationFrame(step);
    } else if (cx.focus) {
      cx.focus = false;
    }
  };
  cx.start = () => {
    if (!cx.running) {
      cx.running = true;
      requestAnimationFrame(step);
    }
  };
  cx.running = false;
  cx.start();
}

/** 全体が収まる倍率と位置にする。 */
function fit(cx) {
  const { force } = cx;
  if (!force.n) {
    return;
  }
  const range = (l, r) =>
    l.reduce(([a, b], v, i) => [Math.min(a, v - r[i]), Math.max(b, v + r[i])], [Infinity, -Infinity]);
  const l = force.areas;
  const r = l ? l.map((a) => a.r) : force.x.map(() => 0);
  const xs = range(l ? l.map((a) => a.x) : force.x, r);
  const ys = range(l ? l.map((a) => a.y) : force.y, r);
  show(cx, xs, ys);
}
/** 指定した範囲が収まる倍率と位置にする。 */
function show(cx, [a, c], [b, d]) {
  const w = cx.canvas.clientWidth;
  const hh = cx.canvas.clientHeight;
  if (!w) {
    return;
  }
  const z = Math.min(2, (w - 80) / Math.max(1, c - a), (hh - 80) / Math.max(1, d - b));
  setView(cx, { z, x: w / 2 - ((a + c) / 2) * z, y: hh / 2 - ((b + d) / 2) * z });
}
const setView = (cx, v) => {
  cx.view = cx.q.kept.view = v;
};
function zoom(cx, k, px, py) {
  const { view: v, canvas } = cx;
  if (!v) {
    return;
  }
  const x = px ?? canvas.clientWidth / 2;
  const y = py ?? canvas.clientHeight / 2;
  const z = Math.max(0.05, Math.min(6, v.z * k));
  cx.moved = true;
  setView(cx, { z, x: x - ((x - v.x) * z) / v.z, y: y - ((y - v.y) * z) / v.z });
  cx.paint();
}
/** 要素が表示範囲の外にある場合は、中央に移動する。 */
function center1(cx, i) {
  const { force, canvas, view: v } = cx;
  if (!v) {
    return;
  }
  const x = force.x[i] * v.z + v.x;
  const y = force.y[i] * v.z + v.y;
  const w = canvas.clientWidth;
  const hh = canvas.clientHeight;
  if (x < 40 || y < 40 || x > w - 40 || y > hh - 40) {
    cx.moved = true;
    setView(cx, { z: v.z, x: w / 2 - force.x[i] * v.z, y: hh / 2 - force.y[i] * v.z });
  }
}

/** 強調する要素。 */
function marked(cx) {
  const i = cx.hover >= 0 ? cx.hover : (cx.at.get(cx.q.sel) ?? -1);
  const key = `${i} ${cx.q.deep}`;
  if (cx.mark?.key !== key || cx.mark.edges !== cx.edges) {
    const id = cx.ids[i];
    const to = i >= 0 ? reach(id, cx.edges, 1, cx.q.deep) : new Set();
    const from = i >= 0 ? reach(id, cx.edges, -1, cx.q.deep) : new Set();
    cx.mark = { key, edges: cx.edges, i, id, to, from };
  }
  return cx.mark;
}

function paint(cx) {
  const { canvas, force, view: v, ids, pairs, edges, units, color, radius, q } = cx;
  const w = canvas.clientWidth;
  const hh = canvas.clientHeight;
  if (!w || !v) {
    return;
  }
  const dpr = devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hh * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(hh * dpr);
  }
  const g = canvas.getContext('2d');
  const css = getComputedStyle(canvas);
  const c = (k) => css.getPropertyValue(k).trim();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, hh);
  const X = (i) => force.x[i] * v.z + v.x;
  const Y = (i) => force.y[i] * v.z + v.y;
  const m = marked(cx);
  const on = m.i >= 0;
  const hot = (id) => id === m.id || m.to.has(id) || m.from.has(id);
  for (const a of force.areas || []) {
    const color = c(areaColor(cx.dirs[a.g]));
    g.beginPath();
    g.arc(a.x * v.z + v.x, a.y * v.z + v.y, a.r * v.z, 0, 7);
    g.fillStyle = g.strokeStyle = color;
    g.globalAlpha = 0.08;
    g.fill();
    g.globalAlpha = 0.7;
    g.lineWidth = 1;
    g.stroke();
  }
  // 線。領域の間の線は、領域の中の線より薄くする
  const strong = [];
  const far = [];
  g.strokeStyle = c('--tx3');
  g.lineWidth = 0.8;
  const faint = on ? 0.08 : Math.max(0.16, Math.min(0.5, 400 / Math.max(1, pairs.length)));
  g.globalAlpha = force.areas && !on ? 0.35 : faint;
  g.beginPath();
  pairs.forEach(([s, t], i) => {
    const e = edges[i];
    if (
      on &&
      (((e.s === m.id || (q.deep && m.to.has(e.s))) && m.to.has(e.t)) ||
        ((e.t === m.id || (q.deep && m.from.has(e.t))) && m.from.has(e.s)))
    ) {
      strong.push([s, t, e.s === m.id || m.to.has(e.t)]);
      return;
    }
    if (force.areas && cx.groups[s] !== cx.groups[t]) {
      far.push([s, t]);
      return;
    }
    g.moveTo(X(s), Y(s));
    g.lineTo(X(t), Y(t));
  });
  g.stroke();
  g.globalAlpha = on ? 0.03 : 0.07;
  g.beginPath();
  for (const [s, t] of far) {
    g.moveTo(X(s), Y(s));
    g.lineTo(X(t), Y(t));
  }
  g.stroke();
  const size = (i) => radius[i] * Math.max(0.55, Math.min(1.7, Math.sqrt(v.z)));
  g.globalAlpha = 0.9;
  g.lineWidth = 1.5;
  for (const [s, t, out] of strong) {
    g.strokeStyle = g.fillStyle = c(out ? '--ac' : '--k-api');
    const a = Math.atan2(Y(t) - Y(s), X(t) - X(s));
    const x = X(t) - Math.cos(a) * (size(t) + 2);
    const y = Y(t) - Math.sin(a) * (size(t) + 2);
    g.beginPath();
    g.moveTo(X(s), Y(s));
    g.lineTo(x, y);
    g.stroke();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x - 9 * Math.cos(a - 0.4), y - 9 * Math.sin(a - 0.4));
    g.lineTo(x - 9 * Math.cos(a + 0.4), y - 9 * Math.sin(a + 0.4));
    g.fill();
  }
  // 点。テーブルは四角で表示する
  const pal = new Map();
  const edge = c('--pane');
  ids.forEach((id, i) => {
    const x = X(i);
    const y = Y(i);
    const r = size(i);
    if (x < -r || y < -r || x > w + r || y > hh + r) {
      return;
    }
    const k = color[i];
    g.globalAlpha = !on || hot(id) ? 1 : 0.18;
    g.fillStyle = pal.get(k) || pal.set(k, c(k)).get(k);
    g.beginPath();
    if (units.get(id).kind === 'table') {
      g.rect(x - r, y - r, r * 2, r * 2);
    } else {
      g.arc(x, y, r, 0, 7);
    }
    g.fill();
    g.lineWidth = id === q.sel ? 3 : 1;
    g.strokeStyle = id === q.sel ? c('--ac') : edge;
    g.stroke();
  });
  labels(cx, g, { c, X, Y, size, hot, on, w, hh, m });
}

/** 名称。重なる場合は、つながりの多い要素を優先する。 */
function labels(cx, g, { c, X, Y, size, hot, on, w, hh, m }) {
  const { ids, units, force, view: v } = cx;
  const used = [];
  const put = (t, x, y, force1) => {
    const b = [x - g.measureText(t).width / 2 - 3, y - 7, x + g.measureText(t).width / 2 + 3, y + 7];
    if (b[2] < 0 || b[3] < 0 || b[0] > w || b[1] > hh) {
      return true;
    }
    if (!force1 && used.some((u) => b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1])) {
      return false;
    }
    used.push(b);
    g.lineWidth = 3.5;
    g.strokeStyle = c('--bg');
    g.strokeText(t, x, y);
    g.fillText(t, x, y);
    return true;
  };
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  const sans = c('--sans');
  if (force.areas) {
    // 業務・機能の名前は、領域の上に表示する
    g.font = `700 13px ${sans}`;
    g.fillStyle = c('--tx');
    g.globalAlpha = 1;
    for (const a of [...force.areas].sort((p, q) => q.ids.length - p.ids.length)) {
      const name = cx.dirs[a.g];
      if (name === COMMON && !cx.q.common) {
        continue;
      }
      // ほかの名前と重なる場合は、領域の下、中央の順に表示する
      const t = `${areaName(name)}（${num(a.ids.length)}）`;
      const x = a.x * v.z + v.x;
      const y = a.y * v.z + v.y;
      const r = a.r * v.z + 9;
      if (!put(t, x, y - r) && !put(t, x, y + r)) {
        put(t, x, y);
      }
    }
  }
  if (cx.by === 'dir' && !on) {
    g.font = `700 13px ${sans}`;
    g.fillStyle = c('--tx');
    [...force.centers()]
      .filter(([, x]) => x[2] > 2)
      .sort((a, b) => b[1][2] - a[1][2])
      .forEach(([k, [x, y]]) => put(short(cx.dirs[k]), x * v.z + v.x, y * v.z + v.y));
  }
  g.font = `11px ${sans}`;
  g.fillStyle = c('--tx');
  const order = (cx.order =
    cx.order?.f === force
      ? cx.order
      : Object.assign(
          ids.map((_, i) => i).sort((a, b) => force.degree[b] - force.degree[a]),
          { f: force },
        ));
  const lim = v.z > 1.3 ? 400 : v.z > 0.7 ? 90 : 30;
  if (on) {
    g.globalAlpha = 1;
    g.font = `700 12px ${sans}`;
    put(nameOf(units.get(m.id)), X(m.i), Y(m.i) - size(m.i) - 9, true);
    g.font = `11px ${sans}`;
  }
  let count = 0;
  for (const i of order) {
    if (i === m.i || (on && !hot(ids[i]))) {
      continue;
    }
    if (++count > (on ? 120 : lim)) {
      break;
    }
    put(units.get(ids[i]).n, X(i), Y(i) + size(i) + 8);
  }
}
const short = (p) => {
  const n = dirName(p)[0];
  const l = n.split(/[./]/);
  return l.length > 2 ? l.slice(-2).join(n.includes('/') ? '/' : '.') : n;
};

/** マウスとキーボードの操作。 */
function pointer(cx) {
  const { canvas } = cx;
  const hit = (e) => {
    const { force, view: v, radius } = cx;
    if (!v) {
      return -1;
    }
    const b = canvas.getBoundingClientRect();
    const x = (e.clientX - b.left - v.x) / v.z;
    const y = (e.clientY - b.top - v.y) / v.z;
    let best = -1;
    let min = Infinity;
    for (let i = 0; i < force.n; i++) {
      const d = Math.hypot(force.x[i] - x, force.y[i] - y);
      const r = (radius[i] * Math.max(0.55, Math.min(1.7, Math.sqrt(v.z))) + 3) / v.z;
      if (d < r && d < min) {
        min = d;
        best = i;
      }
    }
    return best;
  };
  let drag = null;
  canvas.onpointerdown = (e) => {
    if (e.button || !cx.view) {
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    drag = { i: hit(e), x: e.clientX, y: e.clientY, view: cx.view, move: false };
  };
  canvas.onpointermove = (e) => {
    if (!drag) {
      const i = hit(e);
      if (i !== cx.hover) {
        cx.hover = i;
        canvas.style.cursor = i >= 0 ? 'pointer' : '';
        canvas.title = i >= 0 ? cx.units.get(cx.ids[i]).f || cx.units.get(cx.ids[i]).n : '';
        cx.paint();
      }
      return;
    }
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.move && Math.hypot(dx, dy) < 4) {
      return;
    }
    drag.move = true;
    cx.moved = true;
    const v = cx.view;
    if (drag.i >= 0) {
      const b = canvas.getBoundingClientRect();
      const { force } = cx;
      force.fixed = drag.i;
      force.x[drag.i] = (e.clientX - b.left - v.x) / v.z;
      force.y[drag.i] = (e.clientY - b.top - v.y) / v.z;
      force.alpha = Math.max(force.alpha, 0.12);
      cx.start();
    } else {
      setView(cx, { z: v.z, x: drag.view.x + dx, y: drag.view.y + dy });
      cx.paint();
    }
  };
  canvas.onpointerup = () => {
    if (drag && !drag.move) {
      const id = cx.ids[drag.i] || null;
      cx.pick(id === cx.q.sel ? null : id);
    }
    cx.force.fixed = -1;
    drag = null;
  };
  canvas.onpointercancel = () => {
    cx.force.fixed = -1;
    drag = null;
  };
  canvas.onpointerleave = () => {
    if (cx.hover >= 0 && !drag) {
      cx.hover = -1;
      cx.paint();
    }
  };
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const b = canvas.getBoundingClientRect();
      zoom(cx, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - b.left, e.clientY - b.top);
    },
    { passive: false },
  );
  canvas.onkeydown = (e) => {
    const m = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key];
    if (m && cx.view) {
      cx.moved = true;
      setView(cx, { ...cx.view, x: cx.view.x + m[0], y: cx.view.y + m[1] });
      cx.paint();
    } else if (e.key === '+' || e.key === ';') {
      zoom(cx, 1.25);
    } else if (e.key === '-') {
      zoom(cx, 0.8);
    } else if (e.key === 'Escape') {
      cx.pick(null);
    } else {
      return;
    }
    e.preventDefault();
  };
}

/** 操作欄。 */
function tools(cx) {
  const { q } = cx;
  const { common, names } = areaModel();
  const check = (k, t, title, redraw) =>
    h(
      'label',
      { title },
      h('input', {
        type: 'checkbox',
        checked: !!q[k],
        onchange: (e) => {
          q[k] = e.target.checked;
          if (redraw) {
            cx.paint();
          } else {
            rebuild(cx);
          }
        },
      }),
      t,
    );
  cx.info = h('span', { cls: 'sub' });
  return h(
    'div',
    { cls: 'bar' },
    h(
      'span',
      { cls: 'zm', role: 'group', 'aria-label': '表示の倍率' },
      h('button', { cls: 'btn', 'aria-label': '縮小', onclick: () => zoom(cx, 0.8) }, '−'),
      h('button', { cls: 'btn', 'aria-label': '拡大', onclick: () => zoom(cx, 1.25) }, '＋'),
      h(
        'button',
        {
          cls: 'btn',
          onclick: () => {
            cx.moved = false;
            fit(cx);
            cx.paint();
          },
        },
        '全体を表示',
      ),
    ),
    kindBoxes(q.kinds, ['db'], () => rebuild(cx)),
    check('tb', TABLES, 'テーブル・ビューと、その操作を表示します。'),
    check('alone', 'つながりのない要素', 'ほかの要素との関係がない要素も表示します。'),
    common.size
      ? check(
          'common',
          `共通部品（${num(common.size)}）`,
          '多くの業務から使用されるクラス・ファイルも表示します。表示すると、線が共通部品に集中します。',
        )
      : null,
    h(
      'label',
      { title: '要素の配置と色分けの基準です。業務・機能は、フォルダ名と依存関係から判定します。' },
      '配置',
      h(
        'select',
        {
          onchange: (e) => {
            q.by = e.target.value;
            rebuild(cx);
          },
        },
        [names.length ? ['area', '業務・機能ごと'] : null, ['dir', 'フォルダごと'], ['none', '分けない']]
          .filter(Boolean)
          .map(([k, t]) =>
            h('option', { value: k, selected: k === (names.length || q.by === 'dir' ? q.by : 'none') }, t),
          ),
      ),
    ),
    check('deep', '間接的な依存も強調', '選択した要素から、間接的に依存する要素も強調します。', true),
    cx.info,
  );
}

/** 右のペイン。 */
function side(cx) {
  const { q, units, ids, edges, all, every, kinds, pane, color, by } = cx;
  const u = units.get(q.sel);
  if (u) {
    pane.replaceChildren(
      ...unitPane(
        u,
        all,
        kinds,
        cx.pick,
        h(
          'button',
          {
            cls: 'btn',
            onclick: () => {
              S.dep.cur = null;
              S.cur = u.g || S.cur;
              S.dep.want = u.id;
              openTab('dep');
            },
          },
          '依存関係図で表示',
        ),
      ),
    );
    return;
  }
  const { common, names } = areaModel();
  const legend = new Map();
  if (by !== 'area') {
    ids.forEach((id, i) => legend.set(color[i], kindOf(units.get(id))[0]));
  }
  pane.replaceChildren(
    h(
      'div',
      { cls: 'dep' },
      h(
        'p',
        null,
        `点はクラス・ファイル${by === 'area' ? '、四角はテーブル' : '・テーブル'}、線は依存関係です。つながりの多い要素ほど、大きく表示します。選択すると、依存先を青、依存元をオレンジの線で強調します。`,
      ),
      h(
        'p',
        { cls: 'sub' },
        'ドラッグで移動、マウスホイールで拡大・縮小できます。点をドラッグすると、位置を変更できます。',
      ),
      legend.size
        ? h(
            'p',
            { cls: 'lg' },
            [...legend].map(([c, n]) => h('span', null, h('i', { style: `background:var(${c})` }), n)),
          )
        : null,
      oldNote(),
      by === 'area' ? areaList(cx) : null,
      names.length ? [mutualList(kinds), q.tb ? sharedTables(cx.pick) : null] : null,
      hubList(ids, edges, cx.pick),
      common.size ? commonList(cx, common) : null,
      cycleList(every, all, cx.pick),
    ),
  );
}

/** 業務・機能の一覧。選択すると、図の領域を拡大する。 */
function areaList(cx) {
  const { force, dirs, kinds } = cx;
  const last = (a) => (dirs[a.g] === COMMON || dirs[a.g] === REST ? 1 : 0);
  const list = [...force.areas].sort((a, b) => last(a) - last(b) || b.ids.length - a.ids.length);
  return h(
    'section',
    null,
    h(
      'div',
      { cls: 'ch' },
      h('h3', null, `業務・機能（${num(list.filter((a) => !last(a)).length)}）`),
      h('button', { cls: 'btn', onclick: () => openPair(null, null, kinds) }, '業務間の依存を表示'),
    ),
    h('p', { cls: 'sub' }, 'フォルダ名と依存関係から判定しています。選択すると、領域を拡大します。'),
    h(
      'p',
      { cls: 'lg' },
      list.map((a) =>
        h(
          'button',
          {
            cls: 'lnk',
            onclick: () => {
              cx.moved = true;
              show(cx, [a.x - a.r, a.x + a.r], [a.y - a.r, a.y + a.r]);
              cx.paint();
            },
          },
          h('i', { style: `background:var(${areaColor(dirs[a.g])})` }),
          `${areaName(dirs[a.g])} ${num(a.ids.length)}`,
        ),
      ),
    ),
  );
}

/** 共通部品の一覧。 */
function commonList(cx, common) {
  const { units, all } = cx;
  const n = new Map([...common].map((id) => [id, 0]));
  for (const e of all) {
    if (n.has(e.t)) {
      n.set(e.t, n.get(e.t) + 1);
    }
  }
  const list = [...n].sort((a, b) => b[1] - a[1]);
  return h(
    'section',
    null,
    h('h3', null, `共通部品（${num(list.length)}）`),
    h(
      'p',
      { cls: 'sub' },
      '多くの業務から使用されるクラス・ファイルです。選択すると、使用している要素を図で確認できます。',
    ),
    many(
      list,
      ([id, c]) =>
        h(
          'li',
          null,
          tag(units.get(id)),
          h('button', { cls: 'lnk', onclick: () => cx.pick(id) }, nameOf(units.get(id))),
          h('small', null, `依存元 ${num(c)}`),
        ),
      10,
    ),
  );
}
