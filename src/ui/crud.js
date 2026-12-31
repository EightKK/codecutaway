// CRUD 表。
import { callersOf, viaText } from './callers.js';
import { crud, link } from './detail.js';
import { h, num } from './dom.js';
import { base, both, jp, lang, sub, title } from './kinds.js';
import { colGrips } from './layout.js';
import { G, S, closure } from './model.js';
import { go } from './navigate.js';
import { save } from './save.js';
import { bodyEl, curNode } from './shell.js';
import { WR, colOps, opsOf } from './updates.js';

// ---------- CRUD表 ----------
const ROWS = () => [
  ['api', 'API'],
  ['page', '画面'],
  ['papi', '画面ごとのAPI'],
  ['entry', '定期処理・起動'],
  ['class', `${lang()}のクラス（直接の操作）`],
  ['method', `${lang()}のメソッド（直接の操作）`],
];
const isDirect = () => S.crudBy === 'class' || S.crudBy === 'method';
/** 要素を呼び出している画面。 */
export const pagesOf = (id) => {
  const m = (G.pgs ??= new Map());
  if (!m.has(id)) {
    m.set(
      id,
      [...closure([id], -1, true, (x) => G.N.get(x).k === 'page').keys()]
        .map((i) => G.N.get(i))
        .filter((n) => n.k === 'page' && n.id !== id)
        .sort((a, b) =>
          title(a) < title(b) ? -1 : title(a) > title(b) ? 1 : (a.route || '') < (b.route || '') ? -1 : 1,
        ),
    );
  }
  return m.get(id);
};
/** 画面が API を呼び出す操作。 */
const opsIn = (api, page) => callersOf(G, api.id).filter((o) => o.pages.includes(page.id));
const hasOps = () => S.crudE !== false && S.crudBy === 'papi';
const opFull = (o) =>
  `${o.t}（${base(o.own.f)}:${o.l}）` +
  (viaText(o) ? '\n→ ' + viaText(o) : '') +
  (o.c ? '\n経路に推定を含みます。' : '');
const hasPages = () =>
  S.crudP && ['api', 'class', 'method'].includes(S.crudBy) && G.r.nodes.some((n) => n.k === 'page');
/** CRUD表の行。n：API などの要素、p：画面（画面ごとのAPI の場合）。 */
function crudRows() {
  const by = S.crudBy;
  const f = S.crudF.toLowerCase();
  const P = by === 'papi';
  const w = hasPages();
  const src =
    by === 'class'
      ? [...G.mem.keys()].map((i) => G.N.get(i)).filter((n) => n.k === 'class')
      : G.r.nodes.filter((n) =>
          by === 'api' || P
            ? n.k === 'api'
            : by === 'page'
              ? n.k === 'page'
              : by === 'method'
                ? n.k === 'method' && G.out.get(n.id).some((e) => e.k === 'db' || e.k === 'col')
                : n.en && n.k === 'method',
        );
  const pt = (p) => title(p) + ' ' + (p.route || '');
  const hit = (n, x) => !f || (title(n) + ' ' + (n.p || '') + ' ' + sub(n) + ' ' + x).toLowerCase().includes(f);
  const key = (n) => n.p || n.route || n.n;
  const l = src.sort((a, b) => (key(a) < key(b) ? -1 : 1));
  if (!P) {
    return l.filter((n) => hit(n, w ? pagesOf(n.id).map(pt).join(' ') : '')).map((n) => ({ n }));
  }
  const m = new Map();
  for (const n of l) {
    for (const p of pagesOf(n.id).length ? pagesOf(n.id) : [null]) {
      (m.get(p) || m.set(p, []).get(p)).push(n);
    }
  }
  return [...m]
    .sort(([a], [b]) =>
      !a
        ? 1
        : !b
          ? -1
          : title(a) < title(b)
            ? -1
            : title(a) > title(b)
              ? 1
              : (a.route || '') < (b.route || '')
                ? -1
                : 1,
    )
    .flatMap(([p, ns]) =>
      ns
        .filter((n) =>
          hit(
            n,
            p
              ? pt(p) +
                  (f && hasOps()
                    ? ' ' +
                      opsIn(n, p)
                        .map((o) => o.t + ' ' + viaText(o))
                        .join(' ')
                    : '')
              : '',
          ),
        )
        .map((n) => ({ n, p })),
    );
}

