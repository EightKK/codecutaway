// 依存関係図。フォルダ・パッケージの間の依存を、依存の向きに並べて表示する。
import { cycleList, dirText, kindBoxes, oldNote, pairSection, tag, unitPane } from './dep-pane.js';
import {
  KIND_NAME,
  TABLES,
  depModel,
  depState,
  dirName,
  edgesOf,
  firstOpen,
  itemsOf,
  kindOf,
  reach,
  treeOf,
} from './deps.js';
import { h, num } from './dom.js';
import { layered } from './layers.js';
import { layout } from './layout.js';
import { G, S } from './model.js';
import { save } from './save.js';
import { openTab, target, viewed } from './shell.js';

const W = 210;
const H = 42;
const GAP = 74;
const PAD = 20;
const LIMIT = 400;

export function depTab(bodyEl) {
  depState();
  const { units, unitOf } = depModel();
  const q = S.dep;
  const center = h('div', { cls: 'center' });
  const pane = h('div', { cls: 'detail' });
  const cx = { q, units, center, pane };
  cx.draw = () => drawAll(cx);
  cx.pick = (id) => pick(cx, id);
  const cur = q.want || (S.cur && unitOf(S.cur));
  q.want = null;
  if (cur && cur !== q.cur) {
    q.cur = cur;
    if (units.get(cur).kind === 'table') {
      q.tb = true;
    }
    reveal(cx, cur);
    q.sel = cur;
  }
  bodyEl.replaceChildren(layout('map two', null, center, pane));
  cx.draw();
}

/** 表示の対象にする要素と、フォルダの階層を求める。 */
function scopeOf(cx) {
  const { q, units } = cx;
  let l = [...units.values()].filter((u) => q.tb || u.kind !== 'table');
  if (q.only) {
    l = l.filter((u) => q.only.has(u.id));
  } else if (q.scope !== null) {
    l = l.filter((u) => u.path === q.scope || u.path.startsWith(q.scope + '/'));
  }
  const tree = treeOf(l);
  q.open ??= firstOpen(tree);
  return { list: l, tree };
}

/** 要素が表示されるように、上位のフォルダを開く。 */
function reveal(cx, id) {
  const { q, units } = cx;
  const u = units.get(id);
  if ((q.only && !q.only.has(id)) || (q.scope !== null && !`${u.path}/`.startsWith(`${q.scope}/`))) {
    q.only = null;
    q.scope = null;
    q.open = null;
  }
  scopeOf(cx);
  let key = '';
  for (const p of u.dir) {
    key = key ? `${key}/${p}` : p;
    q.open.add(key);
  }
  q.open.add(key + '/.');
}

function pick(cx, id) {
  const { q } = cx;
  if (id && !id.startsWith('d:')) {
    if (!cx.items.some((x) => x.id === id)) {
      reveal(cx, id);
    }
    const g = cx.units.get(id).g;
    q.cur = id;
    if (g) {
      S.cur = g;
      viewed(g);
      target();
    }
  }
  q.sel = id;
  cx.draw();
  const el = cx.center.querySelector('.nd.sel');
  el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  el?.focus({ preventScroll: true });
}

