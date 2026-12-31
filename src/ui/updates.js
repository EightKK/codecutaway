// 登録・更新・削除するカラムと値の表示。
import { crud, link, more, relRow } from './detail.js';
import { h, num } from './dom.js';
import { condEl, valueEl } from './expr.js';
import { both, file2, jp, sub, title } from './kinds.js';
import { G, S, closure, members } from './model.js';
import { go, openAs, sel } from './navigate.js';
import { Values } from '../value/index.js';
import { dbRec, reachDiff } from '../value/moves.js';

export const WR = /[CUD]/;
/** ビューへの操作が、参照元のテーブルではどの操作になるか。 */
export function pass(e, op) {
  const w = [...op].filter((x) => WR.test(x)).join('');
  const v = G.N.get(e.s);
  if (e.io) {
    return w ? e.op : '';
  }
  let o = op.includes('R') || (w && v.vk === 2) ? 'R' : '';
  if (w && e.up) {
    o += w;
  } else if (w && v.vk !== 2 && !v.trg.some((t) => t.io)) {
    o = 'R';
  }
  return o;
}

/** 起点から渡す値で、実行されないことが決まるテーブルの操作（k：「メソッド|テーブル」→ 残る操作）と、対象に確定する操作（s）。 */
export function exOf(id) {
  if (!G.r.val) {
    return null;
  }
  G.exm ??= new Map();
  if (G.exm.has(id)) {
    return G.exm.get(id);
  }
  G.exm.set(id, null);
  const n = G.N.get(id);
  const rx = G.r.val.rx;
  if (!n || !rx) {
    return null;
  }
  const mk = (d) => (d ? { k: new Map(d.k), s: new Set(d.s), l: new Map(d.l || []) } : null);
  const out = (r) => {
    G.exm.set(id, r);
    return r;
  };
  const dbs = (i) => {
    G.dbm ??= new Map();
    if (!G.dbm.has(i)) {
      G.dbm.set(i, new Set([...closure([i], 1).keys()].filter((x) => G.out.get(x).some((e) => e.k === 'db'))));
    }
    return G.dbm.get(i);
  };
  if (id in rx) {
    return out(mk(rx[id]));
  }
  if (n.k === 'api') {
    return null;
  }
  if (n.k === 'method' && !n.syn) {
    const near = [...dbs(id)].flatMap((x) => G.out.get(x).filter((e) => e.k === 'db'));
    G.rec ??= dbRec(G.r.val);
    return near.length ? out(mk(reachDiff(valuesOf(), G.rec, id, 0, near))) : null;
  }
  // 画面・クラスなどは、届く API（メンバー）の操作を合わせる
  let os;
  if (n.syn) {
    os = members(id);
  } else {
    const c = [...closure([id], 1, true, (x) => G.N.get(x).k === 'api').keys()];
    if (c.some((x) => G.N.get(x).k === 'method')) {
      return null;
    }
    os = c.filter((x) => G.N.get(x).k === 'api');
  }
  const l = os.map((o) => [exOf(o), dbs(o)]);
  const ks = new Set(l.flatMap(([e]) => (e ? [...e.k.keys()] : [])));
  const k = new Map();
  const s = new Set(l.flatMap(([e]) => (e ? [...e.s] : [])));
  const lk = new Map(l.flatMap(([e]) => (e ? [...e.l] : [])));
  if (!ks.size && !s.size && !lk.size) {
    return null;
  }
  for (const key of ks) {
    const [m, t] = key.split('|');
    const e0 = G.out.get(m).find((e) => e.k === 'db' && e.t === t);
    let op = '';
    for (const [e, d] of l) {
      if (d.has(m)) {
        op += e?.k.get(key) ?? e0.op;
      }
    }
    op = crud(op);
    if (op.length < e0.op.length) {
      k.set(key, op);
    }
  }
  return out({ k, s, l: lk });
}

