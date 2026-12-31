// Python の名前と、定義の対応付け。
import { F, strParts } from './ast.js';
import { last } from './common.js';

/** 関数の中で代入・参照する名前を求める。 */
export function defineScopes(cx) {
  const { P, Tx, impOf } = cx;

  // ---------- 定義の収集 ----------
  const strOf = (m, n) => {
    if (!n || !/string$/.test(n.t)) {
      return null;
    }
    const p = strParts(n, m.text);
    return p.every((x) => typeof x === 'string') ? p.join('') : null;
  };
  P.strOf = strOf;
  const docOf = (m, b) => {
    const s = b?.c[0];
    const d = s?.t === 'expression_statement' && s.c.length === 1 ? strOf(m, s.c[0]) : null;
    return d
      ? d
          .split('\n')
          .map((l) => l.trim())
          .join('\n')
          .trim()
      : '';
  };
  const params = (m, ps) => {
    const o = [];
    let kw = 0;
    for (const c of ps?.c || []) {
      if (c.t === 'identifier') {
        o.push({ n: Tx(m, c), kw });
      } else if (c.t === 'typed_parameter') {
        const x = c.c[0];
        if (x.t === 'list_splat_pattern') {
          o.push({ n: Tx(m, x.c[0]), st: 1 });
          kw = 1;
        } else if (x.t === 'dictionary_splat_pattern') {
          o.push({ n: Tx(m, x.c[0]), st: 2 });
        } else {
          o.push({ n: Tx(m, x), an: F(c, 'type'), kw });
        }
      } else if (c.t === 'default_parameter' || c.t === 'typed_default_parameter') {
        o.push({ n: Tx(m, F(c, 'name')), an: F(c, 'type'), df: F(c, 'value'), kw });
      } else if (c.t === 'list_splat_pattern') {
        if (c.c[0]) {
          o.push({ n: Tx(m, c.c[0]), st: 1 });
        }
        kw = 1;
      } else if (c.t === 'dictionary_splat_pattern') {
        o.push({ n: Tx(m, c.c[0]), st: 2 });
      } else if (c.t === 'keyword_separator') {
        kw = 1;
      } else if (c.t === 'positional_separator') {
        /* 位置だけで渡す引数の区切り */
      }
    }
    return o;
  };
  const targets = (m, n, o) => {
    if (!n) {
      return;
    }
    if (n.t === 'identifier') {
      o.add(Tx(m, n));
    } else if (
      /^(pattern_list|tuple_pattern|list_pattern|list_splat_pattern|tuple|list|expression_list|parenthesized_expression|as_pattern_target)$/.test(
        n.t,
      )
    ) {
      n.c.forEach((c) => targets(m, c, o));
    }
  };
  /** 関数の中で代入する名前と、参照する名前。 */
  const scan = (m, f) => {
    const loc = new Set(f.ps.map((p) => p.n));
    const use = new Set();
    const glo = new Set();
    f.yl = 0;
    f.slf = 0;
    const kids = [];
    const w = (n, top) => {
      if (n !== f.node && n.t === 'function_definition') {
        loc.add(Tx(m, F(n, 'name')));
        kids.push(n);
        return;
      }
      if (n !== f.node && n.t === 'class_definition') {
        loc.add(Tx(m, F(n, 'name')));
        kids.push(n);
        return;
      }
      if (n !== f.node && n.t === 'lambda') {
        kids.push(n);
        return;
      }
      if (n.t === 'assignment' || n.t === 'augmented_assignment') {
        targets(m, F(n, 'left'), loc);
      } else if (n.t === 'for_statement' || n.t === 'for_in_clause') {
        targets(m, F(n, 'left'), loc);
      } else if (n.t === 'named_expression') {
        targets(m, F(n, 'name'), loc);
      } else if (n.t === 'as_pattern') {
        targets(m, F(n, 'alias'), loc);
      } else if (n.t === 'global_statement') {
        n.c.forEach((c) => glo.add(Tx(m, c)));
      } else if (n.t === 'nonlocal_statement') {
        n.c.forEach((c) => glo.add(Tx(m, c)));
      } else if (/^import(_from)?_statement$/.test(n.t)) {
        for (const [k] of impOf(m, n)) {
          loc.add(k);
        }
        return;
      } else if (n.t === 'yield') {
        f.yl = 1;
      }
      if (n.t === 'case_pattern') {
        const h = (z) => {
          if (z.t === 'dotted_name' && z.c.length === 1 && z.p.t !== 'class_pattern') {
            loc.add(Tx(m, z));
          }
          z.c.forEach(h);
        };
        h(n);
        return;
      }
      if (n.t === 'identifier') {
        const p = n.p;
        if (!(p.t === 'attribute' && n.fn === 'attribute') && !(p.t === 'keyword_argument' && n.fn === 'name')) {
          use.add(Tx(m, n));
        }
        return;
      }
      void top;
      n.c.forEach((c) => w(c));
    };
    const b = F(f.node, 'body');
    if (b) {
      w(b, 1);
    }
    for (const p of f.ps) {
      if (p.df && f.lam) {
        w(p.df);
      }
    }
    const deep = (n) => {
      if (
        n.t === 'identifier' &&
        !(n.p.t === 'attribute' && n.fn === 'attribute') &&
        !(n.p.t === 'keyword_argument' && n.fn === 'name')
      ) {
        use.add(Tx(m, n));
      }
      n.c.forEach(deep);
    };
    kids.forEach(deep);
    for (const g of glo) {
      loc.delete(g);
    }
    f.loc = loc;
    f.use = use;
    f.slf = use.has(f.c && f.ps[0]?.n) || use.has('super') || use.has('cls') ? 1 : 0;
    f.kids = kids;
  };
  Object.assign(cx, { strOf, docOf, params, targets, scan });
}

