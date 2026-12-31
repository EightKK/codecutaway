// 構造図の表示。
import { crud, detail, relRow } from './detail.js';
import { h, num } from './dom.js';
import { FLOW, LANES, LANES_C, badge, both, color, jp, kd, laneOf, lang, sub, title } from './kinds.js';
import { panes, side } from './map.js';
import { G, S, closure, gidOf, members } from './model.js';
import { go, reveal, search, sel, shown } from './navigate.js';
import { centerEl, openTab, target } from './shell.js';
import { WR, exOf, opIn, opsOf, uses } from './updates.js';

let W = 200;
let GAP = 46;
const NH = 36;
const VG = 8;
const TOP = 34;
const CAP = 30;
/** 2つの要素をつなぐ経路の上にある要素と、その要素を通る最短の段階数。呼び出しの向きが逆の場合は rev を付ける。 */
function pathOf(a, b, ok) {
  const run = (from, to) => {
    const w = (st, E, k) => {
      const d = new Map(st.map((i) => [i, 0]));
      let cur = st;
      while (cur.length) {
        const nx = [];
        for (const i of cur) {
          for (const e of E.get(i)) {
            if (ok(e) && !d.has(e[k])) {
              d.set(e[k], d.get(i) + 1);
              nx.push(e[k]);
            }
          }
        }
        cur = nx;
      }
      return d;
    };
    const dn = w(from, G.out, 't');
    if (!to.some((i) => dn.has(i))) {
      return null;
    }
    const up = w(to, G.inn, 's');
    const ids = new Map();
    let min = Infinity;
    for (const [i, d] of dn) {
      if (up.has(i)) {
        const v = d + up.get(i);
        ids.set(i, v);
        min = Math.min(min, v);
      }
    }
    return { ids, min };
  };
  const f = run(a, b);
  if (f) {
    return f;
  }
  const r = run(b, a);
  return r && { ...r, rev: 1 };
}

/** 要素を検索して選択する入力欄。 */
function picker(n, fn, lb) {
  const cur = n ? title(n) + (n.k === 'col' ? `（${G.N.get(n.t).n}）` : '') : '';
  const inp = h('input', {
    type: 'search',
    cls: 'btn',
    placeholder: `${lb}を検索`,
    'aria-label': lb,
    value: cur,
    title: n ? n.n : null,
  });
  const hits = h('div', { cls: 'hits', hidden: true });
  let hi = 0;
  const run = () => {
    const q = inp.value.trim().toLowerCase();
    if (!q || inp.value === cur) {
      hits.hidden = true;
      return;
    }
    const l = search(q, 40);
    hi = 0;
    hits.replaceChildren(
      ...(l.length
        ? l.map((x, i) =>
            h(
              'button',
              {
                cls: i ? '' : 'on',
                onmousedown: (e) => {
                  e.preventDefault();
                  fn(x.id);
                },
              },
              badge(x),
              h('span', null, title(x)),
              h('small', null, sub(x)),
            ),
          )
        : [h('div', { cls: 'empty' }, '一致する要素はありません。')]),
    );
    hits.hidden = false;
  };
  inp.oninput = run;
  inp.onfocus = () => {
    inp.select();
    run();
  };
  inp.onblur = () => {
    hits.hidden = true;
    if (!inp.value) {
      inp.value = cur;
    }
  };
  inp.onkeydown = (e) => {
    const c = hits.children;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      c[hi]?.classList.remove('on');
      hi = Math.max(0, Math.min(c.length - 1, hi + (e.key === 'ArrowDown' ? 1 : -1)));
      c[hi]?.classList.add('on');
      c[hi]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && !hits.hidden) {
      c[hi]?.dispatchEvent(new MouseEvent('mousedown', { cancelable: true }));
    } else if (e.key === 'Escape') {
      inp.blur();
    }
  };
  return h('span', { cls: 'pk' }, inp, hits);
}

export function graph() {
  const gx = {};
  if (graphDefault(gx)) {
    return;
  }
  if (graphTools(gx)) {
    return;
  }
  if (graphScope(gx)) {
    return;
  }
  graphLimit(gx);
  graphLayout(gx);
  graphNodes(gx);
  graphLines(gx);
  graphHighlight(gx);
}

