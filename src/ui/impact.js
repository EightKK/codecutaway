// 影響調査。変更する要素を複数指定し、影響を受ける画面・操作・API を一覧にする。
import { crud, detail } from './detail.js';
import { h, num } from './dom.js';
import { patchDialog, patchOut, patchTable, skipText } from './patch-dialog.js';
import { badge, both, jp, kd, sub, title } from './kinds.js';
import { layout } from './layout.js';
import { G, S, closure, members } from './model.js';
import { go, sel, setPanes } from './navigate.js';
import { save } from './save.js';
import { finder, keep, marks } from './shell.js';
import { REL, REL_T, commands, copyText, relTag, testsOf } from './tests.js';
import { colOps, opsOf, uses } from './updates.js';

const isT = (n) => n.k === 'table' || n.k === 'view' || n.k === 'col';
const FRONT = new Set(['page', 'comp', 'func', 'module', 'event']);
const MODE = [
  ['', 'すべての操作'],
  ['w', '登録・更新・削除'],
  ['r', '参照'],
];
const okOp = (op, m) => (!m ? op : [...op].filter((x) => (m === 'w') === (x !== 'R')).join(''));
/** 調査の対象。[{ id, m：対象にする操作 }] */
export const targets = () => (marks().imp ||= []);

export function addTargets(ids) {
  const l = targets();
  let c = 0;
  for (const id of ids) {
    if (G.N.has(id) && !l.some((x) => x.id === id)) {
      l.push({ id, m: '' });
      c++;
    }
  }
  keep();
  G.impR = null;
  return c;
}

const isRoot = (n) => n.k === 'api' || (n.k === 'method' && n.en);
/** 1つの対象から影響を受ける起点（API・定期処理）と操作。 */
export function rootsOf(t) {
  const n = G.N.get(t.id);
  const o = new Map();
  if (isT(n)) {
    const tid = n.k === 'col' ? n.t : n.id;
    for (const a of (G.rts ??= G.r.nodes.filter(isRoot))) {
      let op = '';
      let c = 1;
      if (n.k === 'col') {
        if (!uses(a.id, tid)) {
          continue;
        }
        const q = colOps(a.id, tid).get(n.id);
        if (q) {
          op = q.op;
          c = q.c;
        }
      } else {
        for (const q of opsOf(a.id)) {
          if (q.t === tid || q.via === tid) {
            op += q.op;
            c = Math.min(c, q.c);
          }
        }
      }
      op = okOp(crud(op), t.m);
      if (op) {
        o.set(a.id, { op, c });
      }
    }
  } else {
    for (const [i, c] of closure([n.id], -1)) {
      if (isRoot(G.N.get(i))) {
        o.set(i, { op: '', c });
      }
    }
  }
  return o;
}

