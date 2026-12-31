// 「画面イメージ」の画面。ソースから再現した画面に、入力した値の登録先と、表示する値の取得元を対応付けて表示する。
import { h, num } from './dom.js';
import { valueEl } from './expr.js';
import { both, jp, title } from './kinds.js';
import { layout } from './layout.js';
import { G, S, closure } from './model.js';
import { go } from './navigate.js';
import { save } from './save.js';
import {
  chainKey,
  colName,
  condTexts,
  hasLink,
  innerText,
  itemsOf,
  kindOf,
  movesOf,
  optionsOf,
  originInfo,
  originsIn,
  pageMoves,
  screenOf,
  selectTab,
  tabMoves,
  tabsFor,
  targetOf,
  textOf,
  toggle,
} from './screen-data.js';
import { PANE_HEAD, drawScreen, paneOf } from './screen-draw.js';
import { colLbl, condsOf, opNm, whereOf } from './updates.js';

const SIZES = [
  [1280, 800, 'PC（幅 1280）'],
  [1920, 1080, 'PC（幅 1920）'],
  [820, 1180, 'タブレット（幅 820）'],
  [412, 915, 'スマートフォン（幅 412）'],
];
const FROM = { query: 'クエリー', path: 'URL', body: '本文', header: 'ヘッダー', form: '本文', part: '本文' };

/** 対象の要素に関係する画面。 */
function pageFor(cur) {
  if (!cur) {
    return null;
  }
  if (screenOf(cur.id)) {
    return cur.id;
  }
  const own = G.r.nodes.find((n) => n.k === 'page' && n.f === cur.f && screenOf(n.id));
  return own?.id || [...closure([cur.id], -1).keys()].find((i) => screenOf(i)) || null;
}

/** 切り替えた表示。state は条件、tab はタブ、pane は id で指定するタブ、open はダイアログ。 */
const fresh = () => ({ state: new Map(), tab: new Map(), pane: new Set(), open: new Map() });

export function screenTab(bodyEl, cur, focus) {
  const q = (S.scr ??= { f: '', size: 0, mark: true, v: 'fig', id: null });
  const id = pageFor(cur) || q.id;
  if (id !== q.id) {
    Object.assign(q, { id, sel: null, up: null, y: 0, ...fresh() });
  }
  if (!q.state) {
    Object.assign(q, fresh());
  }
  // 移動元の画面で選択したタブを表示する
  if (q.want?.id === id) {
    tabsFor(id, q.want.q).forEach((t) => selectTab(screenOf(id), [t.g, t.i], q));
  }
  q.want = null;
  const side = h('div', { cls: 'side' });
  const cen = h('div', { cls: 'center' });
  const det = h('div', { cls: 'detail' });
  const cx = { q, id, cen, det, focus, sc: id && screenOf(id) };
  bodyEl.replaceChildren(layout('map st3', side, cen, det, 'lwSc', () => cx.fit?.()));
  if (!G.r.screens) {
    side.remove();
    cen.append(
      h(
        'div',
        { cls: 'empty' },
        (G.r.v || 0) < 7
          ? 'この解析結果には、画面イメージの情報がありません。フォルダを再度解析してください。'
          : '画面イメージを表示できるのは、Vue・JSP・Thymeleaf・HTML・GWT・SmartGWT の画面です。該当する画面のソースがありません。',
      ),
    );
    return;
  }
  pages(cx, side);
  if (!cx.sc) {
    cen.append(h('div', { cls: 'empty' }, '左の一覧で、画面を選択してください。'));
    return;
  }
  center(cx);
  detail(cx);
}