const colTables = () =>
  G.r.nodes.filter((n) => (n.k === 'table' || n.k === 'view') && n.cols.length).sort((a, b) => (a.n < b.n ? -1 : 1));
function crudData() {
  const tf = S.crudT.toLowerCase();
  const rows = [];
  const cols = new Set();
  const d = isDirect();
  const pass2 = (op) => !S.crudW || WR.test(op);
  const mm = new Map();
  const memo = (id, f) => {
    if (!mm.has(id)) {
      mm.set(id, f());
    }
    return mm.get(id);
  };
  if (S.crudU === 'col') {
    const t = G.N.get(S.crudTb);
    if (!t) {
      return { rows, cols: [] };
    }
    for (const r of crudRows()) {
      const m = memo(r.n.id, () => {
        const m = new Map();
        for (const [c, o] of colOps(r.n.id, t.id, d)) {
          if (pass2(o.op)) {
            m.set(c, o);
          }
        }
        return m;
      });
      if (m.size) {
        rows.push({ ...r, m });
      }
    }
    const unk = `k:${t.n}.?`;
    return {
      rows,
      cols: [...(rows.some((r) => r.m.has(unk)) ? [unk] : []), ...t.cols.map((c) => `k:${t.n}.${c.n}`)].filter(
        (c) => !tf || both(G.N.get(c)).toLowerCase().includes(tf),
      ),
    };
  }
  for (const r of crudRows()) {
    const m = memo(r.n.id, () => {
      const m = new Map();
      for (const o of opsOf(r.n.id, d)) {
        if ((o.via && !S.crudV) || !pass2(o.op)) {
          continue;
        }
        const t = G.N.get(o.t);
        if (tf && !(t.n + ' ' + t.d).toLowerCase().includes(tf)) {
          continue;
        }
        const q = m.get(o.t);
        if (q) {
          q.op = crud(q.op + o.op);
          q.c = Math.min(q.c, o.c);
        } else {
          m.set(o.t, { op: o.op, c: o.c });
        }
        cols.add(o.t);
      }
      return m;
    });
    if (m.size) {
      rows.push({ ...r, m });
    }
  }
  return { rows, cols: [...cols].sort((a, b) => (a < b ? -1 : 1)) };
}

export function crudTab() {
  const cx = {};
  crudCells(cx);
  crudDraw(cx);
  crudCsv(cx);
  crudTools(cx);
}