/** 影響の範囲。 */
export function impactOf(ts) {
  const A = new Map();
  const F = new Map(); // A：起点 → 対象 → 操作、F：画面側の要素 → 対象
  ts.forEach((t, i) => {
    for (const [id, x] of rootsOf(t)) {
      (A.get(id) || A.set(id, new Map()).get(id)).set(i, x);
    }
    if (FRONT.has(G.N.get(t.id).k)) {
      for (const [id, c] of closure([t.id], -1)) {
        (F.get(id) || F.set(id, new Map()).get(id)).set(i, { op: '', c });
      }
    }
  });
  const apis = [...A.keys()].filter((i) => G.N.get(i).k === 'api');
  const up = closure(apis, -1);
  const P = new Map();
  const merge = (m, x) => {
    for (const [i, v] of x) {
      const o = m.get(i);
      m.set(i, o ? { op: crud(o.op + v.op), c: Math.min(o.c, v.c) } : { ...v });
    }
  };
  const front = new Set([...up.keys(), ...F.keys()]);
  const evs = [];
  const pages = new Map();
  const cov = new Map();
  const pagesOf = (id) =>
    [...closure([id], -1, true, (x) => G.N.get(x).k === 'page').keys()].filter(
      (i) => i !== id && G.N.get(i).k === 'page',
    );
  const hit = (id) => {
    const l = [...closure([id], 1, true, (x) => G.N.get(x).k === 'api').keys()].filter(
      (i) => A.has(i) && G.N.get(i).k === 'api',
    );
    const m = new Map();
    for (const i of l) {
      merge(m, A.get(i));
    }
    for (const [i, v] of F.get(id) || []) {
      merge(m, [[i, v]]);
    }
    return { l, m };
  };
  for (const id of front) {
    const n = G.N.get(id);
    if (n.k === 'event') {
      const x = hit(id);
      if (!x.m.size) {
        continue;
      }
      const pg = pagesOf(id);
      evs.push({ n, pg, api: x.l, m: x.m });
      for (const p of pg) {
        const s = cov.get(p) || cov.set(p, new Set()).get(p);
        for (const a of x.l) {
          s.add(a);
        }
      }
    }
  }
  for (const id of front) {
    const n = G.N.get(id);
    if (n.k !== 'page') {
      continue;
    }
    const x = hit(id);
    const l = evs.filter((e) => e.pg.includes(id));
    pages.set(id, { n, api: x.l, m: x.m, ev: l, rest: x.l.filter((a) => !cov.get(id)?.has(a)) });
  }
  void P;
  return {
    A,
    pages: [...pages.values()].filter((p) => p.m.size),
    evs,
    apis: apis.map((i) => G.N.get(i)),
    jobs: [...A.keys()].map((i) => G.N.get(i)).filter((n) => n.k !== 'api'),
  };
}

/** 対象の処理が登録・更新するカラムを、ほかに参照している API。 */
function viaData(ts, R) {
  const src = ts.map((t, i) => [G.N.get(t.id), i]).filter(([n]) => !isT(n));
  const W = new Map();
  for (const [n, i] of src) {
    for (const o of opsOf(n.id)) {
      if (/[CU]/.test(o.op) && !o.via) {
        for (const [c, x] of colOps(n.id, o.t)) {
          if (/U/.test(x.op) || /C/.test(x.op)) {
            const cn = G.N.get(c);
            if (
              cn.unk ||
              cn.pk ||
              /_(at|nichiji|flg)$|koushin|touroku|sakujo|version|^(created|updated)/i.test(cn.cn)
            ) {
              continue;
            }
            const e = W.get(c) || W.set(c, { c: cn, op: '', by: new Set(), rd: [] }).get(c);
            e.op = crud(e.op + x.op.replace(/R/g, ''));
            e.by.add(i);
          }
        }
      }
    }
  }
  const byT = new Map();
  for (const e of W.values()) {
    (byT.get(e.c.t) || byT.set(e.c.t, []).get(e.c.t)).push(e);
  }
  for (const a of (G.rts ??= G.r.nodes.filter(isRoot))) {
    if (R.A.has(a.id)) {
      continue;
    }
    const ot = new Set(
      opsOf(a.id)
        .filter((o) => /R/.test(o.op))
        .map((o) => o.t),
    );
    for (const [t, l] of byT) {
      if (ot.has(t)) {
        const m = colOps(a.id, t);
        for (const e of l) {
          if (/R/.test(m.get(e.c.id)?.op || '')) {
            e.rd.push(a);
          }
        }
      }
    }
  }
  return [...W.values()].filter((e) => e.rd.length).sort((a, b) => (a.c.n < b.c.n ? -1 : 1));
}

const evTitle = (n) => title(n);
const cellT = (x) => (!x ? '' : (x.op || '●') + (x.c ? '（推定）' : ''));
export function impTab(bodyEl) {
  const ix = { bodyEl };
  impTargets(ix);
  if (impRows(ix)) {
    return;
  }
  impDraw(ix);
  impOutput(ix);
  impTools(ix);
}