/** クラスと関数の定義を集める。 */
export function collectDefinitions(cx) {
  const { P, Tx, impOf, docOf, params, targets, scan } = cx;

  let nLam = 0;
  const mkFn = (m, node, o) => {
    const lam = node.t === 'lambda';
    const n = lam ? `lambda$${(o.h?.nm || 'm').replace(/\W/g, '_')}$${++nLam}` : Tx(m, F(node, 'name'));
    const f = {
      m,
      node,
      n,
      nm: lam ? n : (o.h && !o.h.mod ? o.h.nm + '$' : '') + n,
      c: o.c || null,
      h: o.h || null,
      lam,
      dec: o.dec || [],
      async: node.o?.includes('async'),
      l: (o.top || node).l,
      nl: (F(node, 'name') || node).l,
      e: node.e,
      own: o.c ? o.c.own : o.h ? o.h.own : m.name,
      doc: lam ? '' : docOf(m, F(node, 'body')),
    };
    const all = params(m, F(node, 'parameters'));
    f.key = f.own + '.' + f.nm;
    for (let i = 2; P.keys.has(f.key); i++) {
      f.nm = f.nm.replace(/\$\$\d+$/, '') + '$$' + i;
      f.key = f.own + '.' + f.nm;
    }
    P.keys.add(f.key);
    f.kd = f.dec.map((d) => last(Tx(m, d.t === 'call' ? F(d, 'function') : d)));
    f.st = f.kd.includes('staticmethod');
    f.cm = f.kd.includes('classmethod') || n === '__new__' || n === '__init_subclass__';
    f.prop = f.kd.some((x) =>
      /^(property|cached_property|hybrid_property|computed_field|cached_classproperty|classproperty)$/.test(x),
    );
    f.setr = f.dec.some((d) => /\.setter$/.test(Tx(m, d)));
    f.abs = f.kd.some((x) => /^abstract/.test(x));
    f.ctx = f.kd.some((x) => /^(async)?contextmanager$/.test(x));
    f.ps = all;
    scan(m, f);
    if (f.c && !f.st && all.length) {
      f.self = all[0].n;
      f.ps = all.slice(1);
    }
    return f;
  };
  P.keys = new Set();
  P.mkFn = mkFn;
  const mkCls = (m, node, o) => {
    const n = Tx(m, F(node, 'name'));
    const c = {
      k: 'C',
      m,
      node,
      n,
      own: (o.c ? o.c.own : m.name) + (o.h ? '/' + o.h.nm.replace(/\$/g, '_') : '') + '/' + n,
      dec: o.dec || [],
      l: (o.top || node).l,
      nl: F(node, 'name').l,
      e: node.e,
      fn: new Map(),
      at: new Map(),
      sub: new Map(),
      av: new Map(),
      doc: docOf(m, F(node, 'body')),
      h: o.h || null,
      bases: [],
      bx: [],
      subs: [],
    };
    for (let i = 2; P.cks.has(c.own); i++) {
      c.own = c.own.replace(/__\d+$/, '') + '__' + i;
    }
    P.cks.add(c.own);
    P.classes.push(c);
    const sup = F(node, 'superclasses');
    c.bn = (sup?.c || []).filter((x) => x.t !== 'keyword_argument');
    c.kw = Object.fromEntries(
      (sup?.c || []).filter((x) => x.t === 'keyword_argument').map((x) => [Tx(m, F(x, 'name')), Tx(m, F(x, 'value'))]),
    );
    let i = 0;
    const body = (b) => {
      for (const s0 of b?.c || []) {
        let s = s0;
        let dec = [];
        if (s.t === 'decorated_definition') {
          dec = s.c.filter((x) => x.t === 'decorator').map((x) => x.c[0]);
          s = F(s, 'definition');
        }
        if (s.t === 'function_definition') {
          const f = mkFn(m, s, { c, dec, top: s0 });
          if (f.setr) {
            (c.set ||= new Map()).set(f.n, f);
          } else if (!f.kd.includes('overload')) {
            c.fn.set(f.n, f);
          }
        } else if (s.t === 'class_definition') {
          const x = mkCls(m, s, { c, dec, top: s0 });
          c.sub.set(x.n, x);
        } else if (s.t === 'expression_statement') {
          const a = s.c[0];
          if (a?.t === 'assignment') {
            const lf = F(a, 'left');
            if (lf?.t === 'identifier') {
              c.at.set(Tx(m, lf), { an: F(a, 'type'), v: F(a, 'right'), l: a.l, e: a.e, i: i++ });
            }
          }
        } else if (s.t === 'if_statement') {
          body(F(s, 'consequence'));
        }
      }
    };
    body(F(node, 'body'));
    return c;
  };
  P.cks = new Set();
  for (const m of P.mods) {
    const def = (n, v) => m.top.set(n, v);
    m.fns = [];
    const top = (b, main) => {
      for (const s0 of b.c) {
        let s = s0;
        let dec = [];
        if (s.t === 'decorated_definition') {
          dec = s.c.filter((x) => x.t === 'decorator').map((x) => x.c[0]);
          s = F(s, 'definition');
        }
        if (s.t === 'function_definition') {
          const f = mkFn(m, s, { dec, top: s0 });
          m.fns.push(f);
          if (!f.kd.includes('overload')) {
            def(f.n, { k: 'fn', f });
          }
        } else if (s.t === 'class_definition') {
          const c = mkCls(m, s, { dec, top: s0 });
          def(c.n, { k: 'cls', c });
        } else if (/^import(_from)?_statement$/.test(s.t)) {
          for (const [n, r] of impOf(m, s)) {
            if (n === '*') {
              m.stars.push(r);
            } else if (!(m.top.has(n) && m.top.get(n).k === 'imp' && main === 2)) {
              def(n, { k: 'imp', r });
            }
          }
        } else if (s.t === 'expression_statement') {
          const a = s.c[0];
          if (a?.t === 'assignment' || a?.t === 'augmented_assignment') {
            const o = new Set();
            targets(m, F(a, 'left'), o);
            for (const n of o) {
              const h = m.top.get(n);
              if (h?.k === 'var') {
                h.re = 1;
              } else if (!h || h.k === 'imp') {
                def(n, {
                  k: 'var',
                  m,
                  n,
                  v: F(a, 'left').t === 'identifier' ? F(a, 'right') : null,
                  an: F(a, 'type'),
                  l: a.l,
                });
              }
            }
          }
        } else if (s.t === 'type_alias_statement') {
          const [a, b2] = s.c;
          if (a && b2) {
            def(Tx(m, a), { k: 'var', m, n: Tx(m, a), v: null, an: null, al: b2, l: s.l });
          }
        } else if (/^(if|try|with|for|while)_statement$/.test(s.t)) {
          const isMain = s.t === 'if_statement' && /__name__/.test(Tx(m, F(s, 'condition')));
          if (isMain) {
            m.main = s.l;
          }
          const w = (n) => {
            for (const c of n.c) {
              if (c.t === 'block') {
                top(c, n.t === 'except_clause' ? 2 : main);
              } else if (/_clause$/.test(c.t)) {
                w(c);
              }
            }
          };
          w(s);
        }
      }
    };
    top(m.ast, 0);
    m.init0 = {
      m,
      mod: 1,
      node: m.ast,
      n: '<module>',
      nm: '<module>',
      own: m.name,
      key: m.name + '.<module>',
      c: null,
      h: null,
      dec: [],
      kd: [],
      ps: [],
      l: 1,
      nl: 1,
      e: m.ast.e,
      doc: docOf(m, m.ast),
      loc: new Set(),
      use: new Set(),
    };
  }
  Object.assign(cx, { mkFn, mkCls });
}

