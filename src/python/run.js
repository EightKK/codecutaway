// Python の文と定義を順に解釈する。
import { F, FF } from './ast.js';
import { Cn, UNK, blank, cmp, el, ix, uni } from './common.js';

/** 1つの単位を解析する。 */
export function defineRun(cx) {
  const { T, P, touch, mk, isA, tvOf, annT, evIn } = cx;

  /** 最後の回は、呼び出し先を特定できた件数を、関数ごとにも集計する。 */
  const run = (u) => {
    if (!P.emit) {
      run0(u);
      return;
    }
    const b = { ...P.stat };
    run0(u);
    u.cnt = {};
    for (const k in b) {
      u.cnt[k] = P.stat[k] - b[k];
    }
  };
  const run0 = (u) => {
    const f = u.f;
    const m = f.m;
    const inf = (u.inf = blank());
    cx.fr = { u, m, env: new Map(), cs: [], g: [], inf, dead: 0, at: new Map(), sc: u.sc, d: 0 };
    u.env = cx.fr.env;
    u.q = null;
    u.rk = null;
    u.rn = null;
    try {
      if (f.mod) {
        cx.block(m.ast.c);
        return;
      }
      const tv = tvOf(u.sc);
      cx.fr.tv = tv;
      u.caps.forEach((n, i) => {
        let v = null;
        for (let h = u.hu; h && !v; h = h.hu) {
          v = h.env?.get(n);
        }
        cx.fr.env.set(n, mk({ k: 'p', i, n }, v?.t || [], v?.items ? { items: v.items } : {}));
      });
      if (f.self) {
        cx.fr.env.set(
          f.self,
          mk(f.cm ? { k: 'cls', o: u.sc.own } : { k: 'this' }, [
            f.cm ? T.cls(u.sc) : T.inst(u.sc, f.n === '__init__' ? 'new' : u.so?.size === 1 ? [...u.so][0] : ''),
          ]),
        );
      }
      if (u.slf) {
        let h = u.hu;
        while (h && !h.f.self) {
          h = h.hu;
        }
        if (h) {
          cx.fr.env.set(u.slf, mk({ k: 'this' }, [T.inst(h.sc)]));
        }
      }
      f.ps.forEach((p, j) => {
        const i = j + u.nc;
        const e = { k: 'p', i, n: p.n };
        let t = p.an ? annT(m, p.an, f.c, tv) : [];
        if (p.st) {
          cx.fr.env.set(
            p.n,
            mk(e, p.st === 1 ? (u.pt[i]?.length ? u.pt[i] : [T.lst([])]) : [T.dct(u.pt[i] || [])], {
              sp: 1,
              ...(p.st === 2 && u.pkv?.size
                ? { kv: new Map([...u.pkv].map(([k, t]) => [k, mk({ k: 'f', o: '', n: k, r: e }, t)])) }
                : {}),
            }),
          );
          return;
        }
        const o = u.pt[i] || [];
        const ann = t;
        t = t.length
          ? o.some((x) => x.k === 'inst' && t.some((y) => y.k === 'inst' && y.c !== x.c && isA(x.c, y.c))) ||
            t.every((x) => x.k === 'xi' || x.k === 'dct' || x.k === 'lst') ||
            o.some((x) => x.k === 'inst' && x.o)
            ? uni(
                o.filter((x) => x.k !== 'none' && !(x.k === 'inst' && !x.o && t.includes(x))),
                t,
              )
            : t
          : o;
        if (p.df && !t.length) {
          t = evIn(m, p.df).t.filter((x) => x.k !== 'none' && x.k !== 'ext');
        }
        const v =
          P.param?.(u, p, j, ann) ||
          mk(
            e,
            t.filter((x, q, l) => x.k !== 'none' || l.length === 1),
          );
        cx.fr.env.set(p.n, v);
      });
      if (f.lam) {
        const v = cx.ev(F(f.node, 'body'));
        inf.rets.push({ e: v.e, c: [] });
        retT(u, v);
        return;
      }
      cx.block(F(f.node, 'body').c);
      if (!cx.fr.dead) {
        (inf.gret ||= []).push(cx.fr.g.slice());
      }
      inf.gcs = null;
      cx.fr.flush?.();
    } finally {
      if (f.mod) {
        m.env = cx.fr.env;
      }
      u.env = cx.fr.env;
      cx.fr = null;
    }
  };
  const retT = (u, v) => {
    const t = v.t.filter((x) => !(x.k === 'ext' && /^builtins\.(NotImplemented|Ellipsis)/.test(x.p)));
    const n = uni(u.rt, t);
    if (n.length !== u.rt.length || n.some((x, i) => x !== u.rt[i])) {
      u.rt = n;
      touch();
    }
  };

  /** ソースのない標準の処理を、仮の関数として記録する。 */
  P.virtRun = (u, cb) => {
    const k = cx.fr;
    u.inf = blank();
    cx.fr = {
      u,
      m: u.m,
      env: new Map([['self', mk({ k: 'this' }, [T.inst(u.sc)])]]),
      cs: [],
      g: [],
      inf: u.inf,
      dead: 0,
      at: new Map(),
      sc: u.sc,
      d: 0,
    };
    try {
      cb();
    } finally {
      cx.fr = k;
    }
    P.byId.set(u.id, u);
  };
  Object.assign(cx, { run, retT });
}

