// 「構造」の画面と、要素の一覧。
import { detail } from './detail.js';
import { h, num } from './dom.js';
import { graph } from './graph.js';
import { base, kd, lang, sub } from './kinds.js';
import { layout } from './layout.js';
import { G, S, gidOf } from './model.js';
import { bodyEl, centerEl, detailEl, listEl, setCenterEl, setDetailEl, setListEl, target, viewed } from './shell.js';

// ---------- 構造図 ----------
let mapEl = null;
export const panes = () => {
  mapEl?.classList.toggle('nl', !!S.hideL);
  mapEl?.classList.toggle('nr', !!S.hideR);
};
export function mapTab() {
  setListEl(h('div', { cls: 'side' }));
  setCenterEl(h('div', { cls: 'center' }));
  setDetailEl(h('div', { cls: 'detail' }));
  const map = (mapEl = layout('map', listEl, centerEl, detailEl, 'lw'));
  panes();
  bodyEl.replaceChildren(map);
  side();
  graph();
  detail();
}

const SEG = [
  ['page', '画面'],
  ['front', '部品・関数'],
  ['api', 'API'],
  ['java', ''],
  ['table', 'テーブル'],
  ['entry', '定期処理・起動'],
];
let treeCache = null;
/** パッケージ・フォルダを階層にまとめる。分岐のない階層は1行にまとめ、要素の過半数を含む最上位の階層は最初から開く。 */
function nest(root, sep) {
  const top = { ch: new Map(), it: [] };
  const cnt = (t) => (t.n ??= t.it.length + [...t.ch.values()].reduce((a, c) => a + cnt(c), 0));
  for (const [path, t] of root.ch) {
    let c = top;
    for (const p of path.split(sep)) {
      const k = 'd' + p;
      let q = c.ch.get(k);
      if (!q) {
        c.ch.set(k, (q = { ch: new Map(), it: [], dir: 1 }));
      }
      c = q;
    }
    c.it.push(...t.it);
    for (const [k, v] of t.ch) {
      c.ch.set('i' + k, v);
    }
  }
  const fold = (t) => {
    const o = new Map();
    for (let [k, c] of t.ch) {
      let nm = k.slice(1);
      if (c.dir) {
        while (!c.it.length && c.ch.size === 1 && [...c.ch.values()][0].dir) {
          const [[k2, c2]] = c.ch;
          nm += sep + k2.slice(1);
          c = c2;
        }
        fold(c);
      }
      o.set(o.has(nm) ? nm + ' ' : nm, c);
    }
    const l = [...o];
    t.ch = new Map([...l.filter(([, c]) => c.dir), ...l.filter(([, c]) => !c.dir)]);
  };
  fold(top);
  const all = cnt(top);
  const auto = (t, z) => {
    for (const c of t.ch.values()) {
      if (c.dir && cnt(c) > all * z) {
        c.auto = 1;
        auto(c, 0.9);
      }
    }
  };
  auto(top, 0.5);
  return top;
}