/** 起点がない場合の表示と、描画の準備をする。 */
function graphDefault(gx) {
  const n = G.N.get(S.root);
  if (!n) {
    const eg = G.r.nodes
      .filter((x) => x.k === 'page' && x.title && !/[:*]/.test(x.route || ''))
      .map((x) => [opsOf(x.id).length, x])
      .sort((a, b) => b[0] - a[0])
      .slice(0, 4)
      .map((x) => x[1]);
    const tb = G.r.nodes
      .filter((x) => x.k === 'table')
      .map((x) => [G.inn.get(x.id).length, x])
      .sort((a, b) => b[0] - a[0])
      .slice(0, 4)
      .map((x) => x[1]);
    centerEl.replaceChildren(
      h(
        'div',
        { cls: 'full' },
        h('h2', null, '左の一覧から、起点にする要素を選択してください。'),
        h(
          'p',
          null,
          '画面・API・メソッドを選択すると、操作するテーブルまでの経路を表示します。テーブル・ビューを選択すると、使用している画面までさかのぼります。',
        ),
        h(
          'p',
          null,
          '調べる目的から画面を選択する場合は、',
          h('button', { cls: 'lnk', onclick: () => openTab('how') }, '使い方'),
          'を参照してください。',
        ),
        eg.length
          ? [
              h('h2', { style: 'margin-top:20px' }, '画面から表示'),
              h(
                'ul',
                { cls: 'rel card' },
                eg.map((x) => relRow(x, sub(x), go)),
              ),
            ]
          : null,
        tb.length
          ? [
              h('h2', { style: 'margin-top:20px' }, 'テーブルから表示'),
              h(
                'ul',
                { cls: 'rel card' },
                tb.map((x) => relRow(x, sub(x), go)),
              ),
            ]
          : null,
      ),
    );
    return true;
  }
  const old = centerEl.querySelector('.canvas');
  const keep = graph.keep && old ? [old.scrollLeft, old.scrollTop] : null;
  graph.keep = false;
  const cv = h('div', { cls: 'canvas' });
  const cl = S.gran === 'class';
  const re = (k) => {
    graph.keep = k === true;
    graph();
  };
  const isT = (i) => {
    const k = G.N.get(i).k;
    return k === 'table' || k === 'view';
  };
  const store = isT(n.id) || n.k === 'col';
  const pinBox = h('span', { cls: 'pin' });
  Object.assign(gx, { n, keep, cv, cl, re, isT, store, pinBox });
  return false;
}