/** 画面の一覧。 */
function pages(cx, side) {
  const { q, id, focus } = cx;
  const all = G.r.nodes.filter((n) => screenOf(n.id)).sort((a, b) => ((a.route || a.f) < (b.route || b.f) ? -1 : 1));
  // GWT の画面は、クラスの説明やウィンドウの見出しを名称として表示する
  const name = (n) => (screenOf(n.id).gw && jp(n)) || title(n);
  const at = (n) => (name(n) === title(n) ? n.route || n.f : `${title(n)}（${n.route || n.f.split('/').pop()}）`);
  const ls = h('div', { cls: 'list' });
  const draw = () => {
    const w = q.f.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const l = all.filter((n) =>
      w.every((x) => `${name(n)} ${title(n)} ${n.route || ''} ${n.f}`.toLowerCase().includes(x)),
    );
    ls.replaceChildren(
      ...l.map((n) =>
        h(
          'button',
          { cls: 'row2' + (n.id === id ? ' on' : ''), title: n.f, onclick: () => focus(n.id) },
          h('span', null, name(n)),
          h('small', null, at(n)),
        ),
      ),
    );
    if (!l.length) {
      ls.append(h('div', { cls: 'empty' }, '一致する画面はありません。'));
    }
  };
  side.append(
    h('input', {
      cls: 'flt',
      type: 'search',
      value: q.f,
      placeholder: '画面名・URL で絞り込み',
      'aria-label': '画面の絞り込み',
      oninput: (e) => {
        q.f = e.target.value;
        draw();
      },
    }),
    ls,
  );
  draw();
  const on = ls.querySelector('.on');
  if (on) {
    requestAnimationFrame(() => on.scrollIntoView({ block: 'nearest' }));
  }
}

function center(cx) {
  const { q, cen } = cx;
  const again = () => {
    cen.replaceChildren();
    center(cx);
  };
  const view = (k, t) =>
    h(
      'button',
      {
        cls: 'btn',
        'aria-pressed': q.v === k ? 'true' : 'false',
        onclick: () => {
          q.v = k;
          again();
        },
      },
      t,
    );
  const bar = h(
    'div',
    { cls: 'bar' },
    h('span', { cls: 'sw' }, view('fig', '画面イメージ'), view('list', `項目一覧（${num(itemsOf(cx.id).length)}）`)),
  );
  cen.append(bar);
  if (q.v === 'list') {
    cx.fit = null;
    bar.append(h('button', { cls: 'btn', onclick: () => csv(cx) }, 'CSV出力'));
    cen.append(table(cx));
    return;
  }
  bar.append(
    h(
      'label',
      null,
      '画面の大きさ',
      h(
        'select',
        {
          onchange: (e) => {
            q.size = +e.target.value;
            again();
          },
        },
        SIZES.map(([, , t], i) => h('option', { value: i, selected: i === q.size }, t)),
      ),
    ),
    h(
      'label',
      null,
      h('input', {
        type: 'checkbox',
        checked: q.mark,
        onchange: (e) => {
          q.mark = e.target.checked;
          cx.doc.documentElement.classList.toggle('cc-mark', q.mark);
        },
      }),
      '取得元のある値に下線を表示',
    ),
  );
  figure(cx);
}

