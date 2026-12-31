// 指標。メソッド・クラスごとの複雑度・行数・呼び出し関係の数を、一覧とツリーマップで表示する。
import { detail } from './detail.js';
import { h, num } from './dom.js';
import { FLOW, badge, base, jp, lang } from './kinds.js';
import { layout } from './layout.js';
import { G, S } from './model.js';
import { sel, setPanes } from './navigate.js';
import { save } from './save.js';

const BIN = [
  [1, 5],
  [6, 10],
  [11, 20],
  [21, 50],
  [51, Infinity],
];
const binOf = (v) => (v ? BIN.findIndex(([, z]) => v <= z) : -1);
const lines = (n) => Math.max(1, (n.e || n.l) - n.l + 1);
export function metricOf(n) {
  const uniq = (E, k, f) =>
    new Set(
      G[E].get(n.id)
        .filter((e) => f(e))
        .map((e) => e[k]),
    ).size;
  return {
    cx: n.cx || 0,
    ln: lines(n),
    in: uniq('inn', 's', (e) => FLOW.has(e.k) && e.k !== 'db'),
    out: uniq('out', 't', (e) => FLOW.has(e.k) && e.k !== 'db' && !G.N.get(e.t).x),
    tb: uniq('out', 't', (e) => e.k === 'db'),
  };
}

/** 一覧の行。値の取得・設定だけのメソッドと、ソースに本体がないメソッドは除く。 */
function rowsOf(area, unit) {
  const key = area + unit;
  G.mt ??= {};
  if (G.mt[key]) {
    return G.mt[key];
  }
  const l = G.r.nodes.filter((n) => n.cx && !n.x && (area === 'java' ? n.k === 'method' : n.k === 'func'));
  if (unit === 'method') {
    return (G.mt[key] = l.map((n) => ({ n, ...metricOf(n), nm: n.n, at: n.f })));
  }
  const g = new Map();
  for (const n of l) {
    const id = G.gid.get(n.id);
    (g.get(id) || g.set(id, []).get(id)).push(n);
  }
  return (G.mt[key] = [...g].map(([id, ms]) => {
    const n = G.N.get(id);
    const all = G.mem.get(id);
    const me = new Set(all);
    const o = { in: new Set(), out: new Set(), tb: new Set() };
    for (const i of all) {
      for (const e of G.inn.get(i)) {
        if (FLOW.has(e.k) && !me.has(e.s)) {
          o.in.add(G.gid.get(e.s) || e.s);
        }
      }
      for (const e of G.out.get(i)) {
        if (e.k === 'db') {
          o.tb.add(e.t);
        } else if (FLOW.has(e.k) && !me.has(e.t) && !G.N.get(e.t).x) {
          o.out.add(G.gid.get(e.t) || e.t);
        }
      }
    }
    const c = ms.map((x) => x.cx);
    return {
      n,
      cx: c.reduce((a, b) => a + b, 0),
      mx: Math.max(...c),
      ct: ms.length,
      ln: lines(n),
      in: o.in.size,
      out: o.out.size,
      tb: o.tb.size,
      nm: n.k === 'class' ? n.n : base(n.f),
      at: n.f,
    };
  }));
}

const COLS = {
  method: [
    ['cx', '複雑度'],
    ['ln', '行数'],
    ['in', '呼び出し元'],
    ['out', '呼び出し先'],
    ['tb', 'テーブル'],
  ],
  class: [
    ['mx', '複雑度の最大'],
    ['cx', '複雑度の合計'],
    ['ct', 'メソッド'],
    ['ln', '行数'],
    ['in', '使用元'],
    ['out', '使用先'],
    ['tb', 'テーブル'],
  ],
};
export function metricTab(bodyEl) {
  const mx = { bodyEl };
  if (metricPrepare(mx)) {
    return;
  }
  metricList(mx);
  metricTools(mx);
}

