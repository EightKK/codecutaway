// Python の式の値の取得。
import { F, FF, strParts } from './ast.js';
import { Cn, UNK, cmp, el, last, uni } from './common.js';

/** モジュールの変数と、文字列の候補を扱う。 */
export function defineStrings(cx) {
  const { T, P, mk, strOf, annT, unit, evIn } = cx;

  /** 関数を値として扱うときの式。 */
  const lamE = (u, b) => {
    const cap = u.caps.map((n) => cx.fr.env.get(n)?.e || UNK);
    return b && b.e && !u.f.st
      ? { k: 'lam', id: u.id, cap: [b.e, ...cap], inst: 1, o: u.own, n: u.f.n }
      : { k: 'lam', id: u.id, cap, o: u.own, n: u.f.n };
  };
  cx.lamE = lamE;
  P.lamE = lamE;

  // ---------- 式 ----------
  const ofB = (b) => {
    // 定義 → 値
    if (!b) {
      return mk(UNK);
    }
    if (b.k === 'cls') {
      return mk({ k: 'cls', o: b.c.own }, [T.cls(b.c)]);
    }
    if (b.k === 'fn') {
      return mk(lamE(unit(b.f, b.f.c), null), [T.fn(b.f, null)]);
    }
    if (b.k === 'mod') {
      return mk(UNK, [T.mod(b.m)]);
    }
    if (b.k === 'pkg') {
      return mk(UNK, [T.pkg(b.d)]);
    }
    if (b.k === 'ext') {
      return P.extV?.(b.p) || mk({ k: 'ses', n: last(b.p), lb: b.p.split('.')[0] }, [T.ext(b.p)]);
    }
    if (b.k === 'var') {
      return gvar(b);
    }
    return mk(UNK);
  };
  cx.ofB = ofB;
  P.ofB = ofB;
  /** モジュールの変数。1回だけ代入する固定値は、その値に置き換える。 */
  const gvar = (b) => {
    if (b.c) {
      const v = b.c.env?.get(b.n) || evIn(b.m, b.v, b.c.env, b.c);
      return v;
    }
    let v = b.m.env?.get(b.n);
    if (!v && b.v) {
      v = evIn(b.m, b.v);
    }
    if (!v) {
      return mk(UNK, b.an ? annT(b.m, b.an) : []);
    }
    if (b.an && !v.t.length) {
      v = { ...v, t: annT(b.m, b.an) };
    }
    const e = v.e;
    if (!b.re && e && (/^(c|cls|lam|s|ses|T|q)$/.test(e.k) || (e.k === 'cat' && e.a.every((x) => x?.k === 'c')))) {
      return v;
    }
    const k = b.m.name + '.' + b.n;
    if (!b.re && e?.k !== '?') {
      P.statics.set(k, e);
    }
    const s = v.stat || (v.stat = { k: 's', o: b.m.name, n: b.n });
    return { ...v, e: b.m.init0 === cx.fr?.u?.f ? v.e : s };
  };
  const HOLE = '{?}';
  cx.HOLE = HOLE;
  const uniq = (l) => [...new Set(l)];
  cx.uniq = uniq;
  P.holes = [];
  /** 式が表す文字列の候補。値が決まらない部分は、番号付きの目印にする。 */
  const strs = (v0, d = 0, seen = new Set()) => {
    const go = (e, d) => {
      if (!e || d > 24 || seen.has(e)) {
        return [HOLE];
      }
      const hole = () => {
        let i = P.holes.indexOf(e);
        if (i < 0) {
          i = P.holes.push(e) - 1;
        }
        return [`\u0002${i}\u0003`];
      };
      if (e.k === 'c') {
        return [e.v === null ? hole()[0] : String(e.v)];
      }
      if (e.k === 'cat') {
        let o = [''];
        let i = 0;
        for (const p of String(e.r).split(/(\u0001)/)) {
          o = p === '\u0001' ? cross(o, go(e.a[i++], d + 1)) : o.map((x) => x + p);
        }
        return o;
      }
      if (e.k === 'alt') {
        seen.add(e);
        const l = uniq(
          e.a.flatMap((x) =>
            e.phi && x !== e.a[0] ? go(x, d + 1).filter((z) => z !== HOLE && !z.startsWith(HOLE)) : go(x, d + 1),
          ),
        );
        seen.delete(e);
        return l.sort((a, b) => b.length - a.length).slice(0, 12);
      }
      if (e.k === 's') {
        const y = P.statics.get(e.o + '.' + e.n);
        if (y?.k === 'new' && y.en !== undefined) {
          return [String(y.en)];
        }
        return y ? go(y, d + 1) : hole();
      }
      if (
        e.k === 'x' &&
        e.a?.length === 0 &&
        e.r &&
        /^(strip|toString|lstrip|rstrip|trim|toLowerCase|toUpperCase|dedent)$/.test(e.n)
      ) {
        const l = go(e.r, d + 1);
        return e.n === 'toLowerCase' ? l.map((x) => (x.includes('\u0002') ? x : x.toLowerCase())) : l;
      }
      if (e.k === 'f' && e.dv !== undefined) {
        return [e.dv];
      }
      if (e.k === 'p' && cx.fr?.u.pl[e.i]?.size) {
        return [...cx.fr.u.pl[e.i]].slice(0, 12);
      }
      if (e.k === 'p' && cx.fr && !cx.fr.u.used) {
        const p = cx.fr.u.f.ps?.[e.i - (cx.fr.u.nc || 0)];
        const s = p?.df && strOf(cx.fr.u.m, p.df);
        if (s) {
          return [s];
        }
      }
      if (e.k === 'm') {
        const u = P.byId.get([].concat(e.id)[0]);
        if (u?.rs) {
          return u.rs.map((x) => x.replace(/\u0002\d+\u0003/g, HOLE));
        }
      }
      if (e.jn) {
        return [e.jn];
      }
      return hole();
    };
    const v = v0?.e ? v0.e : v0;
    return go(v, d).slice(0, 12);
  };
  cx.strs = strs;
  const cross = (a, b) => {
    const o = [];
    for (const x of a) {
      for (const y of b) {
        if (o.length < 24) {
          o.push(x + y);
        }
      }
    }
    return o;
  };
  P.strs = strs;
  P.HOLE = HOLE;
  P.str1 = (v) => {
    const s = strs(v);
    return s.length === 1 && !/[\u0002]|\{\?\}/.test(s[0]) ? s[0] : null;
  };

  const cat = (a, b) => {
    const f = (e) =>
      e.k === 'cat' ? [e.r, e.a] : e.k === 'c' && typeof e.v === 'string' ? [e.v, []] : ['\u0001', [e]];
    const [r1, a1] = f(a);
    const [r2, a2] = f(b);
    return !a1.length && !a2.length ? Cn(r1 + r2) : { k: 'cat', r: r1 + r2, a: [...a1, ...a2] };
  };
  const isS = (v) => v.t.some((x) => x.k === 'str') || v.e.k === 'cat' || (v.e.k === 'c' && typeof v.e.v === 'string');
  Object.assign(cx, { cross, cat, isS });
}

