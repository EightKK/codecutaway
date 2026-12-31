// 値や条件の式の表示。長い式は要点だけを表示し、内訳をクリックで段階的に開く。
import { h } from './dom.js';
import { valuesOf } from './updates.js';
import { cv } from '../value/common.js';

const HINT = {
  calc: '計算式',
  and: '条件',
  or: '条件',
  not: '条件',
  cmp: '条件',
  case: '条件',
  is: '条件',
  cat: '文字列',
  acc: '合計',
  arr: '一覧',
  mp: '一覧',
  f: '項目',
};
const XN = { sum: '合計', min: '最小値', max: '最大値', count: '件数', coalesce: 'NULLの場合の値を含む式' };
const PRED =
  /^(eq|ne|equals?|notEqual|in|notIn|isNull|isNotNull|isEmpty|isBlank|isPresent|contains\w*|gt|ge|lt|le|greater\w*|less\w*|isAfter|isBefore|and|or|anyMatch|allMatch|noneMatch|fetchExists|isTrue|isFalse|between|like\w*|any)$/;
const hint = (e) =>
  e.k === 'alt'
    ? e.c
      ? '条件による値'
      : '複数の候補'
    : e.k === 'm'
      ? e.id.split('(')[0].split('.').pop()
      : e.k === 'x'
        ? { add: '計算式', subtract: '計算式', multiply: '計算式', divide: '計算式' }[e.n] ||
          XN[e.n] ||
          (PRED.test(e.n) ? '条件' : e.n)
        : HINT[e.k] || '式';
/** 目印を、内訳を開くボタンに置き換える。 */
function inline(e, map, cond) {
  const { s, l } = valuesOf().peek(e, map, 2, cond);
  const out = [];
  let p = 0;
  for (const m of s.matchAll(/\uE000(\d+)\uE001/g)) {
    if (m.index > p) {
      out.push(s.slice(p, m.index));
    }
    out.push(fold(l[+m[1]], map));
    p = m.index + m[0].length;
  }
  if (p < s.length) {
    out.push(s.slice(p));
  }
  return out;
}

function fold(e, map) {
  const box = h('span', { cls: 'xf' });
  const shut = () =>
    box.replaceChildren(
      h(
        'button',
        {
          cls: 'xb',
          'aria-expanded': 'false',
          title: '内訳を開く',
          onclick: (ev) => {
            ev.stopPropagation();
            open();
          },
        },
        hint(e),
      ),
    );
  const open = () =>
    box.replaceChildren(
      h(
        'button',
        {
          cls: 'xb',
          'aria-expanded': 'true',
          title: '内訳を閉じる',
          onclick: (ev) => {
            ev.stopPropagation();
            shut();
          },
        },
        hint(e),
      ),
      h('span', { cls: 'xi' }, ...body(e, map)),
    );
  shut();
  return box;
}

/** 条件によって変わる値は、条件ごとに行を分ける。 */
function body(e, map) {
  let y = cv(e);
  if (e.k === 'm' && y.k !== 'alt') {
    y = e;
  }
  if (y.k !== 'alt') {
    return inline(e.k === 'm' && e.v ? e.v : e, map);
  }
  const rows = [];
  if (y.c) {
    for (let g = 0; y.k === 'alt' && y.c && g < 12; g++) {
      rows.push([[...inline(y.c, map, true), ' の場合'], y.a[0]]);
      y = cv(y.a[1]);
    }
    rows.push([['それ以外'], y]);
  } else {
    const seen = new Set();
    for (const z of y.a) {
      const t = valuesOf().tx(z);
      if (!seen.has(t)) {
        seen.add(t);
        rows.push([null, z]);
      }
    }
    if (rows.length === 1) {
      return inline(rows[0][1], map);
    }
  }
  return [
    h(
      'ul',
      { cls: 'xl' },
      rows.map(([c, v]) => h('li', null, c ? h('span', { cls: 'xc' }, ...c, '：') : null, ...inline(v, map))),
    ),
  ];
}

const LONG = 90;
/** 値の表示。text は省略のない短い式の場合に、そのまま表示する文字列。 */
export function valueEl(e, text, map) {
  if (!e || (text.length <= LONG && !text.includes('…'))) {
    return h('span', null, text);
  }
  try {
    return h('div', { cls: 'xv' }, ...body(e, map));
  } catch {
    return h('span', null, text);
  }
}

/** 条件の一覧の表示。l は [式, 文字列] の一覧。 */
export function condEl(label, l, map, note) {
  if (!l.length) {
    return null;
  }
  const one = ([e, t]) =>
    h(
      'li',
      null,
      ...(!e || (t.length <= LONG && !t.includes('…'))
        ? [t]
        : (() => {
            try {
              return inline(e, map, true);
            } catch {
              return [t];
            }
          })()),
    );
  const ul = h('ul', { cls: 'xl' }, l.slice(0, 4).map(one));
  if (l.length > 4) {
    ul.append(
      h(
        'li',
        null,
        h(
          'button',
          {
            cls: 'lnk',
            onclick: (ev) => {
              ev.target.parentNode.remove();
              ul.append(...l.slice(4).map(one));
            },
          },
          `他 ${l.length - 4} 件の条件を表示`,
        ),
      ),
    );
  }
  return h('div', { cls: 'xs' }, label ? h('b', null, label) : null, note ? h('span', { cls: 'sub' }, note) : null, ul);
}
