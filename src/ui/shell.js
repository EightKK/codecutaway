// 画面の枠・タブ・最近見た要素・お気に入り。
import { depTab } from './dep-graph.js';
import { areaTab } from './area-tab.js';
import { netTab } from './network.js';
import { aiAllDialog } from './ai-all.js';
import { aiDialog } from './ai.js';
import { setPicked } from './analyze.js';
import { checkTab, checks } from './checks.js';
import { crudTab } from './crud.js';
import { diagNote, diagTab } from './diagnosis.js';
import { diffTab } from './diff.js';
import { dupTab } from './dup.js';
import { app, h, num } from './dom.js';
import { guideFrom, guideStrip, guideTab } from './guide.js';
import { addTargets, impTab } from './impact.js';
import { badge, sub, title } from './kinds.js';
import { mapTab } from './map.js';
import { metricTab } from './metric.js';
import { G, S, index, setG } from './model.js';
import { go, reveal, search } from './navigate.js';
import { queryTab } from './query.js';
import { saveDialog } from './save.js';
import { screenTab } from './screen-tab.js';
import { seqTab } from './sequence.js';
import { start } from './start.js';
import { stateTab } from './state.js';
import { sumTab } from './summary.js';
import { testTab } from './tests.js';
import { txTab } from './transaction.js';
import { updTab } from './updates-tab.js';

/** URL の「#」に続く要素の ID。形式が正しくない場合は、要素を指定していないものとして扱う。 */
function hashId() {
  try {
    return decodeURIComponent(location.hash.slice(1));
  } catch {
    return '';
  }
}

// ---------- 全体 ----------
export function show(r) {
  setG(index(r));
  document.title = `${r.name} - CodeCutaway`;
  S.root = S.sel = S.cur = S.mapCur = S.pin = S.sq = null;
  S.last = {};
  // 型の定義だけのソースなどで、依存関係だけがある場合
  if (!r.nodes.length) {
    S.tab = 'dep';
  }
  const id = hashId();
  if (G.N.has(id)) {
    S.root = S.sel = S.cur = S.mapCur = id;
    reveal(id);
    viewed(id);
  } else {
    const f = r.nodes.filter((n) => n.k === 'page' && n.title && G.end.has(n.id));
    S.seg = r.nodes.some((n) => n.k === 'page')
      ? 'page'
      : r.nodes.some((n) => n.k === 'api')
        ? 'api'
        : r.nodes.some((n) => n.k === 'method')
          ? 'java'
          : 'table';
    void f;
  }
  shell();
}

addEventListener('hashchange', () => {
  const id = hashId();
  if (G && G.N.has(id) && id !== S.sel) {
    S.root = S.sel = S.cur = S.mapCur = id;
    viewed(id);
    S.pin = null;
    S.only = false;
    S.wide.clear();
    S.tab = 'map';
    reveal(id);
    shell();
  }
});