/** 操作欄と経路の指定欄を表示する。 */
function graphTools(gx) {
  const { n, cv, re, store, pinBox } = gx;

  const bar = h(
    'div',
    { cls: 'bar' },
    h(
      'span',
      { cls: 'focus', title: n.n },
      '起点：' + (store ? (n.k === 'col' ? `${G.N.get(n.t).n}.` : '') + both(n) : title(n)),
    ),
    h(
      'span',
      { cls: 'sw', role: 'group', 'aria-label': '表示の粒度' },
      [
        ['class', 'クラス'],
        ['method', 'メソッド'],
      ].map(([v, t]) =>
        h(
          'button',
          {
            'aria-pressed': S.gran === v ? 'true' : 'false',
            onclick: () => {
              if (S.gran === v) {
                return;
              }
              S.gran = v;
              S.wide.clear();
              reveal(S.root);
              S.show = true;
              side();
              graph();
            },
          },
          t,
        ),
      ),
    ),
    h(
      'label',
      null,
      '表示',
      h(
        'select',
        {
          onchange: (e) => {
            S.mode = e.target.value;
            S.wide.clear();
            re();
          },
        },
        [
          ['route', '画面からテーブルまでの経路'],
          ['near', '前後の呼び出し'],
          ['path', '2つの要素の間の経路'],
        ].map(([v, t]) => h('option', { value: v, selected: S.mode === v }, t)),
      ),
    ),
    S.mode === 'near'
      ? h(
          'label',
          null,
          '階層',
          h(
            'select',
            {
              onchange: (e) => {
                S.depth = +e.target.value;
                re();
              },
            },
            [1, 2, 3, 4].map((v) => h('option', { value: v, selected: S.depth === v }, v)),
          ),
        )
      : null,
    S.mode === 'path'
      ? h(
          'label',
          null,
          h('input', {
            type: 'checkbox',
            checked: !!S.shortest,
            onchange: (e) => {
              S.shortest = e.target.checked;
              re();
            },
          }),
          '最短の経路のみ',
        )
      : null,
    store && S.mode !== 'path'
      ? h(
          'label',
          null,
          '操作',
          h(
            'select',
            {
              onchange: (e) => {
                S.opf = e.target.value;
                S.wide.clear();
                re();
              },
            },
            [
              ['all', 'すべて'],
              ['w', n.k === 'col' ? '登録・更新' : '登録・更新・削除'],
              ['r', '参照'],
            ].map(([v, t]) => h('option', { value: v, selected: S.opf === v }, t)),
          ),
        )
      : null,
    h(
      'label',
      null,
      h('input', {
        type: 'checkbox',
        checked: S.guess,
        onchange: (e) => {
          S.guess = e.target.checked;
          re();
        },
      }),
      '推定を含む',
    ),
    h(
      'label',
      null,
      '倍率',
      h(
        'select',
        {
          onchange: (e) => {
            S.zoom = +e.target.value;
            re();
          },
        },
        [...new Set([0, -1, 0.5, 0.65, 0.8, 1, 1.2, 1.5, S.zoom])].map((v) =>
          h(
            'option',
            { value: v, selected: S.zoom === v },
            v > 0 ? Math.round(v * 100) + '%' : v ? '全体の幅に合わせる' : '自動',
          ),
        ),
      ),
    ),
    pinBox,
  );
  const pathBar = S.mode === 'path' ? h('div', { cls: 'bar pb' }) : null;
  const pathInfo = h('span', { cls: 'sub' });
  if (pathBar) {
    const to = G.N.get(S.to);
    pathBar.append(
      h('span', null, '始点'),
      picker(
        n,
        (id) => {
          S.root = S.sel = S.cur = S.mapCur = id;
          target();
          S.pin = null;
          side.mark?.();
          re();
          detail();
        },
        '始点',
      ),
      h('span', null, '終点'),
      picker(
        to,
        (id) => {
          S.to = id;
          S.pin = null;
          re();
        },
        '終点',
      ),
      to
        ? h(
            'button',
            {
              cls: 'btn',
              onclick: () => {
                const a = S.root;
                S.root = S.to;
                S.to = a;
                S.pin = null;
                side.mark?.();
                re();
              },
            },
            '始点と終点を入れ替え',
          )
        : null,
      pathInfo,
    );
  }
  const tg = (k, t) =>
    h(
      'button',
      {
        cls: 'btn tgl',
        'aria-pressed': S[k] ? 'false' : 'true',
        title: S[k] ? `${t}を表示` : `${t}を非表示`,
        onclick: () => {
          S[k] = !S[k];
          panes();
          re(true);
        },
      },
      t,
    );
  bar.append(
    h('span', { cls: 'sp' }),
    h(
      'span',
      { cls: 'tgs' },
      tg('hideL', '一覧'),
      tg('hideR', '詳細'),
      h(
        'button',
        {
          cls: 'btn tgl',
          'aria-pressed': S.mini ? 'true' : 'false',
          title: '全体の縮小図',
          onclick: () => {
            S.mini = !S.mini;
            re(true);
          },
        },
        '縮小図',
      ),
    ),
  );
  cv.onwheel = (e) => {
    if (!e.ctrlKey) {
      return;
    }
    e.preventDefault();
    const z = Math.max(0.35, Math.min(2, (S.zoom > 0 ? S.zoom : +cv.dataset.z || 1) * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    S.zoom = Math.round(z * 100) / 100;
    re(true);
  };
  if (pathBar) {
    centerEl.replaceChildren(bar, pathBar, cv);
  } else {
    centerEl.replaceChildren(bar, cv);
  }
  if (pathBar && !G.N.has(S.to)) {
    cv.append(h('div', { cls: 'empty' }, '終点を選択すると、始点から終点までの呼び出しの経路を表示します。'));
    return true;
  }
  gx.pathInfo = pathInfo;
  return false;
}

/** 表示の対象になる要素を求める。 */
function graphScope(gx) {
  const { n, cv, cl, isT, store, pathInfo } = gx;

  // 経路はつねにメソッド単位で求め、クラス単位では表示だけをまとめる（クラス内の無関係なメソッドをつながない）
  const roots = members(n.id);
  const rootSet = new Set(roots);
  const D = (id) => (cl ? gidOf(id) : id);
  const ends = new Set(S.mode === 'path' ? members(S.to) : []);
  const first =
    S.mode !== 'path' && store && S.opf !== 'all'
      ? (e) =>
          !rootSet.has(e.t) ||
          (S.opf === 'r'
            ? e.op?.includes('R')
            : e.k === 'view'
              ? e.up || (e.io && WR.test(e.op))
                ? true
                : false
              : WR.test(e.op || ''))
      : null;
  const exr = exOf(S.mode === 'path' && store ? S.to : n.id);
  const ok = (e) =>
    !(e.k === 'db' && exr && !opIn(exr, e)) &&
    (FLOW.has(e.k) || (e.k === 'col' && (rootSet.has(e.t) || ends.has(e.t)))) &&
    (S.guess || !e.c) &&
    (!first || first(e));
  gx.col = new Map();
  gx.heads = undefined; // メソッド単位の ID → 列
  if (S.mode === 'path') {
    const f = pathOf(roots, [...ends], ok);
    gx.heads = (cl ? LANES_C : LANES).map((x) => x.replace('Java', lang()));
    if (f) {
      for (const id of f.ids.keys()) {
        if (!S.shortest || f.ids.get(id) === f.min) {
          gx.col.set(id, laneOf(G.N.get(id)));
        }
      }
      if (cl) {
        for (const id of gx.col.keys()) {
          const g = G.N.get(gidOf(id));
          if (g.syn || g.k === 'page' || g.k === 'comp') {
            gx.col.set(id, laneOf(g));
          }
        }
      }
    }
    pathInfo.textContent = f
      ? `${f.rev ? '終点から始点に向かう呼び出しです。' : ''}最短 ${num(f.min)} 段階、経路上の要素 ${num(gx.col.size)} 件`
      : '';
    if (!f) {
      cv.append(
        h(
          'div',
          { cls: 'empty' },
          S.guess
            ? 'この2つの要素の間に、呼び出しの経路はありません。'
            : 'この2つの要素の間に、呼び出しの経路はありません。「推定を含む」を選択すると、見つかる場合があります。',
        ),
      );
      return true;
    }
  } else if (S.mode === 'route') {
    const dn = closure([n.id], 1, S.guess);
    const up = closure([n.id], -1, S.guess, null, first);
    const viaV = new Set();
    for (const id of dn.keys()) {
      if (rootSet.has(id) || G.end.has(id)) {
        gx.col.set(id, laneOf(G.N.get(id)));
      }
    }
    for (const id of up.keys()) {
      gx.col.set(id, laneOf(G.N.get(id)));
    }
    if (!store && exr?.k.size) {
      for (const id of gx.col.keys()) {
        if (isT(id) && !uses(n.id, id)) {
          gx.col.delete(id);
        }
      }
    }
    const tid = n.k === 'col' ? n.t : n.id;
    if (store && G.r.val?.rx) {
      // 起点のテーブルを対象にしない画面・API と、そこからだけ呼び出す処理を除く
      const at = (id) => {
        const q = G.N.get(id);
        return q.k === 'api' || q.k === 'page' || q.en;
      };
      const q = [...gx.col.keys()].filter((id) => at(id) && !uses(id, tid));
      const gone = new Set(q);
      q.forEach((id) => gx.col.delete(id));
      while (q.length) {
        const id = q.pop();
        for (const [E, k] of [
          [G.out, 't'],
          [G.inn, 's'],
        ]) {
          for (const e of E.get(id)) {
            const x = e[k];
            if (!FLOW.has(e.k) || gone.has(x) || !gx.col.has(x) || rootSet.has(x)) {
              continue;
            }
            const up = k === 't';
            if (
              up
                ? G.inn.get(x).some((z) => FLOW.has(z.k) && gx.col.has(z.s))
                : G.out.get(x).some((z) => FLOW.has(z.k) && gx.col.has(z.t))
            ) {
              continue;
            }
            gone.add(x);
            gx.col.delete(x);
            q.push(x);
          }
        }
      }
    }
    for (const id of gx.col.keys()) {
      if (isT(id)) {
        const es = G.inn.get(id).filter((e) => gx.col.has(e.s) && ok(e));
        if (!es.some((e) => e.k === 'db') && es.some((e) => e.k === 'view')) {
          viaV.add(id);
        }
      }
    }
    for (const id of viaV) {
      gx.col.set(id, 7);
    }
    gx.heads = (cl ? LANES_C : LANES).map((x) => x.replace('Java', lang()));
    if (cl) {
      for (const id of gx.col.keys()) {
        const g = G.N.get(gidOf(id));
        if (g.syn || g.k === 'page' || g.k === 'comp') {
          gx.col.set(id, laneOf(g));
        }
      }
    }
  } else {
    const at = new Map(roots.map((id) => [D(id), S.depth]));
    for (const id of roots) {
      gx.col.set(id, S.depth);
    }
    for (const dir of [1, -1]) {
      let cur = roots.slice();
      const seen = new Set(cur);
      const E = dir > 0 ? G.out : G.inn;
      const f = dir > 0 ? 't' : 's';
      for (let d = 1; d <= S.depth; d++) {
        const nx = [];
        const q = cur.slice();
        while (q.length) {
          const id = q.pop();
          for (const e of E.get(id)) {
            const o = e[f];
            const x = G.N.get(o);
            if (!ok(e) || seen.has(o) || (x.x && x.k === 'method')) {
              continue;
            }
            seen.add(o);
            const same = D(o) === D(id);
            if (!gx.col.has(o)) {
              const g = D(o);
              if (!at.has(g)) {
                at.set(g, S.depth + dir * d);
              }
              gx.col.set(o, at.get(g));
            }
            if (same) {
              q.push(o);
            } else {
              nx.push(o);
            }
          }
        }
        cur = nx;
      }
    }
    gx.heads = Array.from({ length: S.depth * 2 + 1 }, (_, i) =>
      i === S.depth ? '起点' : i < S.depth ? `呼び出し元 ${S.depth - i}` : `呼び出し先 ${i - S.depth}`,
    );
  }
  /** 表示範囲の中で、指定した要素の前後につながる要素。 */
  const chain = (id) => {
    const st = [...gx.col.keys()].filter((x) => x === id || D(x) === id || gidOf(x) === id);
    const w = (E, k) => {
      const sn = new Set(st);
      const q = st.slice();
      while (q.length) {
        for (const e of E.get(q.pop())) {
          if (ok(e) && gx.col.has(e[k]) && !sn.has(e[k])) {
            sn.add(e[k]);
            q.push(e[k]);
          }
        }
      }
      return sn;
    };
    return st.length ? { up: w(G.inn, 's'), dn: w(G.out, 't') } : null;
  };
  const pin0 = S.pin && chain(S.pin);
  if (S.only && pin0) {
    gx.col = new Map([...gx.col].filter(([id]) => pin0.up.has(id) || pin0.dn.has(id)));
  }
  Object.assign(gx, { roots, rootSet, D, first, ok, chain });
  return false;
}

/** 表示する件数まで、起点に近い要素を選ぶ。 */
function graphLimit(gx) {
  const { roots, D, ok } = gx;

  // 起点に近いものを優先し、起点までの経路が表示の中に残るように選ぶ
  const dist = new Map(roots.filter((r) => gx.col.has(r)).map((r) => [r, 0]));
  {
    let cur = [...dist.keys()];
    if (!cur.length) {
      cur = [...gx.col.keys()].slice(0, 1);
      cur.forEach((r) => dist.set(r, 0));
    }
    while (cur.length) {
      const nx = [];
      for (const id of cur) {
        for (const [E, k] of [
          [G.out, 't'],
          [G.inn, 's'],
        ]) {
          for (const e of E.get(id)) {
            if (ok(e) && gx.col.has(e[k]) && !dist.has(e[k])) {
              dist.set(e[k], dist.get(id) + 1);
              nx.push(e[k]);
            }
          }
        }
      }
      cur = nx;
    }
  }
  const all = gx.heads.map(() => new Set());
  for (const [id, c] of gx.col) {
    all[c].add(D(id));
  }
  const total = all.map((x) => x.size);
  const lim = S.wide.size ? 600 : CAP;
  const vis = new Set();
  const box = new Map();
  const lanes = gx.heads.map(() => []);
  const near = (id) =>
    dist.get(id) === 0 ||
    [
      [G.out, 't'],
      [G.inn, 's'],
    ].some(([E, k]) => E.get(id).some((e) => ok(e) && vis.has(e[k]) && dist.get(e[k]) === dist.get(id) - 1));
  for (const id of [...dist.keys()].sort(
    (a, b) => dist.get(a) - dist.get(b) || (title(G.N.get(a)) < title(G.N.get(b)) ? -1 : 1),
  )) {
    if (!near(id)) {
      continue;
    }
    const g = D(id);
    const c = gx.col.get(id);
    if (!box.has(g)) {
      if (lanes[c].length >= lim) {
        continue;
      }
      box.set(g, { c, m: [] });
      lanes[c].push(g);
    }
    vis.add(id);
    box.get(g).m.push(id);
  }
  Object.assign(gx, { total, lim, vis, box, lanes });
}

/** 接続を求め、要素の位置を決める。 */
function graphLayout(gx) {
  const { cv, D, ok, vis, box, lanes } = gx;

  const es = new Map();
  for (const id of vis) {
    for (const e of G.out.get(id)) {
      if (!vis.has(e.t) || !ok(e) || D(e.s) === D(e.t)) {
        continue;
      }
      const k = D(e.s) + '\n' + D(e.t);
      let o = es.get(k);
      if (!o) {
        es.set(k, (o = { s: D(e.s), t: D(e.t), c: 1, op: '', u: [] }));
      }
      o.u.push(e);
      if (!e.c) {
        o.c = 0;
      }
      for (const x of e.op || '') {
        if (!o.op.includes(x)) {
          o.op += x;
        }
      }
    }
  }
  const E = [...es.values()];
  const used = lanes.map((l, i) => i).filter((i) => lanes[i].length);
  const lane = (g) => box.get(g).c;
  const nb = new Map();
  for (const e of E) {
    (nb.get(e.s) || nb.set(e.s, []).get(e.s)).push(e.t);
    (nb.get(e.t) || nb.set(e.t, []).get(e.t)).push(e.s);
  }
  const y = new Map();
  lanes.forEach((l) => l.forEach((id, i) => y.set(id, i / Math.max(1, l.length))));
  for (let it = 0; it < 6; it++) {
    for (const i of it % 2 ? used.slice().reverse() : used) {
      const l = lanes[i];
      const b = new Map(
        l.map((id) => {
          const q = (nb.get(id) || []).filter((x) => lane(x) !== i);
          return [id, q.length ? q.reduce((a, x) => a + y.get(x), 0) / q.length : y.get(id)];
        }),
      );
      l.sort((a, c) => b.get(a) - b.get(c));
      l.forEach((id, k) => y.set(id, k / Math.max(1, l.length)));
    }
  }
  // 列の幅は、すべての列が収まるように調整する
  {
    const k = used.length;
    const av = cv.clientWidth - 32;
    GAP = k > 6 ? 26 : k > 5 ? 32 : 46;
    W = Math.max(132, Math.min(220, Math.floor((av - (k - 1) * GAP) / Math.max(1, k))));
  }
  const maxN = Math.max(...lanes.map((l) => l.length));
  const H = TOP + 8 + (maxN + 1) * (NH + VG) + 20;
  const X = new Map(used.map((c, i) => [c, 14 + i * (W + GAP)]));
  const wide = 14 + used.length * (W + GAP);
  const Z = S.zoom > 0 ? S.zoom : Math.max(S.zoom < 0 ? 0.35 : 0.72, Math.min(1, (cv.clientWidth - 4) / wide));
  const bd = h('div', { cls: 'board', style: `width:${wide}px;height:${H}px;transform:scale(${Z})` });
  const hdr = h('div', { cls: 'lanes', style: `height:${TOP}px;width:${wide}px` });
  const svg = h('svg', { width: wide, height: H });
  bd.append(svg, hdr);
  const P = new Map();
  const els = new Map();
  const names = (m) =>
    m
      .map((i) => G.N.get(i))
      .filter((x) => x.k === 'method' || x.k === 'func' || x.k === 'event' || x.k === 'api')
      .map((x) => (x.k === 'method' || x.k === 'func' ? x.n.split('(')[0].split('.').pop() : title(x)));
  Object.assign(gx, { E, used, maxN, H, X, wide, Z, bd, hdr, svg, P, els, names });
}

/** 要素を描画する。 */
function graphNodes(gx) {
  const { cl, re, rootSet, D, total, lim, box, lanes, used, maxN, X, bd, hdr, P, els, names } = gx;

  for (const c of used) {
    const l = lanes[c];
    const x = X.get(c);
    hdr.append(
      h(
        'div',
        { cls: 'lane', style: `left:${x}px;width:${W}px` },
        h('span', null, gx.heads[c]),
        h('i', null, num(total[c])),
      ),
    );
    const off = TOP + 8 + Math.max(0, Math.min((maxN - l.length) / 2, 6)) * (NH + VG);
    l.forEach((id, i) => {
      const q = G.N.get(id);
      const t = off + i * (NH + VG);
      const m = box.get(id).m;
      P.set(id, [x, t + NH / 2]);
      let tt = title(q);
      let s = sub(q);
      if (W < 190 && !cl && q.k === 'method') {
        const j = tt.replace(/\(.*$/, '').lastIndexOf('.');
        if (j > 0) {
          s = tt.slice(0, j) + (jp(q) ? '　' + jp(q) : '');
          tt = tt.slice(j + 1);
        }
      }
      let tip = q.k === 'api' || q.k === 'col' || q.k === 'method' ? q.n : tt;
      if (cl && G.mem.has(id)) {
        const nm = [...new Set(names(m))];
        if (q.k === 'apig' && m.length === 1) {
          tt = title(G.N.get(m[0]));
          s = sub(G.N.get(m[0]));
        } else if (q.k !== 'page') {
          s = nm.length ? (nm.length > 1 ? `${num(nm.length)} 件：` : '') + nm.join('、') : s;
        }
        tip =
          tt +
          (nm.length ? '\n' + nm.slice(0, 25).join('\n') + (nm.length > 25 ? `\n他 ${nm.length - 25} 件` : '') : '');
      }
      const el = h(
        'button',
        {
          cls: 'nd' + (m.some((z) => rootSet.has(z)) ? ' root' : ''),
          'data-id': id,
          style: `${color(q)};left:${x}px;top:${t}px;width:${W}px`,
          title: [kd(q)[0] + '　' + tip, cl ? '' : s, q.f ? q.f + ':' + q.l : ''].filter(Boolean).join('\n'),
          onclick: () => {
            gx.setPin(S.pin && (S.pin === id || D(S.pin) === id) ? null : id);
            sel(id);
          },
          ondblclick: () => go(cl && m.length === 1 && q.k === 'apig' ? m[0] : id),
          onmouseenter: () => {
            if (!gx.active()) {
              gx.lit(id);
            }
          },
          onmouseleave: () => {
            if (!gx.active()) {
              gx.lit(null);
            }
          },
        },
        h(
          'b',
          null,
          G.chg && m.some((z) => G.chg.has(z))
            ? h(
                'i',
                { cls: 'cg', title: '比較元の解析結果から追加・変更したメソッド・関数を含みます。' },
                m.every((z) => G.chg.get(z) === 'add') ? '追加' : '変更',
              )
            : null,
          tt,
        ),
        h('small', null, s || '\u00a0'),
      );
      els.set(id, el);
      bd.append(el);
    });
    if (total[c] > l.length) {
      bd.append(
        h(
          'button',
          {
            cls: 'nd more',
            style: `left:${x}px;top:${off + l.length * (NH + VG)}px;width:${W}px;text-align:center`,
            onclick: () => {
              S.wide.add(c);
              re(true);
            },
            disabled: lim === 600,
          },
          `他 ${num(total[c] - l.length)} 件を表示`,
        ),
      );
    }
  }
}

/** 接続の線を描画する。 */
function graphLines(gx) {
  const { cv, E, H, wide, Z, bd, svg, P } = gx;

  const fo = new Map();
  const ba = new Map();
  for (const e of E) {
    fo.set(e.s, (fo.get(e.s) || 0) + 1);
    ba.set(e.t, (ba.get(e.t) || 0) + 1);
  }
  for (const e of E) {
    const [x1, y1] = P.get(e.s);
    const [x2, y2] = P.get(e.t);
    let d;
    let lx;
    let ly;
    if (x1 === x2) {
      const b = 16 + Math.min(34, Math.abs(y2 - y1) / 12);
      d = `M${x1 + W} ${y1}C${x1 + W + b} ${y1} ${x1 + W + b} ${y2} ${x1 + W} ${y2}`;
      lx = x1 + W + b - 4;
      ly = (y1 + y2) / 2;
    } else {
      const f = x2 > x1;
      const a = f ? x1 + W : x1;
      const b = f ? x2 : x2 + W;
      const m = Math.max(24, Math.abs(b - a) / 2) * (f ? 1 : -1);
      d = `M${a} ${y1}C${a + m} ${y1} ${b - m} ${y2} ${b} ${y2}`;
      if ((ba.get(e.t) || 0) > (fo.get(e.s) || 0)) {
        lx = a + (f ? 4 : -Math.min(24, GAP - 4));
        ly = y1 - 4;
      } else {
        lx = b - (f ? Math.min(30, GAP - 5) : -8);
        ly = y2 - 4;
      }
    }
    e.el = h('path', { d, cls: 'ed' + (e.c ? ' g' : '') });
    svg.append(e.el);
    if (e.op) {
      e.tx = h('text', { x: lx, y: ly, cls: 'el' }, crud(e.op));
      svg.append(e.tx);
    }
  }
  cv.append(h('div', { style: `width:${wide * Z}px;height:${H * Z}px` }, bd));
}

/** 強調表示と固定の処理を準備する。 */
function graphHighlight(gx) {
  const { keep, cv, re, pinBox, roots, D, first, chain, box, E, H, wide, Z, bd, P, els } = gx;
  Object.assign(gx, { setPin, lit });
  const active = () =>
    S.pin && [...box].some(([g, b]) => g === S.pin || b.m.some((i) => i === S.pin || gidOf(i) === S.pin));
  gx.active = active;
  function lit(id) {
    for (const q of bd.querySelectorAll('.h,.p')) {
      q.classList.remove('h', 'p');
    }
    const c = id && chain(id);
    bd.classList.toggle('hl', !!c);
    if (!c) {
      return;
    }
    for (const [g, b] of box) {
      if (b.m.some((i) => c.up.has(i) || c.dn.has(i))) {
        els.get(g).classList.add('h');
      }
      if (g === id || b.m.includes(id)) {
        els.get(g).classList.add('p');
      }
    }
    for (const e of E) {
      if (e.u.some((u) => (c.up.has(u.s) && c.up.has(u.t)) || (c.dn.has(u.s) && c.dn.has(u.t)))) {
        e.el.classList.add('h');
        e.tx?.classList.add('h');
      }
    }
  }
  function paintPin() {
    const on = active();
    lit(on ? S.pin : null);
    bd.classList.toggle('fix', !!on);
    pinBox.replaceChildren(
      ...(on
        ? [
            h('b', { title: G.N.get(S.pin).n }, '強調：' + title(G.N.get(S.pin))),
            h('button', { cls: 'btn', onclick: () => setPin(null) }, '強調を解除'),
            h(
              'label',
              null,
              h('input', {
                type: 'checkbox',
                checked: S.only,
                onchange: (e) => {
                  S.only = e.target.checked;
                  S.wide.clear();
                  re();
                },
              }),
              '強調した経路のみ表示',
            ),
          ]
        : [h('span', null, '要素をクリックすると、経路の強調を固定します。')]),
    );
  }
  function setPin(id) {
    const was = S.only;
    S.pin = id;
    if (!id) {
      S.only = false;
    }
    if (was) {
      re();
    } else {
      paintPin();
    }
  }
  graph.unpin = () => setPin(null);
  paintPin();
  paintSel();
  if (keep) {
    cv.scrollLeft = keep[0];
    cv.scrollTop = keep[1];
  } else {
    const r = P.get(active() ? (P.has(S.pin) ? S.pin : D(S.pin)) : D(roots[0])) || P.values().next().value;
    if (r) {
      cv.scrollLeft = Math.max(0, r[0] * Z - cv.clientWidth / 3);
      cv.scrollTop = Math.max(0, r[1] * Z - cv.clientHeight / 2);
    }
  }
  cv.dataset.z = Z;
  if (S.mini) {
    minimap(cv, P, box, wide * Z, H * Z, Z);
  }
  if (E.length === 0) {
    cv.append(
      h(
        'div',
        { cls: 'empty' },
        first
          ? '条件に一致する操作はありません。'
          : S.mode === 'route'
            ? 'この要素から API・テーブルまでの経路はありません。「前後の呼び出し」に切り替えると、呼び出し関係を確認できます。'
            : '呼び出し関係はありません。',
      ),
    );
  }
}

/** 全体の縮小図。表示範囲の枠を動かすと、図を移動する。 */
function minimap(cv, P, box, w, hh, Z) {
  requestAnimationFrame(() => {
    if (w <= cv.clientWidth + 30 && hh <= cv.clientHeight * 1.25) {
      return;
    }
    const k = Math.min(200 / w, 150 / hh);
    const cw = Math.max(40, w * k);
    const ch = Math.max(30, hh * k);
    const dpr = devicePixelRatio || 1;
    const c = document.createElement('canvas');
    c.width = cw * dpr;
    c.height = ch * dpr;
    c.style.cssText = `width:${cw}px;height:${ch}px`;
    const g = c.getContext('2d');
    const st = getComputedStyle(document.documentElement);
    g.scale(dpr, dpr);
    for (const [id] of box) {
      const p = P.get(id);
      const n = G.N.get(id);
      if (!p) {
        continue;
      }
      g.fillStyle = st.getPropertyValue('--k-' + kd(n)[1]).trim() || '#888';
      g.globalAlpha = id === S.sel || id === S.root ? 1 : 0.55;
      g.fillRect(p[0] * Z * k, (p[1] - NH / 2) * Z * k, Math.max(2, W * Z * k), Math.max(1.5, NH * Z * k));
    }
    const v = h('i');
    const m = h('div', { cls: 'mini', 'aria-label': '全体の縮小図' }, c, v);
    const upd = () => {
      v.style.cssText = `left:${cv.scrollLeft * k}px;top:${cv.scrollTop * k}px;width:${Math.min(cw, cv.clientWidth * k)}px;height:${Math.min(ch, cv.clientHeight * k)}px`;
    };
    upd();
    cv.addEventListener('scroll', upd);
    const mv = (e) => {
      const b = c.getBoundingClientRect();
      cv.scrollLeft = (e.clientX - b.left) / k - cv.clientWidth / 2;
      cv.scrollTop = (e.clientY - b.top) / k - cv.clientHeight / 2;
    };
    m.onpointerdown = (e) => {
      e.preventDefault();
      m.setPointerCapture(e.pointerId);
      mv(e);
      m.onpointermove = mv;
    };
    m.onpointerup = () => {
      m.onpointermove = null;
    };
    centerEl.querySelector('.mini')?.remove();
    centerEl.append(m);
  });
}

export function paintSel() {
  for (const e of centerEl?.querySelectorAll('.nd,.sqm,.tc,.mt tr') || []) {
    e.classList.toggle('sel', !!S.sel && (e.dataset.id === S.sel || e.dataset.id === shown(S.sel)));
  }
}