/** 調査の対象の欄を表示する。 */
function impTargets(ix) {
  const { bodyEl } = ix;

  const q = (S.imq ??= { v: 'page', f: '' });
  const re = () => impTab(bodyEl);
  const ts = targets().filter((t) => G.N.has(t.id));
  const side = h('div', { cls: 'side' });
  const cen = h('div', { cls: 'center' });
  const det = h('div', { cls: 'detail' });
  bodyEl.replaceChildren(layout('map st3 im3', side, cen, det, 'lwIm'));
  setPanes(cen, det);
  detail();
  const nm = (n) => (n.k === 'col' ? n.n : title(n));
  const set = () => {
    keep();
    G.impR = null;
    re();
  };
  const inp = h('input', {
    type: 'search',
    placeholder: '追加する要素を検索',
    'aria-label': '追加する要素を検索',
    cls: 'flt',
  });
  const hits = h('div', { cls: 'hits', hidden: true });
  finder(
    inp,
    hits,
    (id) => {
      addTargets([id]);
      re();
      bodyEl.querySelector('.side .flt')?.focus();
    },
    40,
  );
  const cur = G.N.get(S.cur);
  const ch = G.diff
    ? [
        ...new Set(
          ['fn', 'rest', 'tb', 'page', 'api'].flatMap((k) =>
            G.diff.D[k].filter((x) => x.n && x.s !== 'del' && G.N.has(x.n.id)).map((x) => x.n.id),
          ),
        ),
      ]
    : [];
  side.append(
    h('h3', null, `調査の対象（${num(ts.length)}）`),
    h('div', { cls: 'find' }, inp, hits),
    h(
      'div',
      { cls: 'acts' },
      h(
        'button',
        {
          cls: 'btn',
          onclick: () =>
            patchDialog((r) => {
              G.patch = { ...r, added: addTargets(r.targets) };
              q.v = r.targets.length ? 'page' : 'patch';
              q.f = '';
              re();
            }),
        },
        'Git・SVN・CVS の差分から追加',
      ),
      cur && !ts.some((t) => t.id === cur.id)
        ? h(
            'button',
            {
              cls: 'btn',
              title: nm(cur),
              onclick: () => {
                addTargets([cur.id]);
                re();
              },
            },
            `「${nm(cur).slice(0, 22)}${nm(cur).length > 22 ? '…' : ''}」を追加`,
          )
        : null,
      ch.length
        ? h(
            'button',
            {
              cls: 'btn',
              onclick: () => {
                addTargets(ch);
                re();
              },
            },
            `差分比較で見つかった変更（${num(ch.length)}）を追加`,
          )
        : null,
      ts.length
        ? h(
            'button',
            {
              cls: 'btn',
              onclick: () => {
                targets().length = 0;
                G.patch = null;
                set();
              },
            },
            'すべて削除',
          )
        : null,
    ),
    ...(G.patch ? [patchNote({ q, re })] : []),
    h(
      'div',
      { cls: 'list' },
      ts.map((t, i) => {
        const n = G.N.get(t.id);
        return h(
          'div',
          { cls: 'it' },
          h('b', { cls: 'ino' }, String(i + 1)),
          h(
            'div',
            null,
            badge(n),
            ' ',
            h('button', { cls: 'lnk', title: n.f ? `${n.f}:${n.l}` : n.n, onclick: () => sel(n.id) }, nm(n)),
            h('div', { cls: 'sub' }, n.k === 'col' ? jp(n) : sub(n)),
            isT(n)
              ? h(
                  'select',
                  {
                    'aria-label': `${nm(n)} の対象にする操作`,
                    onchange: (e) => {
                      t.m = e.target.value;
                      set();
                    },
                  },
                  MODE.map(([v, x]) => h('option', { value: v, selected: t.m === v }, x)),
                )
              : null,
          ),
          h(
            'button',
            {
              cls: 'del',
              title: '対象から削除',
              'aria-label': `${nm(n)} を対象から削除`,
              onclick: () => {
                const l = targets();
                l.splice(l.indexOf(t), 1);
                set();
              },
            },
            '×',
          ),
        );
      }),
    ),
  );
  Object.assign(ix, { q, re, ts, cen, nm });
}

