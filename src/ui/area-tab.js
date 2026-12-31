// 業務間の依存。業務・機能の間の依存の件数を、依存元 × 依存先の表で表示する。
import { mutualList, sharedTables } from './area-pane.js';
import { REST } from './areas.js';
import { kindBoxes, oldNote, pairSection, saveCsv } from './dep-pane.js';
import { KINDS, KIND_NAME, areaModel, areaPairs, depModel, depState } from './deps.js';
import { h, num } from './dom.js';
import { orderCycle } from './layers.js';
import { layout } from './layout.js';
import { G, S } from './model.js';
import { openTab } from './shell.js';

export function areaTab(bodyEl) {
  depState();
  const q = S.area;
  const { names, of, common } = areaModel();
  const center = h('div', { cls: 'center' });
  const pane = h('div', { cls: 'detail' });
  bodyEl.replaceChildren(layout('map two', null, center, pane, null));
  if (!names.length) {
    center.append(
      h(
        'div',
        { cls: 'empty' },
        'フォルダの構成から業務・機能を判定できないため、表示できません。フォルダの間の依存は、「依存関係図」で確認できます。',
      ),
    );
    return;
  }
  const wrap = h('div', { cls: 'axw' });
  const info = h('span', { cls: 'sub' });
  const cx = { q, names, wrap, info, pane, rest: [...of.values()].filter((a) => a === REST).length, common };
  cx.draw = () => draw(cx);
  center.append(
    h(
      'div',
      { cls: 'bar' },
      kindBoxes(q.kinds, [], cx.draw),
      info,
      h('span', { cls: 'sp' }),
      h('button', { cls: 'btn', onclick: () => csv(cx) }, 'CSV出力'),
    ),
    wrap,
  );
  cx.draw();
}

/** 依存元の業務が上、依存先の業務が下になる順序に並べる。 */
function sorted(names, pairs) {
  const at = new Map(names.map((n, i) => [n, i]));
  const edges = [...pairs]
    .map(([k, l]) => [...k.split('\n').map((n) => at.get(n)), l.length])
    .filter(([a, b]) => a !== b);
  const order = orderCycle([...names.keys()], edges);
  const count = new Map(edges.map(([a, b, n]) => [`${a} ${b}`, n]));
  const gain = (a, b) => (count.get(`${b} ${a}`) || 0) - (count.get(`${a} ${b}`) || 0);
  // 1件ずつ位置を変更し、逆方向の依存が減る場合に採用する
  for (let pass = 0, moved = true; moved && pass < 20; pass++) {
    moved = false;
    for (const x of order.slice()) {
      const i = order.indexOf(x);
      let best = 0;
      let to = i;
      for (const step of [-1, 1]) {
        let sum = 0;
        for (let j = i + step; j >= 0 && j < order.length; j += step) {
          sum += step < 0 ? gain(order[j], x) : gain(x, order[j]);
          if (sum > best) {
            best = sum;
            to = j;
          }
        }
      }
      if (to !== i) {
        order.splice(i, 1);
        order.splice(to, 0, x);
        moved = true;
      }
    }
  }
  return order.map((i) => names[i]);
}

