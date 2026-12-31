// 状態遷移。区分値のカラムごとに、登録・更新する処理から、変更前後の状態を求めて表示する。
import { detail } from './detail.js';
import { h, num } from './dom.js';
import { condEl } from './expr.js';
import { both, jp, sub, title } from './kinds.js';
import { layout } from './layout.js';
import { G, S, closure } from './model.js';
import { sel, setPanes } from './navigate.js';
import { save } from './save.js';
import { colOps, mNode, uses, valuesOf } from './updates.js';

const STN = /joutai|jotai|status|state|stts|(^|_)sts($|_)|phase|joukyou|jokyo/i;
const STJ = /状態|ステータス|状況|進捗|段階/;
const KBN = /kbn|kubun|flg|flag|type|class|div(_|$)|syubetsu|shubetsu/i;
const KBJ = /区分|フラグ|種別|可否|有無/;
/** 状態遷移を表示できるカラム。更新される区分値のカラムを対象にする。 */
export function stateCols() {
  if (G.stc) {
    return G.stc;
  }
  const o = [];
  for (const c of G.cols) {
    if (c.unk || c.pk) {
      continue;
    }
    const u = G.inn.get(c.id).some((e) => e.k === 'col' && !e.via && /U/.test(e.op || ''));
    if (!u) {
      continue;
    }
    const s = STN.test(c.cn) || STJ.test(jp(c));
    const k = KBN.test(c.cn) || KBJ.test(jp(c));
    if (/(日時|日付|理由|_at|nichiji|_date)$/i.test(c.cn) || /(日時|日付|理由|日|者)$/.test(jp(c))) {
      continue;
    }
    if (s || k) {
      o.push({ c, s });
    }
  }
  return (G.stc = o.sort((a, b) => (a.c.n < b.c.n ? -1 : 1)));
}

/** カラムを登録・更新する起点。 */
function rootsOf(c) {
  const l = G.inn
    .get(c.id)
    .filter((e) => e.k === 'col' && /[CU]/.test(e.op || ''))
    .map((e) => e.s);
  const o = [];
  for (const i of closure(l, -1).keys()) {
    const n = G.N.get(i);
    if (n.k !== 'api' && !(n.k === 'method' && n.en)) {
      continue;
    }
    if (!uses(i, c.t) || !/[CU]/.test(colOps(i, c.t).get(c.id)?.op || '')) {
      continue;
    }
    o.push(n);
  }
  return o;
}