/** 演算・比較・名前の参照を扱う。 */
export function defineOperators(cx) {
  const { T, P, mk, look, cs, neg, ofB, cat, isS } = cx;

  const bin = (o, a, b, n) => {
    const p = P.bin?.(o, a, b, n);
    if (p) {
      return p;
    }
    if (o === '+') {
      if (isS(a) || isS(b)) {
        return mk(cat(a.e, b.e), [T.str]);
      }
      if (a.items || b.items || a.t.some((x) => x.k === 'lst' || x.k === 'tup') || b.t.some((x) => x.k === 'lst')) {
        const e =
          a.items && b.items
            ? { k: 'arr', a: [...a.items, ...b.items].map((x) => x.e) }
            : { k: 'alt', c: null, a: [a.e, b.e] };
        return mk(
          e,
          uni(a.t, b.t),
          a.items || b.items
            ? {
                items: [...(a.items || []), ...(b.items || [])],
                ...(a.items && b.items && !a.dyn && !b.dyn ? {} : { dyn: 1 }),
              }
            : {},
        );
      }
    }
    if (o === '%' && isS(a) && a.e.k !== '?') {
      const l = b.items || [b];
      const s = a.e.k === 'c' ? String(a.e.v) : null;
      if (s !== null && /%(\([\w.]+\))?[-\d.]*[sdrfi]/.test(s)) {
        let i = 0;
        const ar = [];
        const r = s.replace(/%(?:\((\w+)\))?[-+\d.]*([sdrfi%])/g, (z, k, c) => {
          if (c === '%') {
            return '%';
          }
          ar.push(k ? b.kv?.get(k)?.e || UNK : l[i++]?.e || UNK);
          return '\u0001';
        });
        return mk({ k: 'cat', r, a: ar }, [T.str]);
      }
    }
    if (o === '*' && isS(a)) {
      return mk(a.e, [T.str]);
    }
    if (o === '*' && a.items) {
      return { ...a, dyn: 1 };
    }
    if (o === '|' && (a.kv || b.kv || a.t.some((x) => x.k === 'dct'))) {
      const e = { k: 'new', o: 'java/util/HashMap', a: [] };
      for (const x of [a, b]) {
        P.push('muts', { r: e, k: 'cp', q: 0, a: [x.e], l: n.l, c: cs() });
      }
      return mk(e, uni(a.t, b.t), { kv: new Map([...(a.kv || []), ...(b.kv || [])]) });
    }
    const t = a.t.some((x) => x.k === 'dt') || b.t.some((x) => x.k === 'dt') ? [T.dt] : [T.num];
    return mk({ k: 'calc', n: o, a: [a.e, b.e] }, t);
  };
  cx.bin = bin;
  const OP = {
    '==': '==',
    '!=': '!=',
    '<>': '!=',
    '<': '<',
    '>': '>',
    '<=': '<=',
    '>=': '>=',
    is: '==',
    'is not': '!=',
  };
  const compare = (n) => {
    const o = n.o || [];
    const l = n.c.map(cx.ev);
    const out = [];
    let t = T.bool;
    for (let i = 0; i < o.length; i++) {
      const a = l[i];
      const b = l[i + 1];
      const op = o[i].replace(/\s+/g, ' ');
      const p = P.compare?.(op, a, b, n);
      if (p) {
        out.push(p.e);
        t = p.t[0];
        continue;
      }
      if (op === 'in' || op === 'not in') {
        P.used?.(b);
        const e = { k: 'x', o: 'java/util/List', n: 'contains', r: b.e, a: [a.e] };
        out.push(op === 'in' ? e : neg(e));
      } else {
        out.push(cmp(OP[op] || op, a.e, b.e));
      }
    }
    return mk(out.length === 1 ? out[0] : { k: 'and', a: out }, [t]);
  };
  const lookup = (k, n) => {
    if (cx.fr.env.has(k)) {
      return cx.fr.env.get(k);
    }
    if (cx.fr.u.hu && !cx.fr.dry) {
      for (let h = cx.fr.u.hu; h; h = h.hu) {
        if (h.env?.has(k)) {
          const v = h.env.get(k);
          return v.t.some((x) => x.k === 'fn' || x.k === 'cls') ? v : { ...v, e: UNK };
        }
      }
    }
    const b = look(cx.fr.m, k);
    if (b) {
      if (b.k === 'var' && cx.fr.u.f.mod && cx.fr.u.m === b.m && cx.fr.env.has(k)) {
        return cx.fr.env.get(k);
      }
      return ofB(b);
    }
    void n;
    return mk({ k: 'cls', o: k }, [T.ext('builtins.' + k)]);
  };
  Object.assign(cx, { compare, lookup });
}