function drawAll(cx) {
  const { q, center } = cx;
  const { list, tree } = scopeOf(cx);
  const items = itemsOf(tree, q.open);
  const at = new Map();
  items.forEach((x, i) => x.ids.forEach((id) => at.set(id, i)));
  const kinds = new Set([...q.kinds, ...(q.tb ? ['db'] : [])]);
  const edges = edgesOf(kinds, (id) => at.has(id));
  const links = new Map();
  for (const e of edges) {
    const [s, t] = [at.get(e.s), at.get(e.t)];
    if (s !== t) {
      const k = s + ' ' + t;
      (links.get(k) || links.set(k, { s, t, l: [] }).get(k)).l.push(e);
    }
  }
  const old = center.querySelector('.canvas');
  const shown = items.map((x) => x.id).join('\n');
  const keep = old && cx.shown === shown && [old.scrollLeft, old.scrollTop];
  Object.assign(cx, { shown, list, items, kinds, edges, links: [...links.values()] });
  if (q.sel && !items.some((x) => x.id === q.sel)) {
    q.sel = null;
  }
  const canvas = h('div', { cls: 'canvas dg' });
  center.replaceChildren(tools(cx), canvas);
  if (items.length > LIMIT) {
    canvas.append(
      h(
        'div',
        { cls: 'empty' },
        `表示する要素が ${num(items.length)} 件あります。「フォルダを自動でまとめる」を選択するか、フォルダを選択して対象を絞り込んでください。`,
      ),
    );
  } else if (!items.length) {
    canvas.append(h('div', { cls: 'empty' }, '表示する要素はありません。'));
  } else {
    board(cx, canvas);
  }
  if (keep) {
    canvas.scrollTo(...keep);
  } else {
    // 開いたフォルダの内容、選択した要素か、左端の要素が見える位置に移動する
    const i = q.show ? items.findIndex((x) => x.up === q.show || x.key === q.show + '/.') : -1;
    const el =
      canvas.querySelectorAll('.nd')[i] || canvas.querySelector('.nd.sel') || canvas.querySelector('.nd.first');
    el?.scrollIntoView({ block: 'center', inline: 'center' });
  }
  q.show = null;
  detailOf(cx);
}

/** フォルダの内容を表示する。 */
function openDir(cx, x) {
  cx.q.open.add(x.key);
  Object.assign(cx.q, { sel: null, show: x.key });
  cx.draw();
}

/** 操作欄。 */
function tools(cx) {
  const { q, draw, items } = cx;
  const reset = (o) => {
    Object.assign(q, o);
    draw();
  };
  const zoom = (z) => reset({ zoom: z && Math.max(0.2, Math.min(2, z)) });
  const dirs = items.some((x) => x.kind !== 'unit');
  return h(
    'div',
    { cls: 'bar' },
    q.only || q.scope !== null
      ? h(
          'span',
          { cls: 'focus' },
          '対象：' + (q.only ? `循環する要素 ${num(q.only.size)} 件` : dirText(q.scope)) + ' ',
          h('button', { cls: 'btn', onclick: () => reset({ only: null, scope: null, open: null }) }, '絞り込みを解除'),
        )
      : null,
    h(
      'span',
      { cls: 'zm', role: 'group', 'aria-label': '表示の倍率' },
      h('button', { cls: 'btn', 'aria-label': '縮小', onclick: () => zoom(cx.zoom / 1.25) }, '−'),
      h('button', { cls: 'btn', 'aria-label': '拡大', onclick: () => zoom(cx.zoom * 1.25) }, '＋'),
      h('button', { cls: 'btn', onclick: () => zoom(cx.all?.()) }, '全体を表示'),
    ),
    h('button', { cls: 'btn', onclick: () => reset({ open: null }) }, 'フォルダを自動でまとめる'),
    h(
      'button',
      {
        cls: 'btn',
        disabled: !dirs,
        onclick: () => {
          const open = new Set();
          const walk = (t) => {
            open.add(t.key).add(t.key + '/.');
            t.ch.forEach(walk);
          };
          walk(scopeOf(cx).tree);
          reset({ open });
        },
      },
      'クラス・ファイルをすべて表示',
    ),
    kindBoxes(q.kinds, ['db'], draw),
    h(
      'label',
      null,
      h('input', { type: 'checkbox', checked: q.tb, onchange: (e) => reset({ tb: e.target.checked }) }),
      TABLES,
    ),
    h(
      'label',
      { title: '選択した要素から、間接的に依存する要素も強調します。' },
      h('input', { type: 'checkbox', checked: !!q.deep, onchange: (e) => reset({ deep: e.target.checked }) }),
      '間接的な依存も強調',
    ),
    h('button', { cls: 'btn', onclick: () => csv(cx) }, 'CSV出力'),
  );
}