const START = '-';
const ANY = '*';
const NOC = '!';
const DYN = '?';
const MARK = /^[-*?!]$/;
const lost = (k) => k === ANY || k === NOC;
/** 変更の一覧。{ rows, edges, st } を返す。step は進捗の表示（途中で中止する場合は false を返す）。 */
export async function movesOf(id, step) {
  G.mvs ??= new Map();
  if (G.mvs.has(id)) {
    return G.mvs.get(id);
  }
  const c = G.N.get(id);
  const t = G.N.get(c.t).n;
  const V = valuesOf();
  const ns = rootsOf(c);
  const raw = [];
  const pick = (a, b) => a === t && b === c.cn;
  let i = 0;
  let t0 = Date.now();
  let over = 0;
  for (const n of ns) {
    if (Date.now() - t0 > 60) {
      if ((await step(i, ns.length)) === false) {
        return null;
      }
      t0 = Date.now();
    }
    i++;
    if (n.k === 'method' && !G.r.val.m[n.id.slice(2)]) {
      continue;
    }
    for (const r of n.k === 'api' ? V.apiMoves(n.id, pick) : V.moves(n.id.slice(2), [], undefined, pick)) {
      raw.push({ ...r, ce: r.ce, n });
    }
    if (V.over) {
      over++;
    }
  }
  // 区分値の定義
  const cls = raw.find((r) => r.uni)?.uni;
  const lab = new Map();
  if (cls) {
    for (const k in G.r.val.en) {
      if (k.startsWith(cls + '.')) {
        lab.set(k.slice(cls.length + 1), G.r.val.en[k]);
      }
    }
  }
  if (!cls) {
    for (const r of raw) {
      if (r.to) {
        lab.set(r.to.n, '');
      }
      for (const z of r.from?.[1] || []) {
        lab.set(z, '');
      }
    }
  }
  const all = [...lab.keys()].filter((k) => k !== 'NULL');
  const rows = [];
  const E = new Map();
  for (const r of raw) {
    const to = r.to ? r.to.n : DYN;
    const from =
      r.op === 'C'
        ? [START]
        : !r.from
          ? [r.men ? ANY : NOC]
          : r.from[0]
            ? cls
              ? all.filter((k) => !r.from[1].includes(k))
              : [ANY]
            : c.c.nn && r.from[1].length > 1
              ? r.from[1].filter((k) => k !== 'NULL')
              : r.from[1];
    const fr = from.filter((k) => k !== to);
    if (!fr.length) {
      continue;
    }
    const row = { ...r, ce: r.ce, to, from: fr };
    rows.push(row);
    for (const f of fr) {
      const k = f + '\n' + to;
      (E.get(k) || E.set(k, { f, to, rows: [] }).get(k)).rows.push(row);
    }
  }
  // 登録から近い順に状態を並べる
  const rank = new Map([[START, 0]]);
  const q = [START];
  const es = [...E.values()];
  const go = () => {
    while (q.length) {
      const f = q.shift();
      for (const e of es) {
        if (e.f === f && !rank.has(e.to) && e.to !== DYN) {
          rank.set(e.to, rank.get(f) + 1);
          q.push(e.to);
        }
      }
    }
  };
  go();
  for (const e of es) {
    if (!rank.has(e.f) && !lost(e.f)) {
      rank.set(e.f, 1);
      q.push(e.f);
      go();
    }
  }
  for (const e of es) {
    if (!rank.has(e.to) && e.to !== DYN) {
      rank.set(e.to, 1);
      q.push(e.to);
      go();
    }
  }
  const max = Math.max(1, ...rank.values());
  for (const k of [NOC, ANY]) {
    if (es.some((e) => e.f === k)) {
      rank.set(k, 0);
    }
  }
  if (es.some((e) => e.to === DYN)) {
    rank.set(DYN, max);
  }
  const ord = (k) => (k === START ? -3 : k === NOC ? -2 : k === ANY ? -1 : rank.get(k) * 100 + (k === DYN ? 99 : 0));
  es.sort((a, b) => ord(a.f) - ord(b.f) || ord(a.to) - ord(b.to) || (a.f + a.to < b.f + b.to ? -1 : 1));
  es.forEach((e, j) => {
    e.no = j + 1;
  });
  const r = { c, rows, es, rank, lab, over, none: all.filter((k) => !rank.has(k)), roots: ns.length };
  G.mvs.set(id, r);
  return r;
}

const stName = (R, k) =>
  k === START
    ? '登録前'
    : k === ANY
      ? '判定できない'
      : k === NOC
        ? '確認条件なし'
        : k === DYN
          ? '入力値・計算値'
          : k === 'NULL'
            ? '未設定'
            : R.lab.get(k) || k;

const code = (R, k) => (MARK.test(k) || !R.lab.get(k) ? '' : k);
const BY = { w: '更新する行の条件', g: '更新前のチェック', p: '直前に設定した状態' };
const byText = (r) => (r.op === 'C' ? '登録' : BY[r.how] || (r.men ? '判定できない' : '確認条件なし'));
/** 変更前の状態が決まらない場合に、ほかの区分値を確認している条件。 */
const sideText = (r) =>
  (r.side || []).map(([t, c, n, l, o]) => {
    const T = G.N.get('t:' + t);
    const C = G.N.get(`k:${t}.${c}`);
    const en = G.r.val.en;
    return `${(T && jp(T)) || t}の${((C && jp(C)) || c).replace(/（.*$/, '')}が${l.map((k) => en[o + '.' + k] || k).join('・')}${n ? '以外' : ''}`;
  });