export let bodyEl;
export let listEl;
/** listEl を変更する（ほかのモジュールからは直接代入できないため）。 */
export function setListEl(value) {
  listEl = value;
}
export let centerEl;
/** centerEl を変更する（ほかのモジュールからは直接代入できないため）。 */
export function setCenterEl(value) {
  centerEl = value;
}
export let detailEl;
/** detailEl を変更する（ほかのモジュールからは直接代入できないため）。 */
export function setDetailEl(value) {
  detailEl = value;
}
const NAV = () => [
  [
    '構造',
    [
      ['map', '構造図'],
      ['scr', '画面イメージ'],
      ['seq', 'シーケンス図'],
      ['imp', '影響調査'],
      ['dep', '依存関係図'],
      ['net', 'ネットワーク図'],
      ['area', '業務間の依存'],
    ],
  ],
  [
    'データ',
    [
      ['crud', 'CRUD表'],
      ['upd', '更新内容'],
      ['qry', '参照条件'],
      ['tx', 'トランザクション'],
      ['st', '状態遷移'],
    ],
  ],
  [
    '品質',
    [
      ['met', '指標'],
      ['dup', '共通化の候補'],
      ['tst', 'テスト'],
      ['check', `要確認（${num(checks().reduce((a, x) => a + x.rows.length, 0))}）`],
    ],
  ],
  ['差分比較', [['diff', '差分比較']]],
  [
    '概要',
    [
      ['sum', '概要'],
      ['diag', '診断'],
    ],
  ],
  ['使い方', [['how', '使い方']]],
];
/** 画面の名前（分類 ＞ タブ）。 */
export const screenName = (k) => {
  for (const [g, l] of NAV()) {
    for (const [t, n] of l) {
      if (t === k) {
        return l.length > 1 ? `${g} ＞ ${n.replace(/（.*$/, '')}` : g;
      }
    }
  }
  return '';
};
/** 対象の要素を使用するタブ。 */
const USES = new Set(['map', 'scr', 'seq', 'crud', 'upd', 'qry', 'tx', 'st', 'imp', 'met', 'dep', 'net']);
/** 検索の入力欄に、候補の一覧を付ける。 */
export function finder(inp, hits, pick, lim, ok) {
  let hi = 0;
  const label = (n) =>
    n.k === 'api'
      ? sub(n) || n.p
      : [sub(n), ['method', 'class', 'col', 'table', 'view'].includes(n.k) ? '' : n.f].filter(Boolean).join('　');
  const run = () => {
    const q = inp.value.trim().toLowerCase();
    if (!q) {
      hits.hidden = true;
      return;
    }
    const l = search(q, lim, ok);
    hi = 0;
    hits.replaceChildren(
      ...(l.length
        ? l.map((n) =>
            h(
              'button',
              {
                onmousedown: (e) => {
                  e.preventDefault();
                  hits.hidden = true;
                  pick(n.id);
                },
              },
              badge(n),
              h('span', null, n.k === 'col' ? n.n : title(n)),
              h('small', null, label(n)),
            ),
          )
        : [h('div', { cls: 'empty' }, '一致する要素はありません。')]),
    );
    hits.children[0]?.classList.add('on');
    hits.hidden = false;
  };
  inp.oninput = run;
  inp.onfocus = run;
  inp.onblur = () => {
    hits.hidden = true;
  };
  inp.onkeydown = (e) => {
    const c = hits.children;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      c[hi]?.classList.remove('on');
      hi = Math.max(0, Math.min(c.length - 1, hi + (e.key === 'ArrowDown' ? 1 : -1)));
      c[hi]?.classList.add('on');
      c[hi]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && !e.isComposing) {
      c[hi]?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    } else if (e.key === 'Escape') {
      hits.hidden = true;
    }
  };
}

// ---------- お気に入り・最近見た要素 ----------
const LS = () => 'codecutaway:' + G.r.name;
export function marks() {
  if (G.mk) {
    return G.mk;
  }
  let d = {};
  try {
    d = JSON.parse(localStorage.getItem(LS()) || '{}');
  } catch {
    /* 保存できない環境 */
  }
  const ok = (l) => (l || []).filter((i) => G.N.has(i));
  G.mk = {
    fav: [...new Set([...ok(G.r.fav), ...ok(d.fav)])],
    rec: ok(d.rec),
    imp: (d.imp || G.r.imp || []).filter((x) => G.N.has(x.id)),
  };
  G.r.fav = G.mk.fav.slice();
  G.r.imp = G.mk.imp;
  return G.mk;
}

export function keep() {
  const m = marks();
  G.r.fav = m.fav.slice();
  G.r.imp = m.imp;
  try {
    localStorage.setItem(LS(), JSON.stringify(m));
  } catch {
    /* 保存できない環境 */
  }
}

export const viewed = (id) => {
  const m = marks();
  if (!id || m.rec[0] === id || !G.N.has(id)) {
    return;
  }
  m.rec = [id, ...m.rec.filter((x) => x !== id)].slice(0, 40);
  keep();
};
function toggleFav(id) {
  const m = marks();
  m.fav = m.fav.includes(id) ? m.fav.filter((x) => x !== id) : [id, ...m.fav];
  keep();
  target();
}