/** 起点から見て、メソッドがテーブルに行う操作。実行されない操作は除く。 */
export const opIn = (ex, e, t = e.t) => {
  const k = ex?.k.get(e.s + '|' + t);
  return k === undefined ? e.op : [...e.op].filter((x) => k.includes(x)).join('');
};
/** 起点からテーブルを操作しているか。 */
export const uses = (id, t) => !G.r.val?.rx || opsOf(id).some((o) => o.t === t || o.via === t);
/** 要素から届くテーブルと操作。ビューは参照元のテーブルへ展開した行も返す。 */
export function opsOf(id, direct) {
  const ck = id + (direct ? '|d' : '');
  if (G.ops.has(ck)) {
    return G.ops.get(ck);
  }
  const m = new Map();
  const put = (t, op, c, via) => {
    const k = t + '|' + (via || '');
    let o = m.get(k);
    if (!o) {
      m.set(k, (o = { t, via: via || null, op: new Map() }));
    }
    for (const x of op) {
      if (!o.op.has(x) || c < o.op.get(x)) {
        o.op.set(x, c);
      }
    }
  };
  const isT = (i) => {
    const k = G.N.get(i).k;
    return k === 'table' || k === 'view';
  };
  const down = direct ? new Map(members(id).map((i) => [i, 0])) : isT(id) ? new Map() : closure([id], 1, true, isT);
  const expand = (v, op, c, via, d) => {
    if (d > 8) {
      return;
    }
    for (const e of G.out.get(v)) {
      if (e.k === 'view') {
        const o = pass(e, op);
        if (o) {
          put(e.t, o, c, via);
          if (G.N.get(e.t).k === 'view') {
            expand(e.t, o, c, via, d + 1);
          }
        }
      }
    }
  };
  const ex = direct || isT(id) ? null : exOf(id);
  for (const [i, c0] of down) {
    for (const e of G.out.get(i)) {
      if (e.k === 'db') {
        const eo = opIn(ex, e);
        if (!eo) {
          continue;
        }
        const c = ex?.s.has(i + '|' + e.t) ? 0 : Math.max(c0, e.c || 0);
        put(e.t, eo, c);
        if (G.N.get(e.t).k === 'view') {
          expand(e.t, eo, c, e.t, 0);
        }
      }
    }
  }
  const r = [...m.values()]
    .map((o) => ({
      t: o.t,
      via: o.via,
      op: [...'CRUD'].filter((x) => o.op.has(x)).join(''),
      c: Math.min(...o.op.values()),
    }))
    .sort((a, b) => (G.N.get(a.t).n < G.N.get(b.t).n ? -1 : 1));
  G.ops.set(ck, r);
  return r;
}

/** 要素から届く、指定したテーブルのカラムと操作。 */
export function colOps(id, tid, direct) {
  const down = direct ? new Map(members(id).map((i) => [i, 0])) : closure([id], 1);
  const m = new Map();
  const ex = direct ? null : exOf(id);
  if (ex && !uses(id, tid)) {
    return m;
  }
  for (const [i, c0] of down) {
    for (const e of G.out.get(i)) {
      if (e.k === 'col' && G.N.get(e.t).t === tid) {
        const eo = opIn(ex, e, tid);
        if (!eo) {
          continue;
        }
        const o = m.get(e.t) || { op: '', c: 1 };
        o.op = crud(o.op + eo);
        o.c = Math.min(o.c, ex?.s.has(i + '|' + tid) ? 0 : Math.max(c0, e.c || 0));
        m.set(e.t, o);
      }
    }
  }
  return m;
}

// ---------- 設定値 ----------
export const SRC = {
  const: '固定値',
  input: '画面の入力',
  file: 'ファイル',
  req: 'リクエスト',
  resp: '画面で取得済みの値',
  url: 'URL',
  db: 'DBの値',
  now: '現在日時',
  gen: '自動生成',
  app: '実行時の情報',
  other: '画面の値',
  un: '不明',
};
export const colNm = (t, c) => {
  const n = G.N.get(`k:${t}.${c}`);
  return n ? `${t}.${c}${jp(n) ? `（${jp(n)}）` : ''}` : `${t}.${c}`;
};
/** リクエストの項目を、画面の入力などに置き換える。 */
const rqMap = (rq) => {
  const m = new Map((rq || []).map(([s, p, r]) => [s + '|' + p, r]));
  return (s, p) => {
    for (const k of s === 'query' || s === 'path' ? [s, 'path', 'query'] : [s]) {
      let q = p;
      for (;;) {
        let r = m.get(k + '|' + q);
        if (r) {
          const rest = p.slice(q.length).replace(/^\./, '');
          if (rest) {
            r = r.filter((x) => x.k !== 'const');
            if (!r.length) {
              r = [{ k: 'other', t: q || p }];
            }
          }
          return {
            s: r.map((x) => ({ ...x, req: p })),
            x:
              (r
                .map((x) =>
                  x.k === 'input'
                    ? `画面の「${x.t}」`
                    : x.k === 'resp'
                      ? `画面で取得済みの値（${x.t}）`
                      : x.k === 'url'
                        ? `URL の ${x.t || p}`
                        : x.k === 'now'
                          ? '現在日時'
                          : x.k === 'const'
                            ? x.t
                            : x.k === 'gen'
                              ? `生成した${x.t}`
                              : `画面の値 ${x.t}`,
                )
                .join(' または ') || '不明') + (rest ? ` の ${rest}` : ''),
          };
        }
        if (!q) {
          break;
        }
        q = q.includes('.') ? q.slice(0, q.lastIndexOf('.')) : '';
      }
    }
    return null;
  };
};
export function valuesOf() {
  if (!G.vals && G.r.val) {
    G.vals = new Values(G.r.val, colNm);
    G.vals.doc = (id) => mNode(id)?.d;
  }
  return G.vals || null;
}

