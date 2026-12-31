// 業務・機能の間の依存について、右のペインに表示する一覧。ネットワーク図と業務間の依存で使用する。
import { areaName } from './areas.js';
import { many, tag } from './dep-pane.js';
import { KINDS, areaModel, areaPairs, depModel, depState, nameOf } from './deps.js';
import { h, num } from './dom.js';
import { S } from './model.js';
import { openTab } from './shell.js';

/** 複数の業務が更新するテーブルの一覧。 */
export function sharedTables(pick) {
  const { units } = depModel();
  const { shared } = areaModel();
  return h(
    'section',
    null,
    h('h3', null, `複数の業務が更新するテーブル（${num(shared.length)}）`),
    shared.length
      ? [
          h('p', { cls: 'sub' }, '数値は、テーブルを更新するクラス・ファイルの数です。'),
          many(
            shared,
            ([t, l]) =>
              h(
                'li',
                null,
                tag(units.get(t)),
                h(
                  'span',
                  { style: 'min-width:0' },
                  h('button', { cls: 'lnk', onclick: () => pick(t) }, nameOf(units.get(t))),
                  h('div', { cls: 'sub' }, l.map(([a, ids]) => `${areaName(a)} ${num(ids.length)}`).join('、')),
                ),
              ),
            10,
          ),
        ]
      : h('p', { cls: 'sub' }, '複数の業務が更新するテーブルはありません。'),
  );
}

/** 相互に依存する業務の一覧。少ない方向の件数が多い順に表示する。 */
export function mutualList(kinds) {
  const pairs = areaPairs(kinds);
  const list = [];
  for (const [k, l] of pairs) {
    const [a, b] = k.split('\n');
    const back = a === b ? null : pairs.get(`${b}\n${a}`);
    if (back && (l.length > back.length || (l.length === back.length && a < b))) {
      list.push([a, b, l.length, back.length]);
    }
  }
  list.sort((x, y) => y[3] - x[3] || y[2] - x[2] || (x[0] < y[0] ? -1 : 1));
  return h(
    'section',
    null,
    h('h3', null, `相互に依存する業務（${num(list.length)}）`),
    list.length
      ? [
          h('p', { cls: 'sub' }, '数値は、依存するクラス・ファイル・テーブルの組の数です。'),
          many(
            list,
            ([a, b, n, m]) =>
              h(
                'li',
                null,
                h('button', { cls: 'lnk', onclick: () => openPair(a, b, kinds) }, `${a} と ${b}`),
                h('small', null, `${a} → ${b} ${num(n)}　${b} → ${a} ${num(m)}`),
              ),
            10,
          ),
        ]
      : h('p', { cls: 'sub' }, '相互に依存する業務はありません。'),
  );
}

/** 「業務間の依存」で、2つの業務の間の依存を表示する。 */
export function openPair(a, b, kinds) {
  depState();
  S.area.sel = a ? [a, b] : null;
  S.area.kinds = new Set(KINDS.map(([k]) => k).filter((k) => kinds.has(k)));
  openTab('area');
}
