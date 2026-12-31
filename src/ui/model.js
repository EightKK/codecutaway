// 表示中の解析結果と、画面の状態。

/** 処理の流れとしてたどる、接続の種類。 */
export const FLOW = new Set(['call', 'ref', 'http', 'has', 'child', 'db', 'view', 'aop', 'pub']);

// ---------- 状態 ----------
export let G = null; // 解析結果
/** G を変更する（ほかのモジュールからは直接代入できないため）。 */
export function setG(value) {
  G = value;
}
export const S = {
  tab: 'map',
  seg: 'page',
  flt: '',
  open: new Set(),
  root: null,
  sel: null,
  pin: null,
  only: false,
  gran: 'method',
  opf: 'all',
  crudU: 'table',
  crudTb: null,
  crudW: false,
  mode: 'route',
  depth: 2,
  guess: true,
  zoom: 0,
  mini: true,
  last: {},
  wide: new Set(),
  dt: 'rel',
  line: 0,
  crudBy: 'api',
  crudF: '',
  crudT: '',
  crudV: true,
};

export function index(r) {
  const N = new Map(r.nodes.map((n) => [n.id, n]));
  const out = new Map();
  const inn = new Map();
  const byFile = new Map();
  for (const n of r.nodes) {
    out.set(n.id, []);
    inn.set(n.id, []);
    if (n.f) {
      (byFile.get(n.f) || byFile.set(n.f, []).get(n.f)).push(n);
    }
  }
  for (const e of r.edges) {
    out.get(e.s).push(e);
    inn.get(e.t).push(e);
  }
  for (const t of r.tests?.list || []) {
    N.set(t.id, t);
    out.set(t.id, []);
    inn.set(t.id, []);
  }
  const g = { r, N, out, inn, byFile, ops: new Map(), cols: [], gid: new Map(), mem: new Map() };
  // カラム
  const tb = r.nodes.filter((n) => n.k === 'table' || n.k === 'view');
  const ce = new Map();
  const reg = (n) => {
    N.set(n.id, n);
    out.set(n.id, []);
    inn.set(n.id, []);
    g.cols.push(n);
  };
  for (const t of tb) {
    for (const c of t.cols) {
      reg({
        id: `k:${t.n}.${c.n}`,
        k: 'col',
        n: `${t.n}.${c.n}`,
        cn: c.n,
        d: c.c || '',
        ty: c.ty,
        t: t.id,
        f: t.f,
        l: t.l,
        e: t.e,
        c,
      });
    }
  }
  const put = (s, t, c, op, l, gs, all, via) => {
    let id = `k:${t.n}.${c}`;
    if (c === '?') {
      if (!N.has(id)) {
        reg({
          id,
          k: 'col',
          n: `${t.n}.?`,
          cn: 'カラムを特定できない操作',
          d: '',
          t: t.id,
          f: t.f,
          l: t.l,
          e: t.e,
          unk: 1,
        });
      }
    }
    if (!N.has(id)) {
      return;
    }
    const k = s + '\n' + id + '\n' + (via || '');
    let e = ce.get(k);
    if (!e) {
      e = { s, t: id, k: 'col', op: '', l, c: gs, all: 1, via };
      ce.set(k, e);
      out.get(s).push(e);
      inn.get(id).push(e);
    }
    for (const x of op) {
      if (!e.op.includes(x)) {
        e.op += x;
      }
    }
    if (!gs) {
      e.c = 0;
    }
    if (!all) {
      e.all = 0;
    }
    if (t.k === 'view' && c !== '?') {
      const v = t.cols.find((x) => x.n === c);
      const w = op.replace(/R/g, '');
      for (const q of v?.src || []) {
        const i = q.lastIndexOf('.');
        const bt = N.get('t:' + q.slice(0, i));
        if (!bt) {
          continue;
        }
        const o = (op.includes('R') ? 'R' : '') + (t.upd === bt.n ? w : '');
        if (o) {
          put(s, bt, q.slice(i + 1), o, l, gs, all, via || t.id);
        }
      }
    }
  };
  for (const n of r.nodes) {
    for (const [tid, cs] of n.cs || []) {
      const t = N.get(tid);
      if (t) {
        for (const [c, op, l, gs] of cs) {
          if (c === '*') {
            for (const x of t.cols) {
              if (/[CU]/.test(op) && x.pk) {
                continue;
              }
              put(n.id, t, x.n, op, l, gs, 1);
            }
          } else {
            put(n.id, t, c, op, l, gs, 0);
          }
        }
      }
    }
  }
  // クラス単位のまとまり
  const grp = (id, mk) => {
    if (!g.mem.has(id)) {
      g.mem.set(id, []);
      const o = N.get(id);
      if (!o) {
        const n = mk();
        n.id = id;
        n.syn = 1;
        N.set(id, n);
        out.set(id, []);
        inn.set(id, []);
      } else if (o.k === 'module') {
        o.syn = 1;
      }
    }
    return id;
  };
  for (const n of r.nodes) {
    let id = null;
    if (n.k === 'method') {
      const top = n.g.split('$')[0];
      const c = r.cls?.[top] || { ly: n.ly, f: n.f, l: n.l, e: n.e, d: '' };
      id = grp('c:' + top, () => ({ k: 'class', n: top.split('.').pop(), g: top, ...c }));
    } else if (['func', 'event', 'page', 'comp', 'module'].includes(n.k)) {
      id = grp('f:' + n.f, () => ({
        k: 'module',
        n: n.f.split('/').pop(),
        f: n.f,
        l: 1,
        e: (r.files[n.f] || '').split('\n').length,
        d: '',
      }));
    } else if (n.k === 'api') {
      const m0 = N.get(out.get(n.id).find((e) => e.k === 'call')?.t);
      const m = m0?.g ? m0 : null;
      id = grp(
        'g:' +
          (m
            ? m.g
            : n.nt || n.xt
              ? (/^https?:\/\/[^/]+/.exec(n.p)?.[0] || '') +
                '/' +
                n.p
                  .replace(/^https?:\/\/[^/]+/, '')
                  .split('/')
                  .slice(1, 3)
                  .filter((x) => !/^\{/.test(x))
                  .join('/')
              : n.p),
        () => ({ k: 'apig', n: '', p: n.p, f: n.f, l: m ? r.cls?.[m.g.split('$')[0]]?.l || n.l : n.l, e: n.e, d: '' }),
      );
      const q = N.get(id);
      let a = q.p.split('/');
      let b = n.p.split('/');
      let i = 0;
      while (i < a.length && a[i] === b[i]) {
        i++;
      }
      q.p = a.slice(0, i).join('/') || '/';
      q.n = q.p;
    }
    if (id) {
      g.mem.get(id).push(n.id);
      g.gid.set(n.id, id);
    }
  }
  const end = new Set();
  const q = [];
  for (const n of r.nodes) {
    if (n.k === 'api' || n.k === 'table' || n.k === 'view') {
      end.add(n.id);
      q.push(n.id);
    }
  }
  while (q.length) {
    for (const e of inn.get(q.pop())) {
      if (FLOW.has(e.k) && !end.has(e.s)) {
        end.add(e.s);
        q.push(e.s);
      }
    }
  }
  g.end = end;
  const ps = r.nodes.filter((n) => n.k === 'method').map((n) => n.g.split('.').slice(0, -1));
  let c = ps[0]?.slice() || [];
  for (const p of ps) {
    let i = 0;
    while (i < c.length && c[i] === p[i]) {
      i++;
    }
    c.length = i;
  }
  g.pkg = c.length ? c.join('.') + '.' : '';
  return g;
}

/** 別の解析結果を対象にして処理を実行する。 */
export function withG(g, f) {
  const o = G;
  G = g;
  try {
    return f();
  } finally {
    G = o;
  }
}

/** 起点から矢印をたどる。値は、確定したつながりだけで届けば 0、推定を含めば 1。 */
export const members = (id) => (G.N.get(id)?.syn ? G.mem.get(id) : [id]);
export const gidOf = (id) => G.gid.get(id) || id;
export function closure(ids0, dir, guess = true, stop, first) {
  const ids = ids0.flatMap(members);
  const top = new Set(ids);
  const seen = new Map();
  const E = dir > 0 ? G.out : G.inn;
  const f = dir > 0 ? 't' : 's';
  for (const pass of guess ? [0, 1] : [0]) {
    const q = [];
    if (!pass) {
      for (const i of ids) {
        seen.set(i, 0);
        q.push(i);
      }
    } else {
      q.push(...seen.keys());
    }
    while (q.length) {
      const id = q.pop();
      if (stop && stop(id)) {
        continue;
      }
      for (const e of E.get(id)) {
        if (
          !(FLOW.has(e.k) || (dir < 0 && e.k === 'col')) ||
          (e.c && !pass) ||
          seen.has(e[f]) ||
          (first && top.has(id) && !first(e))
        ) {
          continue;
        }
        seen.set(e[f], pass);
        q.push(e[f]);
      }
    }
  }
  return seen;
}