const label = (cx, x) => {
  if (x.kind === 'unit') {
    const u = cx.units.get(x.id);
    return [u.n, u.kind === 'table' ? TABLES : dirName(u.path)[0]];
  }
  const [n, m] = dirName(x.kind === 'own' ? x.dir : x.key);
  const l = n.split(/[./]/);
  const sep = /^[\w.]+$/.test(n) && n.includes('.') ? '.' : '/';
  return [
    (l.length > 2 ? '…' + sep : '') + l.slice(-2).join(sep) + (x.kind === 'own' ? '（直下）' : ''),
    `${num(x.ids.length)} 件${m ? '　' + m : ''}`,
  ];
};
const colorOf = (cx, x) => {
  const c = new Map();
  for (const id of x.ids) {
    const k = kindOf(cx.units.get(id))[1];
    c.set(k, (c.get(k) || 0) + 1);
  }
  return [...c].sort((a, b) => b[1] - a[1])[0][0];
};

/** 図を描画する。 */
function board(cx, canvas) {
  const { q, items, links } = cx;
  const linked = new Set(links.flatMap((e) => [e.s, e.t]));
  const main = items.map((_, i) => i).filter((i) => linked.has(i));
  const alone = items.map((_, i) => i).filter((i) => !linked.has(i));
  const no = new Map(main.map((v, i) => [v, i]));
  const L = main.length
    ? layered(
        main.length,
        links.map((e) => [no.get(e.s), no.get(e.t), e.l.length]),
        { height: H },
      )
    : { x: [], y: [], paths: [], comp: [] };
  const X = (c) => PAD + c * (W + GAP);
  const pos = new Map(main.map((v, i) => [v, [X(L.x[i]), PAD + L.y[i]]]));
  let bottom = Math.max(0, ...L.y.map((y) => y + H / 2), ...L.paths.flat().map((p) => p[1])) + PAD;
  let wide = X(Math.max(0, ...L.x)) + W + PAD;
  const board = h('div', { cls: 'board' + (links.length > 120 ? ' many' : '') });
  const svg = h('svg');
  board.append(svg);
  if (alone.length) {
    bottom += main.length ? 22 : 0;
    board.append(
      h('div', { cls: 'dpa', style: `left:${PAD}px;top:${bottom}px` }, `依存関係のない要素（${num(alone.length)}）`),
    );
    bottom += 28;
    const per = Math.max(1, Math.floor((Math.max(wide, canvas.clientWidth || 900) - PAD * 2 + 14) / (W + 14)));
    alone.forEach((v, i) => {
      pos.set(v, [PAD + (i % per) * (W + 14), bottom + Math.floor(i / per) * (H + 10) + H / 2]);
      wide = Math.max(wide, PAD * 2 + ((i % per) + 1) * (W + 14));
    });
    bottom += Math.ceil(alone.length / per) * (H + 10) + PAD;
  }
  // 倍率を指定していない場合は、文字を読める範囲で、幅に合わせて縮小する
  const Z = (cx.zoom = q.zoom || Math.max(0.75, Math.min(1, (canvas.clientWidth - 4) / wide)));
  board.style.cssText = `width:${wide}px;height:${bottom}px;transform:scale(${Z})`;
  svg.setAttribute('width', wide);
  svg.setAttribute('height', bottom);
  svg.append(
    h(
      'defs',
      null,
      ['n', 'c', 'h'].map((k) =>
        h(
          'marker',
          {
            id: 'dg-' + k,
            viewBox: '0 0 8 8',
            refX: 7,
            refY: 4,
            markerWidth: 9,
            markerHeight: 9,
            markerUnits: 'userSpaceOnUse',
            orient: 'auto',
          },
          h('path', { d: 'M0 0L8 4L0 8z', cls: 'dga ' + k }),
        ),
      ),
    ),
  );
  const paths = links.map((e, i) => {
    const cyc = L.comp[no.get(e.s)] === L.comp[no.get(e.t)];
    const pts = L.paths[i].map(([c, y]) => [X(c), PAD + y]);
    const back = pts[0][0] > pts[pts.length - 1][0];
    let d = '';
    pts.forEach(([x, y], k) => {
      if (!k) {
        d = `M${back ? x : x + W} ${y}`;
        return;
      }
      const from = pts[k - 1];
      const a = back ? from[0] : from[0] + W;
      const last = k === pts.length - 1;
      const b = (back ? x + W : x) + (last ? (back ? 3 : -3) : 0);
      d += `C${(a + b) / 2} ${from[1]} ${(a + b) / 2} ${y} ${b} ${y}`;
      if (!last) {
        d += `L${back ? x : x + W} ${y}`;
      }
    });
    const p = h('path', {
      d,
      cls: 'ed' + (cyc ? ' cy' : ''),
      style: `stroke-width:${(1 + Math.min(4, Math.log2(e.l.length) * 0.7)).toFixed(1)}`,
    });
    svg.append(p);
    return p;
  });
  const first = main[L.x.indexOf(0)];
  const els = items.map((x, i) => {
    const [n, s] = label(cx, x);
    const [l, y] = pos.get(i);
    const dir = x.kind !== 'unit';
    const full = dir ? dirText(x.kind === 'own' ? x.dir : x.key) : cx.units.get(x.id).f || x.id.slice(2);
    const el = h(
      'button',
      {
        cls: 'nd' + (dir ? ' dir' : '') + (q.sel === x.id ? ' sel' : '') + (i === first ? ' first' : ''),
        'data-id': x.id,
        style: `--c:var(--k-${colorOf(cx, x)});left:${l}px;top:${y - H / 2}px;width:${W}px;height:${H}px`,
        title: full + (dir ? '\nダブルクリックすると、内容を表示します。' : ''),
        // 選択すると図を描画し直すため、ダブルクリックは回数で判定する
        onclick: (e) => {
          if (dir && e.detail > 1) {
            openDir(cx, x);
          } else {
            cx.pick(q.sel === x.id ? null : x.id);
          }
        },
        onmouseenter: () => q.sel || lit(i),
        onmouseleave: () => q.sel || lit(-1),
      },
      h('b', null, n),
      h('small', null, s || '\u00a0'),
    );
    board.append(el);
    return el;
  });
  const flat = links.map((e) => ({ s: e.s, t: e.t }));
  function lit(i) {
    board.classList.toggle('hl', i >= 0);
    const dn = i >= 0 ? reach(i, flat, 1, q.deep) : new Set();
    const up = i >= 0 ? reach(i, flat, -1, q.deep) : new Set();
    els.forEach((el, k) => el.classList.toggle('h', k === i || dn.has(k) || up.has(k)));
    links.forEach((e, k) => {
      const on =
        i >= 0 &&
        (((e.s === i || (q.deep && dn.has(e.s))) && (dn.has(e.t) || (q.deep && e.t === i))) ||
          ((e.t === i || (q.deep && up.has(e.t))) && (up.has(e.s) || (q.deep && e.s === i))));
      paths[k].classList.toggle('h', !!on);
    });
  }
  lit(items.findIndex((x) => x.id === q.sel));
  canvas.append(h('div', { style: `width:${wide * Z}px;height:${bottom * Z}px` }, board));
  cx.all = () => Math.min(1, (canvas.clientWidth - 4) / wide, (canvas.clientHeight - 4) / bottom);
}

