// 要素の詳細と、関係の表示。
import { NEXT } from '../common/next.js';
import { callersOf } from './callers.js';
import { add, h, num } from './dom.js';
import { graph } from './graph.js';
import { EK, FLOW, badge, base, both, jp, laneOf, sub, title } from './kinds.js';
import { metricOf } from './metric.js';
import { G, S, closure, gidOf, members } from './model.js';
import { go, openAs, sel } from './navigate.js';
import { canSeq } from './sequence.js';
import { detailEl, focus } from './shell.js';
import { source } from './source.js';
import { testDetail, testList } from './tests.js';
import { WR, colOps, colValues, opsOf, pass, updates } from './updates.js';

// ---------- 詳細 ----------
const guess = (c) =>
  c
    ? h('span', { cls: 'gs', title: '呼び出し先や値の候補が複数あるなど、実行時の条件によって変わります。' }, '推定')
    : null;
export const relRow = (n, s, fn = sel, o = {}) =>
  h(
    'li',
    null,
    o.op ? h('span', { cls: 'op' }, o.op) : null,
    badge(n),
    h(
      'span',
      { style: 'min-width:0' },
      h('button', { cls: 'lnk', title: n.f ? `${n.f}:${n.l}` : '', onclick: () => fn(n.id) }, title(n)),
      s ? h('div', { cls: 'sub' }, s) : null,
    ),
    guess(o.c),
    o.l
      ? h(
          'small',
          null,
          o.tag ? o.tag + '　' : '',
          h('button', { cls: 'lnk', onclick: () => sel(o.at, o.l) }, `L${o.l}`),
        )
      : o.tag
        ? h('small', null, o.tag)
        : null,
  );
export const sect = (t, c, ...k) => [h('h3', null, t, c != null ? h('i', null, num(c) + ' 件') : null), ...k];
export const more = (l, f, lim = 60) => {
  const ul = h('ul', { cls: 'rel' }, l.slice(0, lim).map(f));
  if (l.length > lim) {
    ul.append(
      h(
        'li',
        null,
        h(
          'button',
          {
            cls: 'lnk',
            onclick: (e) => {
              e.target.parentNode.remove();
              add(ul, l.slice(lim).map(f));
            },
          },
          `残りの ${num(l.length - lim)} 件を表示`,
        ),
      ),
    );
  }
  return ul;
};
export function detail() {
  const n = G.N.get(S.sel);
  if (!n) {
    detailEl.replaceChildren(
      h('div', { cls: 'empty' }, '要素を選択すると、説明・呼び出し関係・影響範囲・ソースを表示します。'),
    );
    return;
  }
  if (n.k === 'test') {
    const has = n.f && G.r.files[n.f];
    const cur = has && S.dt === 'src' ? 'src' : 'rel';
    const b = h('div', { cls: 'dbody' });
    detailEl.replaceChildren(
      h(
        'div',
        { cls: 'hd' },
        badge(n),
        h('span', { cls: 'gs', style: 'margin-left:6px' }, n.fw),
        h('h2', null, n.n),
        n.f ? h('div', { cls: 'loc' }, `${n.f}:${n.l}`) : null,
      ),
      h(
        'div',
        { cls: 'dt', role: 'tablist' },
        [['rel', '対象'], ...(has ? [['src', 'ソース']] : [])].map(([k, t]) =>
          h(
            'button',
            {
              role: 'tab',
              'aria-selected': cur === k ? 'true' : 'false',
              onclick: () => {
                S.dt = k;
                detail();
              },
            },
            t,
          ),
        ),
      ),
      b,
    );
    if (cur === 'rel') {
      testDetail(n, b);
    } else {
      source(n, b);
    }
    return;
  }
  const hasSrc = n.f && G.r.files[n.f];
  const T = [
    ['rel', '関係'],
    ...(G.r.val && !['table', 'view'].includes(n.k) ? [['upd', n.k === 'col' ? '設定される値' : '更新内容']] : []),
    ['imp', '影響範囲'],
    ...(G.r.tests ? [['tst', 'テスト']] : []),
    ...(hasSrc ? [['src', 'ソース']] : []),
  ];
  const cur = T.some((t) => t[0] === S.dt) ? S.dt : 'rel';
  const b = h('div', { cls: 'dbody' });
  detailEl.replaceChildren(
    h(
      'div',
      { cls: 'hd' },
      badge(n),
      n.en ? h('span', { cls: 'gs', style: 'margin-left:6px' }, n.en) : null,
      h('h2', null, n.k === 'page' ? n.title || n.n : n.n),
      n.k === 'page' ? h('div', { cls: 'loc' }, n.route) : null,
      n.f ? h('div', { cls: 'loc' }, `${n.f}:${n.l}`) : null,
      h(
        'div',
        { cls: 'act' },
        n.id !== S.root || S.tab !== 'map'
          ? h(
              'button',
              { cls: 'btn', onclick: () => go(n.id) },
              S.tab === 'map' ? 'この要素を起点に表示' : '構造図で表示',
            )
          : null,
        ['seq', 'qry', 'tx'].includes(S.tab) && n.id !== S.cur
          ? h('button', { cls: 'btn', onclick: () => focus(n.id) }, '対象にする')
          : null,
        S.tab === 'map' && G.N.has(S.root) && n.id !== S.root
          ? h(
              'button',
              {
                cls: 'btn',
                onclick: () => {
                  S.mode = 'path';
                  S.to = n.id;
                  S.pin = null;
                  S.only = false;
                  S.wide.clear();
                  graph();
                },
              },
              '起点との経路を表示',
            )
          : null,
        canSeq(n) && !n.x && S.tab !== 'seq'
          ? h('button', { cls: 'btn', onclick: () => openAs('seq', n.id) }, 'シーケンス図')
          : null,
        n.k === 'table' || n.k === 'view' || n.k === 'col'
          ? h(
              'button',
              {
                cls: 'btn',
                onclick: () => {
                  S.crudU = 'col';
                  S.crudTb = n.t || n.id;
                  S.crudT = '';
                  openAs('crud', n.id);
                },
              },
              'カラム単位のCRUD表',
            )
          : null,
      ),
    ),
    h(
      'div',
      { cls: 'dt', role: 'tablist' },
      T.map(([k, t]) =>
        h(
          'button',
          {
            role: 'tab',
            'aria-selected': cur === k ? 'true' : 'false',
            onclick: () => {
              S.dt = k;
              detail();
            },
          },
          t,
        ),
      ),
    ),
    b,
  );
  if (cur === 'rel') {
    rel(n, b);
  } else if (cur === 'upd') {
    (n.k === 'col' ? colValues : updates)(n, b);
  } else if (cur === 'imp') {
    impact(n, b);
  } else if (cur === 'tst') {
    testList(n, b);
  } else {
    source(n, b);
  }
}

