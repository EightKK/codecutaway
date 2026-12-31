// トランザクションの範囲と、テーブルのロック・更新の順序。
import { crud, detail } from './detail.js';
import { h, num } from './dom.js';
import { badge, both, jp, title } from './kinds.js';
import { layout } from './layout.js';
import { G, S, closure, gidOf } from './model.js';
import { sel, setPanes } from './navigate.js';
import { save } from './save.js';
import { exOf, opIn } from './updates.js';

const OPN = { C: '登録', R: '参照', U: '更新', D: '削除' };
/** 元の処理を呼び出す（proceed）メソッドと、そこに届くメソッド。 */
export const proceeds = () =>
  (G.pcr ??= (() => {
    const s = new Set();
    const q = G.r.nodes.filter((n) => n.pc).map((n) => n.id);
    q.forEach((i) => s.add(i));
    while (q.length) {
      for (const e of G.inn.get(q.pop())) {
        if (e.k === 'call' && !s.has(e.s)) {
          s.add(e.s);
          q.push(e.s);
        }
      }
    }
    return s;
  })());

/** 要素を囲む AOP の処理。 */
export const around = (n) =>
  G.out
    .get(n.id)
    .filter((e) => e.k === 'aop' && proceeds().has(e.t))
    .map((e) => G.N.get(e.t));

const PROP = {
  REQUIRED: '',
  REQUIRES_NEW: '常に新規',
  MANDATORY: '開始済みが必須',
  SUPPORTS: '開始済みの場合だけ参加',
  NOT_SUPPORTED: '使用しない',
  NEVER: '使用しない',
  NESTED: '入れ子',
};
const ISO = {
  REPEATABLE_READ: '分離レベル REPEATABLE READ',
  SERIALIZABLE: '分離レベル SERIALIZABLE',
  READ_COMMITTED: '分離レベル READ COMMITTED',
  READ_UNCOMMITTED: '分離レベル READ UNCOMMITTED',
};
/** トランザクションを開始する方法。Python は、デコレーター・Depends・with や commit の範囲で判定する。 */
export const txHow = (n, tp) =>
  /\.py$/.test(n.f || '')
    ? tp
      ? 'begin・commit の範囲'
      : n.tx?.d
        ? 'Depends の commit'
        : '関数全体'
    : tp
      ? 'TransactionTemplate'
      : '@Transactional';

export const txLabel = (t) =>
  [t.tp ? '' : t.r ? '参照のみ' : '更新', PROP[t.p] || '', ISO[t.i] || ''].filter(Boolean).join('、');

/** メソッドに入るときのトランザクション。ctx は開始済みのもの、from は呼び出し元。{ ctx, start, warn } を返す。 */
export function enterTx(n, ctx, from, mk) {
  const t = n.tx;
  if (!t) {
    return { ctx };
  }
  const own = from && from.k === 'method' && gidOf(from.id) === gidOf(n.id);
  if (own) {
    return { ctx, warn: t.p === 'REQUIRES_NEW' || (!ctx && t.p !== 'SUPPORTS' && t.p !== 'MANDATORY') ? 'self' : null };
  }
  if (t.p === 'NOT_SUPPORTED' || t.p === 'NEVER') {
    return { ctx: null };
  }
  if (t.p === 'SUPPORTS') {
    return { ctx };
  }
  if (t.p === 'MANDATORY') {
    return { ctx, warn: ctx ? null : 'mandatory' };
  }
  if (ctx && t.p !== 'REQUIRES_NEW') {
    return { ctx };
  }
  const c = mk({ n, r: t.r, p: t.p, i: t.i, up: ctx });
  return { ctx: c, start: c };
}

/** TransactionTemplate の範囲に含まれる行か。 */
export const inTemplate = (n, l) => (n.tt || []).find(([a, z]) => l >= a && l <= z);

/** 受け取った処理の組み合わせを区別する名前。 */
export const cbKey = (cbs) => (cbs?.size ? '|' + [...cbs.values()].map((f) => f.no).join() : '');

