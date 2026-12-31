// 「更新内容」の画面。
import { h, num } from './dom.js';
import { valueEl } from './expr.js';
import { jp, title } from './kinds.js';
import { G, S } from './model.js';
import { go } from './navigate.js';
import { save } from './save.js';
import { bodyEl, curNode } from './shell.js';
import { SRC, colLbl, condsOf, ctxText, mNode, opNm, opsOf, srcChip, updatesOf, whereOf, wtText } from './updates.js';

// 一覧（全画面）
export function updTab() {
  const ux = {};
  updRows(ux);
  updDraw(ux);
  updTools(ux);
}

/** 更新内容の行を求める。 */
function updRows(ux) {
  const wrap = h('div', { cls: 'cw uw' });
  const info = h('span', { style: 'color:var(--tx2)' });
  const n = curNode();
  const isT = n && ['table', 'view', 'col'].includes(n.k);
  const flat = (r) => ({
    ev: r.ev ? r.ev.n : '',
    page: r.ev ? r.ev.f : '',
    api: r.api ? r.api.n : r.from ? r.from.n : '',
    t: r.t,
    tj: jp(G.N.get('t:' + r.t) || {}),
    c: r.q === '*' ? '全カラム' : r.q === '?' ? '特定できない' : r.q,
    cj: jp(G.N.get(`k:${r.t}.${r.q}`) || {}),
    op: opNm(r.op),
    v: r.txt,
    s: r.src.map((x) => (SRC[x.k] || x.k) + (x.t ? '：' + x.t : '')).join(' / '),
    w: r.src
      .filter((x) => x.wt?.length)
      .map((x) => x.t + '：' + x.wt.join(' かつ '))
      .join(' / '),
    cs: ctxText(r.ctx).join(' かつ '),
    wt: wtText(r).join(' かつ '),
    at: (() => {
      const m = mNode(r.m);
      return m ? `${m.n}:${r.l}` : '';
    })(),
  });
  const csv = (rows, name) => {
    const q = (x) => `"${String(x).replace(/"/g, '""')}"`;
    const H = [
      '画面の操作',
      '画面のファイル',
      'API・処理',
      'テーブル',
      'テーブル論理名',
      'カラム',
      'カラム論理名',
      '操作',
      '値',
      '取得元',
      'DBの取得条件',
      '条件',
      '対象の行',
      'ソース',
    ];
    save(
      new Blob(
        ['\ufeff' + [H, ...rows.map((r) => Object.values(flat(r)))].map((l) => l.map(q).join(',')).join('\r\n')],
        { type: 'text/csv' },
      ),
      name,
    );
  };
  // テーブル・カラムが対象の場合は、すべての API・定期処理から、対象に設定する値を集める
  const rowsFor = () => {
    if (!isT) {
      return updatesOf(n.id);
    }
    const t = n.k === 'col' ? G.N.get(n.t) : n;
    const rows = [];
    for (const a of G.r.nodes) {
      if ((a.k === 'api' || (a.k === 'method' && a.en)) && opsOf(a.id).some((o) => o.t === t.id && /[CU]/.test(o.op))) {
        rows.push(...updatesOf(a.id).rows.filter((r) => r.t === t.n && (n.k !== 'col' || r.q === n.cn || r.q === '*')));
      }
    }
    return { rows };
  };
  Object.assign(ux, { wrap, info, n, flat, csv, rowsFor });
}