/** メソッドが操作するカラムの説明。 */
function colText(ids, tid) {
  const m = new Map();
  for (const i of ids) {
    for (const e of G.out.get(i)) {
      if (e.k === 'col' && !e.via && G.N.get(e.t).t === tid) {
        const o = m.get(e.t) || m.set(e.t, { op: '', all: 1 }).get(e.t);
        o.op = crud(o.op + e.op);
        if (!e.all) {
          o.all = 0;
        }
      }
    }
  }
  const cols = G.N.get(tid).cols.length;
  return [
    ['C', '登録するカラム'],
    ['U', '更新するカラム'],
    ['R', '参照するカラム'],
  ]
    .map(([o, t]) => {
      const l = [...m].filter(([, x]) => x.op.includes(o));
      if (!l.length) {
        return null;
      }
      const every = l.length >= cols - 1 && l.filter(([, x]) => x.all).length > 1;
      return h(
        'div',
        null,
        t + '：',
        every
          ? `全カラム（${num(l.length)} 件）`
          : l.map(([i], k) => [k ? '、' : '', h('button', { cls: 'lnk', onclick: () => sel(i) }, both(G.N.get(i)))]),
      );
    })
    .filter(Boolean);
}

function relClass(n, b) {
  if (n.d) {
    b.append(h('p', { cls: 'doc' }, n.d));
  }
  const ms = G.mem.get(n.id);
  const set = new Set(ms);
  const N2 = ms.map((i) => G.N.get(i)).filter((x) => x.id !== n.id);
  const dbs = new Map();
  for (const i of ms) {
    for (const e of G.out.get(i)) {
      if (e.k === 'db') {
        const o = dbs.get(e.t) || dbs.set(e.t, { op: '', c: 1, m: [] }).get(e.t);
        o.op += e.op;
        if (!e.c) {
          o.c = 0;
        }
        o.m.push(i);
      }
    }
  }
  if (dbs.size) {
    add(
      b,
      sect(
        'テーブルの操作',
        dbs.size,
        h(
          'ul',
          { cls: 'rel' },
          [...dbs]
            .sort((x, y) => (x[0] < y[0] ? -1 : 1))
            .map(([t, o]) => {
              const w = colText(o.m, t).filter((d) => !d.textContent.startsWith('参照'));
              return relRow(G.N.get(t), [h('div', null, jp(G.N.get(t))), ...w], sel, { op: crud(o.op), c: o.c });
            }),
        ),
      ),
    );
  }
  for (const [t, E, f] of [
    ['呼び出し元', G.inn, 's'],
    ['呼び出し先', G.out, 't'],
  ]) {
    const m = new Map();
    for (const i of ms) {
      for (const e of E.get(i)) {
        if (!FLOW.has(e.k) || e.k === 'db' || set.has(e[f])) {
          continue;
        }
        const o = G.N.get(e[f]);
        if (f === 't' && o.x) {
          continue;
        }
        const g = gidOf(o.id);
        const q = m.get(g) || m.set(g, { c: 1, s: new Set() }).get(g);
        if (!e.c) {
          q.c = 0;
        }
        q.s.add(o.k === 'method' || o.k === 'func' ? o.n.split('(')[0].split('.').pop() : title(o));
      }
    }
    const l = [...m]
      .map(([g, q]) => [G.N.get(g), q])
      .sort((x, y) => laneOf(x[0]) - laneOf(y[0]) || (x[0].n < y[0].n ? -1 : 1));
    add(
      b,
      sect(
        t,
        l.length,
        l.length
          ? more(l, ([g, q]) =>
              relRow(g, [...q.s].slice(0, 12).join('、') + (q.s.size > 12 ? ` 他 ${q.s.size - 12} 件` : ''), sel, {
                c: q.c,
              }),
            )
          : h('p', { cls: 'sub' }, 'ありません。'),
      ),
    );
  }
  const v = N2.filter((x) => !x.x);
  const t = N2.filter((x) => x.x);
  add(
    b,
    sect(
      n.k === 'apig' ? 'API' : n.k === 'class' ? 'メソッド' : '関数',
      v.length,
      more(v, (x) => relRow(x, sub(x), sel)),
    ),
  );
  if (t.length) {
    b.append(
      h(
        'details',
        null,
        h('summary', null, `値の取得・設定だけのメソッド（${num(t.length)} 件）`),
        more(t, (x) => relRow(x, '', sel)),
      ),
    );
  }
}