/** 再現した画面。 */
function figure(cx) {
  const { q, cen, sc } = cx;
  const [w, ht] = SIZES[q.size];
  const frame = h('iframe', { cls: 'scf', title: '画面イメージ', tabindex: -1 });
  const box = h('div', { cls: 'scb' }, frame);
  cen.append(
    box,
    h(
      'p',
      { cls: 'sub scn' },
      'ソースから静的に再現した画面です。実行時に決まる値は項目の名称で、一覧は見本の1行で表示します。',
      sc.over ? '要素が多いため、一部を省略しています。' : '',
    ),
  );
  cx.fit = () => {
    const z = Math.min(1, (box.clientWidth - 24) / w);
    const hh = Math.max(ht, Math.floor((box.clientHeight - 24) / z));
    frame.style.cssText = `width:${w}px;height:${hh}px;transform:scale(${z});margin-bottom:${-hh * (1 - z)}px`;
  };
  cx.fit();
  new ResizeObserver(() => frame.isConnected && cx.fit?.()).observe(box);
  const doc = frame.contentDocument;
  cx.doc = doc;
  cx.overlays = drawScreen(doc, sc, q);
  doc.documentElement.scrollTop = q.y || 0;
  mark(cx);
  const hit = (t) => {
    for (let e = t.nodeType === 1 ? t : t.parentElement; e && e !== doc.body; e = e.parentElement) {
      if (e.__cc && e.classList.contains('cc-hit')) {
        return e;
      }
    }
    return null;
  };
  let over = null;
  const hover = (e) => {
    over?.classList.remove('cc-over');
    over = e;
    e?.classList.add('cc-over');
  };
  doc.addEventListener('mouseover', (e) => hover(hit(e.target)));
  doc.addEventListener('mouseleave', () => hover(null));
  doc.addEventListener('submit', (e) => e.preventDefault());
  doc.addEventListener('scroll', () => (q.y = doc.documentElement.scrollTop));
  doc.addEventListener('mousedown', (e) => /^(select|option)$/i.test(e.target.tagName) && e.preventDefault());
  doc.addEventListener(
    'click',
    (e) => {
      e.preventDefault();
      const x = hit(e.target);
      // タブ・メニューの見出しは、選択した内容の表示に切り替える
      const sw = e.target.nodeType === 1 && e.target.closest('.cc-sw');
      if (sw) {
        const n = sw.__cc;
        if (n.sw) {
          toggle(sc, n.sw, q.state);
        } else if (n.tg?.length) {
          // タブごとに画面が分かれている場合は、移動先だけを表示する
          if (sc.t[n.tg[0]].s[n.tg[1]].length || !linkAround(sc, sw)) {
            selectTab(sc, n.tg, q);
          }
        } else {
          const id = paneOf(sw);
          const group = [...doc.querySelectorAll(PANE_HEAD)].map(paneOf);
          const box = doc.getElementById(id).parentElement;
          group.filter((i) => doc.getElementById(i)?.parentElement === box).forEach((i) => q.pane.delete(i));
          q.pane.add(id);
        }
        q.sel = x?.__cc || (n.tg?.length ? n : null);
        q.up = linkAround(sc, x || sw);
        cen.replaceChildren();
        center(cx);
        detail(cx);
        return;
      }
      select(cx, x?.__cc || null, x);
    },
    true,
  );
}

function select(cx, n, el) {
  cx.q.sel = n;
  cx.q.up = linkAround(cx.sc, el);
  cx.selEl = el || null;
  mark(cx);
  detail(cx);
}
/** 選択した要素を囲む、リンクまたは画面を移動する操作。 */
function linkAround(sc, el) {
  for (let e = el; e; e = e.parentElement) {
    if (e.__cc && movesOf(sc, e.__cc).length) {
      return e.__cc;
    }
  }
  return null;
}
/** 選択した項目の位置を表示する。 */
function mark(cx) {
  const { doc, q } = cx;
  if (!doc) {
    return;
  }
  doc.querySelectorAll('.cc-on').forEach((e) => e.classList.remove('cc-on'));
  if (!q.sel) {
    return;
  }
  const el = cx.selEl?.isConnected ? cx.selEl : [...doc.querySelectorAll('.cc-hit')].find((e) => e.__cc === q.sel);
  el?.classList.add('cc-on');
  if (el && el !== cx.selEl) {
    el.scrollIntoView({ block: 'nearest' });
  }
  cx.selEl = el;
}

// ---------- 詳細 ----------
const row = (t, ...c) => h('div', { cls: 'scr' }, h('dt', null, t), h('dd', null, ...c));
const nodeLink = (id, t) =>
  G.N.has(id) ? h('button', { cls: 'lnk', onclick: () => go(id) }, t || title(G.N.get(id))) : t;
const place = (cx, n) => {
  const f = G.r.screens.files[n.f];
  return f
    ? h('button', { cls: 'lnk', onclick: () => go('f:' + f, n.l) }, `${f.split('/').slice(-2).join('/')}:${n.l}`)
    : null;
};