/** 更新内容の一覧を表示する。 */
function updDraw(ux) {
  const { wrap, info, n, flat, rowsFor } = ux;

  const draw = () => {
    if (!G.r.val) {
      wrap.replaceChildren(
        h('div', { cls: 'empty' }, 'この解析結果には、更新内容の情報がありません。フォルダを再度解析してください。'),
      );
      return;
    }
    if (!n) {
      wrap.replaceChildren(
        h('div', { cls: 'empty' }, '構造図または検索で、画面・操作・API・メソッドを選択してください。'),
      );
      info.textContent = '';
      return;
    }
    const f = (S.updF || '').toLowerCase();
    const all = rowsFor();
    const rows = all.rows
      .filter(
        (r) =>
          (!S.updS || r.src.some((x) => x.k === S.updS)) &&
          (!f || Object.values(flat(r)).join(' ').toLowerCase().includes(f)),
      )
      .sort((a, c) => ((a.ev?.n || '') + (a.api?.p || '') + a.t < (c.ev?.n || '') + (c.api?.p || '') + c.t ? -1 : 1));
    const LIM = 600;
    info.textContent =
      `${num(rows.length)} 件` +
      (rows.length > LIM ? `（先頭の ${LIM} 件を表示。CSV にはすべて出力します）` : '') +
      (all.over ? '　経路が多いため、一部のみ解析しています。' : '');
    if (!rows.length) {
      wrap.replaceChildren(h('div', { cls: 'empty' }, '条件に一致する更新はありません。'));
      return;
    }
    const ev = rows.some((r) => r.ev);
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
            [
              ev ? '画面の操作' : null,
              'API・処理',
              'テーブル',
              'カラム',
              '操作',
              '値',
              '取得元',
              '条件・対象の行',
              'ソース',
            ]
              .filter(Boolean)
              .map((x) => h('th', null, x)),
          ),
        ),
        h(
          'tbody',
          null,
          rows.slice(0, LIM).map((r) => {
            const m = mNode(r.m);
            const tn = G.N.get('t:' + r.t);
            return h(
              'tr',
              null,
              ev
                ? h('td', null, r.ev ? h('button', { cls: 'lnk', onclick: () => go(r.ev.id) }, r.ev.n) : '画面の表示時')
                : null,
              h(
                'td',
                null,
                r.api || r.from
                  ? h('button', { cls: 'lnk', onclick: () => go((r.api || r.from).id) }, title(r.api || r.from))
                  : '',
              ),
              h(
                'td',
                null,
                tn ? h('button', { cls: 'lnk', onclick: () => go(tn.id) }, tn.n) : r.t,
                tn ? h('div', { cls: 'sub' }, jp(tn)) : null,
              ),
              h('td', null, h('div', { cls: 'cc' }, colLbl(r))),
              h('td', { style: 'white-space:nowrap' }, opNm(r.op)),
              h('td', { cls: r.src.some((x) => x.k === 'un') ? 'un' : '' }, valueEl(r.e, r.txt, r.mp)),
              h(
                'td',
                null,
                r.src
                  .filter((x) => x.k !== 'const')
                  .slice(0, 6)
                  .map(srcChip),
                r.src.some((x) => x.k === 'const') ? h('span', { cls: 'sk k-const' }, '固定値') : null,
              ),
              h('td', null, condsOf(r), whereOf(r)),
              h(
                'td',
                null,
                m ? h('button', { cls: 'lnk', onclick: () => go(m.id, r.l) }, `${m.n.split('(')[0]}:${r.l}`) : '',
              ),
            );
          }),
        ),
      ),
    );
  };
  ux.draw = draw;
}

/** 操作欄を表示する。 */
function updTools(ux) {
  const { wrap, info, n, csv, rowsFor, draw } = ux;

  let tm;
  const later = () => {
    clearTimeout(tm);
    tm = setTimeout(draw, 200);
  };
  bodyEl.replaceChildren(
    h(
      'div',
      { cls: 'crud' },
      h(
        'div',
        { cls: 'bar' },
        h(
          'label',
          null,
          '取得元',
          h(
            'select',
            {
              onchange: (e) => {
                S.updS = e.target.value;
                draw();
              },
            },
            [['', 'すべて'], ...Object.entries(SRC)].map(([v, t]) =>
              h('option', { value: v, selected: (S.updS || '') === v }, t),
            ),
          ),
        ),
        h('input', {
          type: 'search',
          cls: 'btn',
          style: 'width:20em',
          placeholder: 'テーブル・カラム・値で絞り込み',
          'aria-label': 'テーブル・カラム・値で絞り込み',
          value: S.updF || '',
          oninput: (e) => {
            S.updF = e.target.value;
            later();
          },
        }),
        h(
          'button',
          { cls: 'btn', disabled: !n, onclick: () => csv(rowsFor().rows, `${G.r.name}_更新内容.csv`) },
          'CSV出力',
        ),
        h(
          'button',
          {
            cls: 'btn',
            title: 'すべての画面の操作と、画面から呼び出さない API を出力します。',
            onclick: (e) => {
              const bt = e.target;
              bt.disabled = true;
              bt.textContent = '作成中です。';
              setTimeout(() => {
                const rows = [];
                const used = new Set();
                for (const p of G.r.nodes) {
                  if (p.k === 'event') {
                    const u = updatesOf(p.id).rows;
                    u.forEach((r) => r.api && used.add(r.api.id));
                    rows.push(...u);
                  }
                }
                for (const a of G.r.nodes) {
                  if (a.k === 'api' && !used.has(a.id)) {
                    rows.push(...updatesOf(a.id).rows);
                  }
                }
                csv(rows, `${G.r.name}_更新内容_全体.csv`);
                bt.disabled = false;
                bt.textContent = '全体のCSV出力';
              }, 30);
            },
          },
          '全体のCSV出力',
        ),
        info,
      ),
      wrap,
    ),
  );
  draw();
}