export const mNode = (id) => {
  if (G.N.has(id)) {
    return G.N.get(id);
  }
  const M = G.r.val.m[id];
  return G.N.get('j:' + (M?.h || id));
};
/** 起点（画面・操作・関数・API・メソッド）から登録・更新されるカラムと値。 */
/** TypeScript の処理（Nuxt の server など）で登録・更新する値。 */
function tsRows(id, rq, o) {
  if (G.hasTs === undefined) {
    G.hasTs = G.r.edges.some((e) => e.v);
  }
  if (!G.hasTs) {
    return [];
  }
  const map = rq ? rqMap(rq) : null;
  const out = [];
  for (const [i] of closure([id], 1, true, (x) => x !== id && (G.N.get(x).k === 'api' || G.N.get(x).k === 'event'))) {
    for (const e of G.out.get(i)) {
      if (e.k === 'db' && e.v) {
        for (const v of e.v) {
          let txt = v.txt;
          let src = v.src;
          const q = map && v.src.length === 1 && v.src[0].k === 'req' ? map(v.src[0].s, v.src[0].t) : null;
          if (q) {
            txt = v.txt.replace('リクエストの' + (v.src[0].t || '内容'), q.x);
            src = q.s;
          }
          out.push({ t: v.t, q: v.q, op: v.op, txt, src, ctx: [], wt: [], l: v.l, m: i, tn: i, path: [], ...o });
        }
      }
    }
  }
  return out;
}