/** トランザクションの範囲を判定できるか（@Transactional・TransactionTemplate を使用しているか）。 */
const txKnown = () => (G.txk ??= G.r.nodes.some((n) => n.tx || n.tt));
const TXNOTE =
  'トランザクションの設定（@Transactional・TransactionTemplate、Python の begin・atomic・commit など）が見つからないため、トランザクションの範囲を判定できません。XML の設定や、ほかの方法で開始するトランザクションには対応していません。';
/** 引数で渡した処理を、受け取ったメソッドが実行する位置に移す。o は行の順の処理、cbs は受け取った処理。 */
export function steps(n, o, cbs) {
  for (const [l, k] of n.ci || []) {
    (cbs?.get(k)?.list || []).forEach((x, z) =>
      o.push({
        ...x,
        bd: 0,
        l,
        ol: x.ol ?? x.l,
        ow: x.ow || cbs.get(k).n,
        rg: x.rg || cbs.get(k).rg,
        i: (z + 1) / 1e4,
      }),
    );
  }
  for (const [l, t, k, b] of n.cb || []) {
    const s = o.find((x) => x.l === l && x.e?.t === t && x.op === undefined && !x.ow && !x.bd);
    if (!s) {
      continue;
    }
    let f;
    if (typeof b === 'number') {
      f = cbs?.get(b);
    } else {
      const list = o.filter(
        (x) =>
          x !== s &&
          !x.bd &&
          (x.op !== undefined || x.ow ? x.l >= b[1] && x.l <= b[2] : b[0].some(([p, q]) => p === x.l && q === x.e?.t)),
      );
      for (const x of list) {
        x.bd = 1;
      }
      list.sort((x, y) => x.l - y.l || x.i - y.i);
      f = { n, list, rg: [b[1], b[2]], no: `${n.id}:${l}:${k}` + cbKey(cbs) };
    }
    if (f?.list.length) {
      (s.cbs ||= new Map()).set(k, f);
    }
  }
  return o.filter((x) => !x.bd).sort((a, b) => a.l - b.l || a.i - b.i);
}