/** 指標の種類と対象を準備する。 */
function metricPrepare(mx) {
  const { bodyEl } = mx;

  S.mt ??= { view: 'list', area: 'java', unit: 'method', sort: 'cx', asc: false, f: '', min: 0, path: [] };
  const q = S.mt;
  const re = () => metricTab(bodyEl);
  const has = (a) => G.r.nodes.some((n) => n.cx && n.k === (a === 'java' ? 'method' : 'func'));
  const cen = h('div', { cls: 'center' });
  const det = h('div', { cls: 'detail' });
  if (!has('java') && !has('front')) {
    bodyEl.replaceChildren(
      h(
        'div',
        { cls: 'full' },
        h('h2', null, '指標がありません。'),
        h(
          'p',
          null,
          'この解析結果は、指標に対応する前のバージョンで作成したものか、ソースコードを含まないものです。フォルダを再度解析してください。',
        ),
      ),
    );
    return true;
  }
  if (!has(q.area)) {
    q.area = has('java') ? 'java' : 'front';
    q.path = [];
  }
  bodyEl.replaceChildren(
    layout('map two', null, cen, det, null, () => {
      if (S.mt.view === 'tree') {
        re();
      }
    }),
  );
  setPanes(cen, det);
  const sw = (k, l, lb, f) =>
    h(
      'span',
      { cls: 'sw', role: 'group', 'aria-label': lb },
      l.map(([v, t]) =>
        h(
          'button',
          {
            'aria-pressed': q[k] === v ? 'true' : 'false',
            onclick: () => {
              if (q[k] === v) {
                return;
              }
              q[k] = v;
              f?.();
              re();
            },
          },
          t,
        ),
      ),
    );
  const wrap = h('div', { cls: 'cw mtw' });
  const info = h('span', { style: 'color:var(--tx2)' });
  mx.tm = undefined;
  const isL = q.view === 'list';
  Object.assign(mx, { q, re, has, cen, sw, wrap, info, isL });
  return false;
}

/** 指標の一覧と CSV の出力を準備する。 */
function metricList(mx) {
  const { q, wrap, info } = mx;

  const pick = () => {
    const f = q.f.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const C = COLS[q.unit];
    if (!C.some((c) => c[0] === q.sort) && q.sort !== 'nm') {
      q.sort = C[0][0];
    }
    const v = q.unit === 'class' ? 'mx' : 'cx';
    const l = rowsOf(q.area, q.unit).filter(
      (r) =>
        r[v] >= q.min &&
        (!f.length ||
          f.every((w) => (r.nm + ' ' + r.at + ' ' + (r.n.g || '') + ' ' + (r.n.d || '')).toLowerCase().includes(w))),
    );
    return l.sort(
      (a, b) =>
        (q.sort === 'nm' ? (a.nm < b.nm ? -1 : 1) : a[q.sort] - b[q.sort]) * (q.asc ? 1 : -1) || (a.nm < b.nm ? -1 : 1),
    );
  };
  const nm0 =
    q.unit === 'method' ? (q.area === 'java' ? 'メソッド' : '関数') : q.area === 'java' ? 'クラス' : 'ファイル';
  const list = () => {
    const l = pick();
    const LIM = 500;
    const C = COLS[q.unit];
    info.textContent =
      `${num(l.length)} 件` + (l.length > LIM ? `（先頭の ${num(LIM)} 件を表示。CSV にはすべて出力します）` : '');
    const th = (k, t, r) =>
      h(
        'th',
        { cls: r ? 'n' : '', 'aria-sort': q.sort === k ? (q.asc ? 'ascending' : 'descending') : null },
        h(
          'button',
          {
            onclick: () => {
              if (q.sort === k) {
                q.asc = !q.asc;
              } else {
                q.sort = k;
                q.asc = k === 'nm';
              }
              list();
            },
          },
          t,
          q.sort === k ? (q.asc ? ' ▲' : ' ▼') : '',
        ),
      );
    const mx = Math.max(1, ...l.slice(0, LIM).map((r) => r[C[0][0]]));
    wrap.replaceChildren(
      l.length
        ? h(
            'table',
            { cls: 'mt' },
            h(
              'thead',
              null,
              h(
                'tr',
                null,
                th('nm', nm0),
                C.map(([k, t]) => th(k, t, 1)),
              ),
            ),
            h(
              'tbody',
              null,
              l.slice(0, LIM).map((r) =>
                h(
                  'tr',
                  { 'data-id': r.n.id },
                  h(
                    'td',
                    null,
                    badge(r.n),
                    ' ',
                    h('button', { cls: 'lnk', title: `${r.at}:${r.n.l}`, onclick: () => sel(r.n.id) }, r.nm),
                    h('small', null, jp(r.n)),
                  ),
                  C.map(([k], i) =>
                    h(
                      'td',
                      { cls: 'n' },
                      i
                        ? null
                        : h('i', { cls: 'cb b' + binOf(r[k]), style: `width:${Math.max(2, (r[k] / mx) * 70)}px` }),
                      num(r[k]),
                    ),
                  ),
                ),
              ),
            ),
          )
        : h('div', { cls: 'empty' }, '条件に一致するデータはありません。'),
    );
  };
  const csv = () => {
    const z = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const C = COLS[q.unit];
    save(
      new Blob(
        [
          '\ufeff' +
            [
              [nm0, '説明', 'ファイル', '行', ...C.map((c) => c[1])],
              ...pick().map((r) => [
                q.area === 'java' && q.unit === 'class' ? r.n.g : r.nm,
                jp(r.n),
                r.at,
                r.n.l,
                ...C.map(([k]) => r[k]),
              ]),
            ]
              .map((l) => l.map(z).join(','))
              .join('\r\n'),
        ],
        { type: 'text/csv' },
      ),
      `${G.r.name}_指標_${nm0}.csv`,
    );
  };
  Object.assign(mx, { list, csv });
}