export function updatesOf(id) {
  const ck = 'v|' + id;
  if (G.ops.has(ck)) {
    return G.ops.get(ck);
  }
  const V = valuesOf();
  const out = { rows: [], over: false };
  const n = G.N.get(id);
  if (!V && !tsRows(id).length) {
    return out;
  }
  const add = (l, o) => {
    if (V.over) {
      out.over = true;
    }
    for (const r of l) {
      out.rows.push({ ...r, ...o });
    }
  };
  const run = (f, rq) => {
    const mp = (V.map = rq ? rqMap(rq) : null);
    try {
      const l = f();
      return mp ? l.map((x) => ({ ...x, mp })) : l;
    } finally {
      V.map = null;
    }
  };
  const vApi = (i) => (V ? V.api(i) : []);
  if (n.k === 'api') {
    if (V) {
      add(
        run(() => vApi(id)),
        { api: n },
      );
    }
    out.rows.push(...tsRows(id, null, { api: n }));
  } else if (n.k === 'method' || n.k === 'class') {
    for (const m of members(id)) {
      const mid = m.slice(2);
      if (!G.r.val.m[mid]) {
        continue;
      }
      if (n.k === 'class' && !G.r.val.m[mid].v) {
        continue;
      }
      add(
        run(() => V.run(mid, [])),
        { from: G.N.get(m) },
      );
    }
  } else if (n.k === 'apig') {
    for (const m of G.mem.get(id)) {
      if (V) {
        add(
          run(() => vApi(m)),
          { api: G.N.get(m) },
        );
      }
      out.rows.push(...tsRows(m, null, { api: G.N.get(m) }));
    }
  } else {
    // 画面側。操作ごとに分ける
    const seen = new Set();
    const at = (src, op) => {
      if (G.N.get(src).gw) {
        const sc = closure([src], 1);
        const by = new Map();
        for (const i of sc.keys()) {
          if (G.N.get(i).k === 'api') {
            for (const e of G.out.get(i)) {
              if (e.k === 'call') {
                by.set(e.t.slice(2), G.N.get(i));
              }
            }
          }
        }
        const h = G.out.get(src).filter((e) => e.k === 'call' && G.r.val.m[e.t.slice(2)]);
        for (const e of h) {
          for (const r of run(() => V.run(e.t.slice(2), []))) {
            out.rows.push({
              ...r,
              ev: op,
              api: r.path.map((p) => by.get(p.m)).find(Boolean) || null,
              from: G.N.get(e.t),
            });
          }
        }
        if (h.length) {
          return;
        }
      }
      for (const [i] of closure(
        [src],
        1,
        true,
        (x) => G.N.get(x).k === 'api' || (op && x !== src && G.N.get(x).k === 'event'),
      )) {
        for (const e of G.out.get(i)) {
          if (e.k !== 'http') {
            continue;
          }
          const k = (op?.id || '') + e.s + e.t + e.l;
          if (seen.has(k)) {
            continue;
          }
          seen.add(k);
          if (V) {
            add(
              run(() => vApi(e.t), e.rq || []),
              { api: G.N.get(e.t), ev: op },
            );
          }
          out.rows.push(...tsRows(e.t, e.rq || [], { api: G.N.get(e.t), ev: op }));
        }
      }
      out.rows.push(...tsRows(src, null, { api: null, ev: op, from: G.N.get(src) }));
    };
    if (n.k === 'event') {
      at(id, n);
    } else if (n.k === 'page' || n.k === 'comp') {
      const sc = closure([id], 1, true, (x) => G.N.get(x).k === 'api');
      const evs = [...sc.keys()].map((i) => G.N.get(i)).filter((x) => x.k === 'event');
      for (const e of evs) {
        at(e.id, e);
      }
      at(id, null);
      const keep = new Set(out.rows.filter((r) => r.ev).map((r) => r.api?.id));
      out.rows = out.rows.filter((r) => r.ev || !keep.has(r.api?.id));
    } else {
      for (const m of members(id)) {
        at(m, null);
      }
    }
  }
  const key = (r) => [r.ev?.id, r.api?.id, r.from?.id, r.t, r.q, r.op, r.txt].join('|');
  const u = new Map();
  for (const r of out.rows) {
    if (!u.has(key(r))) {
      u.set(key(r), r);
    }
  }
  out.rows = [...u.values()];
  G.ops.set(ck, out);
  return out;
}

