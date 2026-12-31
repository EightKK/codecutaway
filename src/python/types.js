// Python の型の注釈の読み取り。
import { F, FF, parsePy } from './ast.js';
import { OBJ, UNK, blank, last, uni } from './common.js';

/** 型ヒントから型を求める。 */
export function defineAnnotations(cx) {
  const {
    parser,
    T,
    P,
    touch,
    Tx,
    impOf,
    strOf,
    params,
    targets,
    mro,
    look,
    member,
    refOf,
    deref,
    extBase,
    isA,
    findM,
    attrD,
    subsOf,
  } = cx;

  // ---------- 型ヒント ----------
  const annC = new Map();
  const tvOf = (c) => {
    if (!c) {
      return null;
    }
    if (c.tv) {
      return c.tv;
    }
    c.tv = new Map();
    for (const k of mro(c)) {
      for (const b of k.bn) {
        if (b.t === 'subscript') {
          const r = deref(refOf(k.m, F(b, 'value')));
          if (r?.k !== 'cls') {
            continue;
          }
          const g = r.c.bn.find(
            (x) => x.t === 'subscript' && /(^|\.)(Generic|Protocol)$/.test(Tx(r.c.m, F(x, 'value'))),
          );
          const ns = g
            ? FF(g, 'subscript').map((x) => Tx(r.c.m, x))
            : (r.c.node.c.find((x) => x.t === 'type_parameter')?.c || []).map((x) => Tx(r.c.m, x));
          const as = FF(b, 'subscript');
          ns.forEach((n, i) => {
            if (as[i] && !c.tv.has(n)) {
              const t = annT(k.m, as[i], null, k === c ? null : c.tv);
              if (t.length) {
                c.tv.set(n, t);
              }
            }
          });
        }
      }
    }
    return c.tv;
  };
  const NUM = /^(int|float|complex|Decimal|PositiveInt|NonNegativeInt|PositiveFloat|conint|confloat|condecimal)$/;
  const STR = /^(str|bytes|EmailStr|SecretStr|AnyUrl|HttpUrl|UUID|UUID4|constr|Path|LiteralString)$/;
  const LST =
    /^(List|list|Sequence|Iterable|Iterator|Collection|Set|set|FrozenSet|frozenset|Generator|AsyncGenerator|AsyncIterator|AsyncIterable|MutableSequence|Deque|deque|Page|LimitOffsetPage|QuerySet|ScalarResult|InstrumentedList)$/;
  const DCT = /^(Dict|dict|Mapping|MutableMapping|DefaultDict|defaultdict|OrderedDict|Counter)$/;
  const annT = (m, n, c, tv, d = 0) => {
    if (!n || d > 12) {
      return [];
    }
    const R = (x) => annT(m, x, c, tv, d + 1);
    if (n.t === 'type' || n.t === 'parenthesized_expression') {
      return R(n.c[0]);
    }
    if (n.t === 'none') {
      return [T.none];
    }
    if (n.t === 'string' || n.t === 'concatenated_string') {
      const s = strOf(m, n);
      if (!s || !/^[\w.[\], |"']+$/.test(s)) {
        return [];
      }
      let a = annC.get(m.path + '\n' + s);
      if (!a) {
        const r = parsePy(parser, s);
        a = { m: { ...m, text: s }, n: r?.root.c[0]?.c[0] };
        annC.set(m.path + '\n' + s, a);
      }
      return a.n && a.n.t !== 'string' ? annT(a.m, a.n, c, tv, d + 1) : [];
    }
    if (n.t === 'binary_operator' || n.t === 'union_type') {
      return uni(...n.c.map(R)).filter((x, i, l) => x.k !== 'none' || l.length === 1);
    }
    const sub =
      n.t === 'subscript'
        ? [F(n, 'value'), FF(n, 'subscript').flatMap((x) => (x.t === 'tuple' ? x.c : [x]))]
        : n.t === 'generic_type'
          ? [n.c[0], (n.c[1]?.c || []).map((x) => x)]
          : null;
    if (sub) {
      const h = last(Tx(m, sub[0]));
      const a = sub[1];
      if (
        /^(Optional|Annotated|Final|ClassVar|Required|NotRequired|Awaitable|Coroutine|Mapped|Depends|ReadOnly|InitVar|WriteOnlyMapped|DynamicMapped)$/.test(
          h,
        )
      ) {
        const t = R(h === 'Coroutine' ? a[2] : a[0]).filter((x, i, l) => x.k !== 'none' || l.length === 1);
        return t;
      }
      if (h === 'Union') {
        return uni(...a.map(R)).filter((x, i, l) => x.k !== 'none' || l.length === 1);
      }
      if (h === 'Type' || h === 'type') {
        return R(a[0]).flatMap((x) => (x.k === 'inst' ? [T.cls(x.c)] : []));
      }
      if (LST.test(h)) {
        return [T.lst(R(a[0]).filter((x) => x.k !== 'none'))];
      }
      if (DCT.test(h)) {
        return [T.dct(R(a[a.length - 1]))];
      }
      if (/^(Tuple|tuple)$/.test(h)) {
        return a[1] && Tx(m, a[1]) === '...' ? [T.lst(R(a[0]))] : [T.tup(a.map(R))];
      }
      if (h === 'Literal') {
        return [T.str];
      }
      if (h === 'Callable') {
        return [];
      }
      const b = R(sub[0]);
      return b;
    }
    if (n.t === 'identifier' || n.t === 'attribute' || n.t === 'dotted_name') {
      const t = Tx(m, n);
      if (tv?.has(t)) {
        return tv.get(t);
      }
      const b = refOf(m, n, c);
      if (!b) {
        return [];
      }
      if (b.k === 'cls') {
        return [T.inst(b.c)];
      }
      if (b.k === 'var') {
        if (b.al) {
          return annT(b.m, b.al, null, tv, d + 1);
        }
        const v = b.v;
        if (v && /^(subscript|binary_operator|identifier|attribute|string)$/.test(v.t)) {
          return annT(b.m, v, null, tv, d + 1);
        }
        if (v?.t === 'call') {
          const fn = last(Tx(b.m, F(v, 'function')));
          if (fn === 'NewType') {
            return annT(b.m, F(v, 'arguments')?.c[1], null, tv, d + 1);
          }
          if (fn === 'TypeVar') {
            const bd = F(v, 'arguments')?.c.find(
              (x) => x.t === 'keyword_argument' && Tx(b.m, F(x, 'name')) === 'bound',
            );
            return bd ? annT(b.m, F(bd, 'value'), null, tv, d + 1) : [];
          }
        }
        return [];
      }
      if (b.k === 'ext') {
        const l = last(b.p);
        if (NUM.test(l)) {
          return [T.num];
        }
        if (STR.test(l)) {
          return [T.str];
        }
        if (l === 'bool') {
          return [T.bool];
        }
        if (/^(datetime|date|time|timedelta|Timestamp)$/.test(l)) {
          return [T.dt];
        }
        if (LST.test(l)) {
          return [T.lst([])];
        }
        if (DCT.test(l)) {
          return [T.dct([])];
        }
        if (/^(Any|object|Callable|Self|TypeVar|None|tuple|Tuple|type)$/.test(l)) {
          return l === 'Self' && c ? [T.inst(c)] : [];
        }
        if (/^(pandas|polars)\b.*\bDataFrame$/.test(b.p)) {
          return [T.other('df', '', {})];
        }
        if (/^(pandas|polars)\b.*\bSeries$/.test(b.p)) {
          return [T.other('ser', '', {})];
        }
        return [T.xi(b.p)];
      }
    }
    return [];
  };
  Object.assign(P, {
    annT,
    refOf,
    deref,
    look,
    member,
    mro,
    extBase,
    isA,
    findM,
    attrD,
    subsOf,
    tvOf,
    targets,
    impOf,
    params,
    F,
    FF,
    touch,
    uni,
  });
  Object.assign(cx, { tvOf, annT });
}

/** 関数を、クラスと呼び出し元の範囲ごとの単位に分ける。 */
export function defineUnits(cx) {
  const { P, touch, mk, isA } = cx;

  // ---------- 実行の単位 ----------
  /** 関数を、自分自身のクラス（sc）と、外側の関数（hu）ごとに分けて解析する。継承したメソッドは、呼び出したクラスごとに分ける。 */
  const unit = (f, sc, hu) => {
    if (f.c) {
      if (!sc || !isA(sc, f.c) || !f.slf || f.st) {
        sc = f.c;
      }
    } else {
      sc = hu?.sc || null;
    }
    const key = f.key + (f.c && sc !== f.c ? '@' + sc.own : '') + (hu ? '#' + hu.key : '');
    let u = P.units.get(key);
    if (u) {
      return u;
    }
    const spec = f.c && sc !== f.c;
    u = { key, f, sc, hu, m: f.m, pt: [], pl: [], rt: [], rs: null, env: null, caps: [], inf: blank() };
    if (hu) {
      const vis = new Set();
      for (let h = hu; h; h = h.hu) {
        for (const n of h.f.loc) {
          vis.add(n);
        }
      }
      u.caps = [...f.use].filter((n) => vis.has(n) && !f.loc.has(n));
      if (hu.f.self && f.use.has(hu.f.self)) {
        u.slf = hu.f.self;
      } else if (hu.slf && f.use.has(hu.slf)) {
        u.slf = hu.slf;
      }
      u.caps = u.caps.filter((n) => n !== u.slf);
    }
    const own = spec ? sc.own : f.own;
    const hs = hu ? (hu.key.includes('@') ? '@' + P.units.size : '') : '';
    const sg = `(${[...u.caps, ...f.ps.map((p) => p.n)].map((x) => `Lpy/${x};`).join('')})${OBJ}`;
    u.nc = u.caps.length;
    u.own = own;
    let nm = f.nm.replace('<module>', '$module') + hs.replace(/@/, '$$');
    u.id = `${own}.${nm}${sg}`;
    while (P.byId.has(u.id)) {
      nm += '_';
      u.id = `${own}.${nm}${sg}`;
    }
    P.units.set(key, u);
    P.byId.set(u.id, u);
    touch();
    return u;
  };
  P.unit = unit;
  cx.fr = null;
  P.fr = () => cx.fr;
  const cs = () => {
    const l = cx.fr.cs.slice();
    l.g = cx.fr.g.slice();
    return l;
  };
  P.cs = cs;
  const addT = (l, i, t) => {
    const a = (l[i] ||= []);
    const n = uni(a, t);
    if (n.length !== a.length || n.some((x, j) => x !== a[j])) {
      l[i] = n;
      touch();
    }
  };
  const addAv = (c, n, t) => {
    const a = c.av.get(n) || [];
    const u = uni(a, t);
    if (u.length !== a.length || u.some((x, j) => x !== a[j])) {
      c.av.set(n, u);
      touch();
    }
  };
  P.addAv = addAv;
  const recE = (o) => {
    if (!cx.fr.dry) {
      cx.fr.inf[o.in].push(o.v);
    }
  };
  void recE;
  P.push = (k, v) => {
    if (!cx.fr.dry) {
      cx.fr.inf[k].push(v);
    }
    return v;
  };
  /** 別のモジュール・クラスの範囲で、記録せずに評価する。 */
  const evIn = (m, node, env, sc) => {
    const k = cx.fr;
    if (!node) {
      return mk(UNK);
    }
    cx.fr = {
      u: k?.u && k.u.m === m ? k.u : { m, f: m.init0, caps: [], pl: [], pt: [], sc },
      m,
      env: env || new Map(),
      cs: [],
      g: [],
      inf: blank(),
      dry: 1,
      d: (k?.d || 0) + 1,
      at: new Map(),
    };
    try {
      return cx.fr.d > 12 ? mk(UNK) : cx.ev(node);
    } finally {
      cx.fr = k;
    }
  };
  P.evIn = evIn;
  Object.assign(cx, { unit, cs, addT, addAv, evIn });
}