/** 操作欄を表示する。 */
function metricTools(mx) {
  const { q, re, has, cen, sw, wrap, info, isL, list, csv } = mx;

  const later = () => {
    clearTimeout(mx.tm);
    mx.tm = setTimeout(list, 200);
  };
  const areas = [
    ['java', lang()],
    ['front', '画面側'],
  ].filter(([a]) => has(a));
  cen.append(
    h(
      'div',
      { cls: 'bar' },
      sw(
        'view',
        [
          ['list', '一覧'],
          ['tree', 'ツリーマップ'],
        ],
        '表示の形式',
      ),
      areas.length > 1
        ? sw('area', areas, '対象', () => {
            q.path = [];
          })
        : null,
      isL
        ? sw(
            'unit',
            [
              ['method', q.area === 'java' ? 'メソッド' : '関数'],
              ['class', q.area === 'java' ? 'クラス' : 'ファイル'],
            ],
            '集計の単位',
            () => {
              q.sort = '';
              q.asc = false;
            },
          )
        : null,
      isL
        ? h('input', {
            type: 'search',
            cls: 'btn',
            placeholder: '名前・ファイルで絞り込み',
            'aria-label': '名前・ファイルで絞り込み',
            value: q.f,
            oninput: (e) => {
              q.f = e.target.value;
              later();
            },
          })
        : null,
      isL
        ? h(
            'label',
            null,
            '複雑度',
            h(
              'select',
              {
                onchange: (e) => {
                  q.min = +e.target.value;
                  list();
                },
              },
              [
                [0, 'すべて'],
                [11, '11以上'],
                [21, '21以上'],
                [51, '51以上'],
              ].map(([v, t]) => h('option', { value: v, selected: q.min === v }, t)),
            ),
          )
        : null,
      isL ? h('button', { cls: 'btn', onclick: csv }, 'CSV出力') : null,
      info,
      h(
        'details',
        { cls: 'hlp' },
        h('summary', null, '指標の説明'),
        h(
          'p',
          null,
          '複雑度は、1 に、if・繰り返し・case・三項演算子・&&・||・ラムダ式（名前のない関数）の数を加えた値です。10 を超えるメソッドは、テストと変更の負担が大きくなる目安とされています。値の取得・設定だけのメソッドは含みません。',
        ),
      ),
    ),
    wrap,
  );
  if (isL) {
    list();
  } else {
    wrap.className = 'tmw';
    requestAnimationFrame(() => tree(wrap, info, q, re));
  }
  detail();
}

