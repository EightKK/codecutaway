// 「共通化の候補」の画面。重複するコードと、重複する更新を一覧にする。
import { aiAllDialog } from './ai-all.js';
import { many, saveCsv } from './dep-pane.js';
import { areaModel } from './deps.js';
import { h, num } from './dom.js';
import {
  CAUTION,
  CODE_KINDS,
  DIFF_KINDS,
  areaOf,
  dupModel,
  kindHint,
  kindName,
  updateDiff,
  updateHint,
} from './dup-model.js';
import { dupDialog, dupName, usersOf } from './dup-text.js';
import { badge, both, title } from './kinds.js';
import { layout } from './layout.js';
import { G, S } from './model.js';
import { go } from './navigate.js';
import { srcText } from './source.js';

const VIEWS = [
  ['code', 'コード'],
  ['upd', '更新内容'],
];
const nodesOf = (g) => (g.t ? g.l.map((p) => p.n) : g.l);
const link = (n, l) => h('button', { cls: 'lnk', title: `${n.f}:${l || n.l}`, onclick: () => go(n.id, l) }, title(n));

export function dupTab(bodyEl) {
  const q = (S.dup ??= { v: 'code', f: '', kind: '', min: 5, wide: false, cur: null });
  const cen = h('div', { cls: 'center' });
  const pane = h('div', { cls: 'detail' });
  bodyEl.replaceChildren(layout('map two', null, cen, pane, null));
  const run = async () => {
    const bar = h('i');
    const st = h('div', { role: 'status' });
    if (!G.dup) {
      cen.replaceChildren(
        h(
          'div',
          { cls: 'full' },
          h(
            'div',
            { cls: 'prog', style: 'max-width:520px' },
            h('b', null, '共通化の候補を確認しています。'),
            st,
            h('div', { cls: 'b' }, bar),
          ),
        ),
      );
      await new Promise((r) => setTimeout(r, 0));
    }
    const m = await dupModel(async (i, n) => {
      st.textContent = `${num(i)} / ${num(n)} 件`;
      bar.style.width = (i / n) * 100 + '%';
      await new Promise((r) => setTimeout(r, 0));
      return cen.isConnected;
    });
    if (m && cen.isConnected) {
      view({ m, q, cen, pane });
    }
  };
  run();
}

/** 操作欄と一覧を表示する。 */
function view(cx) {
  const { m, q, cen } = cx;
  cx.wrap = h('div', { cls: 'cw mtw' });
  cx.info = h('span', { cls: 'sub' });
  const code = q.v === 'code';
  let timer;
  cen.replaceChildren(
    h(
      'div',
      { cls: 'bar' },
      h(
        'span',
        { cls: 'sw', role: 'group', 'aria-label': '重複の種類' },
        VIEWS.map(([k, t]) =>
          h(
            'button',
            {
              'aria-pressed': q.v === k ? 'true' : 'false',
              onclick: () => {
                Object.assign(q, { v: k, cur: null });
                view(cx);
              },
            },
            `${t}（${num(m[k].length)}）`,
          ),
        ),
      ),
      h('input', {
        type: 'search',
        cls: 'btn',
        placeholder: '名前・ファイルで絞り込み',
        'aria-label': '名前・ファイルで絞り込み',
        value: q.f,
        oninput: (e) => {
          q.f = e.target.value;
          clearTimeout(timer);
          timer = setTimeout(() => list(cx), 200);
        },
      }),
      code
        ? [
            select('違い', [['', 'すべて'], ...CODE_KINDS], q.kind, (v) => {
              q.kind = v;
              list(cx);
            }),
            select(
              '行数',
              [1, 5, 10, 20].map((n) => [n, n === 1 ? 'すべて' : `${n}以上`]),
              q.min,
              (v) => {
                q.min = +v;
                list(cx);
              },
            ),
          ]
        : null,
      areaModel().names.length
        ? h(
            'label',
            null,
            h('input', {
              type: 'checkbox',
              checked: q.wide,
              onchange: (e) => {
                q.wide = e.target.checked;
                list(cx);
              },
            }),
            '複数の業務にまたがる候補のみ',
          )
        : null,
      h('button', { cls: 'btn', onclick: () => csv(cx) }, 'CSV出力'),
      h('button', { cls: 'btn', onclick: () => aiAllDialog('ref') }, 'すべての候補をAI向けに出力'),
      cx.info,
    ),
    cx.wrap,
  );
  list(cx);
}
const select = (label, l, value, change) =>
  h(
    'label',
    null,
    label,
    h(
      'select',
      { onchange: (e) => change(e.target.value) },
      l.map(([v, t]) => h('option', { value: v, selected: v === value }, t)),
    ),
  );