/** 表の列と、画面・操作の列を準備する。 */
function crudCells(cx) {
  const wrap = h('div', { cls: 'cw' });
  const info = h('span', { style: 'color:var(--tx2)' });
  const isC = S.crudU === 'col';
  cx.tm = undefined;
  const ts = colTables();
  const pgBox = h(
    'label',
    null,
    h('input', {
      type: 'checkbox',
      checked: !!S.crudP,
      onchange: (e) => {
        S.crudP = e.target.checked;
        cx.draw();
      },
    }),
    '呼び出し元の画面を表示',
  );
  const opBox = h(
    'label',
    null,
    h('input', {
      type: 'checkbox',
      checked: S.crudE !== false,
      onchange: (e) => {
        S.crudE = e.target.checked;
        cx.draw();
      },
    }),
    '画面の操作を表示',
  );
  if (isC && !G.N.has(S.crudTb)) {
    S.crudTb = (ts.find((t) => t.id === S.root) || ts[0])?.id;
  }
  {
    const c = curNode();
    const t = c?.k === 'col' ? c.t : c?.id;
    if (isC && crudTab.at !== S.cur && ts.some((x) => x.id === t)) {
      S.crudTb = t;
    }
    crudTab.at = S.cur;
  }
  const th = (n, c) =>
    h(
      'th',
      { cls: c || null, title: (n.k === 'api' ? n.n : title(n)) + '\n' + sub(n) },
      h('button', { onclick: () => go(n.id) }, title(n)),
      h('small', null, sub(n)),
    );
  const pgCell = (n) => {
    const l = pagesOf(n.id);
    const td = h('th', { cls: 'c2 pg' });
    const put = (k) => {
      td.replaceChildren(
        ...(l.length
          ? [
              ...l
                .slice(0, k)
                .map((p) =>
                  h(
                    'div',
                    null,
                    h('button', { title: `${title(p)}\n${p.route || p.f}`, onclick: () => go(p.id) }, title(p)),
                    p.route && p.route !== title(p) ? h('small', null, p.route) : null,
                  ),
                ),
              l.length > k
                ? h('button', { cls: 'lnk', onclick: () => put(9999) }, `他 ${num(l.length - k)} 件を表示`)
                : null,
            ].filter(Boolean)
          : [h('span', { cls: 'sub' }, 'なし')]),
      );
    };
    put(3);
    return td;
  };
  const opCell = (n, p) => {
    const l = p ? opsIn(n, p) : [];
    const td = h('th', { cls: 'c2 opc' });
    const put = (k) => {
      td.replaceChildren(
        ...(l.length
          ? [
              ...l
                .slice(0, k)
                .map((o) =>
                  h(
                    'div',
                    { title: opFull(o) },
                    h('button', { onclick: () => (o.ev ? go(o.ev.id) : go(o.path[0][0].id, o.l)) }, o.t),
                    h('small', null, viaText(o) || `${base(o.own.f)}:${o.l}`),
                  ),
                ),
              l.length > k
                ? h('button', { cls: 'lnk', onclick: () => put(9999) }, `他 ${num(l.length - k)} 件を表示`)
                : null,
            ].filter(Boolean)
          : [h('span', { cls: 'sub' }, p ? '特定できない' : '')]),
      );
    };
    put(4);
    return td;
  };
  Object.assign(cx, { wrap, info, isC, ts, pgBox, opBox, th, pgCell, opCell });
}