/** 起点から実行する順に、テーブルの操作とトランザクションを並べる。 */
export function timeline(rootId) {
  G.tls ??= new Map();
  if (G.tls.has(rootId)) {
    return G.tls.get(rootId);
  }
  const root = G.N.get(rootId);
  const ex = exOf(rootId);
  const items = [];
  const txs = [];
  const warns = [];
  const seen = new Set();
  const stack = new Set();
  let cnt = 0;
  const mk = (o) => {
    const c = { ...o, no: txs.length + 1 };
    txs.push(c);
    return c;
  };
  const warn = (k, n, from) => {
    if (!warns.some((w) => w.k === k && w.n === n)) {
      warns.push({ k, n, from });
    }
  };
  const enter = (n, ctx, from, wrap, cbs) => {
    const w = around(n);
    if (w.length && !wrap.some((x) => x.n === n)) {
      walk(w[0], ctx, null, [...wrap, { n, w: w[0], cbs }]);
      return;
    }
    const e = enterTx(n, ctx, from, mk);
    if (e.warn) {
      warn(e.warn, n, from);
    }
    walk(n, e.ctx, from, wrap, cbs);
  };
  const walk = (n, ctx, from, wrap, cbs) => {
    const key = n.id + '|' + (ctx?.no || 0) + '|' + wrap.length + cbKey(cbs);
    if (seen.has(key) || stack.has(n.id) || ++cnt > 6000) {
      return;
    }
    seen.add(key);
    stack.add(n.id);
    const l = [];
    let i = 0;
    for (const e of G.out.get(n.id)) {
      i++;
      if (e.k === 'db') {
        const op = opIn(ex, e);
        if (!op) {
          continue;
        }
        const by = new Map();
        for (const [x, o] of e.ls?.length ? e.ls : [[e.l, e.op]]) {
          by.set(x, (by.get(x) || '') + [...o].filter((z) => op.includes(z)).join(''));
        }
        for (const [x, o] of by) {
          if (o) {
            l.push({ l: x, i, e, op: crud(o) });
          }
        }
      } else if (e.k === 'call' || e.k === 'pub' || (e.k === 'aop' && !proceeds().has(e.t))) {
        l.push({ l: e.k === 'aop' ? -1 : e.l || 0, i, e });
      }
    }
    for (const x of n.pc || []) {
      l.push({ l: x, i: 0, pr: 1 });
    }
    for (const c of steps(n, l, cbs)) {
      let tn = n;
      let tt = inTemplate(n, c.l);
      if (!tt && c.ow) {
        tn = c.ow;
        tt = inTemplate(tn, c.ol);
      }
      let cx = ctx;
      if (tt) {
        cx = ctx;
        if (!ctx) {
          const k = 'tt' + tn.id + tt[0];
          cx = walk.tt.get(k);
          if (!cx) {
            walk.tt.set(k, (cx = mk({ n: tn, r: 0, p: 'REQUIRED', i: '', tp: 1, l: tt[0] })));
          }
        }
      }
      if (c.pr) {
        const w = wrap[wrap.length - 1];
        if (w) {
          stack.delete(w.n.id);
          enter(w.n, cx, null, wrap, w.cbs);
        }
        continue;
      }
      const t = G.N.get(c.e.t);
      const on = c.ow || n;
      if (c.op) {
        const lk = c.op.includes('R') ? ex?.l?.get(on.id + '|' + t.id) : null;
        items.push({ n: on, l: c.ol ?? c.l, t, op: c.op, lk, ctx: cx, g: c.e.c && !ex?.s.has(on.id + '|' + t.id) });
        if (cx?.r && !cx.tp && /[CUD]/.test(c.op) && t.k === 'table') {
          warn('ro', n, cx.n);
        }
        continue;
      }
      if (c.e.k === 'pub') {
        const a = (t.a || []).join();
        enter(t, /TransactionalEventListener|@Async/.test(a) ? null : cx, null, []);
        continue;
      }
      enter(t, cx, on, wrap, c.cbs);
    }
    stack.delete(n.id);
  };
  walk.tt = new Map();
  if (root.k === 'api') {
    for (const e of G.out.get(rootId)) {
      if (e.k === 'call') {
        enter(G.N.get(e.t), null, null, []);
      }
    }
  } else if (root.k === 'method') {
    enter(root, null, null, []);
  }
  const w0 = items.filter((x) => /[CUD]/.test(x.op) && x.t.k === 'table');
  const out = w0.filter((x) => !x.ctx);
  const ks = new Set(w0.map((x) => x.ctx?.no || 'x' + x.l + x.n.id));
  if (txKnown() && out.length && w0.length > 1) {
    warn('out', out[0].n, null);
  }
  void ks;
  const r = { items, txs, warns };
  G.tls.set(rootId, r);
  return r;
}

/** 行のロック・更新を、テーブルごとに最初の1回だけ並べる。 */
export function lockOrder(items) {
  const seen = new Map();
  const o = [];
  for (const x of items) {
    if (x.t.k !== 'table') {
      continue;
    }
    const w = [...x.op].filter((c) => c !== 'R').join('');
    if (!x.lk && !w) {
      continue;
    }
    const k = (x.ctx?.no || 0) + x.t.id;
    let q = seen.get(k);
    if (!q) {
      seen.set(k, (q = { t: x.t, lk: null, op: '', n: x.n, l: x.l, ctx: x.ctx }));
      o.push(q);
    }
    if (x.lk && q.lk !== 'x') {
      q.lk = x.lk;
    }
    q.op = crud(q.op + w);
  }
  return o;
}

const opText = (q) =>
  [q.lk ? (q.lk === 's' ? '共有ロック' : 'ロック') : '', [...q.op].map((c) => OPN[c]).join('・')]
    .filter(Boolean)
    .join('、');