/** 式を評価する。 */
export function defineEvaluator(cx) {
  const {
    T,
    P,
    mk,
    NONE,
    Tx,
    mkFn,
    unit,
    cs,
    retT,
    mergeV,
    truth,
    neg,
    cond,
    assign,
    asg,
    bin,
    lamE,
    compare,
    lookup,
  } = cx;

  const ev = (n) => {
    if (!n) {
      return mk(UNK);
    }
    const m = cx.fr.m;
    if ((cx.fr.ed = (cx.fr.ed || 0) + 1) > 220) {
      cx.fr.ed--;
      return mk(UNK);
    }
    try {
      switch (n.t) {
        case 'identifier':
          return lookup(Tx(m, n), n);
        case 'integer': {
          const t = Tx(m, n).replace(/_/g, '');
          return mk(Cn(Number(t)), [T.num]);
        }
        case 'float':
          return mk(Cn(Number(Tx(m, n).replace(/_/g, ''))), [T.num]);
        case 'true':
          return mk(Cn(true), [T.bool]);
        case 'false':
          return mk(Cn(false), [T.bool]);
        case 'none':
          return NONE();
        case 'ellipsis':
          return mk(UNK);
        case 'string':
        case 'concatenated_string': {
          const p = strParts(n, m.text);
          const a = [];
          const r = p
            .map((x) => {
              if (typeof x === 'string') {
                return x;
              }
              const v = ev(x);
              P.used?.(v);
              const e = v.e;
              if (e.k === 'c' && typeof e.v === 'string') {
                return e.v;
              }
              if (e.k === 'cat') {
                a.push(...e.a);
                return e.r;
              }
              a.push(e);
              return '\u0001';
            })
            .join('');
          return mk(a.length ? { k: 'cat', r, a } : Cn(r), [T.str]);
        }
        case 'parenthesized_expression':
        case 'expression_list':
        case 'await':
        case 'type':
        case 'pattern_list':
          if (n.c.length > 1) {
            return cx.tup(n.c.map(ev));
          }
          return ev(n.c[0]);
        case 'tuple':
          return cx.tup(n.c.flatMap(cx.sp));
        case 'list':
        case 'set': {
          const l = n.c.flatMap(cx.sp);
          return mk(
            l.length ? { k: 'arr', a: l.map((x) => (x.star ? el(x.e) : x.e)) } : { k: 'arr', a: [], z: 1 },
            [T.lst(uni(...l.map((x) => (x.star ? cx.elOf(x).t : x.t))))],
            { items: l.filter((x) => !x.star), ...(l.some((x) => x.star) ? { dyn: 1 } : {}) },
          );
        }
        case 'dictionary': {
          const e = { k: 'new', o: 'java/util/HashMap', a: [] };
          const kv = new Map();
          const ts = [];
          for (const c of n.c) {
            if (c.t === 'pair') {
              const k = ev(F(c, 'key'));
              const v = ev(F(c, 'value'));
              P.used?.(v);
              if (k.e.k === 'c') {
                kv.set(k.e.v, v);
              } else if (k.t.some((x) => x.k === 'col')) {
                kv.set(k, v);
              }
              ts.push(v.t);
              P.push('muts', { r: e, k: 'put', a: [k.e, v.e], l: c.l, c: cs() });
            } else if (c.t === 'dictionary_splat') {
              const v = ev(c.c[0]);
              if (v.kv) {
                for (const [k, x] of v.kv) {
                  kv.set(k, x);
                }
              }
              P.push('muts', { r: e, k: 'cp', q: 0, a: [v.e], l: c.l, c: cs() });
              (kv.sp ||= []).push(v);
            }
          }
          return mk(e, [T.dct(uni(...ts))], { kv });
        }
        case 'list_comprehension':
        case 'set_comprehension':
        case 'generator_expression':
        case 'dictionary_comprehension':
          return cx.comp(n);
        case 'binary_operator':
          return bin(n.o?.[0] || '+', ev(F(n, 'left')), ev(F(n, 'right')), n);
        case 'unary_operator': {
          const v = ev(F(n, 'argument') || n.c[0]);
          const o = n.o?.[0];
          const p = P.unary?.(o, v, n);
          if (p) {
            return p;
          }
          return v.e.k === 'c' && typeof v.e.v === 'number' && o === '-'
            ? mk(Cn(-v.e.v), v.t)
            : mk({ k: 'calc', n: o || '-', a: [v.e] }, v.t);
        }
        case 'not_operator':
          return mk(neg(cond(F(n, 'argument') || n.c[0])), [T.bool]);
        case 'comparison_operator':
          return compare(n);
        case 'boolean_operator': {
          const a = ev(F(n, 'left'));
          const k = cx.fr.cs.length;
          const c = truth(a);
          const or = n.o[0] === 'or';
          cx.fr.cs.push({ c: or ? neg(c) : c });
          const b = ev(F(n, 'right'));
          cx.fr.cs.length = k;
          if (a.t.some((x) => x.k === 'bool' || x.k === 'cnd') && b.t.some((x) => x.k === 'bool' || x.k === 'cnd')) {
            return mk({ k: n.o[0], a: [a.e, b.e] }, a.t);
          }
          return or
            ? {
                ...mergeV(a, b, c),
                t: uni(
                  a.t.filter((x) => x.k !== 'none'),
                  b.t,
                ),
              }
            : mk({ k: 'alt', c, a: [b.e, a.e] }, b.t);
        }
        case 'conditional_expression': {
          const [x, c0, y] = n.c;
          const c = cond(c0);
          const k = cx.fr.cs.length;
          cx.fr.cs.push({ c });
          const a = ev(x);
          cx.fr.cs.length = k;
          cx.fr.cs.push({ c: neg(c) });
          const b = ev(y);
          cx.fr.cs.length = k;
          return c.k === 'c'
            ? c.v
              ? a
              : b
            : mergeV(a, b, c) === a
              ? a
              : { ...mergeV(a, b, c), t: uni(a.t, b.t).filter((z, i, l) => z.k !== 'none' || l.length === 1) };
        }
        case 'named_expression': {
          const v = ev(F(n, 'value'));
          assign(F(n, 'name'), v);
          return v;
        }
        case 'lambda': {
          let f = n.pf;
          if (!f) {
            f = n.pf = mkFn(m, n, { h: cx.fr.u.f });
          }
          if (cx.fr.dry) {
            return mk(UNK, []);
          }
          const u = unit(f, null, cx.fr.u);
          u.ln = n.l;
          return mk(lamE(u, null), [T.fn(f, null, cx.fr.u)]);
        }
        case 'attribute': {
          const k = Tx(m, n);
          if (cx.fr.at.has(k)) {
            return cx.fr.at.get(k);
          }
          const b = ev(F(n, 'object'));
          const v = cx.attr(b, Tx(m, F(n, 'attribute')), n);
          if (v.keep || (v.t.some((x) => /^(cur|xi)$/.test(x.k)) && b.e.k === 'this')) {
            cx.fr.at.set(k, v);
          }
          return v;
        }
        case 'subscript':
          return cx.subs(n);
        case 'call':
          return cx.call(n);
        case 'yield': {
          const v = n.c[0] ? ev(n.c[0]) : NONE();
          P.used?.(v);
          const from = /^yield\s+from\b/.test(Tx(m, n));
          const x = from ? cx.elOf(v) : v;
          cx.fr.inf.rets.push({ e: x.e, c: cs() });
          retT(cx.fr.u, x);
          cx.fr.u.yl = (cx.fr.u.yl || []).concat(n.l).slice(-5);
          return mk(UNK);
        }
        case 'list_splat':
        case 'dictionary_splat':
          return ev(n.c[0]);
        case 'assignment':
          asg(n);
          return ev(F(n, 'left'));
        case 'format_expression':
          return ev(n.c[0]);
        default:
          return mk(UNK);
      }
    } finally {
      cx.fr.ed--;
    }
  };
  cx.ev = ev;
}