/** 分岐の条件と、値の合流を扱う。 */
export function defineConditions(cx) {
  const { P, touch, Tx, targets } = cx;

  // ---------- 文 ----------
  const snap = () => ({ env: new Map(cx.fr.env), cs: cx.fr.cs.length, g: cx.fr.g.slice() });
  const mergeV = (a, b, c) => {
    if (a === b) {
      return a;
    }
    if (!a || !b) {
      return a || b;
    }
    if (a.e === b.e) {
      return { ...a, t: uni(a.t, b.t) };
    }
    const o = { e: { k: 'alt', c: c || null, a: [a.e, b.e] }, t: uni(a.t, b.t) };
    const it = a.items && b.items ? (a.items.length >= b.items.length ? a : b) : a.items ? a : b.items ? b : null;
    if (it) {
      o.items = it.items;
      if (it.dyn) {
        o.dyn = 1;
      }
    }
    if (a.kv || b.kv) {
      o.kv = new Map([...(b.kv || []), ...(a.kv || [])]);
    }
    if (a.last || b.last) {
      o.last = a.last || b.last;
    }
    if (a.part || b.part) {
      o.part = a.part || b.part;
    }
    return o;
  };
  const merge = (a, b, c) => {
    const o = new Map();
    for (const [k, v] of a) {
      o.set(k, mergeV(v, b.get(k), c));
    }
    for (const [k, v] of b) {
      if (!o.has(k)) {
        o.set(k, v);
      }
    }
    return o;
  };
  /** 真偽の判定。 */
  const truth = (v) => {
    const e = v.e;
    if (!e) {
      return UNK;
    }
    if (/^(cmp|and|or|not|is|case)$/.test(e.k) || v.t.some((x) => x.k === 'bool' || x.k === 'cnd')) {
      return e;
    }
    if (e.k === 'c') {
      return Cn(!!e.v);
    }
    if (v.t.some((x) => /^(lst|dct|rows|dj|tup)$/.test(x.k)) && !v.t.some((x) => x.k === 'none')) {
      return { k: 'not', a: { k: 'x', o: 'java/util/Collection', n: 'isEmpty', r: e, a: [] } };
    }
    if (e.k === 'm' && !v.t.length) {
      return e;
    }
    return cmp('!=', e, Cn(null));
  };
  const neg = (e) => (e.k === 'not' ? e.a : { k: 'not', a: e });
  P.truth = truth;
  P.neg = neg;
  const cond = (n) => {
    // 条件として評価する
    if (n.t === 'comparison_operator' && /__name__/.test(Tx(cx.fr.m, n))) {
      return Cn(true);
    }
    if (n.t === 'parenthesized_expression') {
      return cond(n.c[0]);
    }
    if (n.t === 'not_operator') {
      return neg(cond(F(n, 'argument') || n.c[0]));
    }
    if (n.t === 'boolean_operator') {
      const a = cond(F(n, 'left'));
      const k = cx.fr.cs.length;
      cx.fr.cs.push({ c: n.o[0] === 'and' ? a : neg(a) });
      const b = cond(F(n, 'right'));
      cx.fr.cs.length = k;
      const j = n.o[0];
      return { k: j, a: [...(a.k === j ? a.a : [a]), ...(b.k === j ? b.a : [b])] };
    }
    return truth(cx.ev(n));
  };
  P.cond = cond;
  const block = (l) => {
    for (const s of l) {
      if (cx.fr.dead) {
        break;
      }
      cx.stmt(s);
    }
  };
  cx.block = block;
  const branch = (body, c, base) => {
    cx.fr.env = new Map(base.env);
    cx.fr.cs.length = base.cs;
    cx.fr.g = base.g.slice();
    cx.fr.dead = 0;
    for (const x of c) {
      cx.fr.cs.push({ c: x });
    }
    if (body) {
      block(body.c);
    }
    return { env: cx.fr.env, dead: cx.fr.dead, g: cx.fr.g };
  };
  const loopVars = (m, n) => {
    if (n.lv) {
      return n.lv;
    }
    const o = new Set();
    const w = (x) => {
      if (x !== n && isDef(x)) {
        return;
      }
      if (x.t === 'assignment' || x.t === 'augmented_assignment') {
        targets(m, F(x, 'left'), o);
      } else if (x.t === 'for_statement') {
        targets(m, F(x, 'left'), o);
      } else if (x.t === 'named_expression') {
        targets(m, F(x, 'name'), o);
      }
      x.c.forEach(w);
    };
    w(F(n, 'body'));
    return (n.lv = o);
  };
  const isDef = (n) => /^(function_definition|class_definition|lambda)$/.test(n.t);
  const loop = (n, bind) => {
    const base = snap();
    const ph = new Map();
    n.lt ||= new Map();
    for (const k of loopVars(cx.fr.m, n)) {
      const v = cx.fr.env.get(k);
      if (!v) {
        continue;
      }
      const e = { k: 'alt', c: null, a: [v.e], phi: 1 };
      const t = uni(v.t, n.lt.get(k));
      ph.set(k, [e, v]);
      cx.fr.env.set(k, { ...v, e, t });
    }
    bind();
    const dk = cx.fr.dead;
    block(F(n, 'body').c);
    void dk;
    cx.fr.dead = 0;
    for (const [k, [e, v]] of ph) {
      const w = cx.fr.env.get(k);
      if (w && w.e !== e) {
        e.a.push(w.e);
        const t = uni(v.t, w.t);
        const o = n.lt.get(k) || [];
        if (t.length !== o.length) {
          n.lt.set(k, t);
          touch();
        }
        cx.fr.env.set(k, { ...w, t, e });
      } else {
        cx.fr.env.set(k, { ...(w || v), e: v.e });
      }
    }
    cx.fr.cs.length = base.cs;
    cx.fr.g = base.g;
    const a = n.c.find((x) => x.t === 'else_clause');
    if (a) {
      block(F(a, 'body')?.c || []);
    }
  };
  Object.assign(cx, { snap, mergeV, merge, truth, neg, cond, branch, loop });
}

