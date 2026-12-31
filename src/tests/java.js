// JUnit のテストの解析。
import { parseDesc } from '../java/classfile.js';
import { analyzeJava } from '../java/index.js';
import { scanJava } from '../java/source.js';
import { Q, cross, simple, uniq } from './common.js';

// ---------- Java ----------
const T_ANN =
  /^org\/junit\/(Test|jupiter\/api\/(Test|RepeatedTest|TestFactory|TestTemplate)|jupiter\/params\/ParameterizedTest)$|^org\/testng\/annotations\/Test$/;
const S_ANN = /^org\/junit\/(Before|BeforeClass|jupiter\/api\/Before(Each|All))$|^org\/testng\/annotations\/Before\w+$/;
const MOCK = /\/(Mock|MockBean|MockitoBean)$/;
export const HTTP = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/;
const EXTRA =
  /^org\/springframework\/(test\/web\/|mock\/web\/MockHttpServletRequest$|boot\/(test\/web\/client|resttestclient|web\/server\/test)\/|web\/client\/|web\/reactive\/)|^io\/restassured\/|^org\/(mockito|easymock)\/|^java\/net\/http\/|^okhttp3\//;
export function javaTests({ classes, opt, tests, srcs, javaParser, hit, nodeOf, trivial, supers }) {
  const cx = { classes, opt, tests, srcs, javaParser, hit, nodeOf, trivial, supers };
  prepareJavaTests(cx);
  defineValues(cx);
  defineRequests(cx);
  return collectJavaTests(cx);
}

