// テスト。本体の処理とテストの対応を求め、テストがない処理の一覧、テストの一覧、要素ごとのテストを表示する。
import { pagesOf } from './crud.js';
import { crud, detail, link, more, relRow, sect } from './detail.js';
import { h, num } from './dom.js';
import { rootsOf } from './impact.js';
import { FLOW, badge, jp, sub, title } from './kinds.js';
import { layout } from './layout.js';
import { G, S } from './model.js';
import { sel, setPanes } from './navigate.js';
import { save } from './save.js';
import { source } from './source.js';
import { colOps, opsOf, uses } from './updates.js';

/** 0：直接、1：経由、2：前処理、3：推定。 */
export const REL = ['直接', '経由', '前処理', '推定'];

export const REL_T = [
  'テストから直接、呼び出し・リクエスト・表示を行います。',
  'テストから呼び出した処理を経由して実行します。',
  'テストデータの作成など、前処理だけで実行します。',
  '候補が複数ある呼び出しや、テストで行っているか特定できない画面の操作を経由します。',
];

const tests = () => G.r.tests?.list || [];

/** 要素 → [[テストの番号, 関係]]。 */
function cover() {
  if (G.cov) {
    return G.cov;
  }
  const L = tests();
  const N = G.r.nodes;
  const ix = new Map(N.map((n, i) => [n.id, i]));
  const adj = N.map(() => []);
  for (const e of G.r.edges) {
    if (FLOW.has(e.k) && e.k !== 'db' && e.k !== 'view') {
      adj[ix.get(e.s)].push([ix.get(e.t), e.k, e.c ? 1 : 0]);
    }
  }
  const by = N.map(() => []);
  const at = new Int32Array(N.length).fill(-1);
  const rk = new Uint8Array(N.length);
  const isC = new Map();
  for (const [ti, t] of L.entries()) {
    if (t.sk) {
      continue;
    }
    const unit = /^(Vitest|Jest|node:test)$/.test(t.fw);
    const mk = t.mk?.length
      ? {
          c: new Set(t.mk.filter((x) => x.startsWith('c:')).map((x) => x.slice(2))),
          f: new Set(t.mk.filter((x) => x.startsWith('f:')).map((x) => x.slice(2))),
          a: new Set(t.mk.filter((x) => x.startsWith('a:'))),
        }
      : null;
    if (mk) {
      mk.m = new Set(t.mk.filter((x) => x.startsWith('m:')).map((x) => x.slice(2)));
    }
    const stop = (i) => {
      const n = N[i];
      return (
        !!mk &&
        ((n.k === 'method' && (mk.m.has(n.id) || mk.c.has(n.g) || mk.c.has(n.g.split('$')[0]))) ||
          (n.k === 'api' ? mk.a.has(n.id) : n.k !== 'method' && mk.f.has(n.f)))
      );
    };
    const seen = [];
    const own = new Set(t.to.map((x) => ix.get(x[0])));
    const put = (i, r) => {
      if (at[i] === ti) {
        return false;
      }
      at[i] = ti;
      rk[i] = r;
      seen.push(i);
      return true;
    };
    const run = (start, r0, r1, weak) => {
      const q = [];
      for (const i of start) {
        if (!stop(i)) {
          put(i, r0);
          q.push(i);
        }
      }
      const vis = new Set(q);
      while (q.length) {
        for (const [j, k, c] of adj[q.pop()]) {
          if (vis.has(j) || (!weak && (c || (k === 'has' && !own.has(j)))) || (unit && k === 'http') || stop(j)) {
            continue;
          }
          vis.add(j);
          put(j, r1);
          q.push(j);
        }
      }
    };
    const S0 = t.to.filter((x) => !x[2]).map((x) => ix.get(x[0]));
    const S1 = t.to.filter((x) => x[2]).map((x) => ix.get(x[0]));
    for (const i of S0) {
      put(i, 0);
    }
    run(S0, 0, 1, false);
    run(S1, 2, 2, false);
    run([...S0, ...S1], 3, 3, true);
    for (const i of seen) {
      by[i].push([ti, rk[i]]);
    }
  }
  void isC;
  return (G.cov = { by, ix });
}