/** 条件に一致する候補。 */
function picked({ m, q }) {
  const words = q.f.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return m[q.v].filter((g) => {
    if ((q.wide && g.areas.length < 2) || (q.v === 'code' && (g.lines < q.min || (q.kind && g.kind !== q.kind)))) {
      return false;
    }
    const text = [dupName(g), ...nodesOf(g).map((n) => `${both(n)} ${n.f}`), ...(g.cols || [])].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

const HEAD = {
  code: ['メソッド・関数', '違い', '件数', '行数', '減らせる行数の目安'],
  upd: ['更新するテーブル', '異なる内容', '件数', 'カラム'],
};
const cells = (g) =>
  g.t
    ? [updateDiff(g) || 'なし', num(g.l.length), num(g.cols.length)]
    : [kindName(g), num(g.l.length), num(g.lines), num(g.gain)];

function list(cx) {
  const { q, m, wrap, info } = cx;
  const l = picked(cx);
  const LIM = 500;
  info.textContent =
    (l.length < m[q.v].length ? `${num(m[q.v].length)} 件中 ` : '') +
    `${num(l.length)} 件` +
    (l.length > LIM ? `（先頭の ${num(LIM)} 件を表示。CSV にはすべて出力します）` : '') +
    (q.v === 'upd' && m.over ? '　経路が多いため、一部のみ解析しています。' : '');
  if (!l.includes(q.cur)) {
    q.cur = null;
  }
  side(cx);
  if (!l.length) {
    wrap.replaceChildren(
      h(
        'div',
        { cls: 'empty' },
        q.v === 'code' && G.r.nosrc
          ? 'この解析結果にはソースコードが含まれていないため、コードの重複を確認できません。'
          : m[q.v].length
            ? '条件に一致する候補はありません。'
            : '共通化の候補はありません。',
      ),
    );
    return;
  }
  wrap.replaceChildren(
    h(
      'table',
      { cls: 'mt dup' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          HEAD[q.v].map((t, i) => h('th', { cls: i > 1 ? 'n' : '' }, t)),
        ),
      ),
      h(
        'tbody',
        null,
        l.slice(0, LIM).map((g) =>
          h(
            'tr',
            { cls: g === q.cur ? 'sel' : '' },
            h(
              'td',
              null,
              h(
                'button',
                {
                  cls: 'lnk',
                  'aria-pressed': g === q.cur ? 'true' : 'false',
                  onclick: () => {
                    q.cur = g;
                    const top = wrap.scrollTop;
                    list(cx);
                    wrap.scrollTop = top;
                  },
                },
                dupName(g),
              ),
              h(
                'div',
                { cls: 'sub' },
                g.t ? g.cols.join('、') : [...new Set(g.l.map((n) => n.f.split('/').pop()))].join('、'),
                g.areas.length > 1 ? `　業務：${g.areas.join('、')}` : '',
              ),
            ),
            cells(g).map((x, i) => h('td', { cls: i ? 'n' : '' }, x)),
          ),
        ),
      ),
    ),
  );
}

const section = (name, ...kids) => h('section', null, h('h3', null, name), kids);
const headCells = (l) => l.map((_, i) => h('th', null, i + 1));

/** 右のペイン。 */
function side({ q, pane }) {
  const g = q.cur;
  if (!g) {
    pane.replaceChildren(
      h(
        'div',
        { cls: 'dep' },
        q.v === 'code'
          ? h(
              'p',
              null,
              '構造が同じメソッド・関数の一覧です。コメント、空白、変数名、文字列や数値の違いは無視して比較しています。',
            )
          : h(
              'p',
              null,
              '別々のメソッド・SQL で、同じテーブルの同じカラムに、同じ値を設定している処理の一覧です。ソースコードの書き方が異なる場合も検出します。',
            ),
        q.v === 'code'
          ? h(
              'p',
              null,
              'コンストラクタ、値の取得・設定だけのメソッド、短い処理は含みません。メソッドの一部だけが同じ場合は検出しません。',
            )
          : h(
              'p',
              null,
              '登録日時・更新者などのカラムは、比較の対象から除いています。「異なる内容」に「対象の行」または「条件」がある候補は、一方で状態の確認が漏れている可能性があります。',
            ),
        h('p', { cls: 'sub' }, CAUTION),
        h('p', { cls: 'sub' }, '候補を選択すると、該当する箇所と相違点を表示します。'),
      ),
    );
    return;
  }
  pane.replaceChildren(
    h(
      'div',
      { cls: 'hd' },
      h('span', { cls: 'kd', style: '--c:var(--k-oth)' }, g.t ? '更新内容の重複' : 'コードの重複'),
      h('h2', null, dupName(g)),
      h('div', { cls: 'act' }, h('button', { cls: 'btn', onclick: () => dupDialog(g) }, 'AI向けの出力')),
    ),
    h('div', { cls: 'dep' }, h('p', null, g.t ? updateHint(g) : kindHint(g)), g.t ? updateSide(g) : codeSide(g)),
  );
}

const place = (n, l, i, note) =>
  h(
    'li',
    null,
    h('b', null, i + 1),
    badge(n),
    h('span', { style: 'min-width:0' }, link(n, l), h('div', { cls: 'sub' }, `${n.f}:${l || n.l}`), note),
    h('small', null, areaOf(n)),
  );
const sources = (l) =>
  section(
    'ソースコード',
    l.map(([n, no], i) => {
      const t = srcText(n);
      return t
        ? h('details', { open: i < 2 }, h('summary', null, `${no}　${title(n)}`), h('pre', { cls: 'dps' }, t))
        : null;
    }),
  );

function codeSide(g) {
  return [
    section(
      `該当する箇所（${num(g.l.length)}）`,
      many(
        g.l.map((n, i) => [n, i]),
        ([n, i]) => {
          const u = usersOf(n);
          return place(
            n,
            0,
            i,
            h(
              'div',
              { cls: 'sub' },
              u.length
                ? `呼び出し元：${u
                    .slice(0, 5)
                    .map((x) => title(x))
                    .join('、')}${u.length > 5 ? ` ほか ${num(u.length - 5)} 件` : ''}`
                : '呼び出し元：なし',
            ),
          );
        },
      ),
    ),
    g.diffs.length
      ? section(
          '相違点',
          h(
            'div',
            { cls: 'scr' },
            h(
              'table',
              { cls: 't' },
              h('tr', null, h('th', null, '種類'), headCells(g.l)),
              g.diffs.map(([k, l]) =>
                h(
                  'tr',
                  null,
                  h('td', null, DIFF_KINDS[k]),
                  l.map((x) => h('td', { cls: 'm' }, x)),
                ),
              ),
            ),
          ),
        )
      : null,
    g.calls
      ? section(
          '呼び出し先の違い',
          h('p', { cls: 'sub' }, '名前が同じ場合も、クラスによって別の処理を呼び出しています。'),
          h(
            'ul',
            { cls: 'rel' },
            g.calls.map((l, i) =>
              h('li', null, h('b', null, i + 1), h('span', null, l.map((x) => title(G.N.get(x))).join('、') || 'なし')),
            ),
          ),
        )
      : null,
    G.r.nosrc ? null : sources(g.l.map((n, i) => [n, i + 1])),
  ].filter(Boolean);
}

function updateSide(g) {
  const line = (name, get, same) =>
    h(
      'tr',
      { cls: same ? '' : 'df' },
      h('th', null, name),
      g.l.map((p) => h('td', null, get(p).join('、') || 'なし')),
    );
  const src = [...new Map(g.l.map((p, i) => [p.n.id, [p.n, i + 1]])).values()];
  return [
    section(
      `該当する箇所（${num(g.l.length)}）`,
      many(
        g.l.map((p, i) => [p, i]),
        ([p, i]) =>
          place(p.n, p.l, i, h('div', { cls: 'sub' }, `起点：${p.by.map((x) => title(G.N.get(x))).join('、')}`)),
      ),
    ),
    section(
      '設定する値と条件',
      h('p', { cls: 'sub' }, '内容が異なる行は、背景に色を付けて表示します。'),
      h(
        'div',
        { cls: 'scr' },
        h(
          'table',
          { cls: 't' },
          h('tr', null, h('th', null, 'カラム'), headCells(g.l)),
          g.cols.map((c) => {
            const t = g.l.map((p) => (p.cols.get(c) || []).join());
            return line(both(G.N.get(`k:${g.t}.${c}`) || { n: c }), (p) => p.cols.get(c) || [], new Set(t).size < 2);
          }),
          g.op === 'C' ? null : line('対象の行', (p) => p.wt, g.where),
          line('条件', (p) => p.ctx, g.when),
        ),
      ),
    ),
    G.r.nosrc ? null : sources(src),
  ].filter(Boolean);
}

function csv(cx) {
  const { q } = cx;
  const rows = picked(cx).flatMap((g, i) =>
    g.l.map((x) => {
      const n = g.t ? x.n : x;
      return [i + 1, dupName(g), ...cells(g), both(n), n.f, g.t ? x.l : n.l, areaOf(n)];
    }),
  );
  saveCsv(
    [['番号', '候補', ...HEAD[q.v].slice(1), '該当する箇所', 'ファイル', '行', '業務'], ...rows],
    `${G.r.name}_共通化の候補_${VIEWS.find(([k]) => k === q.v)[1]}.csv`,
  );
}