// ---------- ツリーマップ ----------
/** 面積の比を保ち、正方形に近い形で敷き詰める。 */
function squarify(l, x, y, w, hh) {
  const o = [];
  const t = l.reduce((a, b) => a + b.v, 0);
  if (!t || w <= 0 || hh <= 0) {
    return o;
  }
  const k = (w * hh) / t;
  let i = 0;
  l = l.slice().sort((a, b) => b.v - a.v);
  while (i < l.length) {
    const s = Math.min(w, hh);
    let sum = 0;
    let best = Infinity;
    let j = i;
    for (; j < l.length; j++) {
      const a = sum + l[j].v * k;
      const mx = l[i].v * k;
      const mn = l[j].v * k;
      const r = Math.max((s * s * mx) / (a * a), (a * a) / (s * s * mn));
      if (r > best) {
        break;
      }
      best = r;
      sum = a;
    }
    const d = sum / s;
    let p = 0;
    for (let m = i; m < j; m++) {
      const z = (l[m].v * k) / d;
      o.push(w >= hh ? { o: l[m], x, y: y + p, w: d, h: z } : { o: l[m], x: x + p, y, w: z, h: d });
      p += z;
    }
    if (w >= hh) {
      x += d;
      w -= d;
    } else {
      y += d;
      hh -= d;
    }
    i = j;
  }
  return o;
}

function treeData(area) {
  const key = 'tm' + area;
  if (G.mt?.[key]) {
    return G.mt[key];
  }
  G.mt ??= {};
  const root = { nm: area === 'java' ? lang() : '画面側', ch: new Map(), v: 0, mx: 0, ct: 0 };
  for (const r of rowsOf(area, 'method')) {
    const n = r.n;
    const c = G.N.get(G.gid.get(n.id));
    const p =
      area === 'java' ? [...n.g.split('$')[0].slice(G.pkg.length).split('.').slice(0, -1), c.n] : n.f.split('/');
    let t = root;
    const up = [root];
    for (const s of p) {
      let x = t.ch.get(s);
      if (!x) {
        t.ch.set(s, (x = { nm: s, ch: new Map(), v: 0, mx: 0, ct: 0 }));
      }
      t = x;
      up.push(t);
    }
    t.cls = c;
    const id = n.id;
    t.ch.set(id, { nm: n.n.split('.').pop(), v: r.ln, mx: r.cx, ct: 1, n, r });
    for (const x of up) {
      x.v += r.ln;
      x.mx = Math.max(x.mx, r.cx);
      x.ct++;
    }
  }
  // 子が 1 つだけの階層はまとめる
  const fold = (t) => {
    if (!t.ch) {
      return t;
    }
    for (const [k, c] of t.ch) {
      t.ch.set(k, fold(c));
    }
    if (t !== root && !t.cls && t.ch.size === 1) {
      const c = [...t.ch.values()][0];
      if (c.ch) {
        c.nm = t.nm + '/' + c.nm;
        return c;
      }
    }
    return t;
  };
  fold(root);
  return (G.mt[key] = root);
}