function relCol(n, b) {
  const t = G.N.get(n.t);
  if (n.d) {
    b.append(h('p', { cls: 'doc' }, n.d));
  }
  const fk = t.fks.find((f) => f.cols.length === 1 && f.cols[0] === n.cn);
  const c = n.c || {};
  b.append(
    h(
      'table',
      { cls: 't' },
      [
        ['テーブル', link(t.id, both(t))],
        n.unk ? null : ['型', n.ty || ''],
        c.pk || c.nn || fk
          ? [
              '制約',
              [
                [c.pk ? '主キー' : null, c.nn && !c.pk ? 'NOT NULL' : null].filter(Boolean).join('、'),
                fk ? [' 参照先 ', link('t:' + fk.t, fk.t)] : null,
              ],
            ]
          : null,
      ]
        .filter(Boolean)
        .map(([a, v]) => h('tr', null, h('th', null, a), h('td', null, v))),
    ),
  );
  if (n.unk) {
    b.append(
      h(
        'p',
        { cls: 'doc', style: 'margin-top:10px' },
        '登録・更新するカラムが実行時に決まるなどの理由で、カラムを特定できなかった操作です。',
      ),
    );
  }
  const tg = t.trg.filter((x) => x.w?.includes(n.cn));
  if (tg.length) {
    b.append(
      h(
        'p',
        { cls: 'doc', style: 'margin-top:10px' },
        `データベースのトリガーも値を設定します：${tg.map((x) => `${x.n}（${x.ev}）`).join('、')}`,
      ),
    );
  }
  if (c.src?.length) {
    add(
      b,
      sect(
        '元のカラム',
        c.src.length,
        more(c.src.map((x) => G.N.get('k:' + x)).filter(Boolean), (x) => relRow(x, sub(x))),
      ),
    );
  }
  const I = G.inn
    .get(n.id)
    .slice()
    .sort((x, y) => (G.N.get(x.s).n < G.N.get(y.s).n ? -1 : 1));
  const row = (e) =>
    relRow(
      G.N.get(e.s),
      [e.via ? `ビュー ${G.N.get(e.via).n} 経由` : '', e.all ? '全カラムが対象' : '', sub(G.N.get(e.s))]
        .filter(Boolean)
        .join('　'),
      sel,
      { op: crud(e.op), c: e.c, l: e.l, at: e.s },
    );
  const w = I.filter((e) => /[CU]/.test(e.op));
  const r = I.filter((e) => !/[CU]/.test(e.op));
  add(
    b,
    sect('登録・更新しているメソッド', w.length, w.length ? more(w, row) : h('p', { cls: 'sub' }, 'ありません。')),
    sect('参照しているメソッド', r.length, r.length ? more(r, row, 30) : h('p', { cls: 'sub' }, 'ありません。')),
  );
  const u = G.N.get(`k:${t.n}.?`);
  if (u && u !== n) {
    add(b, sect('カラムを特定できない登録・更新', G.inn.get(u.id).length, more(G.inn.get(u.id), row)));
  }
  const vs = G.cols.filter((x) => x.c?.src?.includes(n.n));
  if (vs.length) {
    add(
      b,
      sect(
        'このカラムを使用するビュー',
        vs.length,
        more(vs, (x) => relRow(x, sub(x))),
      ),
    );
  }
}