const star = (id) => {
  const on = marks().fav.includes(id);
  return h(
    'button',
    {
      cls: 'star' + (on ? ' on' : ''),
      'aria-pressed': on ? 'true' : 'false',
      title: on ? 'お気に入りから削除' : 'お気に入りに追加',
      'aria-label': on ? 'お気に入りから削除' : 'お気に入りに追加',
      onclick: (e) => {
        e.stopPropagation();
        toggleFav(id);
      },
    },
    on ? '★' : '☆',
  );
};
/** 対象の要素。 */
export const curNode = () => G.N.get(S.cur) || null;
let targetEl = null;
export function target() {
  if (!targetEl) {
    return;
  }
  const n = curNode();
  const m = marks();
  const open = targetEl.querySelector('details.mk')?.open;
  if (!USES.has(S.tab)) {
    targetEl.replaceChildren();
    return;
  }
  const list = (l, none) =>
    l.length
      ? h(
          'ul',
          { cls: 'rel' },
          l.map((i) => {
            const x = G.N.get(i);
            return h(
              'li',
              null,
              star(i),
              badge(x),
              h(
                'span',
                { style: 'min-width:0' },
                h('button', { cls: 'lnk', onclick: () => focus(i) }, x.k === 'col' ? x.n : title(x)),
                h('div', { cls: 'sub' }, sub(x)),
              ),
            );
          }),
        )
      : h('p', { cls: 'sub' }, none);
  const box = h(
    'details',
    { cls: 'mk' },
    h('summary', { cls: 'btn' }, 'お気に入り・最近見た要素'),
    h(
      'div',
      { cls: 'mkp' },
      h('section', null, h('h3', null, 'お気に入り'), list(m.fav, '☆ を選択すると、ここに追加します。')),
      h(
        'section',
        null,
        h('h3', null, '最近見た要素'),
        list(m.rec.slice(0, 20), '要素を選択すると、ここに表示します。'),
      ),
    ),
  );
  if (open) {
    box.open = true;
  }
  targetEl.replaceChildren(
    ...(n
      ? [
          h('span', { cls: 'tl' }, '対象'),
          badge(n),
          h(
            'b',
            { title: n.n + (n.f ? `\n${n.f}:${n.l}` : '') },
            n.k === 'col' ? n.n : title(n) + (n.k === 'page' && n.route ? `（${n.route}）` : ''),
          ),
          h('span', { cls: 'sub ts' }, n.k === 'page' ? '' : sub(n)),
          star(n.id),
          h('button', { cls: 'btn', onclick: () => aiDialog(n.id) }, 'AI向けの出力'),
          S.tab === 'imp'
            ? null
            : h(
                'button',
                {
                  cls: 'btn',
                  disabled: (m.imp || []).some((x) => x.id === n.id),
                  onclick: () => {
                    addTargets([n.id]);
                    target();
                  },
                },
                (m.imp || []).some((x) => x.id === n.id) ? '影響調査に追加済' : '影響調査に追加',
              ),
        ].filter(Boolean)
      : [h('span', { cls: 'sub' }, '対象の要素を選択していません。')]),
    box,
  );
}

addEventListener('pointerdown', (e) => {
  const d = document.querySelector('details.mk[open]');
  if (d && !d.contains(e.target)) {
    d.open = false;
  }
});

/** 現在のタブのまま、対象の要素を変更する。 */
export function focus(id) {
  if (!G.N.has(id)) {
    return;
  }
  if (S.tab === 'map' || !USES.has(S.tab)) {
    go(id);
    return;
  }
  S.cur = S.sel = id;
  S.line = 0;
  viewed(id);
  shell();
}

export function openTab(k) {
  if (k === 'map' && S.cur && S.cur !== S.mapCur && G.N.has(S.cur)) {
    go(S.cur);
    return;
  }
  if (k === 'how' && S.tab !== 'how') {
    guideFrom(S.tab);
  }
  S.tab = k;
  if (USES.has(k) && k !== 'map' && k !== 'met') {
    S.sel = S.cur || S.sel;
  }
  shell();
}