const best = (ls) => {
  const m = new Map();
  for (const l of ls) {
    for (const [t, r] of l) {
      if (!m.has(t) || m.get(t) > r) {
        m.set(t, r);
      }
    }
  }
  return [...m].map(([t, r]) => [tests()[t], r]).sort((a, b) => a[1] - b[1] || (a[0].n < b[0].n ? -1 : 1));
};
/** 要素に対応するテスト。[[テスト, 関係]]。m はテーブル・カラムの対象にする操作。 */
export function testsOf(id, m = '') {
  const key = id + '|' + m;
  if ((G.tcv ??= new Map()).has(key)) {
    return G.tcv.get(key);
  }
  const { by, ix } = cover();
  const n = G.N.get(id);
  let r = [];
  if (n && ['table', 'view', 'col'].includes(n.k)) {
    const tid = n.k === 'col' ? n.t : n.id;
    const ls = [...rootsOf({ id, m })].map(([a, x]) =>
      (by[ix.get(a)] || []).map(([t, q]) => [t, x.c ? 3 : Math.max(q, 1)]),
    );
    // テストから直接呼び出したメソッドが、対象のテーブルを操作する場合
    const ok = new Map();
    const hit = (i) => {
      if (!ok.has(i)) {
        let op = '';
        if (uses(i, tid)) {
          if (n.k === 'col') {
            op = colOps(i, tid).get(n.id)?.op || '';
          } else {
            for (const q of opsOf(i)) {
              if (q.t === tid || q.via === tid) {
                op += q.op;
              }
            }
          }
        }
        op = crud(op);
        ok.set(i, !m ? !!op : [...op].some((x) => (m === 'w') === (x !== 'R')));
      }
      return ok.get(i);
    };
    ls.push(
      tests().flatMap((t, ti) => {
        if (t.sk) {
          return [];
        }
        let b = 9;
        for (const [i, , s] of t.to) {
          if (G.N.get(i)?.k === 'method' && hit(i)) {
            b = Math.min(b, s ? 2 : 1);
          }
        }
        return b < 9 ? [[ti, b]] : [];
      }),
    );
    r = best(ls);
  } else if (n?.syn) {
    r = best(G.mem.get(id).map((i) => by[ix.get(i)] || []));
  } else if (n && ix.has(id)) {
    r = best([by[ix.get(id)]]);
  }
  G.tcv.set(key, r);
  return r;
}