function draw(cx) {
  const { q, wrap, info, pane } = cx;
  const pairs = (cx.pairs = areaPairs(q.kinds));
  const names = sorted(cx.names, pairs);
  const count = (a, b) => pairs.get(`${a}\n${b}`)?.length || 0;
  let most = 1;
  let sum = 0;
  let back = 0;
  names.forEach((a, i) =>
    names.forEach((b, j) => {
      if (i !== j) {
        most = Math.max(most, count(a, b));
        sum += count(a, b);
        back += i > j ? count(a, b) : 0;
      }
    }),
  );
  info.textContent = `業務・機能 ${num(names.length)} 件　業務間の依存 ${num(sum)} 件（逆方向 ${num(back)} 件）`;
  const [sa, sb] = q.sel || [];
  const cell = (a, i, b, j) => {
    const n = count(a, b);
    if (i === j) {
      return h('td', { cls: 'own', title: `${a} の中の依存 ${num(n)} 件` }, num(n));
    }
    const text = `${a} → ${b} ${num(n)} 件${i > j ? '（逆方向）' : ''}`;
    // 件数の差が大きいため、対数で濃さを決める
    const level = Math.min(4, Math.floor((Math.log(n) / Math.log(most + 1)) * 5));
    return h(
      'td',
      { cls: i > j && n ? 'back' : '' },
      n
        ? h(
            'button',
            {
              cls: 'b' + level,
              title: text,
              'aria-label': text,
              'aria-pressed': a === sa && b === sb ? 'true' : 'false',
              onclick: () => {
                q.sel = a === sa && b === sb ? null : [a, b];
                cx.draw();
              },
            },
            num(n),
          )
        : null,
    );
  };
  const { scrollTop, scrollLeft } = wrap;
  wrap.replaceChildren(
    h(
      'table',
      { cls: 'ax' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { cls: 'cn' }, '依存元 ＼ 依存先'),
          names.map((n) => h('th', { scope: 'col', cls: n === sb ? 'on' : '' }, h('span', null, n))),
        ),
      ),
      h(
        'tbody',
        null,
        names.map((a, i) =>
          h(
            'tr',
            null,
            h('th', { scope: 'row', cls: a === sa ? 'on' : '' }, a),
            names.map((b, j) => cell(a, i, b, j)),
          ),
        ),
      ),
    ),
  );
  wrap.scrollTop = scrollTop;
  wrap.scrollLeft = scrollLeft;
  side(cx, pane);
}

/** 右のペイン。 */
function side(cx, pane) {
  const { q, pairs, rest, common } = cx;
  const pick = (id) => {
    S.net.want = id;
    S.net.cur = null;
    openTab('net');
  };
  if (q.sel) {
    const [a, b] = q.sel;
    const list = (s, t) =>
      pairSection(`${s} から ${t} への依存`, pairs.get(`${s}\n${t}`) || [], q.kinds, pick, '依存はありません。');
    pane.replaceChildren(
      h(
        'div',
        { cls: 'hd' },
        h('span', { cls: 'kd', style: '--c:var(--k-oth)' }, '業務・機能'),
        h('h2', null, `${a} と ${b}`),
      ),
      h('div', { cls: 'dep' }, list(a, b), list(b, a)),
    );
    return;
  }
  const without = [
    common.size ? `共通部品 ${num(common.size)} 件` : null,
    rest ? `業務を判定できない要素 ${num(rest)} 件` : null,
  ].filter(Boolean);
  pane.replaceChildren(
    h(
      'div',
      { cls: 'dep' },
      h(
        'p',
        null,
        '行の業務・機能が、列の業務・機能に依存している件数です。件数は、依存するクラス・ファイル・テーブルの組の数です。数値を選択すると、該当する組を表示します。',
      ),
      h(
        'p',
        null,
        '逆方向の依存が少なくなる順序に並べています。対角線より左下にある赤い枠の数値は、逆方向の依存です。業務の境界を見直す場合に確認してください。',
      ),
      h(
        'p',
        { cls: 'sub' },
        '業務・機能は、フォルダ名と依存関係から判定しています。',
        without.length ? `${without.join('と、')}は、件数に含まれていません。` : null,
      ),
      oldNote(),
      mutualList(q.kinds),
      sharedTables(pick),
    ),
  );
}

function csv({ q, pairs }) {
  const { units } = depModel();
  const { of } = areaModel();
  const on = KINDS.map(([k]) => k).filter((k) => q.kinds.has(k));
  const rows = [...pairs.values()]
    .flat()
    .filter((e) => of.get(e.s) !== of.get(e.t))
    .map((e) => {
      const [s, t] = [units.get(e.s), units.get(e.t)];
      return [of.get(e.s), s.n, s.f, of.get(e.t), t.n, t.f, ...on.map((k) => e.k[k] || '')];
    });
  saveCsv(
    [
      [
        '依存元の業務',
        '依存元',
        '依存元のファイル',
        '依存先の業務',
        '依存先',
        '依存先のファイル',
        ...on.map((k) => KIND_NAME[k]),
      ],
      ...rows,
    ],
    `${G.r.name}_業務間の依存.csv`,
  );
}