/** 差分を対応付けた結果の概要。 */
function patchNote({ q, re }) {
  const { files, targets: ids, added, rows, checked } = G.patch;
  return h(
    'div',
    { cls: 'ptn sub', role: 'status' },
    h(
      'div',
      null,
      `差分（ファイル ${num(files)} 件）から、対象を ${num(added)} 件追加しました。`,
      ids.length > added ? `${num(ids.length - added)} 件は追加済みです。` : '',
    ),
    rows.length
      ? h(
          'button',
          {
            cls: 'lnk',
            onclick: () => {
              q.v = 'patch';
              re();
            },
          },
          `確認が必要な変更が ${num(rows.length)} 件あります。`,
        )
      : null,
    h('div', null, skipText(G.patch)),
    checked ? null : h('div', null, '解析結果にソースコードがないため、差分とソースが一致することを確認していません。'),
  );
}

/** 参照しているクラス・ファイルを、調査の対象に追加する処理。 */
const addUsers =
  ({ re }) =>
  (ids) => {
    addTargets(ids);
    re();
  };

/** 影響を受ける要素・実行するテスト・確認する項目の行を準備する。 */
function impRows(ix) {
  const { q, ts, cen } = ix;

  if (!ts.length) {
    cen.append(
      h(
        'div',
        { cls: 'full' },
        h('h2', null, '変更する要素の影響範囲'),
        h(
          'p',
          null,
          '変更するテーブル・カラム・メソッド・API・画面の部品などを左で追加すると、影響を受ける画面・操作・API をまとめて表示します。',
        ),
        h(
          'p',
          null,
          '「Git・SVN・CVS の差分から追加」を選択すると、git diff などの出力から、変更した要素をまとめて追加できます。差分比較を行った後は、差分比較で見つかった要素も追加できます。',
        ),
        G.patch?.rows.length
          ? [
              h('h2', null, `確認が必要な変更（${num(G.patch.rows.length)}）`),
              h('div', { cls: 'cw uw iw' }, patchTable(G.patch.rows, addUsers(ix))),
            ]
          : null,
      ),
    );
    return true;
  }
  const R = (G.impR ??= impactOf(ts));
  const f = () => q.f.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const okF = (...l) => {
    const t = l.filter(Boolean).join(' ').toLowerCase();
    return f().every((w) => t.includes(w));
  };
  const pgT = (n) => title(n) + (n.route ? `（${n.route}）` : '');
  /** 実行するテスト。対象ごとに、テストとの関係（直接・経由・前処理・推定）を持つ。 */
  const testAll = () =>
    (R.tst ??= (() => {
      const m = new Map();
      ts.forEach((t, i) => {
        for (const [x, r] of testsOf(t.id, t.m)) {
          (m.get(x) || m.set(x, new Map()).get(x)).set(i, r);
        }
      });
      return [...m]
        .map(([t, r]) => ({ t, r, b: Math.min(...r.values()) }))
        .sort((a, b) => a.b - b.b || (a.t.n < b.t.n ? -1 : 1));
    })());
  const testRows = () =>
    testAll().filter(
      (r) => (q.pre !== false || r.b !== 2) && (q.gs !== false || r.b !== 3) && (!q.fw || r.t.fw === q.fw),
    );
  // 確認する項目：画面 → 操作 → API
  const checksOf = () => {
    const o = [];
    for (const p of [...R.pages].sort((a, b) => (pgT(a.n) < pgT(b.n) ? -1 : 1))) {
      const mg = (l, m0) => {
        const m = new Map(m0 || []);
        for (const a of l) {
          for (const [i, v] of R.A.get(a) || []) {
            const z = m.get(i);
            m.set(i, z ? { op: crud(z.op + v.op), c: Math.min(z.c, v.c) } : v);
          }
        }
        return m;
      };
      if (p.rest.length || !p.ev.length) {
        o.push({ p: p.n, e: null, t: '画面の表示・その他の処理', api: p.rest, m: p.rest.length ? mg(p.rest) : p.m });
      }
      for (const e of p.ev) {
        o.push({ p: p.n, e: e.n, t: evTitle(e.n), api: e.api, m: e.m });
      }
    }
    return o;
  };
  const byT = (l) => l.sort((a, b) => (title(a) < title(b) ? -1 : 1));
  const V = {
    page: {
      t: '確認する画面と操作',
      rows: () => checksOf().filter((r) => okF(pgT(r.p), r.t, ...r.api.map((a) => title(G.N.get(a)) + jp(G.N.get(a))))),
      n: R.pages.length,
    },
    api: { t: 'API', rows: () => byT(R.apis.filter((n) => okF(title(n), n.n, jp(n)))), n: R.apis.length },
    job: {
      t: '定期処理・起動処理',
      rows: () => byT(R.jobs.filter((n) => okF(title(n), jp(n), n.en))),
      n: R.jobs.length,
    },
    data: {
      t: 'データを介した影響',
      rows: () => (R.via ??= viaData(ts, R)).filter((e) => okF(e.c.n, jp(e.c), both(G.N.get(e.c.t)))),
      n: null,
    },
    test: { t: '実行するテスト', rows: () => testRows().filter((r) => okF(r.t.n, r.t.d, r.t.f, r.t.fw)), n: null },
    ...(G.patch?.rows.length
      ? {
          patch: {
            t: '確認が必要な変更',
            rows: () => G.patch.rows.filter((r) => okF(r.f, r.t, r.m, ...(r.users || []).map((u) => u.id))),
            n: G.patch.rows.length,
          },
        }
      : {}),
  };
  if (!V[q.v]) {
    q.v = 'page';
  }
  Object.assign(ix, { R, testAll, testRows, V });
  return false;
}