function detail(cx) {
  const { det, q, sc, id } = cx;
  const n = q.sel;
  const p = G.N.get(id);
  const b = h('div', { cls: 'scd' });
  if (n) {
    const l = [];
    if (n.i) {
      l.push(inputInfo(cx, n));
    } else if (!n.n) {
      l.push(valueInfo(cx, n));
    }
    if (n.n && !n.i && (hasLink(n) || n.tg?.length)) {
      const t = innerText(sc, n.k, q.state) || textOf(sc, n.a?.text ?? n.a?.title ?? n.a?.ariaLabel ?? n.a?.label);
      l.push(
        h('h2', null, h('span', { cls: 'kd', style: '--c:var(--k-page)' }, n.tg?.length ? 'タブ' : 'リンク'), ' ', t),
      );
      if (n.tg?.length && !sc.t[n.tg[0]].s[n.tg[1]].length && !q.up) {
        l.push(
          h(
            'p',
            { cls: 'sub' },
            'このタブで変わる内容を特定できません。「条件によって変わる表示」で切り替えてください。',
          ),
        );
      }
    }
    if (n.v?.length) {
      l.push(eventInfo(n));
    }
    const own = movesOf(sc, n);
    const around = q.up && q.up !== n && !own.length ? movesOf(sc, q.up) : [];
    const mv = moveRows([...own, ...(n.tg?.length ? tabMoves(sc, n.tg, around) : around)]);
    if (mv.length) {
      l.push(h('h3', null, countOf(mv)), moveList(cx, mv));
    } else if (hasLink(n)) {
      l.push(h('p', { cls: 'sub' }, '移動先の画面を特定できません。'));
    }
    if (n.i || n.n) {
      l.push(h('dl', null, row('ソース', place(cx, n))));
    }
    const w = condTexts(sc, n.w);
    if (w.length) {
      l.push(
        h(
          'dl',
          null,
          row(
            '表示の条件',
            h(
              'ul',
              { cls: 'xl' },
              w.map((x) => h('li', null, h('code', null, x))),
            ),
          ),
        ),
      );
    }
    b.append(...l);
  } else {
    b.append(
      h('h2', null, sc.gw ? both(p) : title(p)),
      h('div', { cls: 'loc' }, p.route || p.f),
      h('p', { cls: 'sub' }, '画面の項目・値・ボタンを選択すると、登録先のカラムや、値の取得元を表示します。'),
    );
  }
  if (!n && pageMoves(sc).length) {
    const l = moveRows(pageMoves(sc));
    b.append(
      h(
        'details',
        { cls: 'ug', open: q.mvs, ontoggle: (e) => (q.mvs = e.target.open) },
        h('summary', null, countOf(l)),
        moveList(cx, l),
      ),
    );
  }
  b.append(...states(cx));
  det.replaceChildren(b);
}

/** 移動先の画面の名称。タブが分かる場合は、タブの名称も付ける。 */
function moveText({ id, q }) {
  const p = G.N.get(id);
  const t = [...new Set(tabsFor(id, q).map((x) => x.t))].filter(Boolean);
  return [(screenOf(id).gw && jp(p)) || title(p), t.length ? `タブ：${t.join(' ＞ ')}` : '', p.route || p.f];
}
/** 移動先の画面の一覧。画面とタブが同じ移動先は、1件にまとめる。 */
function moveRows(l) {
  const rows = new Map();
  for (const m of l) {
    const [t, tab, at] = moveText(m);
    const k = `${m.id}\n${tab}`;
    if (!rows.has(k)) {
      rows.set(k, { m, t, sub: [tab, at].filter(Boolean).join('　') });
    }
  }
  return [...rows.values()];
}
const countOf = (rows) => (rows.length > 1 ? `移動先の画面（${num(rows.length)} 件）` : '移動先の画面');
/** 移動先の画面を選択する一覧。選択すると、移動先の画面イメージを表示する。 */
function moveList(cx, rows) {
  const LIM = 40;
  const open = (m) => {
    if (m.id === cx.id) {
      tabsFor(m.id, m.q).forEach((t) => selectTab(cx.sc, [t.g, t.i], cx.q));
      cx.cen.replaceChildren();
      center(cx);
      detail(cx);
    } else {
      cx.q.want = m;
      cx.focus(m.id);
    }
  };
  return h(
    'div',
    null,
    h(
      'ul',
      { cls: 'xl' },
      rows
        .slice(0, LIM)
        .map((r) =>
          h('li', null, h('button', { cls: 'lnk', onclick: () => open(r.m) }, r.t), h('div', { cls: 'sub' }, r.sub)),
        ),
    ),
    rows.length > LIM ? h('p', { cls: 'sub' }, `先頭の ${LIM} 件を表示しています。`) : null,
  );
}