/** テストのクラスを解析し、検索の処理を用意する。 */
function prepareJavaTests(cx) {
  const { classes, opt, tests, srcs, javaParser } = cx;

  const own = new Map(tests.map((c) => [c.name, c]));
  const all = [...tests, ...classes.filter((c) => !own.has(c.name))];
  const J = analyzeJava(all, { ...opt, only: new Set(own.keys()), extra: EXTRA });
  const C = J.classes;
  const src = new Map();
  for (const f of srcs) {
    try {
      const r = scanJava(javaParser, f.text, f.path);
      for (const c of r?.classes || []) {
        if (!src.has(c.bin)) {
          src.set(c.bin, c);
        }
      }
    } catch {
      /* 位置の情報だけのため、読み取れない場合は省略する */
    }
  }
  const isAnn = (a, re, d = 0) => re.test(a.t) || (d < 3 && (C.get(a.t)?.anns || []).some((x) => isAnn(x, re, d + 1)));
  const has = (l, re) => (l || []).some((a) => isAnn(a, re));
  const tm = (id) => {
    const m = J.mIndex.get(id);
    return m && own.has(m.o ?? id.replace(/\.[^./(]+\(.*$/, '')) ? m : null;
  };
  const chain = (c) => {
    const o = [];
    for (let k = c, g = 0; k && own.has(k.name) && g < 12; k = C.get(k.sup), g++) {
      o.unshift(k);
    }
    return o;
  };
  const fldOf = (o, n) => {
    for (let k = C.get(o), g = 0; k && g < 12; k = C.get(k.sup), g++) {
      const f = k.fields.find((x) => x.n === n);
      if (f) {
        return { f, k };
      }
    }
    return null;
  };
  Object.assign(cx, { own, J, C, src, has, tm, chain, fldOf });
}

/** 引数・一覧・モックの値を求める。 */
function defineValues(cx) {
  const { J, has, tm, fldOf } = cx;

  // ---------- 式の評価 ----------
  const V = (e, env) => ({ e, env });
  const bind = (v, d = 0) => {
    while (v?.e?.k === 'p' && v.env && d++ < 20) {
      v = v.env.a[v.e.i] || { e: null };
    }
    return v;
  };
  const str = (v, d = 0) => {
    v = bind(v);
    const e = v?.e;
    const env = v?.env;
    if (!e || d > 14) {
      return [Q];
    }
    const S = (x) => str(V(x, env), d + 1);
    if (e.k === 'c') {
      return [e.v === null ? Q : String(e.v)];
    }
    if (e.k === 'cat') {
      let o = [''];
      const p = String(e.r).split('\u0001');
      p.forEach((t, i) => {
        o = o.map((x) => x + t);
        if (i < p.length - 1) {
          o = cross(o, S(e.a[i]));
        }
      });
      return o;
    }
    if (e.k === 'alt') {
      return uniq(e.a.flatMap((x) => (e.phi && x === e ? [] : S(x)))).slice(0, 40);
    }
    if (e.k === 'el' || (e.k === 'x' && /^(next|get|getFirst|getLast)$/.test(e.n) && e.r)) {
      const l = elems(V(e.r, env));
      if (l.length) {
        return uniq(l.flatMap((x) => str(x, d + 1))).slice(0, 40);
      }
    }
    if (e.k === 'new' || e.k === 'x') {
      const n = e.n || '';
      if (
        /^(create|of|valueOf|toString|fromUriString|fromPath|fromHttpUrl|build|toUri|toUriString|encode|strip|trim|intern|requireNonNull|buildAndExpand)$/.test(
          n,
        ) ||
        /\/(URI|URL)$/.test(e.o || '')
      ) {
        return e.r &&
          e.r.k !== 'this' &&
          !/^(create|of|valueOf|fromUriString|fromPath|fromHttpUrl|requireNonNull)$/.test(n)
          ? S(e.r)
          : e.a?.[0]
            ? S(e.a[0])
            : [Q];
      }
      if (/^(format|formatted)$/.test(n)) {
        const l = S(e.r && n === 'formatted' ? e.r : e.a[0]);
        return l.map((x) => x.replace(/%[-\d.,$]*[a-zA-Z]/g, Q));
      }
      if (n === 'concat') {
        return cross(S(e.r), S(e.a[0]));
      }
      if (n === 'path' || n === 'pathSegment') {
        return cross(S(e.r), n === 'path' ? S(e.a[0]) : ['/' + Q]);
      }
      if (n === 'append') {
        return cross(S(e.r), S(e.a[0]));
      }
      return [Q];
    }
    if (e.k === 'm') {
      const id = Array.isArray(e.id) ? e.id[0] : e.id;
      const inf = tm(id) && J.infos.get(id);
      if (!inf?.rets.length || inf.rets.length > 6) {
        return [Q];
      }
      const ev = { a: (e.a || []).map((x) => V(x, env)), th: e.r ? V(e.r, env) : null };
      return uniq(inf.rets.flatMap((r) => str(V(r.e, ev), d + 2))).slice(0, 40);
    }
    if (e.k === 's' || e.k === 'f') {
      const o = e.o || env?.cls;
      const q = o && fldOf(o, e.n);
      if (!q) {
        return [Q];
      }
      const i = q.k.methods.find((m) => m.n === (e.k === 's' ? '<clinit>' : '<init>'));
      const l = J.infos.get(i?.id);
      const w = e.k === 's' ? J.statics?.get?.(q.k.name + '.' + e.n) : l?.flds[e.n]?.map((x) => x.e);
      const z = [].concat(w || []).filter((x) => x?.k);
      return z.length === 1 ? str(V(z[0], { a: [], cls: q.k.name }), d + 2) : [Q];
    }
    return [Q];
  };
  /** 一覧・配列の要素。 */
  const elems = (v, d = 0) => {
    v = bind(v);
    const e = v?.e;
    const env = v?.env;
    if (!e || d > 10) {
      return [];
    }
    const X = (x) => elems(V(x, env), d + 1);
    if (e.k === 'arr') {
      return (e.a || []).map((x) => V(x, env));
    }
    if (e.k === 'alt') {
      return e.a.flatMap(X);
    }
    if (e.k === 'x') {
      if (/^(of|asList|copyOf|ofEntries)$/.test(e.n) && !e.r) {
        const l = (e.a || []).filter(Boolean);
        return l.length === 1 && bind(V(l[0], env))?.e?.k === 'arr' ? X(l[0]) : l.map((x) => V(x, env));
      }
      if (
        /^(stream|iterator|toList|sorted|distinct|parallel|collect|filter|peek|limit|listIterator|reversed)$/.test(e.n)
      ) {
        return X(e.r || e.a?.[0]);
      }
      return [];
    }
    if (e.k === 's' || e.k === 'f') {
      const q = (e.o || env?.cls) && fldOf(e.o || env.cls, e.n);
      const w =
        q &&
        (e.k === 's'
          ? J.statics.get(q.k.name + '.' + e.n)
          : J.infos.get(q.k.methods.find((m) => m.n === '<init>')?.id)?.flds[e.n]?.[0]?.e);
      return w ? elems(V(w, { a: [], cls: q.k.name }), d + 1) : [];
    }
    return [];
  };
  /** モックを対象にした呼び出しか。 */
  const mocked = (v, cls, d = 0) => {
    v = bind(v);
    const e = v?.e;
    if (!e || d > 8) {
      return false;
    }
    if (e.k === 'f') {
      const q = fldOf(e.o || cls, e.n);
      return (
        !!q &&
        (has(q.f.anns, MOCK) ||
          (J.infos.get(q.k.methods.find((m) => m.n === '<init>')?.id)?.flds[e.n] || []).some((x) =>
            mocked(V(x.e, v.env), cls, d + 1),
          ))
      );
    }
    if (e.k === 'x' && /^org\/(mockito|easymock)\//.test(e.o || '')) {
      return !/^spy$/.test(e.n);
    }
    if (e.k === 'alt') {
      return e.a.some((x) => mocked(V(x, v.env), cls, d + 1));
    }
    return false;
  };
  Object.assign(cx, { V, bind, str, mocked });
}

/** MockMvc などの HTTP のリクエストを読み取る。 */
function defineRequests(cx) {
  const { V, bind } = cx;

  const verb = (v, d = 0) => {
    v = bind(v);
    const e = v?.e;
    if (!e || d > 12) {
      return null;
    }
    if (e.k === 'x') {
      if (/^(get|post|put|patch|delete|head|options)$/.test(e.n) && !e.a?.length) {
        return e.n.toUpperCase();
      }
      if (/^(GET|POST|PUT|DELETE)$/.test(e.n)) {
        return e.n;
      }
      if (e.n === 'method' || e.n === 'request') {
        const q = bind(V(e.a[0], v.env))?.e;
        if (q?.k === 's' && HTTP.test(q.n)) {
          return q.n;
        }
        if (q?.k === 'c' && HTTP.test(q.v)) {
          return q.v;
        }
      }
      return verb(V(e.r, v.env), d + 1);
    }
    return null;
  };
  const http = (v) => {
    const e = bind(v)?.e;
    return e?.k === 's' && HTTP.test(e.n) ? e.n : e?.k === 'c' && HTTP.test(e.v) ? e.v : 'ANY';
  };
  /** HTTP のリクエスト。[メソッド, URL の式] */
  const request = (x, env) => {
    const n = x.n;
    const a = x.a.map((z) => V(z?.e, env));
    const up = n.toUpperCase();
    if (/\/MockMvcRequestBuilders$/.test(x.o)) {
      if (HTTP.test(up)) {
        return [up, a[0]];
      }
      if (n === 'multipart') {
        return /HttpMethod;/.test(x.d.split(')')[0]) ? [http(a[0]), a[1]] : ['POST', a[0]];
      }
      if (n === 'request') {
        return [http(a[0]), a[1]];
      }
      return null;
    }
    if (/^io\/restassured\//.test(x.o)) {
      return HTTP.test(up) && x.d.startsWith('(L')
        ? [up, a[0]]
        : n === 'request' && a.length > 1
          ? [http(a[0]), a[1]]
          : null;
    }
    if (/Rest(Template|Operations)$/.test(x.o)) {
      const m = /^get/.test(n)
        ? 'GET'
        : /^post/.test(n)
          ? 'POST'
          : /^patch/.test(n)
            ? 'PATCH'
            : n === 'put'
              ? 'PUT'
              : n === 'delete'
                ? 'DELETE'
                : /^head/.test(n)
                  ? 'HEAD'
                  : /^(exchange|execute)$/.test(n)
                    ? http(a[1])
                    : null;
      return m && a[0] && /^\(Ljava\/(lang\/String|net\/URI);/.test(x.d) ? [m, a[0]] : null;
    }
    if (/MockHttpServletRequest$/.test(x.o) && n === '<init>' && a.length >= 2) {
      const i = a.length - 2;
      return [http(a[i]), a[i + 1]];
    }
    if ((n === 'uri' || (n === 'url' && /^okhttp3/.test(x.o))) && a[0] && !/^\(Ljava\/util\/function/.test(x.d)) {
      return [verb(V(x.recv?.e, env)) || 'ANY', a[0]];
    }
    return null;
  };
  /** @ValueSource・@CsvSource で渡す値。 */
  const params = (m) => {
    const n = parseDesc(m.d).a.length;
    if (!n) {
      return [];
    }
    const g = (re) => m.anns.find((a) => re.test(a.t));
    const v = g(/\/ValueSource$/);
    const c = g(/\/CsvSource$/);
    const alt = (l) => V({ k: 'alt', a: l.map((x) => ({ k: 'c', v: x })) }, null);
    if (v) {
      const l = [].concat(v.a.strings ?? v.a.ints ?? v.a.longs ?? []);
      return l.length ? [alt(l.map((x) => String(x?.v ?? x)))] : [];
    }
    if (c) {
      const l = [].concat(c.a.value ?? []).map((x) =>
        String(x)
          .split(String(c.a.delimiterString || (c.a.delimiter ? String.fromCharCode(+c.a.delimiter || 44) : ',')))
          .map((z) => z.trim().replace(/^'|'$/g, '')),
      );
      return Array.from({ length: n }, (_, i) => alt(uniq(l.map((x) => x[i] ?? '').filter((x) => x !== ''))));
    }
    return [];
  };
  Object.assign(cx, { request, params });
}

/** テストごとに、呼び出しとリクエストを集める。 */
function collectJavaTests(cx) {
  const { tests, hit, nodeOf, trivial, supers, own, J, C, src, has, tm, chain, V, bind, str, mocked, request, params } =
    cx;

  const out = [];
  for (const c of tests) {
    if (c.acc & 0x2000 || (c.acc & 0x400 && !c.methods.some((m) => has(m.anns, T_ANN)))) {
      continue;
    }
    const j3 = chain(c).some((k) =>
      /^(junit\/framework\/TestCase|org\/springframework\/test\/Abstract\w+Tests)$/.test(k.sup),
    );
    const ms = c.methods.filter(
      (m) => m.code && !(m.acc & 0x1040) && (has(m.anns, T_ANN) || (j3 && /^test/.test(m.n) && /^\(\)V$/.test(m.d))),
    );
    if (!ms.length) {
      continue;
    }
    // 外側のクラスと継承元の前処理も含める
    const outer = [];
    for (let n = c.name; n.includes('$');) {
      n = n.slice(0, n.lastIndexOf('$'));
      if (C.has(n)) {
        outer.unshift(C.get(n));
      }
    }
    const hosts = [...outer, c].flatMap(chain);
    const pre = hosts.flatMap((k) =>
      k.methods.filter((m) => m.code && (has(m.anns, S_ANN) || (j3 && m.n === 'setUp'))),
    );
    const mk = new Set();
    for (const k of hosts) {
      for (const f of k.fields) {
        if (has(f.anns, MOCK) && f.d[0] === 'L') {
          mk.add(f.d.slice(1, -1));
        }
      }
    }
    for (const m of ms) {
      const to = new Map();
      const un = new Map();
      const done = new Set();
      const mks = new Set(mk);
      const st = [];
      let steps = 0;
      const touch = (id, l, s) => {
        const o = to.get(id);
        if (!o) {
          to.set(id, [id, l, s]);
        } else if (o[2] && !s) {
          o[1] = l;
          o[2] = 0;
        }
      };
      const walk = (id, env, d, s, at) => {
        const inf = J.infos.get(id);
        const again = st.filter((x) => x === id).length;
        if (!inf || d > 9 || steps++ > 6000 || again > 1) {
          return;
        }
        const kc = id.replace(/\.[^./(]+\(.*$/, '');
        env.cls ||= kc;
        const key =
          id +
          '|' +
          s +
          '|' +
          env.a
            .map((v) => {
              const z = bind(v)?.e;
              return z?.k === 'c' || z?.k === 'cat' || z?.k === 'x' || z?.k === 's' || z?.k === 'el' || z?.k === 'alt'
                ? str(v).join('/')
                : z?.k || '';
            })
            .join('|');
        if (done.has(key)) {
          return;
        }
        done.add(key);
        st.push(id);
        for (const x of inf.ext) {
          if (/^org\/(mockito|easymock)\//.test(x.o)) {
            const q = x.a[0]?.e;
            if (/^(mock|createMock|createNiceMock)$/.test(x.n) && q?.k === 'cls') {
              mks.add(q.o);
            }
            continue;
          }
          const r = request(x, env);
          if (!r?.[1]) {
            continue;
          }
          const us = str(r[1]);
          const es = uniq(us.flatMap((u) => hit(u, r[0])));
          const l = at || x.l;
          if (es.length) {
            for (const e of es) {
              touch(e.an.id, l, s);
            }
          } else if (!again) {
            const u = us.find((z) => z !== Q);
            if (!u) {
              un.set('', l);
            } else if (/^(\/|https?:|\{\?\}\/)/.test(u)) {
              un.set(`${r[0] === 'ANY' ? '' : r[0] + ' '}${u.replace(/\{\?\}/g, '…')}`, l);
            }
          }
        }
        for (const q of inf.sites) {
          for (const t of q.ids) {
            const l = at || q.l;
            if (tm(t)) {
              const a = q.a.map((e) => V(e, env));
              if (q.lam && q.el?.r) {
                while (a.length < parseDesc(tm(t).d).a.length) {
                  a.push(V({ k: 'el', r: q.el.r }, env));
                }
              }
              walk(t, { a, th: q.r ? V(q.r, env) : null }, d + 1, s, at || (id === m.id ? q.l : 0));
              continue;
            }
            if (q.r && mocked(V(q.r, env), kc)) {
              continue;
            }
            const n = nodeOf(t);
            if (n && !trivial(n)) {
              touch(n.id, l, s);
            }
          }
        }
        st.pop();
      };
      for (const p of pre) {
        walk(p.id, { a: [], cls: c.name }, 0, 1, p.lines[0]?.[1] || 0);
      }
      done.clear();
      steps = 0;
      walk(m.id, { a: params(m), cls: c.name }, 0, 0, 0);
      const sc = src.get(c.name);
      const sm = sc?.ms.find((x) => x.n === m.n && x.pc === parseDesc(m.d).a.length) || sc?.ms.find((x) => x.n === m.n);
      const ls = m.lines.map((x) => x[1]).filter(Boolean);
      const dn = [...m.anns].find((a) => /\/DisplayName$/.test(a.t))?.a.value;
      const skip =
        [...m.anns, ...hosts.flatMap((k) => k.anns)].some((a) =>
          /^org\/junit\/(jupiter\/api\/Disabled|Ignore)$|^org\/testng\/annotations\/Ignore$/.test(a.t),
        ) || m.anns.some((a) => /testng/.test(a.t) && (a.a.enabled === false || a.a.enabled === 0));
      out.push({
        id: 'T:' + m.id,
        k: 'test',
        ...(skip ? { sk: 1 } : {}),
        n: `${simple(c.name)}.${m.n}`,
        g: c.name.replace(/\//g, '.'),
        fw: m.anns.some((a) => /testng/.test(a.t)) ? 'TestNG' : 'JUnit',
        f: sc?.path || src.get(c.name.split('$')[0])?.path || null,
        l: sm?.nl || Math.min(...ls, 1e9) % 1e9 || 1,
        e: sm?.e || Math.max(...ls, 1),
        d: String(dn || sm?.doc || '').trim(),
        to: [...to.values()],
        ...(mks.size ? { mk: supers([...mks]) } : {}),
        ...(un.size ? { un: [...un] } : {}),
      });
    }
  }
  return { list: out, errors: J.errors.filter((e) => own.has(e.c)) };
}