/** 一覧・辞書の要素を扱う。 */
export function defineElements(cx) {
  const { T, P, mk, findM, unit, ev, cond, assign, item } = cx;

  P.ev = ev;
  const sp = (c) => {
    const v = ev(c);
    P.used?.(v);
    if (c.t === 'list_splat') {
      return v.items && !v.dyn ? v.items : [{ ...v, star: 1 }];
    }
    return [v];
  };
  cx.sp = sp;
  const tup = (l) =>
    mk(l.length ? { k: 'arr', a: l.map((x) => x.e) } : { k: 'arr', a: [], z: 1 }, [T.tup(l.map((x) => x.t))], {
      items: l,
    });
  cx.tup = tup;
  const comp = (n) => {
    const keep = cx.fr.env;
    const k = cx.fr.cs.length;
    cx.fr.env = new Map(keep);
    for (const c of n.c) {
      if (c.t === 'for_in_clause') {
        const it = ev(F(c, 'right'));
        P.used?.(it);
        assign(F(c, 'left'), elOf(it));
      } else if (c.t === 'if_clause') {
        cx.fr.cs.push({ c: cond(c.c[0]) });
      }
    }
    const b = F(n, 'body');
    let r;
    if (n.t === 'dictionary_comprehension') {
      const a = ev(F(b, 'key'));
      const v = ev(F(b, 'value'));
      const e = { k: 'new', o: 'java/util/HashMap', a: [] };
      P.push('muts', { r: e, k: 'put', a: [a.e, v.e], l: n.l, c: [] });
      r = mk(e, [T.dct(v.t)], { dk: a });
    } else {
      const v = ev(b);
      P.used?.(v);
      r = mk({ k: 'arr', a: [v.e] }, [T.lst(v.t)], { items: [v], dyn: 1, gen: 1 });
    }
    cx.fr.env = keep;
    cx.fr.cs.length = k;
    return r;
  };
  cx.comp = comp;
  /** 一覧の要素。 */
  const elOf = (v) => {
    if (v.el) {
      return v.el;
    }
    const p = P.elOf?.(v);
    if (p) {
      return p;
    }
    const t = [];
    for (const x of v.t) {
      if (x.k === 'lst') {
        t.push(...x.l);
      } else if (x.k === 'tup') {
        t.push(...x.l.flat());
      } else if (x.k === 'dct' || x.k === 'str') {
        t.push(T.str);
      } else if (x.k === 'inst') {
        const it = findM(x.c, '__iter__') || findM(x.c, '__aiter__');
        if (it) {
          t.push(...unit(it, x.c).rt.flatMap((y) => (y.k === 'lst' ? y.l : [y])));
        }
      } else if (x.k === 'cls' && x.c.enum) {
        t.push(T.inst(x.c));
      } else if (/^(rows|dj|df|ser|cur|xi)$/.test(x.k)) {
        t.push(x.k === 'xi' ? null : null);
      }
    }
    if (v.items?.length && v.items.length < 12) {
      const l = v.items;
      const o =
        l.length === 1 ? { ...l[0] } : { e: { k: 'alt', c: null, a: l.map((x) => x.e) }, t: uni(...l.map((x) => x.t)) };
      if (l.length > 1 && l.every((x) => x.items && x.items.length === l[0].items.length)) {
        o.items = l[0].items.map((_, i) => ({
          e: { k: 'alt', c: null, a: l.map((x) => x.items[i].e) },
          t: uni(...l.map((x) => x.items[i].t)),
        }));
      }
      if (v.t.some((x) => x.k === 'dct')) {
        return mk({ k: 'x', o: 'java/util/Map', n: 'getKey', r: el(v.e), a: [] }, [T.str]);
      }
      return o;
    }
    if (v.t.some((x) => x.k === 'dct') && v.kv) {
      return mk({ k: 'alt', c: null, a: [...v.kv.keys()].filter((k) => typeof k === 'string').map(Cn) }, [T.str]);
    }
    if (v.t.some((x) => x.k === 'dct')) {
      return mk({ k: 'x', o: 'java/util/Map', n: 'getKey', r: el(v.e), a: [] }, [T.str]);
    }
    return mk(el(v.e), uni(t));
  };
  cx.elOf = elOf;
  P.el = elOf;
  const subs = (n) => {
    const o = ev(F(n, 'value'));
    const s = FF(n, 'subscript');
    const p = P.getItem?.(o, n, s);
    if (p) {
      return p;
    }
    if (s[0]?.t === 'slice') {
      s[0].c.forEach(ev);
      return o;
    }
    const k = s.length === 1 ? ev(s[0]) : tup(s.map(ev));
    if (o.t.some((x) => x.k === 'cls' || (x.k === 'ext' && /^(typing|builtins|collections)/.test(x.p)))) {
      const c = o.t.find((x) => x.k === 'cls');
      if (c?.c.enum) {
        return k.e.k === 'c' && c.c.at.has(k.e.v) ? cx.enumV(c.c, k.e.v) : mk(k.e, [T.inst(c.c)]);
      }
      return o;
    }
    if (k.e.k === 'c' && o.kv?.has(k.e.v)) {
      return o.kv.get(k.e.v);
    }
    const t = [];
    for (const x of o.t) {
      if (x.k === 'dct') {
        t.push(...x.l);
      } else if (x.k === 'str') {
        t.push(T.str);
      } else if (x.k === 'inst') {
        const g = findM(x.c, '__getitem__');
        if (g) {
          return cx.callU([unit(g, x.c)], o, [k], new Map(), n);
        }
        if (x.c.data && k.e.k === 'c' && typeof k.e.v === 'string') {
          return cx.attr(o, k.e.v, n);
        }
      }
    }
    if (k.e.k === 'c' && typeof k.e.v === 'number') {
      return item(o, k.e.v);
    }
    if (k.e.k === 'c' && typeof k.e.v === 'string') {
      return mk({ k: 'f', o: '', n: k.e.v, r: o.e }, uni(t));
    }
    if (o.t.some((x) => /^(lst|rows|tup)$/.test(x.k))) {
      return { ...elOf(o) };
    }
    return mk(
      o.e.k === 'new' || o.t.some((x) => x.k === 'dct')
        ? { k: 'x', o: 'java/util/Map', n: 'get', r: o.e, a: [k.e] }
        : { k: 'el', r: o.e },
      uni(t),
    );
  };
  cx.subs = subs;
}