/** Mermaid の状態遷移図。 */
export function stateMermaid(R, es) {
  const ids = new Map();
  const id = (k) => ids.get(k) || ids.set(k, 's' + (ids.size + 1)).get(k);
  const esc = (s) =>
    String(s)
      .replace(/[;#:]/g, ' ')
      .replace(/[\r\n"]+/g, ' ');
  const o = ['stateDiagram-v2', '  direction LR'];
  const b = [];
  for (const e of es) {
    const l = [...new Set(e.rows.map((r) => jp(r.n) || title(r.n)))];
    b.push(
      `  ${e.f === START ? '[*]' : id(e.f)} --> ${id(e.to)}: ${esc(l[0])}${l.length > 1 ? ` ほか${l.length - 1}件` : ''}`,
    );
  }
  for (const [k, i] of ids) {
    o.push(`  state "${esc(stName(R, k))}" as ${i}`);
  }
  return [...o, ...b].join('\n') + '\n';
}

const W = 124;
const NH = 42;
const GX = 96;
const GY = 34;
/** 状態遷移図。 */
function figure(R, es, on) {
  const ks = [...new Set(es.flatMap((e) => [e.f, e.to]))];
  const col = [];
  for (const k of ks) {
    (col[R.rank.get(k)] ||= []).push(k);
  }
  const cs = col.filter(Boolean);
  const at = new Map();
  cs.forEach((l, i) => l.forEach((k, j) => at.set(k, [i, j])));
  // 線の交差が少なくなるように、列の中の順序を入れ替える
  const nb = (k, d) =>
    es.flatMap((e) =>
      e.f === k && at.get(e.to)[0] === at.get(k)[0] + d
        ? [at.get(e.to)[1]]
        : e.to === k && at.get(e.f)[0] === at.get(k)[0] + d
          ? [at.get(e.f)[1]]
          : [],
    );
  const avg = (l, z) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : z);
  for (let g = 0; g < 6; g++) {
    for (const [i, l] of cs.entries()) {
      const d = g % 2 ? 1 : -1;
      const m = new Map(l.map((k) => [k, avg(nb(k, d), at.get(k)[1])]));
      l.sort((a, b) => m.get(a) - m.get(b));
      l.forEach((k, j) => at.set(k, [i, j]));
    }
  }
  const top = 46;
  const mh = Math.max(...cs.map((l) => l.length));
  const P = new Map();
  const H0 = mh * (NH + GY);
  for (const [i, l] of cs.entries()) {
    const off = top + (H0 - l.length * (NH + GY)) / 2;
    l.forEach((k, j) => P.set(k, [30 + i * (W + GX), off + j * (NH + GY)]));
  }
  const back = es.filter((e) => at.get(e.f)[0] > at.get(e.to)[0]);
  const H = top + H0 + 30 + back.length * 13;
  const WW = 60 + cs.length * (W + GX) - GX + 60;
  const svg = h('svg', { width: WW, height: H, viewBox: `0 0 ${WW} ${H}` });
  const box = h('div', { cls: 'sf', style: `width:${WW}px;height:${H}px` }, svg);
  svg.append(
    h(
      'defs',
      null,
      ['sfa', 'sfh'].map((i) =>
        h(
          'marker',
          {
            id: i,
            viewBox: '0 0 8 8',
            refX: 7.5,
            refY: 4,
            markerWidth: 7,
            markerHeight: 7,
            orient: 'auto-start-reverse',
          },
          h('path', { d: 'M0 0.8L8 4L0 7.2z', cls: i }),
        ),
      ),
    ),
  );
  const side = new Map();
  const port = (k, s, y) => {
    const id = k + s;
    const l = side.get(id) || side.set(id, []).get(id);
    const o = { y };
    l.push(o);
    return o;
  };
  const cy = (k) => P.get(k)[1] + NH / 2;
  const L = es.map((e) => {
    const [a] = at.get(e.f);
    const [b] = at.get(e.to);
    const t = a < b ? 'f' : a === b ? 's' : 'b';
    return {
      e,
      t,
      o: port(e.f, t === 'b' ? 'B' : 'R', t === 'b' ? P.get(e.to)[0] : cy(e.to)),
      i: port(e.to, t === 'f' ? 'L' : t === 's' ? 'R' : 'B', t === 'b' ? P.get(e.f)[0] : cy(e.f)),
    };
  });
  for (const [id, l] of side) {
    l.sort((x, y) => x.y - y.y);
    const n = l.length;
    const sp = (id.endsWith('B') ? W : NH) - 12;
    const st = Math.min(id.endsWith('B') ? 22 : 11, n > 1 ? sp / (n - 1) : 0);
    l.forEach((o, j) => {
      o.d = (j - (n - 1) / 2) * st;
    });
  }
  const used = [];
  for (const [, [x, y]] of P) {
    used.push([x, y, W, NH]);
  }
  const hit = (x, y) => used.some(([a, b, w, z]) => x + 10 > a && x - 10 < a + w && y + 9 > b && y - 9 < b + z);
  let bi = 0;
  for (const l of L.sort(
    (x, y) =>
      (x.t === 'b') - (y.t === 'b') ||
      Math.abs(at.get(x.e.f)[0] - at.get(x.e.to)[0]) - Math.abs(at.get(y.e.f)[0] - at.get(y.e.to)[0]),
  )) {
    const { e, t } = l;
    const [ax, ay] = P.get(e.f);
    const [bx, by] = P.get(e.to);
    let p;
    if (t === 'b') {
      const y = top + H0 + 6 + bi++ * 13;
      const x1 = ax + W / 2 + l.o.d;
      const x2 = bx + W / 2 + l.i.d;
      p = [
        [x1, ay + NH],
        [x1, y],
        [x2, y],
        [x2, by + NH + 2],
      ];
    } else if (t === 's') {
      const x = ax + W;
      const m = 34 + Math.abs(at.get(e.f)[1] - at.get(e.to)[1]) * 14;
      p = [
        [x, cy(e.f) + l.o.d],
        [x + m, cy(e.f) + l.o.d],
        [x + m, cy(e.to) + l.i.d],
        [x + 2, cy(e.to) + l.i.d],
      ];
    } else {
      const x1 = ax + W;
      const x2 = bx - 2;
      const y1 = cy(e.f) + l.o.d;
      const y2 = cy(e.to) + l.i.d;
      const sp = at.get(e.to)[0] - at.get(e.f)[0];
      const m = Math.min(110, (x2 - x1) / 2);
      const up = sp > 1 ? -(24 + sp * 20) * (at.get(e.f)[1] <= (cs[at.get(e.f)[0]].length - 1) / 2 ? 1 : -1) : 0;
      p = [
        [x1, y1],
        [x1 + m, y1 + up],
        [x2 - m, y2 + up],
        [x2, y2],
      ];
    }
    const bz = (u) =>
      [0, 1].map(
        (k) =>
          (1 - u) ** 3 * p[0][k] + 3 * (1 - u) ** 2 * u * p[1][k] + 3 * (1 - u) * u * u * p[2][k] + u ** 3 * p[3][k],
      );
    let u = 0.5;
    for (const z of [0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73, 0.2, 0.8]) {
      const [x, y] = bz(z);
      if (!hit(x, y)) {
        u = z;
        break;
      }
    }
    const [x, y] = bz(u);
    used.push([x - 10, y - 9, 20, 18]);
    const g = h('g', { cls: 'se' + (lost(e.f) || e.to === DYN ? ' g' : ''), 'data-no': e.no });
    const d = `M${p[0]}C${p[1]} ${p[2]} ${p[3]}`;
    g.append(
      h('path', { d, cls: 'hz' }),
      h('path', { d, cls: 'ln', 'marker-end': 'url(#sfa)' }),
      h('rect', { x: x - 10, y: y - 8.5, width: 20, height: 17, rx: 8.5 }),
      h('text', { x, y: y + 4, 'text-anchor': 'middle' }, String(e.no)),
      ((t) => {
        const e0 = document.createElementNS('http://www.w3.org/2000/svg', 'title');
        e0.textContent = t;
        return e0;
      })(
        `${e.no}　${stName(R, e.f)} → ${stName(R, e.to)}\n${[...new Set(e.rows.map((r) => title(r.n) + (jp(r.n) ? '　' + jp(r.n) : '')))].slice(0, 12).join('\n')}`,
      ),
    );
    g.onclick = () => on({ no: e.no });
    svg.append(g);
  }
  for (const [k, [x, y]] of P) {
    box.append(
      h(
        'button',
        {
          cls: 'sn' + (MARK.test(k) ? ' p' : ''),
          'data-k': k,
          style: `left:${x}px;top:${y}px;width:${W}px;height:${NH}px`,
          title: [stName(R, k), code(R, k)].filter(Boolean).join('\n'),
          onclick: () => on({ k }),
        },
        h('b', null, stName(R, k)),
        code(R, k) ? h('small', null, code(R, k)) : null,
      ),
    );
  }
  return box;
}

export function stateTab(bodyEl, cur, focus) {
  const sx = { bodyEl, cur, focus };
  if (stateSide(sx)) {
    return;
  }
  stateDraw(sx);
}

/** 状態を持つカラムの一覧を表示する。 */
function stateSide(sx) {
  const { bodyEl, cur, focus } = sx;

  const q = (S.stq ??= { all: false, f: '', v: 'fig', any: true, en: true, no: null, k: null, id: null, lf: '' });
  const re = () => stateTab(bodyEl, cur, focus);
  const side = h('div', { cls: 'side' });
  const cen = h('div', { cls: 'center' });
  const det = h('div', { cls: 'detail' });
  bodyEl.replaceChildren(layout('map st3', side, cen, det, 'lwSt'));
  setPanes(cen, det);
  detail();
  if (!G.r.val) {
    cen.append(
      h(
        'div',
        { cls: 'empty' },
        '状態遷移を表示するには、Java のクラスファイル、または Python のソースを含めて解析してください。',
      ),
    );
    return true;
  }
  const L = stateCols();
  // 対象の要素に合うカラムを選択する
  if (cur && S.stq.cur !== cur.id) {
    q.cur = cur.id;
    const has = (c) => L.some((x) => x.c === c);
    let id = null;
    if (cur.k === 'col' && has(cur)) {
      id = cur.id;
    } else if (cur.k === 'table') {
      id = L.filter((x) => x.c.t === cur.id).sort((a, b) => b.s - a.s)[0]?.c.id;
    }
    if (id) {
      q.id = id;
      q.no = q.k = null;
      if (!L.find((x) => x.c.id === id).s) {
        q.all = true;
      }
    }
  }
  const own =
    cur && cur.k !== 'col' && cur.k !== 'table' && cur.k !== 'view'
      ? new Set(
          G.cols
            .filter((c) => L.some((x) => x.c === c))
            .filter((c) => /[CU]/.test(colOps(cur.id, c.t).get(c.id)?.op || ''))
            .map((c) => c.id),
        )
      : null;
  const ls = h('div', { cls: 'list' });
  const drawL = () => {
    const f = q.lf.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const l = L.filter(
      (x) => (q.all || x.s) && f.every((w) => `${x.c.n} ${jp(x.c)} ${jp(G.N.get(x.c.t))}`.toLowerCase().includes(w)),
    );
    const row = (x) =>
      h(
        'button',
        {
          cls: 'row2' + (q.id === x.c.id ? ' on' : ''),
          title: x.c.n,
          onclick: () => {
            q.id = x.c.id;
            q.no = q.k = null;
            S.cur = S.sel = x.c.id;
            q.cur = x.c.id;
            focus(x.c.id);
          },
        },
        h(
          'span',
          null,
          `${jp(G.N.get(x.c.t)) || G.N.get(x.c.t).n}${l.filter((y) => y.c.t === x.c.t).length < 2 ? '' : `：${jp(x.c) || x.c.cn}`}`,
        ),
        h('small', null, x.c.n),
      );
    const a = own ? l.filter((x) => own.has(x.c.id)) : [];
    ls.replaceChildren(
      ...(a.length
        ? [
            h('h4', null, `対象が登録・更新するカラム（${num(a.length)}）`),
            ...a.map(row),
            h('h4', null, 'ほかのカラム'),
          ]
        : []),
      ...l.filter((x) => !a.includes(x)).map(row),
      ...(l.length ? [] : [h('div', { cls: 'empty' }, '一致するカラムはありません。')]),
    );
  };
  side.append(
    h(
      'div',
      { cls: 'seg' },
      [
        [false, '状態'],
        [true, 'すべての区分値'],
      ].map(([v, t]) =>
        h(
          'button',
          {
            'aria-pressed': q.all === v ? 'true' : 'false',
            onclick: () => {
              q.all = v;
              re();
            },
          },
          t,
        ),
      ),
    ),
    h('input', {
      cls: 'flt',
      type: 'search',
      placeholder: '一覧を絞り込み',
      'aria-label': 'テーブル・カラムを絞り込み',
      value: q.lf,
      oninput: (e) => {
        q.lf = e.target.value;
        drawL();
      },
    }),
    ls,
  );
  drawL();
  ls.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  Object.assign(sx, { q, cen, L });
  return false;
}

/** 状態の遷移の図と一覧を表示する。 */
function stateDraw(sx) {
  const { q, cen, L } = sx;

  const c = q.id && G.N.get(q.id);
  sx.c = c;
  if (!c) {
    cen.append(
      h(
        'div',
        { cls: 'empty' },
        L.length ? '左の一覧で、カラムを選択してください。' : '更新する区分値のカラムはありません。',
      ),
    );
    return;
  }
  const run = async () => {
    const pg = h('i');
    const st = h('div', { role: 'status' });
    if (!G.mvs?.has(c.id)) {
      cen.replaceChildren(
        h(
          'div',
          { cls: 'full' },
          h(
            'div',
            { cls: 'prog', style: 'max-width:520px' },
            h('b', null, `「${both(G.N.get(c.t))}」の状態の変更を確認しています。`),
            st,
            h('div', { cls: 'b' }, pg),
          ),
        ),
      );
    }
    await new Promise((r) => setTimeout(r, 0));
    const g0 = G;
    const R = await movesOf(c.id, async (i, n) => {
      st.textContent = `${num(i)} / ${num(n)} 件`;
      pg.style.width = (i / n) * 100 + '%';
      await new Promise((r) => setTimeout(r, 0));
      return G === g0 && cen.isConnected;
    });
    if (R && cen.isConnected) {
      draw(R);
    }
  };
  const draw = (R) => {
    const dx = Object.create(sx);
    dx.sx = sx;
    dx.R = R;
    transitionTable(dx);
    transitionViews(dx);
    transitionOutput(dx);
    transitionTools(dx);
  };
  sx.draw = draw;
  run();
  void sub;
}

/** 遷移の一覧を準備する。 */
function transitionTable(dx) {
  const { R, q } = dx;

  const f0 = () => q.f.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const okR = (r) => q.en || !r.n.en || r.n.k === 'api';
  const ed = () => {
    const f = f0();
    return R.es
      .filter((e) => q.any || (!lost(e.f) && e.to !== DYN))
      .map((e) => ({
        ...e,
        rows: e.rows.filter(
          (r) =>
            okR(r) &&
            f.every((w) => `${title(r.n)} ${r.n.n} ${jp(r.n)} ${mNode(r.m)?.n || ''}`.toLowerCase().includes(w)),
        ),
      }))
      .filter((e) => e.rows.length);
  };
  const wrap = h('div', { cls: 'sfw' });
  const tb = h('div', { cls: 'cw uw qw stl' });
  const info = h('span', { cls: 'sub' });
  const pin = h('span');
  dx.es = [];
  dx.tm = undefined;
  const lit = () => {
    for (const g of wrap.querySelectorAll('.se,.mx button[data-no]')) {
      const e = dx.es.find((x) => x.no === +g.dataset.no);
      g.classList.toggle('h', !!e && (q.no === e.no || (q.k !== null && (e.f === q.k || e.to === q.k))));
    }
    wrap.classList.toggle('hl', q.no !== null || q.k !== null);
    for (const b of wrap.querySelectorAll('.sn')) {
      const e = dx.es.find((x) => x.no === q.no);
      b.classList.toggle('h', b.dataset.k === q.k || (!!e && (e.f === b.dataset.k || e.to === b.dataset.k)));
    }
  };
  const on = (x) => {
    const same = (x.no ?? null) === q.no && (x.k ?? null) === q.k;
    q.no = same ? null : (x.no ?? null);
    q.k = same ? null : (x.k ?? null);
    lit();
    list();
  };
  const chip = (k) => h('span', { cls: 'sc' + (MARK.test(k) ? ' p' : ''), title: code(R, k) }, stName(R, k));
  const list = () => {
    const l = dx.es.filter((e) => (q.no === null || e.no === q.no) && (q.k === null || e.f === q.k || e.to === q.k));
    pin.replaceChildren(
      ...(q.no !== null || q.k !== null
        ? [h('button', { cls: 'btn', onclick: () => on({ no: q.no ?? undefined, k: q.k ?? undefined }) }, '選択を解除')]
        : []),
    );
    const n = new Set(l.flatMap((e) => e.rows.map((r) => r.n.id))).size;
    info.textContent = `遷移 ${num(l.length)} 件、API・処理 ${num(n)} 件`;
    tb.replaceChildren(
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
                ['番号', '変更前 → 変更後', 'API・処理', '条件', '判定元', 'ソース'].map((x) => h('th', null, x)),
              ),
            ),
            h(
              'tbody',
              null,
              l.flatMap((e) =>
                e.rows.map((r, i) => {
                  const m = mNode(r.m);
                  const V = valuesOf();
                  const ps = [...new Map((r.ce || []).map((z) => [V.tx(z), z])).entries()]
                    .filter(([t]) => t)
                    .map(([t, z]) => [z, t]);
                  return h(
                    'tr',
                    { cls: i ? '' : 'tp' },
                    h(
                      'td',
                      null,
                      i ? null : h('button', { cls: 'sno', onclick: () => on({ no: e.no }) }, String(e.no)),
                    ),
                    h(
                      'td',
                      null,
                      i ? null : [chip(e.f), ' → ', chip(e.to)],
                      e.to === DYN ? h('div', { cls: 'sub' }, r.tx) : null,
                    ),
                    h(
                      'td',
                      null,
                      h('button', { cls: 'lnk', onclick: () => sel(r.n.id) }, title(r.n)),
                      h(
                        'div',
                        { cls: 'sub' },
                        r.n.k === 'api' ? jp(r.n) : [r.n.en, jp(r.n)].filter(Boolean).join('　'),
                      ),
                    ),
                    h('td', null, condEl('', ps, null)),
                    h(
                      'td',
                      { cls: r.how || r.op === 'C' ? '' : 'un' },
                      byText(r),
                      sideText(r).length
                        ? h('div', { cls: 'sub' }, h('b', null, '間接的な条件：'), sideText(r).join('、'))
                        : null,
                    ),
                    h(
                      'td',
                      null,
                      m
                        ? h('button', { cls: 'lnk', onclick: () => sel(m.id, r.l) }, `${m.n.split('(')[0]}:${r.l}`)
                        : '',
                    ),
                  );
                }),
              ),
            ),
          )
        : h('div', { cls: 'empty' }, '条件に一致する遷移はありません。'),
    );
    tb.scrollTop = 0;
  };
  Object.assign(dx, { ed, wrap, tb, info, pin, lit, on, list });
}

