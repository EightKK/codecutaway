// 依存関係図とネットワーク図の、右のペイン（選択した要素の依存先と依存元）と、共通の操作欄。
import { KINDS, KIND_NAME, cyclesOf, depModel, dirName, kindOf, nameOf, reach } from './deps.js';
import { h, num } from './dom.js';
import { go } from './navigate.js';
import { save } from './save.js';

export const tag = (u) => {
  const [t, c] = kindOf(u);
  return h('span', { cls: 'kd', style: `--c:var(--k-${c})` }, t);
};
export const many = (list, row, lim = 30) => {
  const ul = h('ul', { cls: 'rel' }, list.slice(0, lim).map(row));
  if (list.length > lim) {
    const more = h('li', null, h('button', { cls: 'btn' }, `他 ${num(list.length - lim)} 件を表示`));
    more.firstChild.onclick = () => more.replaceWith(...list.slice(lim).map(row));
    ul.append(more);
  }
  return ul;
};
const section = (title, list, row, none) =>
  h(
    'section',
    null,
    h('h3', null, `${title}（${num(list.length)}）`),
    list.length ? many(list, row) : h('p', { cls: 'sub' }, none),
  );

/** 関係の種類を選択する欄。 */
export const kindBoxes = (kinds, skip, change) =>
  KINDS.filter(([k]) => !skip.includes(k)).map(([k, n, d]) =>
    h(
      'label',
      { title: d },
      h('input', {
        type: 'checkbox',
        checked: kinds.has(k),
        onchange: (e) => {
          if (e.target.checked) {
            kinds.add(k);
          } else {
            kinds.delete(k);
          }
          change();
        },
      }),
      n,
    ),
  );

const kindText = (e, kinds) =>
  Object.entries(e.k)
    .filter(([k]) => kinds.has(k))
    .map(([k, c]) => (/^(call|api)$/.test(k) ? `${KIND_NAME[k]} ${num(c)}` : KIND_NAME[k]))
    .join('、');

/** 要素の詳細。 */
export function unitPane(u, edges, kinds, pick, extra) {
  const { units } = depModel();
  const row = (e, id) => {
    const x = units.get(id);
    return h(
      'li',
      null,
      tag(x),
      h(
        'span',
        { style: 'min-width:0' },
        h('button', { cls: 'lnk', onclick: () => pick(id) }, nameOf(x)),
        h('div', { cls: 'sub' }, kindText(e, kinds)),
      ),
    );
  };
  const by = (k) => (a, b) => (units.get(a[k]).n < units.get(b[k]).n ? -1 : 1);
  const out = edges.filter((e) => e.s === u.id).sort(by('t'));
  const inn = edges.filter((e) => e.t === u.id).sort(by('s'));
  const wide = [1, -1].map((d) => reach(u.id, edges, d, true).size);
  return [
    h(
      'div',
      { cls: 'hd' },
      tag(u),
      h('h2', null, nameOf(u)),
      h('div', { cls: 'loc' }, u.f ? `${u.f}${u.l > 1 ? ':' + u.l : ''}` : u.id.slice(2)),
      h('div', { cls: 'act' }, u.g ? h('button', { cls: 'btn', onclick: () => go(u.g) }, '構造図で表示') : null, extra),
    ),
    h(
      'div',
      { cls: 'dep' },
      h('p', { cls: 'sub' }, `間接的な関係を含む依存先 ${num(wide[0])} 件、依存元 ${num(wide[1])} 件`),
      section('依存先', out, (e) => row(e, e.t), 'この要素が使用する要素はありません。'),
      section('依存元', inn, (e) => row(e, e.s), 'この要素を使用する要素はありません。'),
    ),
  ];
}

/** 循環する依存の一覧。show は、一覧の要素だけを図に表示する処理。 */
export function cycleList(ids, edges, pick, show) {
  const { units } = depModel();
  const cycles = cyclesOf(ids, edges);
  return h(
    'section',
    null,
    h('h3', null, `循環する依存（${num(cycles.length)}）`),
    cycles.length
      ? [
          h('p', { cls: 'sub' }, '互いに依存しているクラス・ファイルの組み合わせです。'),
          cycles.slice(0, 20).map((l) =>
            h(
              'div',
              { cls: 'card cyc' },
              h(
                'div',
                { cls: 'ch' },
                h('b', null, `${num(l.length)} 件`),
                show ? h('button', { cls: 'btn', onclick: () => show(l) }, '図に表示') : null,
              ),
              many(
                l,
                (id) =>
                  h(
                    'li',
                    null,
                    tag(units.get(id)),
                    h('button', { cls: 'lnk', onclick: () => pick(id) }, units.get(id).n),
                  ),
                8,
              ),
            ),
          ),
          cycles.length > 20 ? h('p', { cls: 'sub' }, `ほかに ${num(cycles.length - 20)} 組あります。`) : null,
        ]
      : h('p', { cls: 'sub' }, 'クラス・ファイルの間に、循環する依存はありません。'),
  );
}

/** フォルダの間の依存を、クラス・ファイルの組で示す一覧。 */
export function pairSection(title, pairs, kinds, pick, none) {
  const { units } = depModel();
  return section(
    title,
    pairs,
    (e) =>
      h(
        'li',
        null,
        h(
          'span',
          { style: 'min-width:0' },
          h('button', { cls: 'lnk', onclick: () => pick(e.s) }, units.get(e.s).n),
          ' → ',
          h('button', { cls: 'lnk', onclick: () => pick(e.t) }, units.get(e.t).n),
          h('div', { cls: 'sub' }, kindText(e, kinds)),
        ),
      ),
    none,
  );
}

/** つながりの多い要素の一覧。 */
export function hubList(ids, edges, pick) {
  const { units } = depModel();
  const c = new Map(ids.map((id) => [id, [0, 0]]));
  for (const e of edges) {
    c.get(e.s)[0]++;
    c.get(e.t)[1]++;
  }
  const l = [...c].filter(([, [a, b]]) => a + b).sort((a, b) => b[1][0] + b[1][1] - a[1][0] - a[1][1]);
  return h(
    'section',
    null,
    h('h3', null, 'つながりの多い要素'),
    h(
      'ul',
      { cls: 'rel' },
      l
        .slice(0, 15)
        .map(([id, [a, b]]) =>
          h(
            'li',
            null,
            tag(units.get(id)),
            h(
              'span',
              { style: 'min-width:0' },
              h('button', { cls: 'lnk', onclick: () => pick(id) }, nameOf(units.get(id))),
              h('div', { cls: 'sub' }, `依存元 ${num(b)}　依存先 ${num(a)}`),
            ),
          ),
        ),
    ),
  );
}

export const oldNote = () =>
  depModel().old
    ? h(
        'p',
        { cls: 'sub' },
        'この解析結果には、import・型の参照・継承の情報が含まれていません。フォルダを再度解析すると表示できます。',
      )
    : null;
export const dirText = (key) => {
  const [n, m] = dirName(key);
  return m ? `${n}（${m}）` : n;
};

export function saveCsv(rows, name) {
  const z = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
  save(new Blob(['\ufeff' + rows.map((r) => r.map(z).join(',')).join('\r\n')], { type: 'text/csv' }), name);
}