/** 属性の参照を扱う。 */
export function defineAttributes(cx) {
  const { T, P, mk, mro, B, member, extBase, findM, attrD, tvOf, annT, unit, evIn, mergeV, ofB, lamE } = cx;

  const enumV = (c, n) => {
    const k = c.own + '.' + n;
    if (!P.statics.has(k)) {
      const v = evIn(c.m, c.at.get(n)?.v, c.env, c);
      const lab = P.enumLabel(c, n, v);
      const val = v.items && /Choices$/.test(c.bx.join()) ? v.items[0]?.e : v.e;
      P.statics.set(k, {
        k: 'new',
        o: c.own,
        a: [Cn(n), Cn(0), Cn(lab)],
        en: val?.k === 'c' ? val.v : undefined,
        enm: 1,
      });
    }
    return mk({ k: 's', o: c.own, n }, [T.inst(c)], { ev: 1 });
  };
  cx.enumV = enumV;
  P.enumV = enumV;
  P.enumLabel = (c, n, v) => {
    const a = c.at.get(n);
    if (v.items) {
      const s = v.items.map((x) => (x.e.k === 'c' ? String(x.e.v) : '')).find((x) => /[^\x00-\x7f]/.test(x));
      if (s) {
        return s;
      }
    }
    if (v.e.k === 'c' && /[^\x00-\x7f]/.test(String(v.e.v))) {
      return String(v.e.v);
    }
    const m = c.m.cm.get(a?.l);
    return m && /[^\x00-\x7f]/.test(m) && m.length < 24 ? m : '';
  };
  /** クラスの属性の値。 */
  const clsAttr = (c, n, node) => {
    for (const k of mro(c)) {
      if (c.enum && k.at.has(n) && k.at.get(n).v && !/^_/.test(n)) {
        return enumV(k, n);
      }
      if (k.sub.has(n)) {
        return ofB(B('cls', { c: k.sub.get(n) }));
      }
      if (k.fn.has(n)) {
        const f = k.fn.get(n);
        return f;
      }
      if (k.at.has(n) && k.at.get(n).v) {
        const v = k.env?.get(n) || evIn(k.m, k.at.get(n).v, k.env, k);
        return { ...v };
      }
      if (k.at.has(n)) {
        return mk(UNK, annT(k.m, k.at.get(n).an, k, tvOf(c)));
      }
    }
    void node;
    return null;
  };
  P.clsAttr = clsAttr;
  const ownerOf = (c, n) => {
    for (const k of mro(c)) {
      if (k.at.has(n) || k.av.has(n)) {
        return k;
      }
    }
    return c;
  };
  const avT = (c, n) => {
    let t = c.av.get(n) || [];
    if (!t.length) {
      for (const k of mro(c)) {
        if (k.av.get(n)?.length) {
          t = k.av.get(n);
          break;
        }
      }
    }
    return t;
  };
  /** 属性の参照。 */
  const attr = (b, a, n) => {
    const p = P.attr?.(b, a, n);
    if (p) {
      return p;
    }
    const out = [];
    let un = null;
    for (const t of b.t) {
      if (t.k === 'mod' || t.k === 'pkg') {
        const x = member(B(t.k, t.k === 'mod' ? { m: t.m } : { d: t.d }), a);
        if (x) {
          out.push(ofB(x));
        }
        continue;
      }
      if (t.k === 'ext') {
        out.push(mk({ k: 'ses', n: a, lb: last(t.p) }, [T.ext(t.p + '.' + a)]));
        continue;
      }
      if (t.k === 'cls') {
        if (a === '__name__') {
          out.push(mk(Cn(t.c.n), [T.str]));
          continue;
        }
        const v = clsAttr(t.c, a, n);
        if (v?.node) {
          const u = unit(v, t.c);
          out.push(mk(v.cm ? lamE(u, b) : lamE(u, null), [T.fn(v, v.cm ? t : null)]));
        } else if (v) {
          out.push(v);
        } else {
          const s = avT(t.c, a);
          if (s.length) {
            out.push(mk({ k: 's', o: ownerOf(t.c, a).own, n: a }, s));
          }
        }
        continue;
      }
      if (t.k === 'inst') {
        const c = t.c;
        if (c.enum && (a === 'value' || a === 'name' || a === 'label')) {
          out.push(mk(b.e, a === 'value' ? [T.str] : [T.str]));
          continue;
        }
        const f = findM(c, a);
        if (f) {
          const l = cx.impls(t, a, f);
          if (f.prop || f.setr) {
            out.push(
              cx.callU(
                l.map((x) => unit(x[0], x[1])),
                b,
                [],
                new Map(),
                n,
              ),
            );
          } else {
            out.push(
              mk(
                lamE(unit(f, c), b),
                l.map((x) => T.fn(x[0], T.inst(x[1], t.o))),
                { self: b },
              ),
            );
          }
          continue;
        }
        const own = ownerOf(c, a);
        let ts = avT(c, a);
        const d = attrD(c, a);
        if (d) {
          if (d.an) {
            ts = uni(ts, annT(d.c.m, d.an, d.c, tvOf(c)));
          }
          if (d.v && !(c.data && !d.an)) {
            const v = clsAttr(c, a, n);
            if (v && !v.node) {
              ts = uni(
                ts,
                v.t.filter((x) => x.k !== 'none'),
              );
              if (!avT(c, a).length && !c.data && !d.an) {
                out.push(v);
                continue;
              }
            }
          }
        }
        if (!d && !ts.length && !c.av.has(a)) {
          un = c;
          const g = findM(c, '__getattr__');
          void g;
        }
        const fv = !cx.fr.dry && b.e.k === 'this' && cx.fr.u.f.n === '__init__' && cx.fr.u.fv?.get(a);
        const dv = d?.v && c.data && extBase(c, /BaseSettings$/) ? evIn(d.c.m, d.v, d.c.env, d.c).e : null;
        out.push(
          fv && cx.fr.inf.flds[a]
            ? { ...fv }
            : mk(
                {
                  k: 'f',
                  o: own.own,
                  n: a,
                  r: b.e,
                  ...(dv?.k === 'c' && typeof dv.v === 'string' ? { dv: dv.v } : {}),
                },
                ts,
              ),
        );
        continue;
      }
      if (t.k === 'xi') {
        out.push(mk({ k: 'f', o: '', n: a, r: b.e }, [T.xi(t.p + '.' + a)]));
        continue;
      }
    }
    if (!out.length) {
      return mk({ k: 'f', o: '', n: a, r: b.e }, [], { self: b, un });
    }
    return out.length === 1 ? out[0] : { ...out.reduce((x, y) => mergeV(x, y)), self: b };
  };
  cx.attr = attr;
  P.attr0 = attr;
}