/** 表の形式と図の形式の表示を準備する。 */
function transitionViews(dx) {
  const { R, q, ed, wrap, lit, on, list } = dx;

  const sk = (k) => (k === START ? -3 : k === NOC ? -2 : k === ANY ? -1 : R.rank.get(k));
  const matrix = () => {
    const ks = [...new Set(dx.es.flatMap((e) => [e.f, e.to]))].sort((a, b) => sk(a) - sk(b));
    const fs = ks.filter((k) => k !== DYN);
    const ts = ks.filter((k) => k !== START && !lost(k));
    return h(
      'table',
      { cls: 't card mx' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', null, '変更前 ＼ 変更後'),
          ts.map((k) => h('th', { title: code(R, k) }, stName(R, k))),
        ),
      ),
      h(
        'tbody',
        null,
        fs.map((f) =>
          h(
            'tr',
            null,
            h('th', { title: code(R, f) }, stName(R, f)),
            ts.map((t) => {
              const e = dx.es.find((x) => x.f === f && x.to === t);
              return h(
                'td',
                { cls: f === t ? 'same' : '' },
                e
                  ? h(
                      'button',
                      {
                        cls: 'sno',
                        'data-no': e.no,
                        title: e.rows
                          .map((r) => title(r.n))
                          .slice(0, 12)
                          .join('\n'),
                        onclick: () => on({ no: e.no }),
                      },
                      String(e.no),
                    )
                  : '',
              );
            }),
          ),
        ),
      ),
    );
  };
  const paint = () => {
    dx.es = ed();
    wrap.replaceChildren(
      dx.es.length
        ? q.v === 'fig'
          ? figure(R, dx.es, on)
          : matrix()
        : h(
            'div',
            { cls: 'empty' },
            R.rows.length ? '条件に一致する遷移はありません。' : '状態を変更する処理は見つかりません。',
          ),
    );
    if (R.none.length) {
      wrap.append(
        h(
          'p',
          { cls: 'sub sfn' },
          '設定する処理が見つからない状態：',
          R.none.map((k) => stName(R, k) + (code(R, k) ? `（${k}）` : '')).join('、'),
        ),
      );
    }
    lit();
    list();
  };
  dx.paint = paint;
}