export const isTrivial = (n) => n.x || n.ab || /コンストラクタ(\(|$)|static初期化$/.test(n.n);
const UNITS = {
  api: ['API', (n) => n.k === 'api' && !n.xt && !n.nt],
  method: ['サーバー側のメソッド', (n) => n.k === 'method' && !isTrivial(n) && n.ly !== 'client'],
  page: ['画面', (n) => n.k === 'page'],
  front: ['画面側の関数・部品', (n) => n.k === 'comp' || n.k === 'func'],
};
/** 処理ごとのテストの件数。 */
const statOf = (n) => {
  const { by, ix } = cover();
  const c = [0, 0, 0, 0];
  for (const [, r] of by[ix.get(n.id)]) {
    c[r]++;
  }
  return c;
};
/** テストの実行コマンド。 */
export function commands(l) {
  const g = new Map();
  for (const t of l) {
    (g.get(t.fw) || g.set(t.fw, new Set()).get(t.fw)).add(
      /^(JUnit|TestNG)$/.test(t.fw) ? t.g.split('.').pop().split('$')[0] : t.f.split('/').pop(),
    );
  }
  const o = [];
  const mv = G.r.tests?.tool !== 'gradle';
  const J = [...(g.get('JUnit') || []), ...(g.get('TestNG') || [])].sort();
  if (J.length) {
    o.push([
      'Java（' + (mv ? 'Maven' : 'Gradle') + '）',
      mv
        ? `mvn test -Dtest='${J.join(',')}' -Dsurefire.failIfNoSpecifiedTests=false`
        : `gradle test ${J.map((x) => `--tests '*${x}*'`).join(' ')}`,
    ]);
  }
  const F = { Vitest: 'npx vitest run', Jest: 'npx jest', Playwright: 'npx playwright test' };
  for (const k in F) {
    if (g.has(k)) {
      o.push([k, `${F[k]} ${[...g.get(k)].sort().join(' ')}`]);
    }
  }
  if (g.has('Cypress')) {
    o.push([
      'Cypress',
      `npx cypress run --spec '${[...new Set(l.filter((t) => t.fw === 'Cypress').map((t) => t.f))].sort().join(',')}'`,
    ]);
  }
  {
    const fs = (k) => [...new Set(l.filter((t) => t.fw === k).map((t) => t.f))].sort();
    const a = fs('pytest');
    const b = fs('unittest');
    const dj = G.r.tests?.dj;
    const p = dj === undefined ? [...a, ...b].sort() : a;
    if (p.length) {
      o.push([
        a.length ? 'pytest' : 'unittest',
        a.length ? `python -m pytest ${p.join(' ')}` : `python -m unittest ${p.join(' ')}`,
      ]);
    }
    if (dj !== undefined && b.length) {
      o.push([
        'Django',
        `python ${dj}manage.py test ${b
          .map((x) =>
            x
              .slice(x.startsWith(dj) ? dj.length : 0)
              .replace(/\.py$/, '')
              .replace(/\//g, '.'),
          )
          .join(' ')}`,
      ]);
    }
  }
  if (g.has('node:test')) {
    o.push([
      'node:test',
      `node --test ${[...new Set(l.filter((t) => t.fw === 'node:test').map((t) => t.f))].sort().join(' ')}`,
    ]);
  }
  return o;
}

export async function copyText(t, bt, lb) {
  try {
    await navigator.clipboard.writeText(t);
  } catch {
    const a = h('textarea', { style: 'position:fixed;opacity:0' });
    a.value = t;
    document.body.append(a);
    a.select();
    document.execCommand('copy');
    a.remove();
  }
  bt.textContent = 'コピーしました';
  setTimeout(() => {
    bt.textContent = lb;
  }, 1800);
}

export const relTag = (r) => h('span', { cls: 'rt r' + r, title: REL_T[r] }, REL[r]);

const NOTEST =
  'この解析結果には、テストコードの情報がありません。テストコードを含むフォルダを解析してください。Java のテストは、コンパイル済みのクラスファイル（target/test-classes など）も必要です。Python のテストは、ソースだけで解析できます。';

const tRow = ([t, r]) =>
  h(
    'li',
    null,
    relTag(r),
    h(
      'span',
      { style: 'min-width:0' },
      h('button', { cls: 'lnk', title: `${t.f}:${t.l}`, onclick: () => sel(t.id) }, t.n),
      h('div', { cls: 'sub' }, [t.fw, t.sk ? '実行しない設定' : '', t.d].filter(Boolean).join('　')),
    ),
  );
/** 詳細：要素に対応するテスト。 */
export function testList(n, b) {
  if (!G.r.tests) {
    b.append(h('p', { cls: 'sub' }, NOTEST));
    return;
  }
  const l = testsOf(n.id);
  if (!l.length) {
    b.append(
      h('p', { cls: 'doc' }, 'この要素に対応するテストはありません。'),
      h('p', { cls: 'sub' }, 'リフレクションや実行時に決まる URL を使用するテストは、対応付けできません。'),
    );
    return;
  }
  for (const r of [0, 1, 2, 3]) {
    const q = l.filter((x) => x[1] === r);
    if (q.length) {
      for (const e of [sect(REL[r], q.length, h('p', { cls: 'sub' }, REL_T[r]), more(q, tRow, 40))].flat()) {
        b.append(e);
      }
    }
  }
}

/** 詳細：テスト。 */
export function testDetail(n, b) {
  if (n.d) {
    b.append(h('p', { cls: 'doc' }, n.d));
  }
  const by = new Map();
  for (const [id, l, s] of n.to) {
    const x = G.N.get(id);
    if (!x) {
      continue;
    }
    const k = s
      ? '前処理で実行する処理'
      : { api: 'リクエストする API', method: '呼び出すメソッド', page: '表示する画面', event: '画面の操作' }[x.k] ||
        '使用する関数・部品';
    (by.get(k) || by.set(k, []).get(k)).push([x, l]);
  }
  for (const k of [
    'リクエストする API',
    '表示する画面',
    '画面の操作',
    '呼び出すメソッド',
    '使用する関数・部品',
    '前処理で実行する処理',
  ]) {
    const l = by.get(k);
    if (l) {
      for (const e of sect(
        k,
        l.length,
        more(l, ([x, ln]) => relRow(x, sub(x), sel, { l: ln, at: n.id }), 40),
      )) {
        b.append(e);
      }
    }
  }
  if (!n.to.length) {
    b.append(h('p', { cls: 'sub' }, '対象の処理を特定できません。'));
  }
  const M = (n.mk || [])
    .filter((x) => G.N.has(x) || /^[fm]:/.test(x))
    .map((x) =>
      x.startsWith('c:') ? x.slice(2).split('.').pop() : x.startsWith('m:') ? G.N.get(x.slice(2))?.n || '' : x.slice(2),
    );
  if (M.length) {
    for (const e of sect(
      'モック',
      M.length,
      h(
        'ul',
        { cls: 'rel' },
        M.map((x) => h('li', null, x)),
      ),
    )) {
      b.append(e);
    }
  }
  if (n.un?.length) {
    for (const e of sect(
      '対象を特定できないリクエスト・画面',
      n.un.length,
      h('p', { cls: 'sub' }, 'URL が実行時に決まるか、対応する API・画面がありません。'),
      h(
        'ul',
        { cls: 'rel' },
        n.un.map(([u, l]) =>
          h(
            'li',
            null,
            h('span', { style: 'overflow-wrap:anywhere' }, u || 'URL を特定できません'),
            h('small', null, h('button', { cls: 'lnk', onclick: () => sel(n.id, l) }, `L${l}`)),
          ),
        ),
      ),
    )) {
      b.append(e);
    }
  }
  void source;
  void link;
}

// ---------- 品質 ＞ テスト ----------
export function testTab(bodyEl) {
  const tx = { bodyEl };
  if (testPrepare(tx)) {
    return;
  }
  testDraw(tx);
  testTools(tx);
}

/** テストの有無を求める。 */
function testPrepare(tx) {
  const { bodyEl } = tx;

  const q = (S.tsq ??= { v: 'none', u: 'api', st: 'no', f: '', fw: '', only: false });
  const re = () => testTab(bodyEl);
  if (!tests().length) {
    bodyEl.replaceChildren(
      h(
        'div',
        { cls: 'full' },
        h('h2', null, 'テストコードがありません。'),
        h('p', null, NOTEST),
        (G.r.tests?.note || []).map((x) => h('p', null, x)),
      ),
    );
    return true;
  }
  const cen = h('div', { cls: 'center' });
  const det = h('div', { cls: 'detail' });
  bodyEl.replaceChildren(layout('map two', null, cen, det, null));
  setPanes(cen, det);
  cover();
  const has = Object.keys(UNITS).filter((k) => G.r.nodes.some(UNITS[k][1]));
  if (!has.includes(q.u)) {
    q.u = has[0];
  }
  const wrap = h('div', { cls: 'cw uw iw tsw' });
  const info = h('span', { cls: 'sub' });
  tx.tm = undefined;
  const words = () => q.f.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const ok = (...l) => {
    const t = l.filter(Boolean).join(' ').toLowerCase();
    return words().every((w) => t.includes(w));
  };
  const lk = (n) => h('button', { cls: 'lnk', title: n.f ? `${n.f}:${n.l}` : '', onclick: () => sel(n.id) }, title(n));
  const all = (u) =>
    ((G.tst ??= {})[u] ??= G.r.nodes.filter(UNITS[u][1]).map((n) => {
      const c = statOf(n);
      const w =
        u === 'api'
          ? [
              ...new Set(
                opsOf(n.id)
                  .filter((o) => /[CUD]/.test(o.op) && !o.via)
                  .map((o) => o.t),
              ),
            ]
          : u === 'page'
            ? pagesOf && []
            : [];
      return { n, c, w, cx: n.cx || 0, s: c[0] ? 0 : c[1] ? 1 : c[2] + c[3] ? 2 : 3 };
    }));
  const ST = [
    ['no', 'テストなし', (r) => r.s === 3],
    ['weak', '前処理・推定のみ', (r) => r.s === 2],
    ['via', '経由のみ', (r) => r.s === 1],
    ['dir', '直接のテストあり', (r) => r.s === 0],
    ['', 'すべて', () => true],
  ];
  const rowsN = () => {
    const f = ST.find((x) => x[0] === q.st)[2];
    return all(q.u)
      .filter((r) => f(r) && ok(title(r.n), r.n.n, r.n.f, jp(r.n)))
      .sort((a, b) => (q.u === 'api' ? b.w.length - a.w.length : b.cx - a.cx) || (title(a.n) < title(b.n) ? -1 : 1));
  };
  const rowsT = () =>
    tests().filter(
      (t) =>
        (!q.fw || t.fw === q.fw) &&
        (!q.only || !t.to.length || t.un?.length) &&
        ok(t.n, t.d, t.f, ...t.to.map((x) => G.N.get(x[0])?.n)),
    );
  /** URL を特定できないため、対応付けできないテストの案内。 */
  const lost = (u) => {
    if (u !== 'api' && u !== 'page') {
      return null;
    }
    const e = /^(Playwright|Cypress)$/;
    const c = tests().filter((t) =>
      (t.un || []).some(([x]) =>
        u === 'page' ? e.test(t.fw) && !/^[A-Z]+ /.test(x) : !e.test(t.fw) || /^[A-Z]+ /.test(x),
      ),
    ).length;
    return c
      ? h(
          'span',
          { cls: 'un' },
          `URL が実行時に決まるなどの理由で、対象の${u === 'page' ? '画面' : ' API '}を特定できないテストが ${num(c)} 件あります。`,
        )
      : null;
  };
  const tgt = (t) => {
    const l = t.to
      .filter((x) => !x[2])
      .map((x) => G.N.get(x[0]))
      .filter(Boolean)
      .sort((a, b) => (({ api: 0, page: 1, event: 2 })[a.k] ?? 3) - ({ api: 0, page: 1, event: 2 }[b.k] ?? 3));
    return l;
  };
  Object.assign(tx, { q, re, cen, has, wrap, info, lk, all, ST, rowsN, rowsT, lost, tgt });
  return false;
}

/** テストの一覧を表示する。 */
function testDraw(tx) {
  const { q, wrap, info, lk, all, rowsN, rowsT, lost, tgt } = tx;

  const draw = () => {
    const LIM = 500;
    if (q.v === 'none') {
      const l = rowsN();
      const A = all(q.u);
      const p = (f) => {
        const c = A.filter(f).length;
        return `${num(c)} 件（${((c / Math.max(1, A.length)) * 100).toFixed(1)}%）`;
      };
      info.textContent =
        `${num(l.length)} 件` + (l.length > LIM ? `（先頭の ${num(LIM)} 件を表示。CSV にはすべて出力します）` : '');
      const isA = q.u === 'api';
      const isP = q.u === 'page';
      const no = q.st === 'no';
      wrap.replaceChildren(
        h(
          'div',
          { cls: 'tss' },
          h('b', null, `${UNITS[q.u][0]} ${num(A.length)} 件`),
          h('span', null, `直接のテストあり ${p((r) => r.s === 0)}`),
          h('span', null, `経由のみ ${p((r) => r.s === 1)}`),
          h('span', null, `前処理・推定のみ ${p((r) => r.s === 2)}`),
          h('span', null, `テストなし ${p((r) => r.s === 3)}`),
          lost(q.u),
        ),
        l.length
          ? h(
              'table',
              null,
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  [UNITS[q.u][0], isA ? '登録・更新・削除するテーブル' : isP ? null : '複雑度', ...(no ? [] : REL)]
                    .filter(Boolean)
                    .map((x, i) => h('th', { cls: i > (isP ? 0 : isA ? 1 : 0) ? 'tn' : '' }, x)),
                ),
              ),
              h(
                'tbody',
                null,
                l
                  .slice(0, LIM)
                  .map((r) =>
                    h(
                      'tr',
                      { cls: 'tp' },
                      h(
                        'td',
                        null,
                        q.u === 'method' || q.u === 'front' ? [badge(r.n), ' '] : null,
                        lk(r.n),
                        h('div', { cls: 'sub' }, isP ? r.n.route : jp(r.n)),
                      ),
                      isA
                        ? h('td', null, r.w.map((t) => jp(G.N.get(t)) || G.N.get(t).n).join('、'))
                        : isP
                          ? null
                          : h('td', { cls: 'tn' }, r.cx || ''),
                      no ? null : r.c.map((x) => h('td', { cls: 'tn' }, x ? num(x) : '')),
                    ),
                  ),
              ),
            )
          : h('div', { cls: 'empty' }, '条件に一致するデータはありません。'),
      );
    } else {
      const l = rowsT();
      info.textContent =
        `${num(l.length)} 件` + (l.length > LIM ? `（先頭の ${num(LIM)} 件を表示。CSV にはすべて出力します）` : '');
      const fw = new Map();
      for (const t of tests()) {
        fw.set(t.fw, (fw.get(t.fw) || 0) + 1);
      }
      wrap.replaceChildren(
        h(
          'div',
          { cls: 'tss' },
          [...fw].map(([k, c]) => h('span', null, `${k} ${num(c)} 件`)),
          (G.r.tests.note || []).map((x) => h('span', { cls: 'un' }, x)),
        ),
        l.length
          ? h(
              'table',
              null,
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  ['テスト', '種類', '対象の処理', 'ファイル'].map((x) => h('th', null, x)),
                ),
              ),
              h(
                'tbody',
                null,
                l.slice(0, LIM).map((t) => {
                  const g = tgt(t);
                  return h(
                    'tr',
                    { cls: 'tp' },
                    h('td', null, lk(t), t.d ? h('div', { cls: 'sub' }, t.d.split('\n')[0]) : null),
                    h(
                      'td',
                      { style: 'white-space:nowrap' },
                      t.fw,
                      t.sk ? h('div', { cls: 'sub' }, '実行しない設定') : null,
                    ),
                    h(
                      'td',
                      null,
                      g.slice(0, 4).map((n) => h('div', null, lk(n))),
                      g.length > 4 ? h('div', { cls: 'sub' }, `他 ${num(g.length - 4)} 件`) : null,
                      !t.to.length ? h('span', { cls: 'un' }, '対象を特定できません') : null,
                      t.un?.length
                        ? h('div', { cls: 'un' }, `特定できないリクエスト・画面 ${num(t.un.length)} 件`)
                        : null,
                    ),
                    h('td', null, `${t.f}:${t.l}`),
                  );
                }),
              ),
            )
          : h('div', { cls: 'empty' }, '条件に一致するデータはありません。'),
      );
    }
    wrap.scrollTop = 0;
  };
  tx.draw = draw;
}