/** 入力欄の情報。 */
function inputInfo(cx, n) {
  const { sc, id } = cx;
  const it = itemsOf(id).find(
    (x) => x.n === n || (x.k === 'in' && x.n.f === n.f && x.n.l === n.l && x.n.i?.t === n.i.t),
  );
  const a = n.a || {};
  const init = a.modelValue ?? a.value;
  const os = originsIn(init);
  const opts = optionsOf(sc, n);
  const to = targetOf(id, n);
  return h(
    'div',
    null,
    h(
      'h2',
      null,
      h('span', { cls: 'kd', style: '--c:var(--k-page)' }, '入力'),
      ' ',
      it?.t || n.i.t || '（項目名なし）',
    ),
    h(
      'dl',
      null,
      row('種類', kindOf(n) + (it?.req ? '（必須）' : '')),
      a.maxlength || a.counter > 1 ? row('桁数の上限', textOf(sc, a.maxlength ?? a.counter)) : null,
      a.min !== undefined || a.max !== undefined ? row('範囲', `${textOf(sc, a.min)} ～ ${textOf(sc, a.max)}`) : null,
      a.placeholder ? row('案内文', textOf(sc, a.placeholder)) : null,
      os.length
        ? row('初期値', sources(cx, os))
        : init !== undefined && init !== '' && init !== null
          ? row('初期値', textOf(sc, optionsOf(sc, n).find((o) => o.v === init)?.t ?? init) || String(init))
          : null,
      opts.length
        ? row(
            `選択肢（${num(opts.length)}）`,
            h(
              'ul',
              { cls: 'xl' },
              opts.slice(0, 30).map((o) => {
                const s = [...originsIn(o.v), ...originsIn(o.t)];
                return h(
                  'li',
                  null,
                  s.length
                    ? sources(cx, [...new Set(s)])
                    : `${textOf(sc, o.t)}${o.v !== o.t && o.v !== undefined && o.v !== null ? `（${textOf(sc, o.v)}）` : ''}`,
                );
              }),
            ),
          )
        : null,
    ),
    h('h3', null, '登録・更新するカラム'),
    to.rows.length
      ? to.rows.map((r) => updateCard(r))
      : h(
          'p',
          { cls: 'sub' },
          to.req.length
            ? 'この項目を登録・更新するカラムはありません。検索の条件などに使用します。'
            : '登録先を特定できません。検索の条件など、画面の中だけで使用する項目や、URL を経由して送信する項目の可能性があります。',
        ),
    to.req.length ? h('h3', null, '送信先の API') : null,
    to.req.length
      ? h(
          'ul',
          { cls: 'xl' },
          to.req.map((x) =>
            h(
              'li',
              null,
              nodeLink(x.api),
              h(
                'div',
                { cls: 'sub' },
                `${/^a:(POST|PUT|PATCH)/.test(x.api) && x.s === 'query' ? 'パラメーター' : FROM[x.s] || x.s}の項目：${x.p || '全体'}`,
              ),
            ),
          ),
        )
      : null,
  );
}