/** CSV と Mermaid の出力を準備する。 */
function transitionOutput(dx) {
  const { R, q, paint, c } = dx;

  const csv = () => {
    const z = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
    save(
      new Blob(
        [
          '\ufeff' +
            [
              [
                '番号',
                '変更前',
                '変更前のコード',
                '変更後',
                '変更後のコード',
                'API・処理',
                '説明',
                '条件',
                '変更前の状態の判定元',
                '間接的な条件',
                'メソッド',
                '行',
              ],
              ...dx.es.flatMap((e) =>
                e.rows.map((r) => [
                  e.no,
                  stName(R, e.f),
                  code(R, e.f),
                  e.to === DYN ? r.tx : stName(R, e.to),
                  code(R, e.to),
                  r.n.n,
                  jp(r.n),
                  r.cs.join(' かつ '),
                  byText(r),
                  sideText(r).join('、'),
                  mNode(r.m)?.n || '',
                  r.l,
                ]),
              ),
            ]
              .map((l) => l.map(z).join(','))
              .join('\r\n'),
        ],
        { type: 'text/csv' },
      ),
      `${G.r.name}_状態遷移_${c.n}.csv`,
    );
  };
  const mm = h(
    'button',
    {
      cls: 'btn',
      onclick: async () => {
        const t = stateMermaid(R, dx.es);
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
        mm.textContent = 'コピーしました';
        setTimeout(() => {
          mm.textContent = 'Mermaid形式でコピー';
        }, 1800);
      },
    },
    'Mermaid形式でコピー',
  );
  const ck = (k, t) =>
    h(
      'label',
      null,
      h('input', {
        type: 'checkbox',
        checked: q[k],
        onchange: (e) => {
          q[k] = e.target.checked;
          paint();
        },
      }),
      t,
    );
  Object.assign(dx, { csv, mm, ck });
}