/** CRUD 表を表示する。 */
function crudDraw(cx) {
  const { wrap, info, isC, pgBox, opBox, th, pgCell, opCell } = cx;

  const draw = () => {
    const { rows, cols } = crudData();
    const OP = hasOps();
    const P2 = hasPages() || S.crudBy === 'papi';
    opBox.hidden = S.crudBy !== 'papi';
    wrap.classList.toggle('p3', OP);
    pgBox.hidden = !['api', 'class', 'method'].includes(S.crudBy) || !G.r.nodes.some((n) => n.k === 'page');
    wrap.classList.toggle('p2', P2);
    const LIM = 700;
    info.textContent =
      `${num(rows.length)} 行 × ${num(cols.length)} ${isC ? 'カラム' : 'テーブル・ビュー'}` +
      (rows.length > LIM ? `（先頭の ${num(LIM)} 行を表示。CSV にはすべて出力します）` : '');
    if (!rows.length || !cols.length) {
      wrap.replaceChildren(h('div', { cls: 'empty' }, '条件に一致するデータはありません。'));
      return;
    }
    wrap.replaceChildren(
      h(
        'table',
        null,
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h(
              'th',
              null,
              isC ? h('div', { style: 'margin-bottom:8px' }, link(S.crudTb, both(G.N.get(S.crudTb)))) : null,
              h('div', null, 'C 登録　R 参照'),
              h('div', null, isC ? 'U 更新' : 'U 更新　D 削除'),
              P2
                ? h(
                    'div',
                    { cls: 'hn' },
                    S.crudBy === 'papi'
                      ? '画面'
                      : ROWS()
                          .find((x) => x[0] === S.crudBy)[1]
                          .replace(/（.*$/, ''),
                  )
                : null,
            ),
            OP ? h('th', { cls: 'c2' }, h('div', { cls: 'hn' }, '画面の操作')) : null,
            P2
              ? h(
                  'th',
                  { cls: OP ? 'c3' : 'c2' },
                  h('div', { cls: 'hn' }, S.crudBy === 'papi' ? 'API' : '呼び出し元の画面'),
                )
              : null,
            cols.map((c) => {
              const t = G.N.get(c);
              const l = jp(t);
              return h(
                'th',
                { 'data-id': c, cls: c === S.cur || c === curNode()?.t ? 'cur' : '' },
                h(
                  'button',
                  { title: t.n + '\n' + (t.d || ''), onclick: () => go(c) },
                  h('span', { cls: 'ja' }, l || (t.k === 'col' ? t.cn : t.n)),
                  l ? h('span', { cls: 'ph' }, t.k === 'col' ? t.cn : t.n) : null,
                  t.k === 'view' ? h('span', { cls: 'ph' }, 'ビュー') : null,
                  t.k === 'col' && G.N.get(t.t).trg.some((x) => x.w?.includes(t.cn))
                    ? h('span', { cls: 'ph tg' }, 'トリガーで設定')
                    : null,
                ),
              );
            }),
          ),
        ),
        h(
          'tbody',
          null,
          rows.slice(0, LIM).map((r, i) =>
            h(
              'tr',
              { 'data-id': r.n.id, cls: r.n.id === S.cur || (r.p && r.p.id === S.cur) ? 'cur' : '' },
              S.crudBy === 'papi'
                ? [
                    ((md) =>
                      i && rows[i - 1].p === r.p
                        ? h('th', { cls: md })
                        : r.p
                          ? th(r.p, md)
                          : h('th', { cls: 'sub ' + md }, '画面からの呼び出しなし'))(
                      i < LIM - 1 && rows[i + 1] && rows[i + 1].p === r.p ? 'rp' : '',
                    ),
                    OP ? opCell(r.n, r.p) : null,
                    th(r.n, OP ? 'c3' : 'c2'),
                  ]
                : [th(r.n), P2 ? pgCell(r.n) : null],
              cols.map((c) => {
                const o = r.m.get(c);
                return o
                  ? h(
                      'td',
                      {
                        cls: (WR.test(o.op) ? 'w' : '') + (o.c ? ' g' : ''),
                        title: `${title(r.n)}\n${both(G.N.get(c))}：${o.op}${o.c ? '（推定）' : ''}`,
                      },
                      o.op,
                    )
                  : h('td');
              }),
            ),
          ),
        ),
      ),
    );
    colGrips(wrap, S.crudBy + (OP ? '_e' : P2 ? '_p' : ''));
  };
  cx.draw = draw;
  const later = () => {
    clearTimeout(cx.tm);
    cx.tm = setTimeout(draw, 200);
  };
  requestAnimationFrame(() => {
    const e = wrap.querySelector('tr.cur') || wrap.querySelector('thead th.cur');
    e?.scrollIntoView({ block: 'center', inline: 'center' });
  });
  cx.later = later;
}