/** 一覧を表示する。 */
function impDraw(ix) {
  const { q, ts, nm, R, V } = ix;

  const wide = ts.length > 5;
  const heads = () =>
    wide
      ? [h('th', null, '影響元の対象')]
      : ts.map((t, i) =>
          h(
            'th',
            { cls: 'tn', title: nm(G.N.get(t.id)) },
            h('b', { cls: 'ino' }, String(i + 1)),
            h('small', null, G.N.get(t.id).k === 'col' ? both(G.N.get(t.id)) : jp(G.N.get(t.id)) || nm(G.N.get(t.id))),
          ),
        );
  const cells = (m) =>
    wide
      ? [
          h(
            'td',
            null,
            [...m]
              .sort((a, b) => a[0] - b[0])
              .map(([i, x]) =>
                h(
                  'span',
                  { cls: 'im', title: nm(G.N.get(ts[i].id)) },
                  h('b', { cls: 'ino' }, String(i + 1)),
                  x.op ? ` ${x.op}` : '',
                ),
              ),
          ),
        ]
      : ts.map((t, i) => {
          const x = m.get(i);
          return h('td', { cls: 'tn' + (x?.c ? ' g' : ''), title: x?.c ? '推定' : '' }, x ? x.op || '●' : '');
        });
  const wrap = h('div', { cls: 'cw uw iw' });
  const info = h('span', { cls: 'sub' });
  ix.tm = undefined;
  const LIM = 400;
  const lk = (n, t) => h('button', { cls: 'lnk', onclick: () => sel(n.id) }, t || title(n));
  const draw = () => {
    const v = V[q.v];
    const l = v.rows();
    info.textContent =
      q.v === 'page'
        ? `画面 ${num(new Set(l.map((r) => r.p)).size)} 件、操作 ${num(l.length)} 件`
        : `${num(l.length)} 件`;
    if (l.length > LIM) {
      info.textContent += `（先頭の ${num(LIM)} 件を表示。CSV にはすべて出力します）`;
    }
    if (!l.length) {
      wrap.replaceChildren(
        h(
          'div',
          { cls: 'empty' },
          q.f
            ? '条件に一致するデータはありません。'
            : q.v === 'data'
              ? '対象の処理が登録・更新するカラムを、ほかに参照している API はありません。'
              : '影響を受けるものはありません。',
        ),
      );
      return;
    }
    const L = l.slice(0, LIM);
    if (q.v === 'page') {
      let pv = null;
      wrap.replaceChildren(
        h(
          'table',
          null,
          h('thead', null, h('tr', null, h('th', null, '画面'), h('th', null, '操作'), h('th', null, 'API'), heads())),
          h(
            'tbody',
            null,
            L.map((r) => {
              const nw = r.p !== pv;
              pv = r.p;
              return h(
                'tr',
                { cls: nw ? 'tp' : '' },
                h(
                  'td',
                  null,
                  nw
                    ? [lk(r.p), title(r.p) === r.p.route ? null : h('div', { cls: 'sub' }, r.p.route || sub(r.p))]
                    : '',
                ),
                h('td', null, r.e ? lk(r.e, r.t) : h('span', { cls: 'sub' }, r.t)),
                h(
                  'td',
                  null,
                  r.api
                    .slice(0, 6)
                    .map((a) =>
                      h(
                        'div',
                        null,
                        lk(G.N.get(a)),
                        jp(G.N.get(a)) ? h('span', { cls: 'sub' }, '　' + jp(G.N.get(a))) : null,
                      ),
                    ),
                  r.api.length > 6 ? h('div', { cls: 'sub' }, `他 ${num(r.api.length - 6)} 件`) : null,
                ),
                cells(r.m),
              );
            }),
          ),
        ),
      );
    } else if (q.v === 'test') {
      wrap.replaceChildren(
        h(
          'table',
          null,
          h(
            'thead',
            null,
            h('tr', null, h('th', null, 'テスト'), h('th', null, '種類'), h('th', null, 'ファイル'), heads()),
          ),
          h(
            'tbody',
            null,
            L.map((r) =>
              h(
                'tr',
                { cls: 'tp' },
                h('td', null, lk(r.t, r.t.n), r.t.d ? h('div', { cls: 'sub' }, r.t.d.split('\n')[0]) : null),
                h('td', { style: 'white-space:nowrap' }, r.t.fw),
                h('td', null, `${r.t.f}:${r.t.l}`),
                wide
                  ? h(
                      'td',
                      null,
                      [...r.r]
                        .sort((a, b) => a[0] - b[0])
                        .map(([i, x]) =>
                          h(
                            'span',
                            { cls: 'im', title: nm(G.N.get(ts[i].id)) },
                            h('b', { cls: 'ino' }, String(i + 1)),
                            ' ',
                            relTag(x),
                          ),
                        ),
                    )
                  : ts.map((t, i) => h('td', { cls: 'tn' }, r.r.has(i) ? relTag(r.r.get(i)) : '')),
              ),
            ),
          ),
        ),
      );
    } else if (q.v === 'patch') {
      wrap.replaceChildren(patchTable(L, addUsers(ix)));
    } else if (q.v === 'data') {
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
              ['カラム', '操作', '登録・更新する対象', '参照している API・処理'].map((x) => h('th', null, x)),
            ),
          ),
          h(
            'tbody',
            null,
            L.map((e) => {
              const td = h('td');
              const put = (n) =>
                td.replaceChildren(
                  h('b', null, `${num(e.rd.length)} 件`),
                  ...e.rd
                    .slice(0, n)
                    .map((a) => h('div', null, lk(a), jp(a) ? h('span', { cls: 'sub' }, '　' + jp(a)) : null)),
                  e.rd.length > n
                    ? h('button', { cls: 'lnk', onclick: () => put(9999) }, `他 ${num(e.rd.length - n)} 件を表示`)
                    : '',
                );
              put(3);
              return h(
                'tr',
                { cls: 'tp' },
                h('td', null, lk(e.c, both(e.c)), h('div', { cls: 'sub' }, both(G.N.get(e.c.t)))),
                h('td', { cls: 'tn' }, e.op),
                h(
                  'td',
                  null,
                  [...e.by].map((i) =>
                    h('div', null, h('b', { cls: 'ino' }, String(i + 1)), ' ', nm(G.N.get(ts[i].id))),
                  ),
                ),
                td,
              );
            }),
          ),
        ),
      );
    } else {
      wrap.replaceChildren(
        h(
          'table',
          null,
          h(
            'thead',
            null,
            h('tr', null, h('th', null, q.v === 'api' ? 'API' : '処理'), h('th', null, '説明'), heads()),
          ),
          h(
            'tbody',
            null,
            L.map((n) =>
              h(
                'tr',
                { cls: 'tp' },
                h('td', null, lk(n)),
                h('td', null, [n.k === 'api' ? '' : n.en, jp(n)].filter(Boolean).join('　')),
                cells(R.A.get(n.id)),
              ),
            ),
          ),
        ),
      );
    }
    wrap.scrollTop = 0;
  };
  Object.assign(ix, { wrap, info, draw });
}