export const srcChip = (x) => {
  const c = x.col && G.N.get('k:' + x.col);
  const t =
    x.k === 'db'
      ? c
        ? both(c) + '　' + x.col.slice(0, x.col.lastIndexOf('.'))
        : (x.t || '')
            .split('・')
            .map((z) => (G.N.has('t:' + z) ? both(G.N.get('t:' + z)) : z))
            .join('・')
      : x.t;
  const w = x.k === 'db' ? x.wt || [] : [];
  return h(
    'div',
    { cls: 'sr' },
    h('span', { cls: 'sk k-' + x.k }, SRC[x.k] || x.k),
    h(
      'span',
      { style: 'min-width:0;overflow-wrap:anywhere' },
      c
        ? h('button', { cls: 'lnk', onclick: () => (S.tab === 'map' ? sel(c.id) : go(c.id)) }, t)
        : x.k === 'input' && x.f
          ? h(
              'button',
              {
                cls: 'lnk',
                title: `${x.f}:${x.l}`,
                onclick: () => {
                  const id = 'f:' + x.f;
                  if (G.N.has(id)) {
                    S.tab === 'map' ? sel(id, x.l) : go(id, x.l);
                  }
                },
              },
              t,
            )
          : x.k === 'const'
            ? ''
            : t,
      w.length
        ? w.join(' かつ ').length > 70
          ? h(
              'details',
              { cls: 'sw2' },
              h('summary', null, `取得条件（${w.length} 件）`),
              h(
                'ul',
                { cls: 'xl' },
                w.map((x) => h('li', null, x)),
              ),
            )
          : h('div', { cls: 'sub' }, '取得条件：' + w.join(' かつ '))
        : null,
    ),
  );
};
export const opNm = (o) => (o === 'C' ? '登録' : o === 'U' ? '更新' : '登録・更新');
export const colLbl = (r) => {
  if (r.q === '*') {
    return '全カラム（主キーを除く）';
  }
  if (r.q === '?') {
    return 'カラムを特定できない操作';
  }
  const c = G.N.get(`k:${r.t}.${r.q}`);
  return c
    ? [
        h('button', { cls: 'lnk', onclick: () => (S.tab === 'map' ? sel(c.id) : go(c.id)) }, c.cn),
        jp(c) ? h('span', { cls: 'sub' }, jp(c)) : null,
      ]
    : r.q;
};
const trgRows = (t, ops) => {
  const n = G.N.get('t:' + t);
  const o = new Map();
  for (const g of n?.trg || []) {
    if (!g.io && g.v && [...ops].some((x) => g.ev.includes(x === 'C' ? 'INSERT' : 'UPDATE'))) {
      for (const c in g.v) {
        if (n.cols.some((x) => x.n === c)) {
          o.set(c, [g.v[c], g.n]);
        }
      }
    }
  }
  return o;
};
export const ctxText = (l) => l.filter((x) => x && x !== '…');
/** 対象の行。左右が同じ条件は、先に取得した行の値との比較を表す。 */
export const wtText = (r) =>
  r.op === 'C'
    ? []
    : ctxText(r.wt).map((x) => {
        const p = x.split(' = ');
        return p.length === 2 && p[0] === p[1] ? `${p[0]} = 先に取得した行の値` : x;
      });
/** 詳細パネルの「更新内容」。 */
export function updates(n, b) {
  const { rows, over } = updatesOf(n.id);
  if (!rows.length) {
    b.append(h('p', { cls: 'sub' }, 'この要素から登録・更新するカラムはありません。'));
    return;
  }
  b.append(
    h(
      'p',
      { style: 'margin:0 0 10px' },
      h(
        'button',
        {
          cls: 'btn',
          onclick: () => {
            openAs('upd', n.id);
          },
        },
        '更新内容の一覧を開く',
      ),
    ),
  );
  if (over) {
    b.append(h('p', { cls: 'doc' }, '経路が多いため、一部のみ表示しています。'));
  }
  const g = new Map();
  for (const r of rows) {
    const k = (r.ev?.id || '') + '|' + (r.api?.id || r.from?.id || '');
    (g.get(k) || g.set(k, []).get(k)).push(r);
  }
  let i = 0;
  const lots = rows.length > 60;
  for (const l of g.values()) {
    const r0 = l[0];
    const tb = new Map();
    for (const r of l) {
      (tb.get(r.t) || tb.set(r.t, []).get(r.t)).push(r);
    }
    const body = h('div');
    let done = false;
    const fill = () => {
      if (done) {
        return;
      }
      done = true;
      for (const [t, rs] of [...tb].sort((a, c) => (a[0] < c[0] ? -1 : 1))) {
        const tn = G.N.get('t:' + t);
        body.append(h('h3', null, tn ? link(tn.id, both(tn)) : t || '不明なテーブル'));
        const wt = [...new Set(rs.filter((r) => r.op !== 'C').flatMap((r) => r.wt))];
        for (const r of rs) {
          body.append(valCard(r));
        }
        const tr = trgRows(t, new Set(rs.map((r) => r.op).join('')));
        if (tr.size) {
          body.append(
            h(
              'details',
              null,
              h('summary', null, `トリガーが設定するカラム（${num(tr.size)} 件）`),
              h(
                'table',
                { cls: 't' },
                [...tr].map(([c, [v]]) => h('tr', null, h('td', null, colLbl({ t, q: c })), h('td', { cls: 'm' }, v))),
              ),
            ),
          );
        }
        void wt;
      }
    };
    const hd = [
      r0.ev ? r0.ev.n + (r0.ev.f !== n.f ? `（${file2(r0.ev.f)}）` : '') + ' → ' : '',
      r0.api ? title(r0.api) : r0.from ? r0.from.n : '',
      `　${num(l.length)} 件`,
    ];
    if (g.size === 1) {
      fill();
      b.append(body);
    } else {
      const d = h('details', { cls: 'ug' }, h('summary', null, hd), body);
      d.ontoggle = () => {
        if (d.open) {
          fill();
        }
      };
      if (!i++ && !lots) {
        d.open = true;
      }
      b.append(d);
    }
  }
}