/** 右のペイン。 */
function detailOf(cx) {
  const { q, items, edges, kinds, pane, units, list } = cx;
  const x = items.find((y) => y.id === q.sel);
  const button = (t, f) => h('button', { cls: 'btn', onclick: f }, t);
  const close =
    x?.up && q.open.has(x.up)
      ? button('上位のフォルダにまとめる', () => {
          const dir = x.up.replace(/\/\.$/, '');
          for (const k of [...q.open]) {
            if (k === x.up || (!x.up.endsWith('/.') && k.startsWith(dir + '/'))) {
              q.open.delete(k);
            }
          }
          q.sel = 'd:' + x.up;
          cx.draw();
        })
      : null;
  if (x?.kind === 'unit') {
    pane.replaceChildren(
      ...unitPane(units.get(x.id), edges, kinds, cx.pick, [
        button('ネットワーク図で表示', () => {
          S.net.want = x.id;
          S.net.cur = null;
          openTab('net');
        }),
        close,
      ]),
    );
    return;
  }
  if (x) {
    const own = new Set(x.ids);
    const key = x.kind === 'own' ? x.dir : x.key;
    pane.replaceChildren(
      h(
        'div',
        { cls: 'hd' },
        h('span', { cls: 'kd', style: '--c:var(--k-oth)' }, key === TABLES ? TABLES : 'フォルダ'),
        h('h2', null, label(cx, x)[0]),
        h('div', { cls: 'loc' }, `${dirText(key)}　${num(x.ids.length)} 件`),
        h(
          'div',
          { cls: 'act' },
          button('内容を表示', () => {
            openDir(cx, x);
          }),
          x.kind === 'dir' && key !== TABLES
            ? button('このフォルダだけを表示', () => {
                Object.assign(q, { scope: key, open: null, sel: null });
                cx.draw();
              })
            : null,
          close,
        ),
      ),
      h(
        'div',
        { cls: 'dep' },
        pairSection(
          '依存先',
          edges.filter((e) => own.has(e.s) && !own.has(e.t)),
          kinds,
          cx.pick,
          'ほかのフォルダへの依存はありません。',
        ),
        pairSection(
          '依存元',
          edges.filter((e) => !own.has(e.s) && own.has(e.t)),
          kinds,
          cx.pick,
          'ほかのフォルダからの依存はありません。',
        ),
        h(
          'section',
          null,
          h('h3', null, `含まれる要素（${num(x.ids.length)}）`),
          h(
            'ul',
            { cls: 'rel' },
            x.ids
              .slice(0, 100)
              .map((id) =>
                h(
                  'li',
                  null,
                  tag(units.get(id)),
                  h('button', { cls: 'lnk', onclick: () => cx.pick(id) }, units.get(id).n),
                ),
              ),
          ),
          x.ids.length > 100 ? h('p', { cls: 'sub' }, `ほかに ${num(x.ids.length - 100)} 件あります。`) : null,
        ),
      ),
    );
    return;
  }
  pane.replaceChildren(
    h(
      'div',
      { cls: 'dep' },
      h(
        'p',
        null,
        '矢印は、使用する側から使用される側に向かいます。線の太さは、依存するクラス・ファイルの組の数を表します。',
      ),
      h('p', { cls: 'lg' }, h('span', null, h('i', { cls: 'cyl' }), '循環する依存')),
      oldNote(),
      cycleList(
        list.map((u) => u.id),
        edges,
        cx.pick,
        (l) => {
          Object.assign(q, { only: new Set(l), scope: null, open: null, sel: null });
          cx.draw();
        },
      ),
    ),
  );
}

function csv(cx) {
  const { edges, units, kinds } = cx;
  const z = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
  const on = ['call', 'api', 'imp', 'inh', 'db'].filter((k) => kinds.has(k));
  const rows = [
    ['依存元', '依存元のファイル', '依存先', '依存先のファイル', ...on.map((k) => KIND_NAME[k])],
    ...edges.map((e) => {
      const [s, t] = [units.get(e.s), units.get(e.t)];
      return [s.n, s.f, t.n, t.f, ...on.map((k) => e.k[k] || '')];
    }),
  ];
  save(
    new Blob(['\ufeff' + rows.map((r) => r.map(z).join(',')).join('\r\n')], { type: 'text/csv' }),
    `${G.r.name}_依存関係.csv`,
  );
}