/** CSV の出力を準備する。 */
function crudCsv(cx) {
  const { isC } = cx;

  const csv = () => {
    const { rows, cols } = crudData();
    const q = (x) => `"${String(x).replace(/"/g, '""')}"`;
    save(
      new Blob(
        [
          '\ufeff' +
            [
              [
                ...(S.crudBy === 'papi'
                  ? ['画面', '画面のURL', ...(hasOps() ? ['画面の操作'] : []), 'API', '説明']
                  : ['名称', '説明']),
                ...(hasPages() ? ['呼び出し元の画面'] : []),
                ...cols.map((c) => both(G.N.get(c))),
              ],
              ...rows.map((r) => [
                ...(S.crudBy === 'papi'
                  ? [
                      r.p ? title(r.p) : '',
                      r.p?.route || '',
                      ...(hasOps()
                        ? [
                            r.p
                              ? opsIn(r.n, r.p)
                                  .map(
                                    (o) => `${o.t}（${base(o.own.f)}:${o.l}）` + (viaText(o) ? ' → ' + viaText(o) : ''),
                                  )
                                  .join('\n')
                              : '',
                          ]
                        : []),
                    ]
                  : []),
                r.n.k === 'api' ? r.n.n : r.n.n && r.n.k === 'class' ? r.n.g : title(r.n),
                sub(r.n),
                ...(hasPages()
                  ? [
                      pagesOf(r.n.id)
                        .map((p) => title(p) + (p.route && p.route !== title(p) ? `（${p.route}）` : ''))
                        .join('\n'),
                    ]
                  : []),
                ...cols.map((c) => {
                  const o = r.m.get(c);
                  return o ? o.op + (o.c ? '（推定）' : '') : '';
                }),
              ]),
            ]
              .map((l) => l.map(q).join(','))
              .join('\r\n'),
        ],
        { type: 'text/csv' },
      ),
      `${G.r.name}_CRUD${isC ? '_' + G.N.get(S.crudTb).n : ''}.csv`,
    );
  };
  cx.csv = csv;
}

/** 操作欄を表示する。 */
function crudTools(cx) {
  const { wrap, info, isC, ts, pgBox, draw, opBox, later, csv } = cx;

  bodyEl.replaceChildren(
    h(
      'div',
      { cls: 'crud' },
      h(
        'div',
        { cls: 'bar' },
        h(
          'span',
          { cls: 'sw', role: 'group', 'aria-label': '表の単位' },
          [
            ['table', 'テーブル'],
            ['col', 'カラム'],
          ].map(([v, t]) =>
            h(
              'button',
              {
                'aria-pressed': S.crudU === v ? 'true' : 'false',
                onclick: () => {
                  S.crudU = v;
                  S.crudT = '';
                  crudTab();
                },
              },
              t,
            ),
          ),
        ),
        isC
          ? h(
              'label',
              null,
              'テーブル',
              h(
                'select',
                {
                  style: 'max-width:22em',
                  onchange: (e) => {
                    S.crudTb = e.target.value;
                    draw();
                  },
                },
                ts.map((t) => h('option', { value: t.id, selected: t.id === S.crudTb }, both(t))),
              ),
            )
          : null,
        h(
          'label',
          null,
          '行',
          h(
            'select',
            {
              onchange: (e) => {
                S.crudBy = e.target.value;
                draw();
              },
            },
            ROWS().map(([v, t]) => h('option', { value: v, selected: S.crudBy === v }, t)),
          ),
        ),
        pgBox,
        opBox,
        h('input', {
          type: 'search',
          cls: 'btn',
          placeholder: '行を絞り込み',
          'aria-label': '行を絞り込み',
          value: S.crudF,
          oninput: (e) => {
            S.crudF = e.target.value;
            later();
          },
        }),
        h('input', {
          type: 'search',
          cls: 'btn',
          placeholder: isC ? 'カラムを絞り込み' : 'テーブルを絞り込み',
          'aria-label': isC ? 'カラムを絞り込み' : 'テーブルを絞り込み',
          value: S.crudT,
          oninput: (e) => {
            S.crudT = e.target.value;
            later();
          },
        }),
        h(
          'label',
          null,
          h('input', {
            type: 'checkbox',
            checked: S.crudW,
            onchange: (e) => {
              S.crudW = e.target.checked;
              draw();
            },
          }),
          isC ? '登録・更新のみ' : '登録・更新・削除のみ',
        ),
        isC
          ? null
          : h(
              'label',
              null,
              h('input', {
                type: 'checkbox',
                checked: S.crudV,
                onchange: (e) => {
                  S.crudV = e.target.checked;
                  draw();
                },
              }),
              'ビューの参照元のテーブルを含む',
            ),
        h('button', { cls: 'btn', onclick: csv }, 'CSV出力'),
        info,
      ),
      wrap,
    ),
  );
  draw();
}