function rel(n, b) {
  const rx = { n, b };
  let handled = relStart(rx);
  if (handled !== NEXT) {
    return handled;
  }
  handled = relTable(rx);
  if (handled !== NEXT) {
    return handled;
  }
  relCalls(rx);
  return relOthers(rx);
}

/** 要素の種類ごとの表示へ振り分ける。 */
function relStart(rx) {
  const { n, b } = rx;

  if (n.syn) {
    return relClass(n, b);
  }
  if (n.k === 'col') {
    return relCol(n, b);
  }
  if (n.d) {
    b.append(h('p', { cls: 'doc' }, n.d));
  }
  if (n.sig) {
    b.append(h('pre', { cls: 'sig' }, n.sig));
  }
  if (n.a?.length) {
    b.append(
      h(
        'div',
        { cls: 'ann' },
        n.a.map((x) => h('div', null, x)),
      ),
    );
  }
  if (n.cx) {
    const m = metricOf(n);
    b.append(
      h(
        'div',
        { cls: 'ml' },
        [
          ['複雑度', m.cx],
          ['行数', m.ln],
          ['呼び出し元', m.in],
          ['呼び出し先', m.out],
        ].map(([t, v]) => h('span', null, t, h('b', null, num(v)))),
      ),
    );
  }
  const mk = (es, k) => {
    const m = new Map();
    for (const e of es) {
      const id = e[k];
      const q = G.N.get(id);
      const o = m.get(id);
      if (o) {
        if (!e.c) {
          o.c = 0;
        }
        continue;
      }
      m.set(id, { n: q, c: e.c, l: e.l, at: e.s, tag: EK[e.k] });
    }
    return [...m.values()].sort((a, c) => (a.n.x || 0) - (c.n.x || 0) || laneOf(a.n) - laneOf(c.n) || a.l - c.l);
  };
  const row = (o) => relRow(o.n, sub(o.n), sel, o);
  const I = G.inn.get(n.id);
  const O = G.out.get(n.id);
  const isT = n.k === 'table' || n.k === 'view';
  Object.assign(rx, { mk, row, I, O, isT });
  return NEXT;
}