function updateCard(r) {
  const t = G.N.get('t:' + r.t);
  const c = G.N.get(`k:${r.t}.${r.q}`);
  return h(
    'div',
    { cls: 'vc' },
    h(
      'div',
      { cls: 'vh' },
      h('span', { cls: 'op' }, opNm(r.op)),
      h('span', null, t ? nodeLink(t.id, both(t)) : r.t, ' の ', colLbl(r)),
    ),
    c?.ty ? h('div', { cls: 'sub' }, `型：${c.ty}`) : null,
    h('div', { cls: 'vx' }, valueEl(r.e, r.txt, r.mp)),
    r.api ? h('div', { cls: 'sub' }, r.ev ? [r.ev.n, ' → '] : null, nodeLink(r.api.id)) : null,
    condsOf(r),
    whereOf(r),
  );
}

/** 取得元の一覧。 */
function sources(cx, os) {
  return h(
    'div',
    null,
    os.slice(0, 6).map((i) => source(originInfo(cx.sc, i))),
  );
}
const KIND = { resp: 'API の応答', model: 'サーバーから渡す値', url: 'URL', now: '現在日時', other: '画面の値' };
function source(o) {
  if (o.k !== 'resp' && o.k !== 'model') {
    return h(
      'div',
      { cls: 'sr' },
      h('span', { cls: 'sk' }, KIND[o.k] || o.k),
      h('span', null, o.k === 'now' ? '' : o.src || o.t),
    );
  }
  return h(
    'div',
    { cls: 'vc' },
    o.cols.map((c) =>
      h('div', null, nodeLink(`k:${c}`, colName(c)), o.guess ? h('span', { cls: 'gs' }, '推定') : null),
    ),
    o.txt ? h('div', { cls: 'vx' }, o.txt) : null,
    h(
      'div',
      { cls: 'sub' },
      o.api ? nodeLink(o.api) : o.k === 'model' ? KIND.model : o.u,
      o.p.length ? ` の ${o.p.join('.')}` : '',
    ),
    !o.cols.length && !o.txt ? h('div', { cls: 'sub' }, '取得元のカラムを特定できません。') : null,
  );
}

function valueInfo(cx, n) {
  return h(
    'div',
    null,
    h(
      'h2',
      null,
      h('span', { cls: 'kd', style: '--c:var(--k-api)' }, '表示'),
      ' ',
      n.o.length ? originInfo(cx.sc, n.o[0]).t : '値',
    ),
    n.t ? h('p', { cls: 'sub' }, `表示の例：${n.t}`) : null,
    h('h3', null, '値の取得元'),
    n.o.length ? sources(cx, n.o) : h('p', { cls: 'sub' }, '取得元を特定できません。'),
  );
}

function eventInfo(n) {
  return h(
    'div',
    null,
    h('h3', null, '操作'),
    n.v.map((e) => {
      const x = G.N.get(e);
      if (!x) {
        return null;
      }
      const api = [...closure([e], 1, true, (i) => G.N.get(i).k === 'api').keys()].filter(
        (i) => G.N.get(i).k === 'api',
      );
      return h(
        'div',
        { cls: 'vc' },
        h('div', null, h('span', { cls: 'kd', style: '--c:var(--k-event)' }, '操作'), ' ', nodeLink(e, x.n)),
        api.length
          ? h(
              'ul',
              { cls: 'xl' },
              api.slice(0, 12).map((i) => h('li', null, nodeLink(i))),
            )
          : h('div', { cls: 'sub' }, '呼び出す API はありません。'),
      );
    }),
  );
}