const WARN = {
  out: [
    'トランザクションの外で更新',
    '複数のテーブル操作のうち、トランザクションに含まれない登録・更新・削除があります。途中でエラーになった場合に、一部だけが反映されます。',
  ],
  ro: [
    '参照のみのトランザクションで更新',
    'readOnly を指定したトランザクションの中で、登録・更新・削除を行っています。',
  ],
  mandatory: [
    '開始していないトランザクションが必要',
    'MANDATORY を指定した処理を、トランザクションを開始せずに呼び出しています。',
  ],
  self: [
    '同じクラスからの呼び出しで設定が適用されない',
    '同じクラスのメソッドから直接呼び出しているため、@Transactional の設定が適用されません。',
  ],
};
const roots = () =>
  G.r.nodes.filter((n) => (n.k === 'api' || (n.k === 'method' && n.en)) && timeline(n.id).items.length);
/** 順序が逆の組み合わせ。 */
export function reversed() {
  if (G.rev) {
    return G.rev;
  }
  const m = new Map();
  for (const n of roots()) {
    const by = new Map();
    for (const q of lockOrder(timeline(n.id).items)) {
      if (q.ctx && (q.lk || /[UD]/.test(q.op))) {
        (by.get(q.ctx.no) || by.set(q.ctx.no, []).get(q.ctx.no)).push(q);
      }
    }
    for (const l of by.values()) {
      for (let i = 0; i < l.length; i++) {
        for (let j = i + 1; j < l.length; j++) {
          const k = l[i].t.id + '>' + l[j].t.id;
          const s = m.get(k) || m.set(k, new Map()).get(k);
          if (!s.has(n.id)) {
            s.set(n.id, [n, l[i], l[j]]);
          }
        }
      }
    }
  }
  const o = [];
  for (const [k, a] of m) {
    const [x, y] = k.split('>');
    if (x > y) {
      continue;
    }
    const b = m.get(y + '>' + x);
    if (b) {
      o.push({ x: G.N.get(x), y: G.N.get(y), a: [...a.values()], b: [...b.values()] });
    }
  }
  return (G.rev = o.sort(
    (p, q) => Math.min(q.a.length, q.b.length) - Math.min(p.a.length, p.b.length) || (p.x.n < q.x.n ? -1 : 1),
  ));
}

/** 1つの起点の内容。 */
function one(n) {
  const { items, txs, warns } = timeline(n.id);
  const box = h('div', { cls: 'txd' });
  if (!txKnown()) {
    box.append(h('p', { cls: 'sub' }, TXNOTE));
  }
  if (warns.length) {
    box.append(
      h(
        'div',
        { cls: 'txw' },
        warns.map((w) =>
          h(
            'div',
            null,
            h('b', null, WARN[w.k][0]),
            '：',
            h('button', { cls: 'lnk', onclick: () => sel(w.n.id) }, w.n.n),
            h('div', { cls: 'sub' }, WARN[w.k][1]),
          ),
        ),
      ),
    );
  }
  const all = S.txq.all;
  const grp = [];
  for (const x of items) {
    if (!all && x.op === 'R' && !x.lk) {
      continue;
    }
    const g = grp[grp.length - 1];
    if (g && g.ctx === x.ctx) {
      g.l.push(x);
    } else {
      grp.push({ ctx: x.ctx, l: [x] });
    }
  }
  if (!grp.length) {
    box.append(
      h('p', { cls: 'sub' }, items.length ? 'ロック・登録・更新・削除はありません。' : 'テーブルの操作はありません。'),
    );
  }
  for (const g of grp) {
    const c = g.ctx;
    box.append(
      h(
        'section',
        { cls: 'txg' + (c ? '' : ' no') },
        h(
          'h3',
          null,
          c ? `トランザクション ${txs.length > 1 ? c.no : ''}` : txKnown() ? 'トランザクションの外' : 'テーブルの操作',
          c ? h('span', { cls: 'sub' }, txLabel(c)) : null,
        ),
        c
          ? h(
              'p',
              { cls: 'sub' },
              '開始：',
              h('button', { cls: 'lnk', onclick: () => sel(c.n.id, c.l) }, c.n.n),
              `（${txHow(c.n, c.tp)}）`,
            )
          : null,
        h(
          'table',
          { cls: 't' },
          h(
            'tbody',
            null,
            g.l.map((x) => {
              const w = [...x.op].filter((z) => all || z !== 'R');
              return h(
                'tr',
                { cls: x.lk || /[CUD]/.test(x.op) ? '' : 'rd' },
                h(
                  'td',
                  { cls: 'to' },
                  x.lk
                    ? h(
                        'span',
                        { cls: 'lk', title: x.lk === 's' ? 'FOR SHARE' : 'FOR UPDATE・FOR NO KEY UPDATE' },
                        x.lk === 's' ? '共有ロック' : 'ロック',
                      )
                    : null,
                  w.length ? h('span', { cls: 'op' }, w.map((z) => OPN[z]).join('・')) : null,
                  x.g ? h('span', { cls: 'gs' }, '推定') : null,
                ),
                h('td', null, h('button', { cls: 'lnk', onclick: () => sel(x.t.id) }, both(x.t))),
                h(
                  'td',
                  null,
                  h('button', { cls: 'lnk', onclick: () => sel(x.n.id, x.l) }, `${x.n.n.split('(')[0]}:${x.l}`),
                ),
              );
            }),
          ),
        ),
      ),
    );
  }
  return box;
}