/** 条件の式と文字列の組。同じ内容は1つにまとめる。 */
const pairs = (es, txt, map) => {
  const V = valuesOf();
  const m = new Map();
  if (es && V) {
    const k = V.map;
    V.map = map || null;
    for (const e of es) {
      const t = V.tx(e);
      if (!m.has(t)) {
        m.set(t, e);
      }
    }
    V.map = k;
  }
  return ctxText(txt).map((t) => [m.get(t) || null, t]);
};
export const condsOf = (r) =>
  condEl('条件', pairs(r.cs, r.ctx, r.mp), r.mp, r.alt > 1 ? '（ほかの条件での更新あり）' : '');
export const whereOf = (r) => {
  if (r.op === 'C') {
    return null;
  }
  const p = pairs(r.w, r.wt, r.mp);
  const t = wtText(r);
  return condEl(
    '対象の行',
    p.map(([e, x], i) => (t[i] === x ? [e, x] : [null, t[i]])),
    r.mp,
  );
};
function valCard(r) {
  const m = mNode(r.m);
  return h(
    'div',
    { cls: 'vc' },
    h(
      'div',
      { cls: 'vh' },
      h('span', { cls: 'op', title: opNm(r.op) }, opNm(r.op)),
      h('span', null, colLbl(r)),
      m
        ? h(
            'small',
            null,
            h(
              'button',
              { cls: 'lnk', title: m.n, onclick: () => (S.tab === 'map' ? sel(m.id, r.l) : go(m.id, r.l)) },
              `L${r.l}`,
            ),
          )
        : null,
    ),
    h('div', { cls: 'vx' + (r.src.some((x) => x.k === 'un') ? ' un' : '') }, valueEl(r.e, r.txt, r.mp)),
    r.src.some((x) => x.k !== 'const') || r.src.length > 1
      ? h(
          'div',
          null,
          r.src
            .filter((x) => x.k !== 'const')
            .slice(0, 8)
            .map(srcChip),
        )
      : null,
    condsOf(r),
    whereOf(r),
  );
}

/** カラムの「設定される値」。API ごとの値をまとめる。 */
export function colValues(n, b) {
  const V = valuesOf();
  if (!V) {
    return;
  }
  const ap = [...closure([n.id], -1, true, null, (e) => /[CU]/.test(e.op || ''))]
    .map(([i]) => G.N.get(i))
    .filter((x) => x.k === 'api');
  const ent = [...closure([n.id], -1, true, null, (e) => /[CU]/.test(e.op || ''))]
    .map(([i]) => G.N.get(i))
    .filter((x) => x.en && x.k === 'method');
  const t = G.N.get(n.t).n;
  const m = new Map();
  const put = (r, o) => {
    if (r.t !== t || (r.q !== n.cn && r.q !== '*')) {
      return;
    }
    const k = r.op + '|' + r.txt;
    const q = m.get(k) || m.set(k, { r, by: [] }).get(k);
    if (!q.by.includes(o)) {
      q.by.push(o);
    }
  };
  for (const a of ap) {
    for (const r of updatesOf(a.id).rows) {
      put(r, a);
    }
  }
  for (const a of ent) {
    for (const r of updatesOf(a.id).rows) {
      put(r, a);
    }
  }
  const l = [...m.values()].sort((a, c) => (a.r.op < c.r.op ? -1 : a.r.op > c.r.op ? 1 : c.by.length - a.by.length));
  if (!l.length) {
    b.append(h('p', { cls: 'sub' }, 'API・定期処理から設定する値はありません。'));
  }
  const tr = trgRows(t, new Set('CU')).get(n.cn);
  if (tr) {
    b.append(h('p', { cls: 'doc' }, `トリガーが設定する値：${tr[0]}（${tr[1]}）`));
  }
  for (const { r, by } of l) {
    const c = valCard(r);
    c.append(
      h(
        'details',
        null,
        h('summary', null, `設定する API・処理（${num(by.length)} 件）`),
        more(by, (a) => relRow(a, sub(a))),
      ),
    );
    b.append(c);
  }
}