/** CSV と Markdown の出力を準備する。 */
function impOutput(ix) {
  const { q, ts, nm, R, testRows, V } = ix;

  const tn = (i) => `${i + 1} ${nm(G.N.get(ts[i].id))}`;
  const tcol = (m) => ts.map((t, i) => cellT(m.get(i)));
  /** 出力する表。[見出し, 行] */
  const out = (k) => {
    const l = V[k].rows();
    if (k === 'patch') {
      return patchOut(l);
    }
    return k === 'page'
      ? [
          ['画面', 'URL', '操作', 'API', ...ts.map((t, i) => tn(i))],
          l.map((r) => [
            title(r.p),
            r.p.route || '',
            r.t,
            r.api.map((a) => title(G.N.get(a)) + (jp(G.N.get(a)) ? `（${jp(G.N.get(a))}）` : '')).join('\n'),
            ...tcol(r.m),
          ]),
        ]
      : k === 'data'
        ? [
            ['テーブル', 'カラム', '操作', '登録・更新する対象', '参照している API・処理'],
            l.map((e) => [
              both(G.N.get(e.c.t)),
              both(e.c),
              e.op,
              [...e.by].map(tn).join('\n'),
              e.rd.map((a) => title(a) + (jp(a) ? `（${jp(a)}）` : '')).join('\n'),
            ]),
          ]
        : k === 'test'
          ? [
              ['テスト', '説明', '種類', 'ファイル', '行', ...ts.map((t, i) => tn(i))],
              l.map((r) => [
                r.t.n,
                r.t.d.split('\n')[0],
                r.t.fw,
                r.t.f,
                r.t.l,
                ...ts.map((t, i) => (r.r.has(i) ? REL[r.r.get(i)] : '')),
              ]),
            ]
          : [
              [k === 'api' ? 'API' : '処理', '説明', ...ts.map((t, i) => tn(i))],
              l.map((n) => [
                title(n),
                [n.k === 'api' ? '' : n.en, jp(n)].filter(Boolean).join('　'),
                ...tcol(R.A.get(n.id)),
              ]),
            ];
  };
  const csv = () => {
    const z = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const [H, B] = out(q.v);
    save(
      new Blob(['\ufeff' + [H, ...B].map((r) => r.map(z).join(',')).join('\r\n')], { type: 'text/csv' }),
      `${G.r.name}_影響調査_${V[q.v].t}.csv`,
    );
  };
  const md = () => {
    const c = (x) =>
      String(x ?? '')
        .replace(/\|/g, '\\|')
        .replace(/\n+/g, '<br>');
    const T = (H, B) =>
      [
        `| ${H.map(c).join(' | ')} |`,
        `|${H.map(() => '---').join('|')}|`,
        ...B.map((r) => `| ${r.map(c).join(' | ')} |`),
      ].join('\n');
    const o = [
      '# 影響調査',
      '',
      `- プロジェクト：${G.r.name}`,
      `- 影響を受けるもの：画面 ${R.pages.length} 件、API ${R.apis.length} 件、定期処理・起動処理 ${R.jobs.length} 件`,
      '- C は登録、R は参照、U は更新、D は削除、● は処理の呼び出しを示します。',
      '',
      '## 調査の対象',
      '',
      T(
        ['番号', '種類', '名前', '説明', '対象にする操作'],
        ts.map((t, i) => {
          const n = G.N.get(t.id);
          return [i + 1, kd(n)[0], nm(n), jp(n), isT(n) ? MODE.find((x) => x[0] === t.m)[1] : ''];
        }),
      ),
    ];
    for (const k of ['page', 'api', 'job', ...(q.v === 'test' ? ['test'] : []), ...(V.patch ? ['patch'] : [])]) {
      const [H, B] = out(k);
      if (B.length) {
        o.push('', `## ${V[k].t}`, '', T(H, B));
      }
      if (k === 'test' && B.length) {
        for (const [t, c] of commands(testRows().map((r) => r.t))) {
          o.push('', `${t}：`, '', '```bash', c, '```');
        }
      }
    }
    return o.join('\n') + '\n';
  };
  const cp = h(
    'button',
    {
      cls: 'btn',
      onclick: async () => {
        const t = md();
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
        cp.textContent = 'コピーしました';
        setTimeout(() => {
          cp.textContent = 'Markdown形式でコピー';
        }, 1800);
      },
    },
    'Markdown形式でコピー',
  );
  Object.assign(ix, { csv, md, cp });
}