export function txTab(bodyEl, cur) {
  const xx = { bodyEl, cur };
  txTools(xx);
  txRows(xx);
  txDraw(xx);
}

/** 操作欄を表示する。 */
function txTools(xx) {
  const { bodyEl } = xx;

  S.txq ??= { v: 'one', f: '', all: false, kind: '' };
  const q = S.txq;
  const re = () => txTab(bodyEl, xx.cur);
  const cen = h('div', { cls: 'center' });
  const det = h('div', { cls: 'detail' });
  bodyEl.replaceChildren(layout('map two', null, cen, det, null));
  setPanes(cen, det);
  if (xx.cur && !['api', 'method'].includes(xx.cur.k)) {
    xx.cur = null;
  }
  if (q.v === 'one' && !xx.cur) {
    q.v = 'list';
  }
  const V = [
    ['one', '選択した要素'],
    ['list', '一覧'],
    ['rev', '順序が逆の組み合わせ'],
    ['chk', '確認が必要な処理'],
  ];
  const wrap = h('div', { cls: 'full txl' });
  const info = h('span', { cls: 'sub' });
  let tm;
  const bar = h(
    'div',
    { cls: 'bar' },
    h(
      'span',
      { cls: 'sw', role: 'group', 'aria-label': '表示の内容' },
      V.map(([v, t]) =>
        h(
          'button',
          {
            'aria-pressed': q.v === v ? 'true' : 'false',
            disabled: v === 'one' && !xx.cur,
            onclick: () => {
              q.v = v;
              re();
            },
          },
          t,
        ),
      ),
    ),
    q.v === 'one'
      ? h(
          'label',
          null,
          h('input', {
            type: 'checkbox',
            checked: q.all,
            onchange: (e) => {
              q.all = e.target.checked;
              re();
            },
          }),
          '参照を含む',
        )
      : null,
    q.v !== 'one'
      ? h('input', {
          type: 'search',
          cls: 'btn',
          placeholder: 'API・テーブルで絞り込み',
          'aria-label': 'API・テーブルで絞り込み',
          value: q.f,
          oninput: (e) => {
            q.f = e.target.value;
            clearTimeout(tm);
            tm = setTimeout(xx.draw, 200);
          },
        })
      : null,
    q.v === 'list' ? h('button', { cls: 'btn', onclick: () => xx.csv() }, 'CSV出力') : null,
    info,
  );
  cen.append(bar, wrap);
  Object.assign(xx, { q, wrap, info });
}