/** 代入を扱う。 */
export function defineAssign(cx) {
  const { T, P, mk, Tx, mro, unit, cs, addAv } = cx;

  const assign = (n, v, aug) => {
    const m = cx.fr.m;
    if (!n) {
      return;
    }
    if (n.t === 'identifier') {
      const k = Tx(m, n);
      if (v.t.some((x) => x.k === 'dj' || x.k === 'df') && !aug) {
        v = { ...v };
      }
      cx.fr.env.set(k, v);
      cx.fr.at.delete(k);
      return;
    }
    if (n.t === 'attribute') {
      const o = cx.ev(F(n, 'object'));
      const a = Tx(m, F(n, 'attribute'));
      setAttr(o, a, v, n, aug);
      cx.fr.at.set(Tx(m, n), v);
      return;
    }
    if (n.t === 'subscript') {
      const o = cx.ev(F(n, 'value'));
      const s = FF(n, 'subscript');
      const k = s.length === 1 ? cx.ev(s[0]) : mk(UNK);
      if (P.setItem?.(o, k, v, n, s)) {
        return;
      }
      if (k.e.k === 'c' && typeof k.e.v === 'string') {
        (o.kv ||= new Map()).set(k.e.v, v);
      } else if (o.items && k.e.k === 'c') {
        o.items[k.e.v] = v;
      }
      P.push('muts', { r: o.e, k: 'put', a: [k.e, v.e], l: n.l, c: cs() });
      return;
    }
    if (/^(pattern_list|tuple_pattern|list_pattern|tuple|list)$/.test(n.t)) {
      n.c.forEach((c, i) => {
        if (c.t === 'list_splat_pattern') {
          assign(c.c[0], mk(v.e, [T.lst(v.t.flatMap((x) => (x.k === 'lst' ? x.l : [])))]));
          return;
        }
        assign(c, item(v, i, n.c.length));
      });
      return;
    }
    if (n.t === 'parenthesized_expression' || n.t === 'as_pattern_target' || n.t === 'list_splat_pattern') {
      assign(n.c[0], v);
    }
  };
  P.assign = assign;
  /** 組・行などの i 番目の要素。 */
  const item = (v, i, n) => {
    if (v.items && !v.dyn && v.items[i < 0 ? v.items.length + i : i]) {
      return v.items[i < 0 ? v.items.length + i : i];
    }
    const t = [];
    for (const x of v.t) {
      if (x.k === 'tup') {
        t.push(...(x.l[i < 0 ? x.l.length + i : i] || []));
      } else if (x.k === 'lst') {
        t.push(...x.l);
      } else if (x.k === 'rows') {
        const y = cx.elOf(v);
        return y;
      }
    }
    void n;
    return mk(
      v.t.some((x) => x.k === 'lst' || x.k === 'dj') && !v.t.some((x) => x.k === 'tup') ? el(v.e) : ix(i, v.e),
      uni(t),
    );
  };
  P.item = item;
  const setAttr = (o, a, v, n, aug) => {
    const c0 = cs();
    const self = o.e.k === 'this' || o.e.k === 'cls';
    if (P.setCtl?.(o, a, v, n)) {
      return;
    }
    let done = 0;
    for (const t of o.t) {
      if (t.k === 'inst' || t.k === 'cls') {
        const c = t.c;
        if (P.setCol?.(o, t, a, v, n)) {
          done = 1;
          continue;
        }
        const s = findSet(c, a);
        if (s) {
          cx.callU([unit(s, c, null)], o, [v], new Map(), n);
          done = 1;
          continue;
        }
        addAv(
          c,
          a,
          v.t.filter((x) => x.k !== 'none'),
        );
        (c.avx ||= new Map()).set(a, (c.avx.get(a) || []).concat([]).slice(0, 3));
      }
    }
    if (done) {
      return;
    }
    if (self && cx.fr.u.f.n === '__init__' && !cx.fr.u.f.h) {
      (cx.fr.inf.flds[a] ||= []).push({ e: v.e, c: c0 });
      (cx.fr.u.fv ||= new Map()).set(a, v);
    } else {
      P.push('muts', { r: o.e, k: 'fld', q: a, a: [v.e], l: n.l, c: c0 });
    }
    void aug;
  };
  const findSet = (c, n) => {
    for (const x of mro(c)) {
      if (x.set?.has(n)) {
        return x.set.get(n);
      }
    }
    return null;
  };
  const raiseG = (e) => {
    cx.fr.g.push({ c: e });
  };
  Object.assign(cx, { assign, setAttr, item, findSet, raiseG });
}