/** CSV の出力と操作欄を準備する。 */
function testTools(tx) {
  const { q, re, cen, has, wrap, info, ST, rowsN, rowsT, tgt, draw } = tx;

  const csv = () => {
    const z = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const none = q.v === 'none';
    const T = none
      ? [
          [UNITS[q.u][0], '説明', 'ファイル', '行', '複雑度', '登録・更新・削除するテーブル', ...REL],
          ...rowsN().map((r) => [
            title(r.n),
            jp(r.n),
            r.n.f || '',
            r.n.l,
            r.cx || '',
            r.w.map((t) => G.N.get(t).n).join('\n'),
            ...r.c,
          ]),
        ]
      : [
          [
            'テスト',
            '説明',
            '種類',
            'ファイル',
            '行',
            '対象の処理',
            '前処理で実行する処理',
            '特定できないリクエスト・画面',
          ],
          ...rowsT().map((t) => [
            t.n,
            t.d,
            t.fw,
            t.f,
            t.l,
            tgt(t)
              .map((n) => title(n))
              .join('\n'),
            t.to
              .filter((x) => x[2])
              .map((x) => title(G.N.get(x[0])))
              .join('\n'),
            (t.un || []).map((x) => x[0]).join('\n'),
          ]),
        ];
    save(
      new Blob(['\ufeff' + T.map((l) => l.map(z).join(',')).join('\r\n')], { type: 'text/csv' }),
      `${G.r.name}_${none ? 'テストの有無_' + UNITS[q.u][0] : 'テスト一覧'}.csv`,
    );
  };
  const opt = (k, l, lb) =>
    h(
      'label',
      null,
      lb,
      h(
        'select',
        {
          onchange: (e) => {
            q[k] = e.target.value;
            draw();
          },
        },
        l.map(([v, t]) => h('option', { value: v, selected: q[k] === v }, t)),
      ),
    );
  const none = q.v === 'none';
  cen.append(
    h(
      'div',
      { cls: 'bar' },
      h(
        'span',
        { cls: 'sw', role: 'group', 'aria-label': '表示の内容' },
        [
          ['none', 'テストの有無'],
          ['list', 'テストの一覧'],
        ].map(([v, t]) =>
          h(
            'button',
            {
              'aria-pressed': q.v === v ? 'true' : 'false',
              onclick: () => {
                q.v = v;
                q.f = '';
                re();
              },
            },
            t,
          ),
        ),
      ),
      none
        ? opt(
            'u',
            has.map((k) => [k, UNITS[k][0]]),
            '対象',
          )
        : opt('fw', [['', 'すべて'], ...[...new Set(tests().map((t) => t.fw))].map((x) => [x, x])], '種類'),
      none
        ? opt('st', ST, 'テスト')
        : h(
            'label',
            null,
            h('input', {
              type: 'checkbox',
              checked: q.only,
              onchange: (e) => {
                q.only = e.target.checked;
                draw();
              },
            }),
            '対象を特定できないもののみ',
          ),
      h('input', {
        type: 'search',
        cls: 'btn',
        placeholder: '名前・ファイルで絞り込み',
        'aria-label': '名前・ファイルで絞り込み',
        value: q.f,
        oninput: (e) => {
          q.f = e.target.value;
          clearTimeout(tx.tm);
          tx.tm = setTimeout(draw, 200);
        },
      }),
      h('button', { cls: 'btn', onclick: csv }, 'CSV出力'),
      info,
      h(
        'details',
        { cls: 'hlp' },
        h('summary', null, '見方'),
        h(
          'p',
          null,
          '処理ごとに、それを実行するテストがあるかどうかと、テストの件数を表示します。',
          h('br'),
          REL.flatMap((x, i) => [h('b', null, x), '：' + REL_T[i], h('br')]),
          'ソースから求めたつながりです。実行した行・分岐の割合（カバレッジ）や、検証の内容が十分かどうかは判定できません。リフレクションや、実行時に決まる URL を使用するテストは、対応付けできない場合があります。',
        ),
      ),
    ),
    wrap,
  );
  draw();
  detail();
}