/** テーブルの関係を表示する。 */
function relTable(rx) {
  const { n, b, mk, row, I, O, isT } = rx;

  if (isT) {
    if (n.ud) {
      b.append(
        h(
          'p',
          { cls: 'doc' },
          'テーブルの定義が見つからないため、SQL に書かれたカラムだけを表示しています。CREATE TABLE を含む SQL ファイルを読み込んでください。',
        ),
      );
    }
    if (n.fl) {
      b.append(
        h(
          'p',
          { cls: 'doc' },
          '処理で読み書きするファイルです。ソースに書かれた列だけを表示しています。ファイル名の一部が実行時に決まる場合は、その部分を * で表示します。',
        ),
      );
    }
    if (n.nodef) {
      b.append(
        h(
          'p',
          { cls: 'doc' },
          'ビューの定義が見つからないため、参照元のテーブルを特定できません。CREATE VIEW を含む SQL ファイルを読み込んでください。',
        ),
      );
    }
    if (n.k === 'view') {
      const v = O.filter((e) => e.k === 'view');
      add(
        b,
        sect(
          '参照元',
          new Set(v.map((e) => e.t)).size,
          more(
            mk(v, 't').map((o) => ({ ...o, tag: '', l: 0 })),
            row,
          ),
        ),
      );
      if (n.upd) {
        b.append(
          h('p', { cls: 'doc' }, `更新可能なビューです。このビューへの登録・更新・削除は、${n.upd} に反映されます。`),
        );
      }
      if (n.trg.some((t) => t.io)) {
        b.append(
          h(
            'p',
            { cls: 'doc' },
            `INSTEAD OF トリガーがあります：${n.trg
              .filter((t) => t.io)
              .map((t) => `${t.n}（${t.f}）`)
              .join('、')}`,
          ),
        );
      }
    }
    const dbs = I.filter((e) => e.k === 'db').sort(
      (a, c) => (WR.test(c.op) ? 1 : 0) - (WR.test(a.op) ? 1 : 0) || (G.N.get(a.s).n < G.N.get(c.s).n ? -1 : 1),
    );
    add(
      b,
      sect(
        '操作しているメソッド',
        dbs.length,
        dbs.length
          ? more(dbs, (e) =>
              relRow(
                G.N.get(e.s),
                colText([e.s], n.id).filter((d) => !d.textContent.startsWith('参照')),
                sel,
                { op: crud(e.op), c: e.c, l: e.l, at: e.s },
              ),
            )
          : h('p', { cls: 'sub' }, 'ありません。'),
      ),
    );
    const vs = I.filter((e) => e.k === 'view');
    if (vs.length) {
      add(
        b,
        sect(
          'このテーブルを参照するビュー',
          new Set(vs.map((e) => e.s)).size,
          more(
            mk(vs, 's').map((o) => ({ ...o, tag: '', l: 0 })),
            row,
          ),
        ),
      );
    }
    const isV = n.k === 'view';
    add(
      b,
      sect(
        'カラム',
        n.cols.length,
        h(
          'div',
          { cls: 'scr' },
          h(
            'table',
            { cls: 't' },
            h(
              'tr',
              null,
              ['カラム', '論理名', '操作', '型', isV ? '元のカラム' : '制約'].map((x) => h('th', null, x)),
            ),
            n.cols.map((c) => {
              const fk = n.fks.find((f) => f.cols.length === 1 && f.cols[0] === c.n);
              return h(
                'tr',
                null,
                h('td', { cls: 'm' }, link(`k:${n.n}.${c.n}`, c.n)),
                h('td', null, c.c || ''),
                h(
                  'td',
                  { style: 'white-space:nowrap' },
                  (() => {
                    const I2 = G.inn.get(`k:${n.n}.${c.n}`) || [];
                    return [...'CRU']
                      .map((o) => [o, I2.filter((e) => e.op.includes(o)).length])
                      .filter((x) => x[1])
                      .map(([o, v]) =>
                        h(
                          'span',
                          { cls: 'oc', title: `${{ C: '登録', R: '参照', U: '更新' }[o]}しているメソッド ${v} 件` },
                          o,
                          h('i', null, v),
                        ),
                      );
                  })(),
                ),
                h('td', { cls: 'm' }, c.ty || ''),
                isV
                  ? h(
                      'td',
                      { cls: 'm' },
                      c.src?.length ? c.src.map((x, i) => [i ? h('br') : null, link('k:' + x, x)]) : '計算値・定数',
                    )
                  : h(
                      'td',
                      null,
                      [c.pk ? '主キー' : null, c.nn && !c.pk ? 'NOT NULL' : null].filter(Boolean).join('、'),
                      fk ? [c.pk || c.nn ? '、' : '', '→ ', link('t:' + fk.t, fk.t)] : null,
                      c.df ? h('div', { cls: 'm' }, `既定値 ${c.df}`) : null,
                    ),
              );
            }),
          ),
        ),
      ),
    );
    if (n.ck?.length) {
      add(
        b,
        sect(
          'CHECK 制約',
          n.ck.length,
          h(
            'ul',
            { cls: 'rel' },
            n.ck.map((x) =>
              h('li', null, h('span', { style: 'overflow-wrap:anywhere' }, x.x), h('small', null, x.n || '')),
            ),
          ),
        ),
      );
    }
    if (n.idx.length) {
      add(
        b,
        sect(
          'インデックス',
          n.idx.length,
          h(
            'ul',
            { cls: 'rel' },
            n.idx.map((x) =>
              h(
                'li',
                null,
                h('span', { style: 'overflow-wrap:anywhere' }, x.n || ''),
                h('small', { style: 'white-space:normal' }, (x.u ? '一意　' : '') + x.cols.join(', ')),
              ),
            ),
          ),
        ),
      );
    }
    const tg = n.trg.filter((t) => !t.io);
    if (tg.length) {
      add(
        b,
        sect(
          'トリガー',
          tg.length,
          h(
            'ul',
            { cls: 'rel' },
            tg.map((x) =>
              h('li', null, h('span', { style: 'overflow-wrap:anywhere' }, `${x.n}（${x.f}）`), h('small', null, x.ev)),
            ),
          ),
        ),
      );
    }
    const rf = G.r.nodes.filter((t) => t.fks?.some((f) => f.t === n.n) && t.id !== n.id);
    if (rf.length) {
      add(
        b,
        sect(
          '外部キーで参照しているテーブル',
          rf.length,
          more(rf, (t) => relRow(t, t.d), 20),
        ),
      );
    }
    return;
  }

  return NEXT;
}