/** 条件によって変わる表示の切り替え。 */
function states(cx) {
  const { sc, q } = cx;
  const page = G.N.get(cx.id).f;
  const m = new Map();
  for (const c of sc.w) {
    const k = chainKey(c);
    const o = m.get(k) || m.set(k, { ...c, k }).get(k);
    if (c.c.length > o.c.length) {
      o.c = c.c;
    }
  }
  const redraw = () => {
    if (q.v === 'fig') {
      cx.cen.replaceChildren();
      center(cx);
    }
    detail(cx);
  };
  const group = [...m.values()].sort((a, b) => {
    const s = (x) => (G.r.screens.files[x.f] === page ? 0 : 1);
    return s(a) - s(b) || a.f - b.f || a.l - b.l;
  });
  const out = [];
  const dl = (cx.overlays || []).map((o) => {
    const t = innerText(sc, o.n.k, q.state).slice(0, 30) || textOf(sc, o.n.a?.title) || o.n.n;
    return h(
      'li',
      null,
      h(
        'label',
        null,
        h('input', {
          type: 'checkbox',
          checked: o.on,
          onchange: (e) => {
            q.open.set(o.key, e.target.checked);
            redraw();
          },
        }),
        ' ',
        t,
      ),
    );
  });
  if (dl.length) {
    out.push(
      h(
        'details',
        { cls: 'ug', open: q.dlg, ontoggle: (e) => (q.dlg = e.target.open) },
        h('summary', null, `ダイアログ・メニュー（${num(dl.length)} 件）`),
        h('ul', { cls: 'scs' }, dl),
      ),
    );
  }
  if (group.length) {
    const LIM = 80;
    out.push(
      h(
        'details',
        { cls: 'ug', open: q.cnd, ontoggle: (e) => (q.cnd = e.target.open) },
        h('summary', null, `条件によって変わる表示（${num(group.length)} 件）`),
        h(
          'ul',
          { cls: 'scs' },
          group.slice(0, LIM).map((c) => {
            const v = q.state.get(c.k) ?? c.d;
            const file = G.r.screens.files[c.f].split('/').pop();
            const set = (i) => {
              if (i === c.d) {
                q.state.delete(c.k);
              } else {
                q.state.set(c.k, i);
              }
              redraw();
            };
            return h(
              'li',
              null,
              c.c.length === 1
                ? h(
                    'label',
                    null,
                    h('input', { type: 'checkbox', checked: v === 0, onchange: (e) => set(e.target.checked ? 0 : -1) }),
                    ' ',
                    h('code', null, c.c[0]),
                  )
                : h(
                    'select',
                    { 'aria-label': '表示する条件', onchange: (e) => set(+e.target.value) },
                    c.c.map((t, i) => h('option', { value: i, selected: v === i }, t)),
                    h('option', { value: -1, selected: v === -1 }, '表示しない'),
                  ),
              h('small', { cls: 'sub' }, ` ${file}:${c.l}`),
            );
          }),
        ),
        group.length > LIM ? h('p', { cls: 'sub' }, `先頭の ${LIM} 件を表示しています。`) : null,
        q.state.size || q.tab.size || q.pane.size
          ? h(
              'button',
              {
                cls: 'btn',
                onclick: () => {
                  Object.assign(q, fresh());
                  redraw();
                },
              },
              '元の表示に戻す',
            )
          : null,
      ),
    );
  }
  return out;
}

