// pytest・unittest の解析。テストごとに、本体のどの API・関数を対象にしているかを求める。
import { F } from './ast.js';
import { SQ, UNK, last } from './common.js';
import { hook } from './db-common.js';

const VERB = /^(get|post|put|patch|delete|head|options)(_json)?$/;
/** テストコードを含めて解析するときに加える処理。 */
export function pyTestHooks(P, urlOf) {
  const { T, mk, Tx, strOf } = P;
  const kw = (m, d, k) => {
    const x = (F(d, 'arguments')?.c || []).find((y) => y.t === 'keyword_argument' && Tx(m, F(y, 'name')) === k);
    return x ? F(x, 'value') : null;
  };
  const pos = (d) => (F(d, 'arguments')?.c || []).filter((x) => x.t !== 'keyword_argument');
  const fx = new Map(); // フォルダー → 名前 → 関数
  hook(P, 'prepare', () => {
    for (const m of P.mods) {
      for (const f of [...m.fns, ...P.classes.filter((c) => c.m === m).flatMap((c) => [...c.fn.values()])]) {
        const d = f.dec.find((x) =>
          /(^|\.)(fixture|yield_fixture)$/.test(Tx(m, x.t === 'call' ? F(x, 'function') : x)),
        );
        if (!d) {
          continue;
        }
        const n = (d.t === 'call' && strOf(m, kw(m, d, 'name'))) || f.n;
        f.fix = { auto: d.t === 'call' && Tx(m, kw(m, d, 'autouse')) === 'True', cls: f.c, m };
        (fx.get(n) || fx.set(n, []).get(n)).push(f);
      }
    }
  });
  /** 名前の一致する前処理（フィクスチャー）。同じファイル、近い conftest.py の順に探す。 */
  P.fixture = (m, c, n) => {
    const l = fx.get(n) || [];
    let b = null;
    let s = -1;
    for (const f of l) {
      const v = f.fix.cls
        ? c && P.isA(c, f.fix.cls)
          ? 1e4
          : -1
        : f.m === m
          ? 5e3
          : /(^|\/)conftest\.py$/.test(f.m.path) && (m.dir === f.m.dir || m.dir.startsWith(f.m.dir + '/') || !f.m.dir)
            ? 1000 + f.m.dir.length
            : /conftest|fixture|plugin/.test(f.m.path)
              ? 1
              : 0;
      if (v > s) {
        s = v;
        b = f;
      }
    }
    return b;
  };
  P.autoFix = (m, c) =>
    [...fx.values()]
      .flat()
      .filter(
        (f) =>
          f.fix.auto &&
          (f.m === m
            ? !f.fix.cls || (c && P.isA(c, f.fix.cls))
            : /conftest\.py$/.test(f.m.path) && (m.dir === f.m.dir || m.dir.startsWith(f.m.dir + '/') || !f.m.dir)),
      );
  hook(P, 'param', (u, p, j, ann) => {
    if (!u.m.test) {
      return null;
    }
    const f = u.f;
    if (f.pz === undefined) {
      f.pz = new Map();
      for (const d of f.dec) {
        if (d.t === 'call' && /(^|\.)parametrize$/.test(Tx(f.m, F(d, 'function')))) {
          const a = pos(d);
          const ns =
            a[0]?.t === 'string'
              ? strOf(f.m, a[0])
                  .split(',')
                  .map((x) => x.trim())
              : (a[0]?.c || []).map((x) => strOf(f.m, x));
          const rows =
            a[1] && /^(list|tuple)$/.test(a[1].t)
              ? a[1].c.map((x) => (x.t === 'call' ? { t: 'tuple', c: pos(x) } : x))
              : [];
          ns.forEach((n, i) => {
            const s = rows
              .map((r) =>
                ns.length > 1 ||
                (r.t === 'tuple' && rows.every((z) => z.t === 'tuple') && ns.length === 1 && a[1].c[0].t === 'call')
                  ? r.c?.[i]
                  : r,
              )
              .map((x) => x && (strOf(f.m, x) ?? (x.t === 'integer' ? Tx(f.m, x) : null)))
              .filter((x) => x !== null && x !== undefined);
            f.pz.set(n, s);
          });
        }
      }
    }
    const z = f.pz.get(p.n);
    if (z) {
      const s = (u.pl[j + u.nc] ||= new Set());
      z.forEach((x) => s.size < 24 && s.add(x));
      return mk({ k: 'p', i: j + u.nc, n: p.n }, [T.str]);
    }
    if (ann.length) {
      return null;
    }
    const q = P.fixture(u.m, u.sc, p.n);
    if (q && q !== f) {
      const v = P.unit(q, q.c);
      return mk(
        UNK,
        v.rt.flatMap((x) => (x.k === 'lst' && v.f.yl ? x.l : [x])),
      );
    }
    return null;
  });
  // リクエストと、差し替え（モック）
  const rec = (k, v) => {
    const u = P.fr().u;
    if (P.emit && !P.fr().dry) {
      (u[k] ||= []).push(v);
    }
  };
  const dot = (s) => {
    const l = s.split('.');
    for (let i = l.length - 1; i > 0; i--) {
      const m = P.mods.find(
        (x) =>
          !x.test &&
          (x.name.replace(/\//g, '.') === l.slice(0, i).join('.') ||
            x.path
              .replace(/\/__init__\.py$|\.py$/, '')
              .replace(/\//g, '.')
              .endsWith(l.slice(0, i).join('.'))),
      );
      if (!m) {
        continue;
      }
      let b = P.look(m, l[i]);
      for (const x of l.slice(i + 1)) {
        b = b && P.member(b, x);
      }
      return b ? [b, m] : null;
    }
    return null;
  };
  const mock = (b, dst = 'mk') => {
    if (b?.k === 'fn') {
      rec(dst, { f: b.f });
    } else if (b?.k === 'cls') {
      rec(dst, { c: b.c });
    }
  };
  P.mockOf = (f, d) => {
    const n = Tx(f.m, F(d, 'function'));
    if (/(^|\.)patch$/.test(n)) {
      const s = strOf(f.m, pos(d)[0]);
      const b = s && dot(s);
      return b ? b[0] : null;
    }
    if (/patch\.object$/.test(n)) {
      const a = pos(d);
      const r = P.refOf(f.m, a[0]);
      const s = strOf(f.m, a[1]);
      return r && s ? P.member(P.deref(r), s) || (r.k === 'mod' ? P.look(r.m, s) : null) : null;
    }
    return null;
  };
  hook(P, 'preCall', (b, name, n) => {
    if (!P.fr().u.m.test) {
      return null;
    }
    const op = VERB.test(name) || name === 'request' || name === 'open';
    if (!op || b.t.some((x) => /^(inst|dct|mod|cls|mgr|dj|lst|sa)$/.test(x.k)) || b.kv) {
      return null;
    }
    const A = P.args(n);
    let a = name === 'request' ? A.a[1] || A.kw.get('url') : A.a[0] || A.kw.get('url') || A.kw.get('path');
    if (!a) {
      return null;
    }
    const m =
      name === 'request'
        ? (P.str1(A.a[0]) || 'ANY').toUpperCase()
        : name === 'open'
          ? (P.str1(A.kw.get('method') || mk(UNK)) || 'GET').toUpperCase()
          : name.replace('_json', '').toUpperCase();
    let us = a.urls
      ? a.urls.map((x) => urlOf(x))
      : a.url
        ? [urlOf(a.url.slice(1)) || '']
        : P.strs(a).map((x) =>
            x.replace(/\u0002\d+\u0003/g, '{?}').replace(/\u0004([\w.:-]+)/g, (z, q) => urlOf(q) || ''),
          );
    us = us.filter(Boolean);
    if (!us.length || us.every((x) => /^\{\?\}$/.test(x))) {
      if (/client|session|api|http|app/i.test(Tx(P.fr().m, F(F(n, 'function'), 'object')))) {
        rec('hr', { m, us: [], l: n.l });
      } else {
        return null;
      }
    } else if (us.some((x) => /^(\/|https?:|\{\?\}\/)/.test(x))) {
      rec('hr', { m, us, l: n.l });
    } else {
      return null;
    }
    return mk(SQ('レスポンス'), [T.xi('http.Response')]);
  });
  hook(P, 'call', (c, b, name, A) => {
    if (!P.fr().u.m.test) {
      return null;
    }
    const p = c.t.find((x) => x.k === 'ext' || x.k === 'xi')?.p || '';
    if (/(^|\.)patch$/.test(p) || (name === 'patch' && b && /mock/i.test(b.t[0]?.p || b.e?.n || ''))) {
      const s = P.str1(A.a[0] || mk(UNK));
      const r = s && dot(s);
      if (r) {
        mock(r[0]);
      }
      return mk(UNK, [T.xi('unittest.mock.Mock')]);
    }
    if (name === 'setattr' && b && A.a.length >= 2) {
      const s = P.str1(A.a[0]);
      if (s && A.a.length === 2) {
        const r = dot(s);
        if (r) {
          mock(r[0]);
        }
      } else {
        const t = A.a[0].t[0];
        const k = P.str1(A.a[1]);
        if (t && k) {
          mock(
            t.k === 'mod' ? P.look(t.m, k) : t.k === 'cls' || t.k === 'inst' ? P.member({ k: 'cls', c: t.c }, k) : null,
          );
        }
      }
      return mk(UNK);
    }
    if (name === 'object' && /patch/.test(p + (b?.t[0]?.p || ''))) {
      const t = A.a[0]?.t[0];
      const k = A.a[1] && P.str1(A.a[1]);
      if (t && k) {
        mock(t.k === 'mod' ? P.look(t.m, k) : t.k === 'cls' ? P.member({ k: 'cls', c: t.c }, k) : null);
      }
      return mk(UNK, [T.xi('unittest.mock.Mock')]);
    }
    if (/(^|\.)(MagicMock|Mock|AsyncMock|create_autospec)$/.test(p)) {
      return mk(UNK, [T.xi('unittest.mock.Mock')]);
    }
    return null;
  });
  hook(P, 'attr', (b, a) =>
    b.t.some((x) => x.k === 'xi' && /unittest\.mock\.Mock/.test(x.p))
      ? mk(UNK, [T.xi('unittest.mock.Mock')])
      : (void a, null),
  );
}

/** テストの一覧と、対象の処理。 */
export function pyTests(P, { nodeOf, hit }) {
  const out = [];
  const uni = (l) => [...new Set(l)];
  for (const m of P.mods) {
    if (!m.test) {
      continue;
    }
    const tests = [];
    for (const f of m.fns) {
      if (/^test/.test(f.n) && !f.fix) {
        tests.push([f, null]);
      }
    }
    for (const c of P.classes) {
      if (c.m !== m || c.h) {
        continue;
      }
      const ut = P.extBase(
        c,
        /(^|\.)(TestCase|TransactionTestCase|SimpleTestCase|LiveServerTestCase|APITestCase|APITransactionTestCase|IsolatedAsyncioTestCase|StaticLiveServerTestCase|AsyncHTTPTestCase)$/,
      );
      if (!ut && (!/^Test/.test(c.n) || c.fn.has('__init__'))) {
        continue;
      }
      const seen = new Set();
      for (const k of P.mro(c)) {
        for (const f of k.fn.values()) {
          if (/^test/.test(f.n) && !seen.has(f.n) && !f.fix) {
            seen.add(f.n);
            tests.push([f, c, ut]);
          }
        }
      }
    }
    for (const [f, c, ut] of tests) {
      const u0 = P.unit(f, c);
      const to = new Map();
      const un = new Map();
      const mk = new Set();
      const done = new Set();
      let st = 0;
      const touch = (id, l, s) => {
        const o = to.get(id);
        if (!o) {
          to.set(id, [id, l, s]);
        } else if (o[2] && !s) {
          o[1] = l;
          o[2] = 0;
        }
      };
      const mocks = new Set();
      const addM = (x) => {
        if (!x) {
          return;
        }
        if (x.f) {
          mocks.add(x.f);
          const n = nodeOf(P.unit(x.f, x.f.c).id);
          if (n) {
            mk.add('m:' + n.id);
          }
        } else if (x.c) {
          mocks.add(x.c);
          mk.add('c:' + x.c.own.replace(/\//g, '.'));
        }
      };
      for (const d of [...f.dec, ...(c?.dec || [])]) {
        if (d.t === 'call') {
          const b = P.mockOf(f, d);
          if (b) {
            addM(b.k === 'fn' ? { f: b.f } : b.k === 'cls' ? { c: b.c } : null);
          }
        }
      }
      const pre = (u) => {
        for (const x of u.mk || []) {
          addM(x);
        }
      };
      const walk = (u, d, s, at) => {
        const k = u.key + s;
        if (d > 9 || st++ > 4000 || done.has(k)) {
          return;
        }
        done.add(k);
        pre(u);
        for (const h of u.hr || []) {
          const l = at || h.l;
          const es = uni(h.us.flatMap((x) => hit(x, h.m)));
          if (es.length) {
            es.forEach((e) => touch(e.an.id, l, s));
          } else {
            un.set(h.us[0] ? `${h.m} ${h.us[0].replace(/\{\?\}/g, '…')}` : '', l);
          }
        }
        for (const x of u.inf.calls) {
          const t = P.byId.get(x.id);
          if (!t) {
            continue;
          }
          const l = at || x.l;
          if (t.m.test) {
            walk(t, d + 1, s, l);
            continue;
          }
          if (mocks.has(t.f) || (t.sc && mocks.has(t.sc))) {
            continue;
          }
          const n = nodeOf(t.id);
          if (n && !(n.x || /\.__init__$/.test(n.n))) {
            touch(n.id, l, s);
          }
        }
      };
      const fixed = new Set();
      const fix = (g, d) => {
        if (!g || d > 6 || fixed.has(g)) {
          return;
        }
        fixed.add(g);
        const u = P.unit(g, g.c);
        for (const p of g.ps) {
          fix(P.fixture(g.m, g.c, p.n), d + 1);
        }
        walk(u, 0, 1, 0);
      };
      const use = f.dec
        .concat(c?.dec || [])
        .filter((d) => d.t === 'call' && /usefixtures$/.test(P.Tx(f.m, F(d, 'function'))))
        .flatMap((d) => F(d, 'arguments').c.map((x) => P.strOf(f.m, x)));
      for (const g of P.autoFix(m, c)) {
        fix(g, 0);
      }
      for (const n of use) {
        fix(P.fixture(m, c, n), 0);
      }
      if (c) {
        for (const n of ut
          ? ['setUpClass', 'setUpTestData', 'setUp', 'asyncSetUp']
          : ['setup_class', 'setup_method', 'setup']) {
          const g = P.findM(c, n);
          if (g) {
            walk(P.unit(g, c), 0, 1, 0);
          }
        }
      }
      for (const n of ['setup_module', 'setup_function', 'setUpModule']) {
        const g = m.fns.find((x) => x.n === n);
        if (g) {
          walk(P.unit(g, null), 0, 1, 0);
        }
      }
      for (const p of f.ps) {
        fix(P.fixture(m, c, p.n), 0);
      }
      walk(u0, 0, 0, 0);
      const sk = [...f.dec, ...(c?.dec || [])].some(
        (d) =>
          /(^|\.)(skip|skipUnless|skipIf)$/.test(P.Tx(f.m, d.t === 'call' ? F(d, 'function') : d)) &&
          !/skipif|skipIf|skipUnless/.test(P.Tx(f.m, d.t === 'call' ? F(d, 'function') : d)),
      );
      out.push({
        id: `T:${m.path}::${c ? c.n + '::' : ''}${f.n}`,
        k: 'test',
        ...(sk ? { sk: 1 } : {}),
        n: (c ? c.n + '.' : '') + f.n,
        g: (c ? c.own : m.name).replace(/\//g, '.'),
        fw: ut ? 'unittest' : 'pytest',
        f: m.path,
        l: f.nl,
        e: f.e,
        d: f.doc.split('\n')[0] || '',
        to: [...to.values()],
        ...(mk.size ? { mk: [...mk] } : {}),
        ...(un.size ? { un: [...un] } : {}),
      });
    }
  }
  void last;
  return out;
}