/** 操作するテーブルと、呼び出し元・呼び出し先を表示する。 */
function relCalls(rx) {
  const { n, b, mk, I, O } = rx;

  const db = O.filter((e) => e.k === 'db');
  if (db.length) {
    add(
      b,
      sect(
        'テーブルの操作',
        db.length,
        h(
          'ul',
          { cls: 'rel' },
          db.map((e) => {
            const t = G.N.get(e.t);
            return relRow(t, [jp(t) ? h('div', null, jp(t)) : null, ...colText([n.id], t.id)], sel, {
              op: crud(e.op),
              c: e.c,
              l: e.l,
              at: n.id,
            });
          }),
        ),
      ),
    );
  }
  const flow = (e) => FLOW.has(e.k) && e.k !== 'db';
  const ups = mk(I.filter(flow), 's');
  const dns = mk(O.filter(flow), 't');
  const ev = dns.filter((o) => o.n.k === 'event');
  const ch = dns.filter((o) => o.tag === '' && (o.n.k === 'comp' || o.n.k === 'page'));
  const rest = dns.filter((o) => !ev.includes(o) && !ch.includes(o));
  const tr = rest.filter((o) => o.n.x);
  const nt = rest.filter((o) => !o.n.x);
  if (n.k === 'api') {
    callerSect(n, b);
  }
  if (ups.length || n.k !== 'page') {
    add(
      b,
      sect(
        n.k === 'comp' ? '使用元・呼び出し元' : '呼び出し元',
        ups.length,
        ups.length
          ? more(ups, (o) => relRow(o.n, sub(o.n), sel, o))
          : h(
              'p',
              { cls: 'sub' },
              n.k === 'api'
                ? '画面からの呼び出しはありません。'
                : n.en
                  ? `フレームワークが呼び出します（${n.en}）。`
                  : 'ありません。',
            ),
      ),
    );
  }
  Object.assign(rx, { ev, ch, tr, nt });
}