export function treeOf(seg) {
  const cl = S.gran === 'class';
  const key = seg + (cl ? '|c' : '');
  if (treeCache?.g === G && treeCache.m[key]) {
    return treeCache.m[key];
  }
  if (treeCache?.g !== G) {
    treeCache = { g: G, m: {} };
  }
  const root = { ch: new Map(), it: [] };
  const at = (path) => {
    let t = root;
    for (const p of path) {
      let c = t.ch.get(p);
      if (!c) {
        t.ch.set(p, (c = { ch: new Map(), it: [] }));
      }
      t = c;
    }
    return t;
  };
  const put = (path, n, l, s) => at(path).it.push({ n, l, s });
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const ns = G.r.nodes;
  if (seg === 'page') {
    ns.filter((n) => n.k === 'page')
      .sort((a, b) => cmp(a.route || a.f, b.route || b.f))
      .forEach((n) =>
        put(
          [
            n.w
              ? n.id[0] === 'w'
                ? 'GWT'
                : (n.route || '').replace(/\/[^/]*$/, '') || '/'
              : (n.route || '/' + n.f).split('/')[1] || '/',
          ],
          n,
          n.title || n.n,
          n.w ? ((n.route || '').split('/').pop() === n.n ? '' : (n.route || '').split('/').pop()) : n.route || '',
        ),
      );
  }
  if (cl && ['front', 'api', 'java'].includes(seg)) {
    const ks = { front: ['comp', 'module'], api: ['apig'], java: ['class'] }[seg];
    [...G.mem.keys()]
      .map((i) => G.N.get(i))
      .filter((n) => ks.includes(n.k))
      .sort((a, b) => cmp(a.g || a.p || a.f, b.g || b.p || b.f))
      .forEach((n) => {
        if (seg === 'front') {
          const p = n.f.split('/');
          put([p.slice(0, -1).join('/')], n, base(n.f), (n.d || '').split('\n')[0]);
        } else if (seg === 'java') {
          const g = n.g.slice(G.pkg.length).split('.');
          put([g.slice(0, -1).join('.') || '（ルート）'], n, n.n, (n.d || '').split('\n')[0]);
        } else {
          const s = n.p.split('/').slice(1);
          const k = /^api$/.test(s[0]) && /^v\d+$/.test(s[1]) ? 3 : /^api$/.test(s[0]) ? 2 : 1;
          put(['/' + s.slice(0, k).join('/')], n, '/' + s.slice(k).join('/'), sub(n));
        }
      });
    return (treeCache.m[key] = seg === 'api' ? root : nest(root, seg === 'java' ? '.' : '/'));
  }
  if (seg === 'front') {
    const fs = ns.filter((n) => n.k === 'comp' || n.k === 'module' || n.k === 'func');
    const files = [...new Set(fs.map((n) => n.f))].sort(cmp);
    const own = new Map(fs.filter((n) => n.k !== 'func').map((n) => [n.f, n]));
    const fn = new Map();
    for (const n of fs) {
      if (n.k === 'func') {
        (fn.get(n.f) || fn.set(n.f, []).get(n.f)).push(n);
      }
    }
    for (const f of files) {
      const p = f.split('/');
      const d = p.slice(0, -1).join('/');
      const o = own.get(f);
      if (o) {
        put([d, base(f)], o, o.k === 'comp' ? '（部品全体）' : '（モジュール全体）', '');
      }
      for (const n of fn.get(f) || []) {
        put([d, base(f)], n, n.n, (n.d || '').split('\n')[0]);
      }
    }
  }
  if (seg === 'api') {
    ns.filter((n) => n.k === 'api')
      .sort((a, b) => cmp(a.p, b.p) || cmp(a.m, b.m))
      .forEach((n) => {
        const s = n.p.split('/').slice(1);
        const k = /^api$/.test(s[0]) && /^v\d+$/.test(s[1]) ? 3 : /^api$/.test(s[0]) ? 2 : 1;
        if (/^(RPC|DS|RF)$/.test(n.m) || n.p[0] !== '/') {
          const i = n.p.lastIndexOf('.');
          if (n.m === 'JOB') {
            put(['バッチジョブ'], n, n.p, n.d);
            return;
          }
          put([`${n.m} ${i > 0 ? n.p.slice(0, i) : n.p}`], n, i > 0 ? n.p.slice(i + 1) : n.p, n.d);
          return;
        }
        const q = n.n.includes('?') ? n.n.slice(n.n.indexOf('?')) : '';
        const r = s.slice(k).join('/');
        put(['/' + s.slice(0, k).join('/')], n, n.m + ' ' + (r ? '/' + r : n.p) + q, n.d);
      });
  }
  if (seg === 'java') {
    ns.filter((n) => n.k === 'method')
      .sort((a, b) => cmp(a.g, b.g) || a.l - b.l)
      .forEach((n) => {
        const g = n.g.slice(G.pkg.length).split('.');
        put(
          [g.slice(0, -1).join('.') || '（ルート）', g[g.length - 1].replace(/\$/g, '.')],
          n,
          n.n.split('.').pop(),
          (n.d || '').split('\n')[0],
        );
      });
  }
  if (seg === 'table') {
    ns.filter((n) => n.k === 'table' || n.k === 'view')
      .sort((a, b) => cmp(a.n, b.n))
      .forEach((n) => put([n.k === 'view' ? 'ビュー' : n.fl ? 'ファイル' : 'テーブル'], n, n.n, n.d));
  }
  if (seg === 'entry') {
    ns.filter((n) => n.en).forEach((n) => put([n.en], n, n.n, (n.d || '').split('\n')[0]));
  }
  return (treeCache.m[key] = seg === 'java' ? nest(root, '.') : seg === 'front' ? nest(root, '/') : root);
}