/** 操作欄を表示する。 */
function transitionTools(dx) {
  const { R, q, wrap, tb, info, pin, paint, csv, c, mm, ck, cen, draw } = dx;

  cen.replaceChildren(
    h(
      'div',
      { cls: 'bar' },
      h('span', { cls: 'focus' }, `${both(G.N.get(c.t))}　${both(c)}`),
      h(
        'span',
        { cls: 'sw', role: 'group', 'aria-label': '表示の形式' },
        [
          ['fig', '遷移図'],
          ['mx', '遷移表'],
        ].map(([v, t]) =>
          h(
            'button',
            {
              'aria-pressed': q.v === v ? 'true' : 'false',
              onclick: () => {
                q.v = v;
                draw(R);
              },
            },
            t,
          ),
        ),
      ),
      h('input', {
        type: 'search',
        cls: 'btn',
        placeholder: 'API・メソッドで絞り込み',
        'aria-label': 'API・メソッドで絞り込み',
        value: q.f,
        oninput: (e) => {
          q.f = e.target.value;
          clearTimeout(dx.tm);
          dx.tm = setTimeout(paint, 200);
        },
      }),
      ck('any', '変更前が不明・入力値を含む'),
      ck('en', '定期処理・起動処理を含む'),
      mm,
      h('button', { cls: 'btn', onclick: csv }, 'CSV出力'),
    ),
    wrap,
    h(
      'div',
      { cls: 'bar stb' },
      info,
      pin,
      h(
        'details',
        { cls: 'hlp' },
        h('summary', null, '見方'),
        h(
          'p',
          null,
          '変更前の状態は、更新する行の条件（WHERE や一覧の絞り込み）、条件を満たさない場合にエラーにするチェック、同じ処理で直前に設定した状態から求めます。',
          h('br'),
          '「確認条件なし」は、このカラムの状態を確認する条件が処理の経路に見つからないことを示します。ほかの区分値を確認している場合は、「間接的な条件」に表示します。「判定できない」は、条件はあるものの、変更前の状態を特定できないことを示します。',
          h('br'),
          'メソッドの途中で処理を終了する書き方など、条件を読み取れない場合があります。その場合は、実際より広い範囲や「確認条件なし」を表示します。',
        ),
      ),
    ),
    tb,
  );
  paint();
  if (R.over) {
    info.append('（経路が多いため、一部だけを表示しています）');
  }
}