/** 画面の操作・未特定の呼び出し・テストを表示する。 */
function relOthers(rx) {
  const { n, b, mk, row, I, O, ev, ch, tr, nt } = rx;

  if (ev.length) {
    add(b, sect('画面の操作', ev.length, more(ev, row)));
  }
  if (nt.length) {
    add(b, sect('呼び出し先', nt.length, more(nt, row)));
  }
  if (tr.length) {
    const dt = h(
      'details',
      null,
      h('summary', null, `値の取得・設定だけの呼び出し（${num(tr.length)} 件）`),
      more(tr, row),
    );
    b.append(dt);
  }
  if (ch.length) {
    add(b, sect('使用している部品', ch.length, more(ch, row)));
  }
  const nv = [
    ...mk(
      O.filter((e) => e.k === 'nav'),
      't',
    ),
  ];
  const pre = n.k === 'page' ? n.id : null;
  if (pre) {
    for (const x of G.byFile.get(n.f) || []) {
      if (x !== n) {
        for (const o of mk(
          G.out.get(x.id).filter((e) => e.k === 'nav'),
          't',
        )) {
          if (!nv.some((q) => q.n === o.n)) {
            nv.push(o);
          }
        }
      }
    }
  }
  if (nv.length) {
    add(
      b,
      sect(
        '移動先の画面',
        nv.length,
        more(
          nv.map((o) => ({ ...o, tag: '' })),
          row,
        ),
      ),
    );
  }
  const nf = mk(
    I.filter((e) => e.k === 'nav'),
    's',
  );
  if (nf.length) {
    add(
      b,
      sect(
        '移動元',
        nf.length,
        more(
          nf.map((o) => ({ ...o, tag: '' })),
          row,
        ),
      ),
    );
  }
  const em = mk(
    I.filter((e) => e.k === 'emit'),
    's',
  );
  if (em.length) {
    add(b, sect('イベントの発火元', em.length, more(em, row)));
  }
  const eo = mk(
    O.filter((e) => e.k === 'emit'),
    't',
  );
  if (eo.length) {
    add(b, sect('発火したイベントの受け手', eo.length, more(eo, row)));
  }
}