/** トランザクションの行を求める。 */
function txRows(xx) {
  const { q } = xx;

  const pick = (id) => {
    q.v = 'one';
    S.sel = id;
    S.focus?.(id);
  };
  const hit = (s) =>
    q.f
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .every((w) => s.toLowerCase().includes(w));
  const names = (l) => l.map((x) => both(x.t)).join(' ');
  const rows = () =>
    roots()
      .map((n) => {
        const t = timeline(n.id);
        const o = lockOrder(t.items);
        return { n, t, o };
      })
      .filter((r) => r.o.length && hit(title(r.n) + ' ' + (r.n.p || r.n.n) + ' ' + names(r.o)))
      .sort((a, b) => ((a.n.p || a.n.n) < (b.n.p || b.n.n) ? -1 : 1));
  const kinds = (r) => {
    const s = new Set(r.o.map((x) => x.ctx));
    const m = new Map();
    for (const c of s) {
      const t = c
        ? `${c.n.n.split('(')[0]}${c.tp ? `（${txHow(c.n, 1)}）` : ''}${c.p === 'REQUIRES_NEW' ? '（常に新規）' : ''}`
        : txKnown()
          ? 'なし'
          : '判定できません';
      m.set(t, (m.get(t) || 0) + 1);
    }
    return [...m].map(([t, k]) => (k > 1 ? `${t} ×${k}` : t));
  };
  Object.assign(xx, { pick, hit, rows, kinds });
}