// ---------- 項目一覧 ----------
const NAMES = { in: '入力', out: '表示', ev: '操作', nv: 'リンク' };
/** 項目一覧の1行。 */
function flat(cx, x) {
  const { sc, id } = cx;
  const n = x.n;
  const from = (os) =>
    [...new Set(os)].slice(0, 6).map((i) => {
      const o = originInfo(sc, i);
      return o.cols.length
        ? o.cols.map((c) => colName(c) + (o.guess ? '（推定）' : '')).join('、')
        : o.k === 'resp' || o.k === 'model'
          ? o.txt || `${o.u} の ${o.p.join('.')}`
          : `${KIND[o.k] || o.k}${o.k === 'now' ? '' : '：' + o.t}`;
    });
  const to = x.k === 'in' ? targetOf(id, n) : { rows: [], req: [] };
  const apis =
    x.k === 'in'
      ? to.req.map((r) => `${title(G.N.get(r.api))}：${r.p || '全体'}`)
      : x.k === 'ev'
        ? n.v
            .filter((e) => G.N.has(e))
            .flatMap((e) => [...closure([e], 1, true, (i) => G.N.get(i).k === 'api').keys()])
            .filter((i) => G.N.get(i).k === 'api')
            .map((i) => title(G.N.get(i)))
        : [];
  const opts = x.k === 'in' ? optionsOf(sc, n) : [];
  const fixed = opts.filter((o) => !originsIn(o.t).length).map((o) => textOf(sc, o.t));
  return {
    k: NAMES[x.k] + (x.com ? '（共通）' : ''),
    t: x.t,
    ty: x.k === 'in' ? kindOf(n) : '',
    req: x.req ? '必須' : '',
    len: x.k === 'in' ? textOf(sc, n.a?.maxlength) : '',
    from: from(x.k === 'out' ? n.o : x.k === 'in' ? originsIn(n.a?.modelValue ?? n.a?.value) : []),
    opt: fixed.length ? fixed : from(opts.flatMap((o) => originsIn(o.t))),
    to: [
      ...new Set(
        to.rows.map((r) => {
          const c = G.N.get(`k:${r.t}.${r.q}`);
          return `${colName(`${r.t}.${r.q}`)}（${opNm(r.op)}${c?.ty ? `、${c.ty}` : ''}）`;
        }),
      ),
    ],
    api: [...new Set(apis)],
    move: [
      ...new Set(
        movesOf(sc, n).map((m) => {
          const [t, tab, at] = moveText(m);
          return `${t}（${[at, tab].filter(Boolean).join('、')}）`;
        }),
      ),
    ],
    cond: condTexts(sc, x.w),
    at: n.f === undefined ? '' : `${G.r.screens.files[n.f]}:${n.l}`,
  };
}
const HEAD = [
  '区分',
  '項目名',
  '種類',
  '必須',
  '桁数',
  '表示する値・初期値の取得元',
  '選択肢',
  '登録・更新するカラム',
  'API',
  '移動先の画面',
  '表示の条件',
  'ソース',
];

function table(cx) {
  const { q } = cx;
  const lines = (l) => l.slice(0, 8).map((x) => h('div', null, x));
  return h(
    'div',
    { cls: 'cw uw' },
    h(
      'table',
      null,
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          HEAD.map((x) => h('th', null, x)),
        ),
      ),
      h(
        'tbody',
        null,
        itemsOf(cx.id).map((x) => {
          const f = flat(cx, x);
          return h(
            'tr',
            { cls: q.sel === x.n ? 'on' : '' },
            h('td', null, f.k),
            h('td', null, h('button', { cls: 'lnk', onclick: () => select(cx, x.n) }, f.t || '（名称なし）')),
            h('td', { style: 'white-space:nowrap' }, f.ty),
            h('td', null, f.req),
            h('td', null, f.len),
            h('td', null, lines(f.from)),
            h('td', null, f.opt.slice(0, 8).join('、')),
            h('td', null, lines(f.to)),
            h('td', null, lines(f.api)),
            h('td', null, lines(f.move)),
            h('td', null, lines(f.cond)),
            h('td', { cls: 'sub' }, f.at.split('/').pop()),
          );
        }),
      ),
    ),
  );
}

function csv(cx) {
  const c = (x) => `"${String(x).replace(/"/g, '""')}"`;
  const rows = itemsOf(cx.id).map((x) => Object.values(flat(cx, x)).map((v) => (Array.isArray(v) ? v.join('\n') : v)));
  save(
    new Blob(['\ufeff' + [HEAD, ...rows].map((l) => l.map(c).join(',')).join('\r\n')], { type: 'text/csv' }),
    `${G.r.name}_${jp(G.N.get(cx.id)) || title(G.N.get(cx.id))}_項目一覧.csv`.replace(/[\\/:*?"<>|]/g, '_'),
  );
}