export const crud = (op) => [...'CRUD'].filter((x) => op.includes(x)).join('');
export const link = (id, t) => (G.N.has(id) ? h('button', { cls: 'lnk', onclick: () => sel(id) }, t) : t);
/** API を呼び出す画面の操作。画面ごとに、操作から API までの経路を表示する。 */
function callerSect(n, b) {
  const l = callersOf(G, n.id);
  if (!l.length) {
    return;
  }
  const m = new Map();
  for (const o of l) {
    for (const p of o.pages.length ? o.pages : ['']) {
      (m.get(p) || m.set(p, []).get(p)).push(o);
    }
  }
  const at = (x, ln, t) => h('button', { cls: 'lnk', title: `${x.f}:${ln}`, onclick: () => sel(x.id, ln) }, t);
  const step = ([x, ln]) =>
    h(
      'div',
      { cls: 'cst' },
      x.k === 'event'
        ? at(x, x.l, x.n)
        : at(
            x,
            ln,
            ['page', 'comp', 'module'].includes(x.k) ? base(x.f) : x.n.split(/[(#]/)[0].split('.').pop() + '()',
          ),
      h('small', null, `${base(x.f)}:${x.k === 'event' ? x.l : ln}`),
    );
  const item = (o) =>
    h(
      'li',
      { cls: 'cli' },
      h(
        'div',
        { style: 'min-width:0' },
        h(
          'div',
          null,
          o.ev
            ? h('button', { cls: 'lnk', title: `${o.ev.f}:${o.l}`, onclick: () => sel(o.ev.id) }, o.t)
            : h('b', null, o.t),
          o.c ? [' ', guess(1)] : null,
        ),
        o.ev ? h('div', { cls: 'cst' }, h('small', null, `${base(o.ev.f)}:${o.l}`)) : null,
        o.path.slice(o.ev ? 1 : 0).map(step),
      ),
    );
  add(b, sect('呼び出す画面の操作', l.length));
  for (const [p, os] of [...m].sort(([a], [c]) =>
    !a ? 1 : !c ? -1 : title(G.N.get(a)) < title(G.N.get(c)) ? -1 : 1,
  )) {
    const g = p && G.N.get(p);
    b.append(
      h(
        'div',
        { cls: 'cpg' },
        g
          ? [
              badge(g),
              ' ',
              h('button', { cls: 'lnk', onclick: () => sel(g.id) }, title(g)),
              h('span', { cls: 'sub' }, ' ' + (g.route || '')),
            ]
          : h('span', { cls: 'sub' }, '画面を特定できない部品・共通処理'),
      ),
      more(os, item, 12),
    );
  }
}

function impact(n, b) {
  const isT = n.k === 'table' || n.k === 'view' || n.k === 'col';
  if (!isT) {
    const ops = opsOf(n.id);
    add(
      b,
      sect(
        '操作するテーブル・ビュー',
        ops.length,
        ops.length
          ? more(
              ops,
              (o) =>
                relRow(
                  G.N.get(o.t),
                  [G.N.get(o.t).d, o.via ? `ビュー ${G.N.get(o.via).n} 経由` : ''].filter(Boolean).join('　'),
                  sel,
                  { op: o.op, c: o.c },
                ),
              200,
            )
          : h('p', { cls: 'sub' }, 'ありません。'),
      ),
    );
  }
  const hits = new Map();
  const mark = (m, op) => {
    for (const [id, c] of m) {
      const q = G.N.get(id);
      if (q.k !== 'page' && q.k !== 'api' && !q.en) {
        continue;
      }
      let o = hits.get(id);
      if (!o) {
        hits.set(id, (o = { n: q, op: new Set(), c: 1 }));
      }
      if (op) {
        o.op.add(op);
      }
      if (!c) {
        o.c = 0;
      }
    }
  };
  if (isT) {
    const srcs = {
      C: [new Set(), new Set()],
      R: [new Set(), new Set()],
      U: [new Set(), new Set()],
      D: [new Set(), new Set()],
    };
    const w = (id, conv, d) => {
      if (d > 8) {
        return;
      }
      for (const e of G.inn.get(id)) {
        if (e.k === 'db' || e.k === 'col') {
          for (const x of conv(e.op)) {
            srcs[x][e.c ? 1 : 0].add(e.s);
          }
        } else if (e.k === 'view') {
          w(
            e.s,
            (op) => {
              const o = pass(e, op);
              return o ? conv(o) : '';
            },
            d + 1,
          );
        }
      }
    };
    w(n.id, (x) => x, 0);
    for (const x of 'CRUD') {
      const a = closure([...srcs[x][0]], -1);
      const g = closure(
        [...srcs[x][1]].filter((i) => !srcs[x][0].has(i)),
        -1,
      );
      for (const i of g.keys()) {
        if (!a.has(i)) {
          a.set(i, 1);
        }
      }
      mark(a, x);
    }
    // 起点から渡す値で実行されない操作は除く
    const tid = n.k === 'col' ? n.t : n.id;
    if (G.r.val?.rx) {
      for (const [id, o] of hits) {
        let op = '';
        let c = 1;
        for (const q of n.k === 'col' ? [colOps(id, tid).get(n.id)] : opsOf(id).filter((q) => q.t === tid)) {
          if (q) {
            op += q.op;
            c = Math.min(c, q.c);
          }
        }
        if (!op) {
          hits.delete(id);
        } else {
          o.op = new Set(op);
          o.c = Math.min(o.c, c);
        }
      }
    }
  } else {
    const m = closure([n.id], -1);
    members(n.id).forEach((i) => {
      if (!n.syn) {
        m.delete(i);
      }
    });
    mark(m);
  }
  const l = [...hits.values()].sort((a, c) => (title(a.n) < title(c.n) ? -1 : 1));
  const v = isT ? '使用している' : '影響を受ける';
  for (const [t, f] of [
    [v + '画面', (o) => o.n.k === 'page'],
    [v + 'API', (o) => o.n.k === 'api'],
    [v + '定期処理・起動処理', (o) => o.n.en && o.n.k === 'method'],
  ]) {
    const q = l.filter(f);
    add(
      b,
      sect(
        t,
        q.length,
        q.length
          ? more(q, (o) => relRow(o.n, sub(o.n), sel, { op: crud([...o.op].join('')), c: o.c }), 100)
          : h('p', { cls: 'sub' }, 'ありません。'),
      ),
    );
  }
  if (!isT && (n.k === 'page' || n.k === 'comp' || n.k === 'event' || n.k === 'func' || n.k === 'module')) {
    const a = [...closure([n.id], 1)]
      .filter(([i]) => G.N.get(i).k === 'api' && i !== n.id)
      .map(([i, c]) => ({ n: G.N.get(i), c }))
      .sort((x, y2) => (x.n.p < y2.n.p ? -1 : 1));
    add(
      b,
      sect(
        '呼び出す API',
        a.length,
        a.length ? more(a, (o) => relRow(o.n, sub(o.n), sel, { c: o.c }), 100) : h('p', { cls: 'sub' }, 'ありません。'),
      ),
    );
  }
}