/** 操作欄を表示する。 */
function impTools(ix) {
  const { q, re, ts, cen, testAll, V, wrap, info, draw, csv, md, cp } = ix;

  const tools = () => {
    const ck = (k, t, d) =>
      h(
        'label',
        { title: d },
        h('input', {
          type: 'checkbox',
          checked: q[k] !== false,
          onchange: (e) => {
            q[k] = e.target.checked;
            draw();
          },
        }),
        t,
      );
    const fw = [...new Set(testAll().map((r) => r.t.fw))];
    const cm = h(
      'button',
      {
        cls: 'btn',
        onclick: () =>
          copyText(
            commands(V.test.rows().map((r) => r.t))
              .map(([t, c]) => `# ${t}\n${c}`)
              .join('\n\n'),
            cm,
            '実行コマンドをコピー',
          ),
      },
      '実行コマンドをコピー',
    );
    return [
      cm,
      fw.length > 1
        ? h(
            'label',
            null,
            '種類',
            h(
              'select',
              {
                onchange: (e) => {
                  q.fw = e.target.value;
                  draw();
                },
              },
              [['', 'すべて'], ...fw.map((x) => [x, x])].map(([v, t]) =>
                h('option', { value: v, selected: (q.fw || '') === v }, t),
              ),
            ),
          )
        : null,
      ck('pre', '前処理だけで使用するテストを含む', REL_T[2]),
      ck('gs', '推定を含む', REL_T[3]),
    ];
  };
  cen.append(
    h(
      'div',
      { cls: 'bar' },
      h(
        'span',
        { cls: 'sw imv', role: 'group', 'aria-label': '表示の内容' },
        Object.entries(V)
          .filter(([k]) => (k !== 'data' || ts.some((t) => !isT(G.N.get(t.id)))) && (k !== 'test' || G.r.tests))
          .map(([k, v]) =>
            h(
              'button',
              {
                'aria-pressed': q.v === k ? 'true' : 'false',
                onclick: () => {
                  q.v = k;
                  re();
                },
              },
              v.t + (v.n === null ? '' : `（${num(v.n)}）`),
            ),
          ),
      ),
      h('input', {
        type: 'search',
        cls: 'btn',
        placeholder: '画面・操作・API で絞り込み',
        'aria-label': '画面・操作・API で絞り込み',
        value: q.f,
        oninput: (e) => {
          q.f = e.target.value;
          clearTimeout(ix.tm);
          ix.tm = setTimeout(draw, 200);
        },
      }),
      cp,
      h('button', { cls: 'btn', onclick: csv }, 'CSV出力'),
      q.v === 'test' ? tools() : null,
      info,
    ),
    wrap,
  );
  if (q.v === 'data' && !ts.some((t) => !isT(G.N.get(t.id)))) {
    q.v = 'page';
    re();
    return;
  }
  draw();
  G.impMd = md;
  void go;
  void members;
}