/** 文を解析する。 */
export function defineStatements(cx) {
  const { P, mk, NONE, Tx, impOf, impB, annT, cs, block, retT, snap, merge, neg, cond, branch, loop, assign, raiseG } =
    cx;

  const stmt = (n) => {
    const m = cx.fr.m;
    switch (n.t) {
      case 'expression_statement': {
        for (const x of n.c) {
          if (x.t === 'assignment') {
            cx.asg(x);
          } else if (x.t === 'augmented_assignment') {
            cx.aug(x);
          } else if (x.t !== 'string') {
            cx.ev(x);
          }
        }
        return;
      }
      case 'return_statement': {
        const v = n.c[0] ? cx.ev(n.c[0]) : NONE();
        P.used?.(v);
        cx.fr.inf.rets.push({ e: v.e, c: cs() });
        (cx.fr.inf.gret ||= []).push(cx.fr.g.slice());
        retT(cx.fr.u, v);
        if (n.c[0]) {
          const s = cx.strs(v);
          if (s && s.length < 9 && s.some((x) => x !== cx.HOLE)) {
            cx.fr.u.rs = cx.uniq([...(cx.fr.u.rs || []), ...s]).slice(0, 12);
          }
          if (v.kv) {
            cx.fr.u.rk = v;
          }
          if (v.items && !cx.fr.u.rk) {
            cx.fr.u.ri = v;
          }
          if (v.part) {
            cx.fr.u.rn = v;
          }
          if (v.router) {
            cx.fr.u.rv = v;
          }
        }
        cx.fr.dead = 'r';
        return;
      }
      case 'raise_statement':
        if (n.c[0]) {
          cx.ev(n.c[0]);
        }
        cx.fr.dead = 'x';
        return;
      case 'continue_statement':
      case 'break_statement':
        cx.fr.dead = 'c';
        return;
      case 'if_statement':
        ifs(n, F(n, 'condition'), F(n, 'consequence'), FF(n, 'alternative'));
        return;
      case 'for_statement': {
        const it = cx.ev(F(n, 'right'));
        P.used?.(it);
        loop(n, () => {
          cx.fr.cs.push({ c: null, loop: 1 });
          assign(F(n, 'left'), cx.elOf(it));
        });
        return;
      }
      case 'while_statement': {
        const c = cond(F(n, 'condition'));
        loop(n, () => {
          cx.fr.cs.push(c.k === 'c' ? { c: null, loop: 1 } : { c });
        });
        return;
      }
      case 'with_statement': {
        const k = cx.fr.cs.length;
        const its = n.c.find((x) => x.t === 'with_clause')?.c || [];
        const o = [];
        for (const w of its) {
          const a = F(w, 'value') || w.c[0] || w;
          const v = a.t === 'as_pattern' ? cx.ev(a.c[0]) : cx.ev(a);
          const x = cx.enter(v, n, a);
          o.push([v, a]);
          if (a.t === 'as_pattern') {
            assign(F(a, 'alias') || a.c[1], x);
          }
        }
        block(F(n, 'body').c);
        for (const [v, a] of o) {
          P.leave?.(v, n, a);
        }
        cx.fr.cs.length = k;
        return;
      }
      case 'try_statement': {
        const b = snap();
        block(F(n, 'body').c);
        let e = { env: cx.fr.env, dead: cx.fr.dead, g: cx.fr.g };
        const el = n.c.find((x) => x.t === 'else_clause');
        if (el && !cx.fr.dead) {
          block(F(el, 'body').c);
          e = { env: cx.fr.env, dead: cx.fr.dead, g: cx.fr.g };
        }
        const mid = merge(e.env, b.env);
        for (const h of n.c.filter((x) => /^except/.test(x.t))) {
          cx.fr.env = new Map(mid);
          cx.fr.cs.length = b.cs;
          cx.fr.g = b.g.slice();
          cx.fr.dead = 0;
          const as = h.c.find((x) => x.t === 'as_pattern');
          if (as) {
            const t = annT(m, as.c[0], null);
            assign(F(as, 'alias'), mk({ k: 'ses', n: '', lb: '発生した例外' }, t));
          }
          cx.fr.cs.push({
            c: {
              k: 'ses',
              n:
                Tx(
                  m,
                  h.c.find((x) => x.t !== 'block'),
                )?.replace(/\s+as\s+\w+$/, '') || '内容',
              lb: '例外',
            },
            loop: 1,
          });
          block(h.c.find((x) => x.t === 'block')?.c || []);
          cx.fr.cs.length = b.cs;
          if (!cx.fr.dead) {
            e = e.dead
              ? { env: cx.fr.env, dead: 0, g: b.g.slice() }
              : { env: merge(e.env, cx.fr.env), dead: 0, g: e.g };
          }
        }
        cx.fr.env = e.env;
        cx.fr.dead = e.dead;
        cx.fr.g = e.g;
        const fi = n.c.find((x) => x.t === 'finally_clause');
        if (fi) {
          const d = cx.fr.dead;
          cx.fr.dead = 0;
          block(fi.c.find((x) => x.t === 'block')?.c || []);
          cx.fr.dead = cx.fr.dead || d;
        }
        return;
      }
      case 'match_statement': {
        const v = cx.ev(F(n, 'subject'));
        const base = snap();
        let out = null;
        let no = [];
        let open = true;
        for (const c of F(n, 'body').c) {
          if (c.t !== 'case_clause') {
            continue;
          }
          const ps = c.c.filter((x) => x.t === 'case_pattern');
          const g = F(c, 'guard');
          const e = cx.pat(ps[0], v);
          cx.fr.env = new Map(base.env);
          cx.fr.cs.length = base.cs;
          cx.fr.g = base.g.slice();
          cx.fr.dead = 0;
          for (const x of no) {
            cx.fr.cs.push({ c: neg(x) });
          }
          if (e.c) {
            cx.fr.cs.push({ c: e.c });
          }
          for (const [k, x] of e.b) {
            cx.fr.env.set(k, x);
          }
          if (g) {
            cx.fr.cs.push({ c: cond(g.c[0] || g) });
          }
          block(F(c, 'consequence').c);
          if (!cx.fr.dead) {
            out = out ? merge(out, cx.fr.env) : cx.fr.env;
          }
          if (e.c) {
            if (!g) {
              no.push(e.c);
            }
          } else if (!g) {
            open = false;
            break;
          }
        }
        if (open) {
          out = out ? merge(out, base.env) : base.env;
        }
        cx.fr.env = out || base.env;
        cx.fr.dead = out ? 0 : 'r';
        cx.fr.cs.length = base.cs;
        cx.fr.g = base.g;
        return;
      }
      case 'assert_statement': {
        const c = cond(n.c[0]);
        if (c.k !== 'c') {
          raiseG(c);
        }
        return;
      }
      case 'delete_statement':
        for (const x of n.c) {
          const t = x.t === 'expression_list' ? x.c : [x];
          for (const y of t) {
            if (y.t === 'identifier') {
              cx.fr.env.delete(Tx(m, y));
            } else if (y.t === 'subscript') {
              const o = cx.ev(F(y, 'value'));
              const k = cx.ev(FF(y, 'subscript')[0]);
              if (k.e.k === 'c') {
                o.kv?.delete(k.e.v);
              }
            }
          }
        }
        return;
      case 'import_statement':
      case 'import_from_statement':
        if (!cx.fr.u.f.mod) {
          for (const [k, r] of impOf(m, n)) {
            if (k !== '*') {
              const b = impB(m, { r });
              if (b) {
                cx.fr.env.set(k, cx.ofB(b));
              }
            }
          }
        }
        return;
      case 'function_definition':
        cx.defn(n, [], n);
        return;
      case 'class_definition':
        cx.clsDef(n, [], n);
        return;
      case 'decorated_definition': {
        const d = n.c.filter((x) => x.t === 'decorator').map((x) => x.c[0]);
        const y = F(n, 'definition');
        if (y.t === 'function_definition') {
          cx.defn(y, d, n);
        } else {
          cx.clsDef(y, d, n);
        }
        return;
      }
      case 'block':
        block(n.c);
        return;
      default:
        return;
    }
  };
  cx.stmt = stmt;
  const ifs = (n, cn, body, alt) => {
    const c = cond(cn);
    const base = snap();
    const a = branch(body, c.k === 'c' ? [] : [c], base);
    let b;
    const k = cx.fr.cs.length;
    void k;
    cx.fr.env = new Map(base.env);
    cx.fr.cs.length = base.cs;
    cx.fr.g = base.g.slice();
    cx.fr.dead = 0;
    if (c.k !== 'c') {
      cx.fr.cs.push({ c: neg(c) });
    }
    cx.narrow(cn, true);
    if (alt.length) {
      const x = alt[0];
      if (x.t === 'elif_clause') {
        ifs(x, F(x, 'condition'), F(x, 'consequence'), alt.slice(1));
      } else {
        block(F(x, 'body')?.c || []);
      }
    }
    b = { env: cx.fr.env, dead: cx.fr.dead, g: cx.fr.g, cs: cx.fr.cs.slice(base.cs) };
    cx.fr.cs.length = base.cs;
    cx.fr.g = base.g.slice();
    if (a.dead && b.dead) {
      cx.fr.env = merge(a.env, b.env, c);
      cx.fr.dead = a.dead === 'x' ? b.dead : a.dead;
      return;
    }
    cx.fr.dead = 0;
    if (a.dead) {
      cx.fr.env = b.env;
      cx.fr.g = b.g;
      if (c.k !== 'c') {
        if (a.dead === 'x') {
          raiseG(neg(c));
        } else {
          cx.fr.cs.push(...b.cs);
        }
      }
    } else if (b.dead) {
      cx.fr.env = a.env;
      cx.fr.g = a.g;
      if (c.k !== 'c') {
        if (b.dead === 'x') {
          raiseG(c);
        } else {
          cx.fr.cs.push({ c });
        }
      }
    } else {
      cx.fr.env = merge(a.env, b.env, c.k === 'c' ? null : c);
    }
  };
}