function tree(el, info, q, re) {
  let cur = treeData(q.area);
  const crumbs = [cur];
  for (const k of q.path) {
    const c = cur.ch?.get(k);
    if (!c?.ch) {
      q.path = q.path.slice(0, crumbs.length - 1);
      break;
    }
    cur = c;
    crumbs.push(c);
  }
  const tip = h('div', { cls: 'tip', hidden: true });
  const go = (p) => {
    q.path = p;
    re();
  };
  const W = el.clientWidth - 24;
  const H = Math.max(260, el.clientHeight - 74);
  const box = h('div', { cls: 'tm', style: `width:${W}px;height:${H}px` });
  info.textContent = `メソッド・関数 ${num(cur.ct)} 件、${num(cur.v)} 行`;
  const hov = (e, o, nm) => {
    e.onpointermove = (ev) => {
      tip.hidden = false;
      tip.replaceChildren(
        h('b', null, nm),
        ...(o.n
          ? [`複雑度 ${num(o.mx)}　${num(o.v)} 行　呼び出し元 ${num(o.r.in)}`, h('br'), jp(o.n)]
          : [`複雑度の最大 ${num(o.mx)}　${num(o.v)} 行　${num(o.ct)} 件`]),
      );
      const b = el.getBoundingClientRect();
      tip.style.left = Math.min(ev.clientX - b.left + 14, b.width - tip.offsetWidth - 8) + 'px';
      tip.style.top = Math.min(ev.clientY - b.top + 16, b.height - tip.offsetHeight - 8) + 'px';
      ev.stopPropagation();
    };
    e.onpointerleave = () => {
      tip.hidden = true;
    };
    return e;
  };
  const cell = (z, nm) => {
    const o = z.o.c;
    const g = Math.min(z.w, z.h) > 9 ? 1.5 : 0.7;
    const w = z.w - g;
    const hh = z.h - g;
    if (w < 0.8 || hh < 0.8) {
      return null;
    }
    const e = h(
      'button',
      {
        cls: 'tc b' + binOf(o.mx),
        'data-id': o.n?.id,
        'aria-label': `${o.nm}　複雑度 ${o.mx}　${o.v} 行`,
        style: `left:${z.x}px;top:${z.y}px;width:${w}px;height:${hh}px`,
        onclick: () => sel(o.n.id),
      },
      w > 44 && hh > 15 ? h('span', null, o.nm) : null,
      w > 44 && hh > 30 && o.n ? h('span', null, o.mx) : null,
    );
    return hov(e, o, nm);
  };
  const E = (t) => [...t.ch].map(([k, c]) => ({ k, c, v: c.v }));
  /** 階層ごとに枠を描き、末端のメソッド・関数を複雑度の色で塗る。 */
  const lay = (t, path, el0, x0, y0, w0, h0, d) => {
    for (const z of squarify(E(t), x0, y0, w0, h0)) {
      const c = z.o.c;
      if (c.n) {
        const e = cell(z, c.n.n);
        if (e) {
          el0.append(e);
        }
        continue;
      }
      const p = [...path, z.o.k];
      const g = d ? 1 : 3;
      const w = z.w - g;
      const hh = z.h - g;
      if (w < 3 || hh < 3) {
        continue;
      }
      const hd = hh > 40 && w > 54 ? (d ? 15 : 19) : 0;
      const box2 = h(
        'div',
        { cls: 'tg0' + (d ? ' in' : ''), style: `left:${z.x}px;top:${z.y}px;width:${w}px;height:${hh}px` },
        hd
          ? hov(
              h('button', { cls: 'th', onclick: () => go(p) }, c.nm),
              c,
              p
                .map((k, i) => {
                  let q0 = cur;
                  for (let j = q.path.length; j <= i; j++) {
                    q0 = q0.ch.get(p[j]);
                  }
                  return i < q.path.length ? null : q0.nm;
                })
                .filter(Boolean)
                .join('/'),
            )
          : null,
      );
      lay(c, p, box2, 1, hd + 1, w - 2, hh - hd - 2, d + 1);
      el0.append(box2);
    }
  };
  lay(cur, q.path, box, 0, 0, W, H, 0);
  el.replaceChildren(
    h(
      'div',
      { cls: 'tmh' },
      h(
        'span',
        { cls: 'cr' },
        crumbs.map((c, i) => [
          i ? ' › ' : '',
          i < crumbs.length - 1
            ? h('button', { cls: 'lnk', onclick: () => go(q.path.slice(0, i)) }, c.nm)
            : h('b', null, c.nm),
        ]),
      ),
      h(
        'span',
        { cls: 'lg' },
        h('span', null, '面積：行数　色：複雑度'),
        BIN.map(([a, z], i) => h('span', null, h('i', { cls: 'b' + i }), z === Infinity ? `${a}以上` : `${a}〜${z}`)),
      ),
    ),
    box,
    tip,
  );
}

let rz;
addEventListener('resize', () => {
  clearTimeout(rz);
  rz = setTimeout(() => {
    if (G && S.tab === 'met' && S.mt?.view === 'tree') {
      metricTab(document.querySelector('.shell').lastElementChild);
    }
  }, 250);
});