/** 名前と属性が表す定義を求める。 */
export function defineNames(cx) {
  const { P, dirOf, modOf, relMod, modRef, modName } = cx;

  // ---------- 名前の解決 ----------
  const mroC = new Map();
  const mro = (c, g = 0) => {
    if (mroC.has(c)) {
      return mroC.get(c);
    }
    const o = [c];
    if (g < 20) {
      for (const b of c.bases || []) {
        for (const x of mro(b, g + 1)) {
          const i = o.indexOf(x);
          if (i >= 0) {
            o.splice(i, 1);
          }
          o.push(x);
        }
      }
    }
    if (P.based) {
      mroC.set(c, o);
    }
    return o;
  };
  const B = (k, o) => ({ k, ...o });
  const looking = new Set();
  const look = (m, n, d = 0) => {
    // モジュールの名前 → 定義
    const b = m.top.get(n);
    if (b) {
      return b.k === 'imp' ? impB(m, b, d) : b;
    }
    if (d > 8) {
      return null;
    }
    const ck = m.path + '\n' + n;
    if (looking.has(ck)) {
      return null;
    }
    looking.add(ck);
    try {
      for (const r of m.stars) {
        const f = modRef(r.mod, m);
        if (f?.f && modOf.has(f.f.path)) {
          const x = look(modOf.get(f.f.path), n, d + 1);
          if (x) {
            return x;
          }
        } else if (!f) {
          const p = modName(r.mod);
          if (/^(flet|tkinter|streamlit|sqlalchemy|django|tortoise)/.test(p)) {
            return B('ext', { p: p + '.' + n });
          }
        }
      }
    } finally {
      looking.delete(ck);
    }
    return null;
  };
  const impB = (m, b, d = 0) => {
    if (b.to !== undefined) {
      return b.to;
    }
    b.to = null;
    const r = b.r;
    const f = modRef(r.mod, m);
    let o = null;
    if (!r.x) {
      o = f ? (f.f ? B('mod', { m: modOf.get(f.f.path) }) : B('pkg', { d: f.d })) : B('ext', { p: modName(r.mod) });
    } else if (!f) {
      o = typeof r.mod === 'string' ? B('ext', { p: r.mod + '.' + r.x }) : null;
    } else {
      o = (f.f && d < 9 ? look(modOf.get(f.f.path), r.x, d + 1) : null) || subMod(f, r.x) || (f.f ? null : null);
    }
    b.to = o;
    return o;
  };
  const subMod = (f, x) => {
    const d = f.d || (f.f && /__init__\.py$/.test(f.f.path) ? dirOf(f.f.path) : null);
    if (d === null) {
      return null;
    }
    const r = relMod(d, x);
    return r ? (r.f ? B('mod', { m: modOf.get(r.f.path) }) : B('pkg', { d: r.d })) : null;
  };
  /** 定義の属性。 */
  const member = (b, n) => {
    if (!b) {
      return null;
    }
    if (b.k === 'mod') {
      return look(b.m, n) || subMod({ f: { path: b.m.path } }, n);
    }
    if (b.k === 'pkg') {
      return subMod({ d: b.d }, n);
    }
    if (b.k === 'ext' || b.k === 'xi') {
      return B('ext', { p: b.p + '.' + n });
    }
    if (b.k === 'cls') {
      for (const c of mro(b.c)) {
        if (c.sub.has(n)) {
          return B('cls', { c: c.sub.get(n) });
        }
        if (c.fn.has(n)) {
          return B('fn', { f: c.fn.get(n) });
        }
        if (c.at.has(n)) {
          return B('var', { m: c.m, n, v: c.at.get(n).v, an: c.at.get(n).an, c });
        }
      }
    }
    if (b.k === 'var') {
      const r = b.v && cx.refOf(b.m, b.v);
      return r ? member(r, n) : null;
    }
    return null;
  };
  Object.assign(cx, { mroC, mro, B, look, impB, member });
}