/** パターン・代入・関数とクラスの定義を扱う。 */
export function defineDefinitions(cx) {
  const { T, P, touch, mk, Tx, mkFn, mkCls, mroC, refOf, annT, unit, cs, assign } = cx;

  const narrow = () => {};
  cx.narrow = narrow;
  const pat = (p, v) => {
    const b = [];
    const m = cx.fr.m;
    const go = (x, y) => {
      if (!x) {
        return null;
      }
      if (x.t === 'case_pattern') {
        if (!x.c.length) {
          return Tx(m, x) === '_' ? null : cmp('==', y.e, Cn(Tx(m, x)));
        }
        return go(x.c[0], y);
      }
      if (x.t === 'union_pattern') {
        const l = x.c.map((z) => go(z, y));
        return l.includes(null) ? null : { k: 'or', a: l };
      }
      if (x.t === 'dotted_name') {
        if (x.c.length === 1) {
          if (Tx(m, x) !== '_') {
            b.push([Tx(m, x), y]);
          }
          return null;
        }
        const r = cx.ofB(refOf(m, x));
        return cmp('==', y.e, r.e);
      }
      if (x.t === 'class_pattern') {
        const c = annT(m, x.c[0], null)[0];
        return { k: 'is', o: c?.c?.own || Tx(m, x.c[0]), a: y.e };
      }
      if (x.t === 'as_pattern') {
        const r = go(x.c[0], y);
        b.push([Tx(m, x.c[1]), y]);
        return r;
      }
      if (/string|integer|float|true|false|none/.test(x.t)) {
        return cmp('==', y.e, cx.ev(x).e);
      }
      return { k: 'x', o: 'sql', n: '「' + Tx(m, x).slice(0, 40) + '」に一致', r: null, a: [] };
    };
    const c = go(p, v);
    return { c, b };
  };
  cx.pat = pat;
  const asg = (n) => {
    const l = F(n, 'left');
    const r = F(n, 'right');
    const an = F(n, 'type');
    if (!r) {
      if (an && l.t === 'identifier' && !cx.fr.env.has(Tx(cx.fr.m, l))) {
        cx.fr.env.set(Tx(cx.fr.m, l), mk(UNK, annT(cx.fr.m, an, cx.fr.sc, cx.fr.tv)));
      }
      return;
    }
    if (r.t === 'assignment') {
      asg(r);
      assign(l, cx.ev(F(r, 'left')));
      return;
    }
    let v = cx.ev(r);
    if (r.t === 'list' || (r.t === 'call' && Tx(cx.fr.m, r) === 'list()')) {
      v = newList(v, n);
    }
    if (an) {
      const t = annT(cx.fr.m, an, cx.fr.sc, cx.fr.tv);
      v = {
        ...v,
        t:
          v.t.some((x) => x.k === 'inst' || x.k === 'df' || x.k === 'rows' || x.k === 'dj' || x.k === 'sa') || !t.length
            ? uni(v.t, t)
            : t,
      };
    }
    if (l.t !== 'identifier' && !/^(pattern_list|tuple_pattern)$/.test(l.t)) {
      P.used?.(v);
    }
    assign(l, v);
  };
  cx.asg = asg;
  /** 代入した一覧には、後から要素を追加できる。 */
  const newList = (v, n) => {
    if (v.e.k !== 'arr') {
      return v;
    }
    const e = { k: 'new', o: 'java/util/ArrayList', a: [] };
    for (const x of v.e.a) {
      P.push('muts', { r: e, k: 'add', a: [x], l: n.l, c: cs() });
    }
    return { ...v, e };
  };
  const aug = (n) => {
    const l = F(n, 'left');
    const a = cx.ev(l);
    const b = cx.ev(F(n, 'right'));
    const o = n.o[0].replace('=', '');
    if (o === '+' && a.items && (b.items || b.t.some((x) => x.k === 'lst'))) {
      if (b.items) {
        a.items.push(...b.items);
      } else {
        a.dyn = 1;
      }
      P.push('muts', { r: a.e, k: 'all', a: [b.e], l: n.l, c: cs() });
      return;
    }
    assign(l, cx.bin(o, a, b, n), 1);
  };
  cx.aug = aug;
  const defn = (n, dec, top) => {
    const m = cx.fr.m;
    if (cx.fr.u.f.mod) {
      const b = m.fns.find((f) => f.node === n);
      if (b) {
        for (const p of b.ps) {
          if (p.df) {
            P.deco?.(b, null);
          }
        }
        P.deco?.(b, cx.fr.u);
      }
      return;
    }
    let f = n.pf;
    if (!f) {
      f = n.pf = mkFn(m, n, { h: cx.fr.u.f, dec, top });
      f.own = cx.fr.u.f.own;
    }
    const u = unit(f, null, cx.fr.u);
    cx.fr.env.set(f.n, mk(cx.lamE(u, null), [T.fn(f, null, cx.fr.u)]));
    P.deco?.(f, cx.fr.u, u);
  };
  cx.defn = defn;
  const clsDef = (n, dec, top) => {
    const m = cx.fr.m;
    let c;
    if (cx.fr.u.f.mod) {
      c = P.classes.find((x) => x.node === n);
      if (!c) {
        return;
      }
    } else {
      c = n.pc;
      if (!c) {
        c = n.pc = mkCls(m, n, { h: cx.fr.u.f, dec, top });
        for (const b of c.bn) {
          const v = cx.ev(b);
          for (const t of v.t) {
            if (t.k === 'cls') {
              c.bases.push(t.c);
              t.c.subs.push(c);
            } else if (t.k === 'ext') {
              c.bx.push(t.p);
            }
          }
        }
        mroC.clear();
        touch();
      }
      cx.fr.env.set(c.n, mk({ k: 'cls', o: c.own }, [T.cls(c)]));
    }
    // クラスの本体
    const k = cx.fr.env;
    cx.fr.env = new Map(k);
    for (const s of F(n, 'body').c) {
      if (s.t === 'expression_statement' && s.c[0]?.t === 'assignment') {
        const a = s.c[0];
        const l = F(a, 'left');
        const r = F(a, 'right');
        if (l.t !== 'identifier' || !r) {
          continue;
        }
        const d = P.skipAttr?.(c, Tx(m, l), r) ? null : cx.ev(r);
        if (d) {
          cx.fr.env.set(Tx(m, l), d);
          (c.env ||= new Map()).set(Tx(m, l), d);
        }
      }
    }
    cx.fr.env = k;
    if (!c.first) {
      c.first = 1;
    }
    for (const f of c.fn.values()) {
      if (cx.fr.u.f.mod) {
        P.deco?.(f, cx.fr.u);
      }
    }
    P.clsDeco?.(c, cx.fr.u);
  };
  cx.clsDef = clsDef;
}