/** CSV の出力と一覧の表示を行う。 */
function txDraw(xx) {
  const { q, wrap, info, pick, hit, rows, kinds } = xx;

  const csv = () => {
    const z = (x) => `"${String(x).replace(/"/g, '""')}"`;
    save(
      new Blob(
        [
          '\ufeff' +
            [
              [
                'API・処理',
                '説明',
                '順序',
                'トランザクションの開始',
                '設定',
                'テーブル',
                'テーブル論理名',
                '操作',
                'メソッド',
                '行',
              ],
              ...rows().flatMap((r) =>
                r.o.map((x, i) => [
                  r.n.n,
                  jp(r.n),
                  i + 1,
                  x.ctx ? x.ctx.n.n : 'なし',
                  x.ctx ? txLabel(x.ctx) : '',
                  x.t.n,
                  jp(x.t),
                  opText(x),
                  x.n.n,
                  x.l,
                ]),
              ),
            ]
              .map((l) => l.map(z).join(','))
              .join('\r\n'),
        ],
        { type: 'text/csv' },
      ),
      `${G.r.name}_トランザクションとロック.csv`,
    );
  };
  xx.csv = csv;
  const draw = () => {
    if (q.v === 'one') {
      wrap.replaceChildren(one(xx.cur));
      return;
    }
    if (q.v === 'list') {
      const l = rows();
      const LIM = 300;
      info.textContent =
        `${num(l.length)} 件` + (l.length > LIM ? `（先頭の ${LIM} 件を表示。CSV にはすべて出力します）` : '');
      wrap.replaceChildren(
        h(
          'p',
          null,
          'ロック・登録・更新・削除を行う API・定期処理です。テーブルは、最初に操作する順に並べています。「｜」は、トランザクションの区切りです。' +
            (txKnown() ? '' : TXNOTE),
        ),
        h(
          'table',
          { cls: 't card' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              ['API・処理', 'トランザクションの開始', 'ロック・更新の順序'].map((x) => h('th', null, x)),
            ),
          ),
          h(
            'tbody',
            null,
            l.slice(0, LIM).map((r) =>
              h(
                'tr',
                null,
                h(
                  'td',
                  null,
                  h('button', { cls: 'lnk', onclick: () => pick(r.n.id) }, title(r.n)),
                  h('div', { cls: 'sub' }, jp(r.n)),
                ),
                h(
                  'td',
                  null,
                  kinds(r).map((x) => h('div', { cls: x === 'なし' ? 'un' : '' }, x)),
                ),
                h(
                  'td',
                  null,
                  r.o.map((x, i) => [
                    i
                      ? r.o[i - 1].ctx === x.ctx
                        ? ' → '
                        : h('span', { cls: 'tsep', title: '別のトランザクション' }, '｜')
                      : '',
                    h(
                      'span',
                      { cls: 'tq' + (x.lk ? ' l' : ''), title: x.t.n },
                      jp(x.t) || x.t.n,
                      h('small', null, opText(x)),
                    ),
                  ]),
                ),
              ),
            ),
          ),
        ),
      );
      return;
    }
    if (q.v === 'rev') {
      const l = reversed().filter((r) => hit(both(r.x) + ' ' + both(r.y)));
      info.textContent = `${num(l.length)} 組`;
      const cell = (a) =>
        h(
          'td',
          null,
          h('b', null, `${num(a.length)} 件`),
          h(
            'ul',
            { cls: 'xl' },
            a
              .slice(0, 5)
              .map(([n, p, z]) =>
                h(
                  'li',
                  null,
                  h(
                    'button',
                    { cls: 'lnk', title: `${p.n.n}:${p.l} → ${z.n.n}:${z.l}`, onclick: () => pick(n.id) },
                    title(n),
                  ),
                ),
              ),
            a.length > 5 ? h('li', { cls: 'sub' }, `他 ${num(a.length - 5)} 件`) : null,
          ),
        );
      wrap.replaceChildren(
        h(
          'p',
          null,
          '同じ2つのテーブルを、逆の順序でロック・更新・削除する処理の組み合わせです。同時に実行し、対象の行も同じ場合は、デッドロックになる可能性があります。実行されない組み合わせや、対象の行が重ならない組み合わせも含みます。',
        ),
        l.length
          ? h(
              'table',
              { cls: 't card' },
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  ['テーブル A', 'テーブル B', 'A → B の順', 'B → A の順'].map((x) => h('th', null, x)),
                ),
              ),
              h(
                'tbody',
                null,
                l
                  .slice(0, 200)
                  .map((r) =>
                    h(
                      'tr',
                      null,
                      h('td', null, h('button', { cls: 'lnk', onclick: () => sel(r.x.id) }, both(r.x))),
                      h('td', null, h('button', { cls: 'lnk', onclick: () => sel(r.y.id) }, both(r.y))),
                      cell(r.a),
                      cell(r.b),
                    ),
                  ),
              ),
            )
          : h('p', null, '該当する組み合わせはありません。'),
      );
      return;
    }
    const g = new Map();
    for (const n of roots()) {
      for (const w of timeline(n.id).warns) {
        const s = g.get(w.k) || g.set(w.k, new Map()).get(w.k);
        (s.get(w.n.id) || s.set(w.n.id, { n: w.n, by: [] }).get(w.n.id)).by.push(n);
      }
    }
    const out = [];
    let c = 0;
    for (const k of ['out', 'ro', 'mandatory', 'self']) {
      const l = [...(g.get(k)?.values() || [])].filter((r) => hit(r.n.n + ' ' + r.by.map(title).join(' ')));
      if (!l.length) {
        continue;
      }
      c += l.length;
      out.push(
        h(
          'section',
          null,
          h('h2', null, `${WARN[k][0]}（${num(l.length)} 件）`),
          h('p', null, WARN[k][1]),
          h(
            'ul',
            { cls: 'rel card' },
            l.map((r) =>
              h(
                'li',
                null,
                badge(r.n),
                h(
                  'span',
                  { style: 'min-width:0' },
                  h('button', { cls: 'lnk', onclick: () => sel(r.n.id) }, r.n.n),
                  h(
                    'div',
                    { cls: 'sub' },
                    '起点：',
                    r.by
                      .slice(0, 4)
                      .map((x, i) => [i ? '、' : '', h('button', { cls: 'lnk', onclick: () => pick(x.id) }, title(x))]),
                    r.by.length > 4 ? ` 他 ${num(r.by.length - 4)} 件` : '',
                  ),
                ),
              ),
            ),
          ),
        ),
      );
    }
    info.textContent = `${num(c)} 件`;
    wrap.replaceChildren(...(out.length ? out : [h('p', null, txKnown() ? '確認が必要な処理はありません。' : TXNOTE)]));
  };
  xx.draw = draw;
  draw();
  detail();
  void closure;
}