export function shell() {
  const nav = NAV();
  const grp = nav.find(([, l]) => l.some(([k]) => k === S.tab)) || nav[0];
  S.last[grp[0]] = S.tab;
  S.cur ??= S.sel || S.root;
  const inp = h('input', { type: 'search', placeholder: '名前・説明・URL で検索', 'aria-label': '検索' });
  const hits = h('div', { cls: 'hits', hidden: true });
  finder(inp, hits, focus, 60);
  bodyEl = h('div', { style: 'min-height:0;min-width:0;display:grid' });
  targetEl = h('div', { cls: 'tgt' });
  const note =
    S.note && S.tab !== 'diag' && S.tab !== 'how'
      ? h(
          'div',
          { cls: 'gst dgx', role: 'status' },
          h('div', null, h('b', null, 'つながっていない箇所があります。'), ' ' + diagNote()),
          h(
            'div',
            { cls: 'gsa' },
            h(
              'button',
              {
                cls: 'btn',
                onclick: () => {
                  S.note = false;
                  openTab('diag');
                },
              },
              '原因と対処を表示',
            ),
            h(
              'button',
              {
                cls: 'btn',
                onclick: () => {
                  S.note = false;
                  shell();
                },
              },
              '閉じる',
            ),
          ),
        )
      : null;
  const strip = note || guideStrip(shell);
  const two = grp[1].length > 1 || USES.has(S.tab) || !!strip;
  app.replaceChildren(
    h(
      'div',
      { cls: 'shell' + (two ? ' two' : '') },
      h(
        'header',
        null,
        h('h1', null, 'CodeCutaway'),
        h('span', { cls: 'pj', title: `${G.r.name}\n解析日時: ${new Date(G.r.at).toLocaleString('ja-JP')}` }, G.r.name),
        h(
          'div',
          { cls: 'tabs', role: 'tablist', 'aria-label': '分類' },
          nav.map(([t, l]) =>
            h(
              'button',
              {
                role: 'tab',
                'aria-selected': grp[0] === t ? 'true' : 'false',
                onclick: () => openTab(S.last[t] || l[0][0]),
              },
              t,
            ),
          ),
        ),
        h('span', { cls: 'sp' }),
        h('div', { cls: 'find' }, inp, hits),
        h('button', { cls: 'btn', onclick: () => aiAllDialog() }, 'AI向けの出力（全体）'),
        h('button', { cls: 'btn', onclick: saveDialog }, '解析結果を保存'),
        h(
          'button',
          {
            cls: 'btn',
            onclick: () => {
              setPicked([]);
              setG(null);
              history.replaceState(null, '', location.pathname + location.search);
              start();
            },
          },
          '別のフォルダを解析',
        ),
      ),
      two
        ? h(
            'div',
            { cls: 'subbar' },
            grp[1].length > 1
              ? h(
                  'div',
                  { cls: 'tabs s', role: 'tablist', 'aria-label': grp[0] },
                  grp[1].map(([k, t]) =>
                    h(
                      'button',
                      { role: 'tab', 'aria-selected': S.tab === k ? 'true' : 'false', onclick: () => openTab(k) },
                      t,
                    ),
                  ),
                )
              : null,
            targetEl,
            strip,
          )
        : null,
      bodyEl,
    ),
  );
  target();
  const n = curNode();
  if (S.tab === 'map') {
    mapTab();
  } else if (S.tab === 'scr') {
    screenTab(bodyEl, n, focus);
  } else if (S.tab === 'crud') {
    crudTab();
  } else if (S.tab === 'upd') {
    updTab();
  } else if (S.tab === 'seq') {
    if (n && S.sq?.id !== n.id) {
      S.sq = {
        ...(S.sq || { depth: 4, tb: false, fr: true, db: true, tx: true }),
        id: n.id,
        at: new Map(),
        hide: new Set(),
      };
    }
    seqTab(bodyEl, focus);
  } else if (S.tab === 'qry') {
    queryTab(bodyEl, n, focus);
  } else if (S.tab === 'tx') {
    S.focus = focus;
    txTab(bodyEl, n);
  } else if (S.tab === 'imp') {
    impTab(bodyEl);
  } else if (S.tab === 'dep') {
    depTab(bodyEl);
  } else if (S.tab === 'net') {
    netTab(bodyEl);
  } else if (S.tab === 'area') {
    areaTab(bodyEl);
  } else if (S.tab === 'st') {
    stateTab(bodyEl, n, focus);
  } else if (S.tab === 'met') {
    metricTab(bodyEl);
  } else if (S.tab === 'dup') {
    dupTab(bodyEl);
  } else if (S.tab === 'diff') {
    diffTab(bodyEl);
  } else if (S.tab === 'check') {
    checkTab();
  } else if (S.tab === 'how') {
    guideTab(bodyEl);
  } else if (S.tab === 'tst') {
    testTab(bodyEl);
  } else if (S.tab === 'diag') {
    bodyEl.replaceChildren(diagTab());
  } else {
    sumTab();
  }
}