/** 継承元・デコレーター・型ヒントの式が表す定義を求める。 */
export function defineReferences(cx) {
  const { P, Tx, mroC, mro, B, look, member } = cx;

  /** 評価せずに、式が表す定義を求める（継承元・デコレーター・型ヒントで使う）。 */
  const refing = new Set();
  const refOf = (m, n, c) => {
    if (!n || refing.has(n)) {
      return null;
    }
    refing.add(n);
    try {
      if (n.t === 'identifier' || n.t === 'dotted_name') {
        const l = Tx(m, n).split('.');
        let b = null;
        for (let k = c; k && !b; k = null) {
          b = k.sub.has(l[0]) ? B('cls', { c: k.sub.get(l[0]) }) : null;
        }
        b ||= look(m, l[0]);
        if (!b && c?.h) {
          const u = [...P.units.values()].find((x) => x.f === c.h);
          const v = u?.env?.get(l[0])?.t[0];
          if (v?.k === 'cls') {
            b = B('cls', { c: v.c });
          }
        }
        if (!b) {
          return l.length === 1 ? B('ext', { p: 'builtins.' + l[0] }) : null;
        }
        for (const x of l.slice(1)) {
          b = member(b, x);
        }
        return b;
      }
      if (n.t === 'attribute') {
        return member(refOf(m, F(n, 'object'), c), Tx(m, F(n, 'attribute')));
      }
      if (n.t === 'subscript') {
        return refOf(m, F(n, 'value'), c);
      }
      if (n.t === 'call') {
        const f = refOf(m, F(n, 'function'), c);
        const r = f?.k === 'var' && f.v ? refOf(f.m, f.v) : f;
        return r?.k === 'cls' ? B('inst', { c: r.c }) : r?.k === 'ext' || r?.k === 'xi' ? B('xi', { p: r.p }) : null;
      }
      if (n.t === 'type' || n.t === 'parenthesized_expression') {
        return refOf(m, n.c[0], c);
      }
      return null;
    } finally {
      refing.delete(n);
    }
  };
  cx.refOf = refOf;
  const deref = (b, d = 0) => (b?.k === 'var' && b.v && d < 5 ? deref(refOf(b.m, b.v, b.c), d + 1) : b);
  /** SQLAlchemy(model_class=…) で指定した継承元。 */
  P.sqlaBase = () => {
    if (P.sqb !== undefined) {
      return P.sqb;
    }
    P.sqb = null;
    for (const m of P.mods) {
      for (const b of m.top.values()) {
        if (b.k === 'var' && b.v?.t === 'call' && /SQLAlchemy$/.test(Tx(m, F(b.v, 'function')))) {
          const k = (F(b.v, 'arguments')?.c || []).find(
            (x) => x.t === 'keyword_argument' && Tx(m, F(x, 'name')) === 'model_class',
          );
          if (k) {
            P.sqb = deref(refOf(m, F(k, 'value')));
          }
        }
      }
    }
    return P.sqb;
  };
  for (const c of P.classes) {
    for (const b of c.bn) {
      let r = deref(refOf(c.m, b, null));
      if (r?.k === 'ext' && /SQLAlchemy\.Model$/.test(r.p)) {
        c.bx.push(r.p);
        r = P.sqlaBase();
        if (r?.c === c) {
          r = null;
        }
      }
      if (r?.k === 'cls' && r.c !== c) {
        c.bases.push(r.c);
        r.c.subs.push(c);
      } else if (r?.p) {
        c.bx.push(r.p);
      }
    }
  }
  P.based = 1;
  mroC.clear();
  const extBase = (c, re) => mro(c).some((x) => x.bx.some((p) => re.test(p)));
  const isA = (c, b) => mro(c).includes(b);
  const findM = (c, n, after) => {
    let on = !after;
    for (const x of mro(c)) {
      if (on && x.fn.has(n)) {
        return x.fn.get(n);
      }
      if (x === after) {
        on = true;
      }
    }
    return null;
  };
  const attrD = (c, n) => {
    for (const x of mro(c)) {
      if (x.at.has(n)) {
        return { ...x.at.get(n), c: x };
      }
    }
    return null;
  };
  const subsOf = (c, o = [], g = 0) => {
    if (g < 12) {
      for (const s of c.subs) {
        if (!o.includes(s)) {
          o.push(s);
          subsOf(s, o, g + 1);
        }
      }
    }
    return o;
  };
  for (const c of P.classes) {
    c.enum = extBase(c, /(^|\.)(Str|Int|Int)?(Enum|Flag)$|\.(TextChoices|IntegerChoices|Choices)$/) ? 1 : 0;
    c.data =
      c.dec.some((d) => /(^|\.)(dataclass|dataclass_json|define|attrs|attr\.s|frozen)\b/.test(Tx(c.m, d))) ||
      extBase(c, /(^|\.)(BaseModel|SQLModel|BaseSettings|NamedTuple|TypedDict|Struct|RootModel|Schema)$/)
        ? 1
        : 0;
  }
  Object.assign(cx, { deref, extBase, isA, findM, attrD, subsOf });
}