export function side() {
  const list = h('div', { cls: 'list' });
  const f = h('input', {
    cls: 'flt',
    type: 'search',
    placeholder: '一覧を絞り込み',
    'aria-label': '一覧を絞り込み',
    value: S.flt,
    oninput: () => {
      S.flt = f.value;
      rows();
    },
  });
  const has = (k) => {
    const t = treeOf(k);
    return t.ch.size;
  };
  listEl.replaceChildren(
    h(
      'div',
      { cls: 'seg' },
      SEG.filter(([k]) => has(k)).map(([k, t]) =>
        h(
          'button',
          {
            'aria-pressed': S.seg === k ? 'true' : 'false',
            onclick: () => {
              S.seg = k;
              side();
            },
          },
          t || lang(),
        ),
      ),
    ),
    f,
    list,
  );
  function rows() {
    const q = S.flt.trim().toLowerCase();
    const out = [];
    let cnt = 0;
    const LIM = 1500;
    const hit = (x, p) =>
      !q || (x.l + ' ' + (x.s || '') + ' ' + p + ' ' + (x.n.g || x.n.f || '')).toLowerCase().includes(q);
    const count = (t, p) =>
      t.it.filter((x) => hit(x, p)).length + [...t.ch].reduce((a, [k, c]) => a + count(c, p + ' ' + k), 0);
    const w = (t, d, p) => {
      for (const [k, c] of t.ch) {
        const key = p + '\u0001' + k;
        const n = count(c, [...p.split('\u0001').slice(1), k].join(' '));
        if (!n) {
          continue;
        }
        const single = t === treeOf(S.seg) && t.ch.size === 1;
        const op =
          (single && !S.open.has('-' + key)) ||
          (c.auto && !S.open.has('-' + key)) ||
          S.open.has(key) ||
          (q && !S.open.has('-' + key) && (d > 0 && !c.dir ? n < 60 : n < 300 && cnt < 800));
        if (cnt++ < LIM) {
          out.push(
            h(
              'button',
              {
                cls: 'row' + (c.dir ? ' dir' : ''),
                style: `--d:${d}`,
                title: c.dir
                  ? key
                      .split('\u0001')
                      .slice(1)
                      .join(S.seg === 'java' ? '.' : '/')
                  : null,
                'aria-expanded': op ? 'true' : 'false',
                onclick: () => {
                  if (op) {
                    S.open.delete(key);
                    S.open.add('-' + key);
                  } else {
                    S.open.add(key);
                    S.open.delete('-' + key);
                  }
                  rows();
                },
              },
              h('span', { cls: 'tw' }, op ? '−' : '+'),
              h('span', { cls: 'nm' }, k),
              h('span', { cls: 'ct' }, num(n)),
            ),
          );
        }
        if (op) {
          w(c, d + 1, key);
        }
      }
      for (const x of t.it) {
        if (!hit(x, p.split('\u0001').slice(1).join(' '))) {
          continue;
        }
        if (cnt++ < LIM) {
          out.push(
            h(
              'button',
              {
                cls: 'row' + (x.n.id === rootRow() ? ' on' : ''),
                'data-id': x.n.id,
                style: `--d:${d}`,
                title: x.l + (x.s ? '\n' + x.s : ''),
                onclick: () => go2(x.n.id),
              },
              h('span', { cls: 'tw' }),
              h(
                'span',
                { cls: 'nm', style: x.n.k === 'method' || x.n.k === 'class' ? `color:var(--k-${kd(x.n)[1]})` : '' },
                x.l,
              ),
              h('small', null, x.s || ''),
            ),
          );
        }
      }
    };
    w(treeOf(S.seg), 0, S.seg);
    if (cnt > LIM) {
      out.push(h('div', { cls: 'empty' }, `先頭の ${num(LIM)} 件を表示しています。条件を入力して絞り込んでください。`));
    }
    if (!cnt) {
      out.push(h('div', { cls: 'empty' }, '条件に一致する要素はありません。'));
    }
    const y = list.scrollTop;
    list.replaceChildren(...out);
    list.scrollTop = y;
  }
  rows();
  if (S.show) {
    S.show = false;
    requestAnimationFrame(() => list.querySelector('.row.on')?.scrollIntoView({ block: 'center' }));
  }
  side.mark = () => {
    for (const e of list.querySelectorAll('.row.on')) {
      e.classList.remove('on');
    }
    for (const e of list.querySelectorAll('[data-id]')) {
      if (e.dataset.id === rootRow()) {
        e.classList.add('on');
      }
    }
  };
}

const rootRow = () => {
  const n = G.N.get(S.root);
  return !n ? null : n.k === 'col' ? n.t : S.gran === 'class' ? gidOf(n.id) : n.id;
};
function go2(id) {
  S.root = S.sel = S.cur = S.mapCur = id;
  viewed(id);
  target();
  S.pin = null;
  S.only = false;
  S.wide.clear();
  S.line = 0;
  const x = '#' + encodeURIComponent(id);
  if (location.hash !== x) {
    history.pushState(null, '', x);
  }
  side.mark?.();
  graph();
  detail();
}
