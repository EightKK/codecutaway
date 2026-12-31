// 関数とメソッドの呼び出しの解析。
import { NEXT } from '../common/next.js';
import { F } from './ast.js';
import { COMMON, Cn, PASS, SQ, UNK, blank, el, last, uni } from './common.js';

/** 引数の対応付けと、関数の呼び出しを扱う。 */
export function defineArguments(cx) {
  const { T, P, touch, mk, Tx, subsOf, cs, addT, evIn, ev, elOf, strs, HOLE } = cx;

  /** 抽象メソッドなど、継承先で実装されるメソッドの候補。 */
  const isAbs = (f) => {
    if (f.abs) {
      return true;
    }
    const b = F(f.node, 'body').c.filter((s) => !(s.t === 'expression_statement' && /string|ellipsis/.test(s.c[0]?.t)));
    return (
      b.every((s) => s.t === 'pass_statement') ||
      (b.length === 1 && b[0].t === 'raise_statement' && /NotImplemented/.test(Tx(f.m, b[0])))
    );
  };
  const impls = (t, n, f) => {
    const l = [];
    const c = t.c;
    if (!(t.o === 'exact' || t.o === 'new') || isAbs(f)) {
      for (const s of subsOf(c)) {
        const g = s.fn.get(n);
        if (g && !l.some((x) => x[0] === g) && !isAbs(g)) {
          l.push([g, s]);
        }
      }
    }
    if (!isAbs(f)) {
      return !l.length || t.o === 'exact' || t.o === 'new' ? [[f, c]] : [[f, c], ...l].slice(0, 6);
    }
    return l.length ? l.slice(0, 6) : [[f, c]];
  };
  cx.impls = impls;

  // ---------- 呼び出し ----------
  const args = (n) => {
    const o = { a: [], kw: new Map(), st: null, ks: [] };
    const l = F(n, 'arguments');
    if (l?.t === 'generator_expression') {
      const v = ev(l);
      o.a.push(v);
      return o;
    }
    for (const c of l?.c || []) {
      if (c.t === 'keyword_argument') {
        const v = ev(F(c, 'value'));
        P.used?.(v);
        o.kw.set(Tx(cx.fr.m, F(c, 'name')), v);
      } else if (c.t === 'dictionary_splat') {
        const v = ev(c.c[0]);
        if (v.kv) {
          for (const [k, x] of v.kv) {
            if (typeof k === 'string' && !o.kw.has(k)) {
              o.kw.set(k, x);
            }
          }
        }
        o.ks.push(v);
      } else if (c.t === 'list_splat') {
        const v = ev(c.c[0]);
        if (v.items && !v.dyn) {
          o.a.push(...v.items);
        } else {
          o.a.push({ ...elOf(v), star: 1 });
          o.st = v;
        }
      } else {
        const v = ev(c);
        P.used?.(v);
        o.a.push(v);
      }
    }
    return o;
  };
  P.args = args;
  /** 引数を、呼び出し先の引数の順に並べる。 */
  const bind = (u, A, pre) => {
    const f = u.f;
    const a = [];
    const pos = pre ? [...pre, ...A.a] : A.a;
    const used = new Set();
    f.ps.forEach((p, i) => {
      const j = i + u.nc;
      let v = null;
      if (p.st === 1) {
        const r = pos.slice(i);
        v = r.length ? mk({ k: 'arr', a: r.map((x) => x.e) }, uni(...r.map((x) => x.t)), { items: r }) : null;
        if (v) {
          addT(u.pt, j, v.t);
        }
      } else if (p.st === 2) {
        const l = [...A.kw].filter(([k]) => !used.has(k));
        if (l.length || A.ks.length) {
          const e = { k: 'new', o: 'java/util/HashMap', a: [] };
          for (const [k, x] of l) {
            P.push('muts', { r: e, k: 'put', a: [Cn(k), x.e], l: cx.fr.line || 1, c: [] });
          }
          for (const x of A.ks) {
            P.push('muts', { r: e, k: 'cp', q: 0, a: [x.e], l: cx.fr.line || 1, c: [] });
          }
          v = mk(e, uni(...l.map((x) => x[1].t)), { kv: new Map(l) });
          u.pkv ||= new Map();
          for (const [k, x] of l) {
            if (!u.pkv.has(k)) {
              u.pkv.set(k, x.t);
              touch();
            }
          }
        }
      } else if (A.kw.has(p.n)) {
        v = A.kw.get(p.n);
        used.add(p.n);
      } else if (!p.kw && i < pos.length) {
        v = pos[i];
      } else if (A.ks.length) {
        v = mk({ k: 'f', o: '', n: p.n, r: A.ks[0].e }, []);
      } else if (A.st && !p.df) {
        v = elOf(A.st);
      }
      if (v && !p.st) {
        addT(
          u.pt,
          j,
          v.t.filter((x) => x.k !== 'none'),
        );
        const s =
          v.t.some((x) => x.k === 'str') || v.e.k === 'c' || v.e.k === 'p'
            ? strs(v).filter((x) => !/^\u0002\d+\u0003$|^\{\?\}$/.test(x))
            : [];
        if (s.length) {
          const z = (u.pl[j] ||= new Set());
          for (const x of s) {
            if (z.size < 24 && !z.has(x.replace(/\u0002\d+\u0003/g, HOLE))) {
              z.add(x.replace(/\u0002\d+\u0003/g, HOLE));
              touch();
            }
          }
        }
      }
      if (!v && p.df) {
        v = evIn(f.m, p.df);
        if (v.e.k === 'c' && typeof v.e.v === 'string' && v.e.v) {
          const z = (u.pl[j] ||= new Set());
          if (!z.has(v.e.v)) {
            z.add(v.e.v);
            touch();
          }
        }
      }
      a[j] = v || mk(Cn(null));
    });
    for (let i = 0; i < u.nc; i++) {
      a[i] =
        cx.fr.env.get(u.caps[i]) ||
        (() => {
          for (let h = cx.fr.u; h; h = h.hu) {
            if (h.env?.has(u.caps[i])) {
              return mk(UNK, []);
            }
          }
          return mk(UNK);
        })();
    }
    return a;
  };
  P.bind = bind;
  /** プロジェクトの関数の呼び出し。 */
  const callU = (us, self, pos, kw, n, o = {}) => {
    const A = o.A || { a: pos, kw: kw || new Map(), ks: [], st: null };
    const r = [];
    let a0 = null;
    cx.fr.line = n.l;
    for (const u of us) {
      const a = bind(u, A, o.pre);
      a0 ||= a;
      P.push('calls', { id: u.id, l: n.l, multi: us.length > 1 || o.guess });
      r.push(...u.rt);
      u.used = 1;
      if (self && u.f.c) {
        const so = self.t.find((x) => x.k === 'inst')?.o || '';
        if (!(u.so ||= new Set()).has(so)) {
          u.so.add(so);
          touch();
        }
      }
    }
    const site = {
      ids: us.map((u) => u.id),
      a: a0.map((v) => v.e),
      r: self && !us[0].f.st ? self.e : null,
      l: n.l,
      c: cs(),
    };
    P.push('sites', site);
    if (!cx.fr.dry && us.length === 1) {
      cx.fr.g.push({ q: site });
    }
    const v = mk({ k: 'm', id: site.ids, r: site.r, a: site.a }, uni(r));
    if (us.length === 1) {
      const u = us[0];
      if (u.rk?.kv && !v.t.some((x) => x.k === 'inst')) {
        v.kvt = u.rk;
      }
      if (u.f.yl && !u.f.ctx) {
        v.t = [T.lst(u.rt)];
      }
      if (u.f.ctx) {
        v.t = [T.other('cm', u.key, { u })];
      }
    }
    const w = P.after?.(us, v, a0, n, A);
    return w || v;
  };
  cx.callU = callU;
  P.callU = callU;
  Object.assign(cx, { isAbs, args, bind });
}

/** クラスの生成を扱う。 */
export function defineConstruct(cx) {
  const { T, P, mk, Tx, mro, findM, attrD, unit, cs, addAv, evIn, callU, bind } = cx;

  /** プロジェクトのクラスの生成。 */
  const construct = (c, A, n) => {
    const p = P.construct?.(c, A, n);
    if (p) {
      return p;
    }
    if (c.enum) {
      return A.a[0] ? { ...A.a[0], t: [T.inst(c)] } : mk(UNK, [T.inst(c)]);
    }
    const f = findM(c, '__init__');
    const e = { k: 'new', o: c.own, a: [] };
    const t = [T.inst(c, 'new')];
    if (f && !(c.data && !c.fn.has('__init__') && !mro(c).some((k) => k.fn.has('__init__')))) {
      const u = unit(f, c);
      cx.fr.line = n.l;
      const a = bind(u, A);
      u.used = 1;
      if (!f.triv) {
        P.push('calls', { id: u.id, l: n.l });
      }
      const s = { ids: [u.id], a: a.map((v) => v.e), r: e, l: n.l, c: cs() };
      P.push('sites', s);
      e.a = s.a;
      e.id = u.id;
      return mk(e, t);
    }
    // __init__ がないクラスは、引数を同じ名前の属性に設定する
    e.id = synth(c);
    const fs = fieldsOf(c);
    A.a.forEach((v, i) => {
      const k = fs[i];
      if (k) {
        P.push('muts', { r: e, k: 'fld', q: k, a: [v.e], l: n.l, c: [] });
      }
    });
    for (const [k, v] of A.kw) {
      P.push('muts', { r: e, k: 'fld', q: k, a: [v.e], l: n.l, c: [] });
    }
    for (const v of A.ks) {
      if (!v.kv?.size || v.kv.sp) {
        P.push('muts', { r: e, k: 'cp', q: 0, a: [v.e], l: n.l, c: [] });
      }
    }
    for (const [k, v] of [...A.kw, ...A.a.map((v, i) => [fs[i], v])]) {
      if (k && v.t.length && !attrD(c, k)?.an) {
        addAv(
          c,
          k,
          v.t.filter((x) => x.k !== 'none'),
        );
      }
    }
    const pi = findM(c, '__post_init__');
    if (pi) {
      callU([unit(pi, c)], mk(e, t), [], new Map(), n);
    }
    return mk(e, t, { kwv: A.kw });
  };
  P.construct0 = construct;
  /** 辞書に変換したモデルの項目。除外した項目は含めない。 */
  P.dumpF = (t, c) => {
    const d = t.find((x) => x.k === 'dmp');
    if (d?.fs) {
      return d.fs;
    }
    const l = P.modelOf(c)?.t ? [...P.modelOf(c).cols.keys()] : fieldsOf(c);
    return d ? l.filter((k) => !(d.ex || []).includes(k) && (!d.inc || d.inc.includes(k))) : l;
  };
  const fieldsOf = (c) => {
    if (c.fl) {
      return c.fl;
    }
    const o = [];
    for (const k of mro(c).slice().reverse()) {
      for (const [n, a] of k.at) {
        if (a.an && !/ClassVar/.test(Tx(k.m, a.an)) && !o.includes(n)) {
          o.push(n);
        }
      }
    }
    return (c.fl = o);
  };
  P.fieldsOf = fieldsOf;
  /** 既定値を持つ、仮のコンストラクター。 */
  const synth = (c) => {
    if (c.syn) {
      return c.syn;
    }
    c.syn = `${c.own}.<init>()V`;
    P.syn ||= new Map();
    P.syn.set(c.syn, c);
    return c.syn;
  };
  P.synth = synth;
  P.synInf = (c) => {
    const inf = blank();
    for (const k of mro(c).slice().reverse()) {
      for (const [n, a] of k.at) {
        if (!a.v || (k.model && k.model.cols.has(n))) {
          continue;
        }
        let v = null;
        if (a.v.t === 'call') {
          const l = F(a.v, 'arguments')?.c || [];
          const fn = last(Tx(k.m, F(a.v, 'function')));
          if (/^(field|Field|Query|Body|Path|Header|Form)$/.test(fn)) {
            const g = (x) => l.find((y) => y.t === 'keyword_argument' && Tx(k.m, F(y, 'name')) === x);
            const d = g('default')
              ? F(g('default'), 'value')
              : fn !== 'field' && l[0]?.t !== 'keyword_argument'
                ? l[0]
                : null;
            const df = g('default_factory');
            v = d && d.t !== 'ellipsis' ? evIn(k.m, d, k.env, k) : df ? defCall(k.m, F(df, 'value')) : null;
          }
        }
        v ||=
          a.v.t === 'call' && /(^|\.)(field|Field)$/.test(Tx(k.m, F(a.v, 'function')))
            ? null
            : k.env?.get(n) || evIn(k.m, a.v, k.env, k);
        if (v && v.e.k !== '?') {
          inf.flds[n] = [{ e: v.e, c: [] }];
        }
      }
    }
    if (P.synCols) {
      P.synCols(c, inf);
    }
    return inf;
  };
  /** 引数なしで呼び出す既定値（datetime.now、uuid4 など）。 */
  const defCall = (m, f) => {
    if (!f) {
      return null;
    }
    if (f.t === 'lambda') {
      return evIn(m, F(f, 'body'));
    }
    const r = evIn(m, f);
    const t = r.t.find((x) => x.k === 'ext');
    if (t) {
      return P.extE(t.p, { a: [], kw: new Map(), ks: [] });
    }
    if (r.t.some((x) => x.k === 'fn')) {
      return mk({ k: 'm', id: [unit(r.t.find((x) => x.k === 'fn').f).id], r: null, a: [] }, []);
    }
    return null;
  };
  P.defCall = defCall;

  const NOW =
    /(^|\.)(now|utcnow|today|localtime|gmtime|time\.time|get_current_timestamp|current_timestamp|perf_counter|monotonic|strftime)$/;
  Object.assign(cx, { construct, NOW });
}

/** 外部のライブラリーの呼び出しを扱う。 */
export function defineExternal(cx) {
  const { T, P, mk, Tx, cat, tup, NOW } = cx;

  /** 外部の関数の戻り値。 */
  /** 呼び出し先を特定できない箇所。a.b().c() のように続く呼び出しは、最初の1件だけを記録する。 */
  const unAt = (n) => {
    P.stat.un++;
    if (!P.emit || cx.fr.dry || cx.fr.m.test) {
      return;
    }
    const t = Tx(cx.fr.m, F(n, 'function')).replace(/\s+/g, ' ').slice(0, 80);
    const k = `${cx.fr.m.path}:${n.l}`;
    const m = (P.unres ||= new Map());
    const l = m.get(k) || [];
    if (l.some((x) => t.startsWith(x.t))) {
      return;
    }
    l.push({ u: cx.fr.u, l: n.l, t, n: n.same || 0 });
    m.set(k, l);
  };
  /** 名前が実行時に決まる呼び出し（getattr・exec・importlib）。解析はせず、箇所だけを記録する。 */
  const dynAt = (n, k) => {
    if (!n || cx.fr.dry || cx.fr.m.test) {
      return;
    }
    P.stat.dyn++;
    (P.dynL ||= new Map()).set(`${cx.fr.m.path}:${n.l}:${k}`, {
      u: cx.fr.u,
      l: n.l,
      k,
      t: Tx(cx.fr.m, n).replace(/\s+/g, ' ').slice(0, 80),
    });
  };
  P.extE = (p, A, n) => {
    if (P.emit && /^importlib\.import_module$/.test(p)) {
      dynAt(n, 'importlib');
    }
    const l = last(p);
    const a = A.a;
    const a0 = a[0];
    if (
      /datetime|date\.|time\.|Timestamp|timezone|pendulum|arrow|func\./.test(p) &&
      NOW.test(p) &&
      !(l === 'strftime' && a.length > 1)
    ) {
      return mk({ k: 'x', o: 'java/time/LocalDateTime', n: 'now', r: null, a: [] }, [T.dt]);
    }
    if (/^(uuid[1-7]|ulid|nanoid|token_hex|token_urlsafe)$/.test(l)) {
      return mk(
        l[0] === 'u' ? { k: 'x', o: 'java/util/UUID', n: 'randomUUID', r: null, a: [] } : SQ('生成した文字列'),
        [T.str],
      );
    }
    if (/^os\.(getenv|environ\.get)$/.test(p)) {
      return mk({ k: 'ses', n: a0?.e.k === 'c' ? String(a0.e.v) : '', lb: '環境変数' }, [T.str], {
        env: a0 && P.str1(a0),
      });
    }
    if (l === 'partial' && a0) {
      return {
        ...a0,
        part: { v: a0, a: a.slice(1), kw: A.kw },
        e: a0.e.k === 'lam' ? { ...a0.e, cap: [...a0.e.cap, ...a.slice(1).map((x) => x.e)] } : a0.e,
      };
    }
    if (/^builtins\./.test(p)) {
      {
        const handled = callBuiltin(cx, l, a0, a, n, dynAt, A, p);
        if (handled !== NEXT) {
          return handled;
        }
      }
    }
    if (/^(random\.|secrets\.)/.test(p)) {
      return mk(SQ('乱数'), [T.num]);
    }
    if (/^(json|orjson|ujson|yaml|simplejson)\.(loads|load|safe_load)$/.test(p) && a0) {
      return { ...a0, t: [T.dct([])] };
    }
    if (/^(json|orjson|ujson)\.dumps?$/.test(p) && a0) {
      return mk(a0.e, [T.str]);
    }
    if (/^asyncio\.(run|gather|wait_for|shield|create_task|ensure_future)$/.test(p) && a0) {
      return l === 'gather' ? tup(a) : a0;
    }
    if (/^(asyncio\.to_thread)$/.test(p)) {
      return mk(UNK);
    }
    if (
      /^(datetime\.)?(datetime|date|timedelta|time)(\.\w+)*$/.test(p) ||
      /(parse|strptime|fromisoformat|combine|fromtimestamp|make_aware)$/.test(l)
    ) {
      return mk(
        a0 && /(parse|strptime|fromisoformat|fromtimestamp|combine|make_aware|localtime)$/.test(l)
          ? a0.e
          : SQ(
              l,
              a.map((x) => x.e),
            ),
        [T.dt],
      );
    }
    if (/^collections\.(defaultdict|OrderedDict|Counter)$/.test(p)) {
      return mk({ k: 'new', o: 'java/util/HashMap', a: [] }, [T.dct([])], { kv: new Map() });
    }
    if (PASS.test(l) && a0) {
      return a0;
    }
    if (/^typing\.cast$/.test(p) && a[1]) {
      return { ...a[1], t: a0.t.flatMap((x) => (x.k === 'cls' ? [T.inst(x.c)] : [])) };
    }
    if (/^textwrap\.dedent$/.test(p) && a0) {
      return a0;
    }
    if (/^(os\.path\.join|pathlib\.Path|os\.path\.\w+)$/.test(p) && a.length) {
      return mk(
        a.reduce((x, y) => (x ? cat(cat(x, Cn('/')), y.e) : y.e), null),
        [T.str],
      );
    }
    if (/^logging\.|^warnings\./.test(p)) {
      return mk(UNK, [T.xi(p)]);
    }
    return mk(
      a.length
        ? SQ(
            l,
            a.map((x) => x.e),
          )
        : { k: 'ses', n: l, lb: p.split('.')[0] },
      [T.xi(p)],
    );
  };
  Object.assign(cx, { unAt, dynAt });
}

/** 組込み関数の呼び出しを扱う。 */
function callBuiltin(cx, l, a0, a, n, dynAt, A, p) {
  const { mk, T, elOf, tup, P, attr, setAttr, cs, NONE, truth } = cx;

  if (l === 'len' && a0) {
    return mk({ k: 'x', o: 'java/util/List', n: 'size', r: a0.e, a: [] }, [T.num]);
  }
  if (/^(sum|fsum)$/.test(l) && a0) {
    return mk(
      {
        k: 'x',
        o: 'java/util/stream/Stream',
        n: 'sum',
        r: a0.e.k === 'arr' && a0.items?.length === 1 ? a0.items[0].e : a0.e,
        a: [],
      },
      [T.num],
    );
  }
  if (/^(max|min)$/.test(l)) {
    return a.length > 1
      ? mk(
          SQ(
            l === 'max' ? 'greatest' : 'least',
            a.map((x) => x.e),
          ),
          a0.t,
        )
      : mk({ k: 'x', o: 'java/util/stream/Stream', n: l, r: a0?.e, a: [] }, a0 ? elOf(a0).t : []);
  }
  if (l === 'enumerate' && a0) {
    const x = elOf(a0);
    const i = mk(SQ('順番'), [T.num]);
    return mk(a0.e, [T.lst([T.tup([[T.num], x.t])])], { el: tup([i, x]) });
  }
  if (l === 'zip') {
    const x = a.map(elOf);
    return mk(a0?.e, [T.lst([T.tup(x.map((y) => y.t))])], { el: tup(x) });
  }
  if (l === 'range') {
    return mk(
      SQ(
        '連番',
        a.map((x) => x.e),
      ),
      [T.lst([T.num])],
      { el: mk(SQ('連番'), [T.num]) },
    );
  }
  if (l === 'isinstance' || l === 'issubclass') {
    const c = a[1]?.items || (a[1] ? [a[1]] : []);
    return mk(
      { k: 'is', o: c.map((x) => x.t[0]?.c?.own || last(x.t[0]?.p) || '').join('・') || '指定した型', a: a0?.e },
      [T.bool],
    );
  }
  if (/^(hasattr|callable|any|all)$/.test(l)) {
    return mk(
      l === 'any' || l === 'all'
        ? {
            k: 'x',
            o: 'java/util/stream/Stream',
            n: 'isTrue',
            r: a0?.items?.length === 1 ? a0.items[0].e : a0?.e,
            a: [],
          }
        : SQ(
            l,
            a.map((x) => x.e),
          ),
      [T.bool],
    );
  }
  if (l === 'getattr' && a0) {
    const k = a[1] && P.str1(a[1]);
    if (k) {
      return attr(a0, k, n || { t: '', l: 0 });
    }
    return { ...mk(UNK), dyf: 1 };
  }
  if ((l === 'exec' || l === 'eval' || l === '__import__') && P.emit) {
    dynAt(n, l);
  }
  if (l === 'setattr' && a[2]) {
    const k = P.str1(a[1]);
    const src = a[1].keyOf || a[2].valOf;
    if (k) {
      setAttr(a0, k, a[2], n || { l: 1 });
    } else if (src && a0.t.some((x) => x.k === 'inst')) {
      P.writeAll(a0, src, n || { l: 1 });
    } else {
      P.push('muts', { r: a0.e, k: 'put', a: [a[1].e, a[2].e], l: n?.l || 1, c: cs() });
    }
    return NONE();
  }
  if (l === 'round' && a0) {
    return mk(
      SQ(
        'round',
        a.map((x) => x.e),
      ),
      [T.num],
    );
  }
  if (l === 'abs') {
    return mk(
      SQ(
        'abs',
        a.map((x) => x.e),
      ),
      [T.num],
    );
  }
  if (l === 'bool' && a0) {
    return mk(truth(a0), [T.bool]);
  }
  if (l === 'type' && a0) {
    return mk(
      UNK,
      a0.t.flatMap((x) => (x.k === 'inst' ? [T.cls(x.c)] : [])),
    );
  }
  if (l === 'open' && a0) {
    return mk({ k: 'ses', n: '', lb: 'ファイル' }, [T.xi('builtins.open')], { path: a0 });
  }
  if (l === 'input') {
    return mk({ k: 'ses', n: '入力値', lb: '画面' }, [T.str]);
  }
  if (l === 'map' && a0) {
    return mk(a[1]?.e, [T.lst([])]);
  }
  if (l === 'filter') {
    return a[1] || mk(UNK);
  }
  if (l === 'next' && a0) {
    return elOf(a0);
  }
  if (l === 'dict') {
    if (!a.length) {
      const e = { k: 'new', o: 'java/util/HashMap', a: [] };
      for (const [k, v] of A.kw) {
        P.push('muts', { r: e, k: 'put', a: [Cn(k), v.e], l: n?.l || 1, c: cs() });
      }
      return mk(e, [T.dct(uni(...[...A.kw.values()].map((v) => v.t)))], { kv: new Map(A.kw) });
    }
    return { ...a0, t: uni(a0.t, [T.dct([])]) };
  }
  if (/^(list|set)$/.test(l) && !a.length) {
    return mk({ k: 'arr', a: [], z: 1 }, [T.lst([])], { items: [] });
  }
  if (/^(int|float)$/.test(l) && a0) {
    return { e: a0.e, t: [T.num] };
  }
  if (l === 'str' && a0) {
    return { e: a0.e, t: [T.str] };
  }
  if (/^(list|sorted|reversed|tuple|set)$/.test(l) && a0 && !a0.items) {
    return { ...a0, t: [T.lst(elOf(a0).t)], el: elOf(a0) };
  }
  if (/(Error|Exception|Warning)$/.test(l)) {
    return mk({ k: 'ses', n: '', lb: '例外' }, [T.xi(p)]);
  }
  if (l === 'super') {
    return mk(UNK);
  }
  if (l === 'print') {
    return NONE();
  }

  return NEXT;
}

/** 呼び出しを扱う。 */
export function defineCalls(cx) {
  const { T, P, mk, Tx, findM, unit, cs, ev, mergeV, elOf, callU, attr, args, bind, construct, unAt, dynAt } = cx;

  const call = (n) => {
    const m = cx.fr.m;
    const fnn = F(n, 'function');
    let c = null;
    let base = null;
    let name = null;
    const line = n;
    if (fnn.t === 'identifier' && Tx(m, fnn) === 'super') {
      return mk({ k: 'this' }, [
        T.other('sup', (cx.fr.u.sc?.own || '') + '|' + cx.fr.u.f.own, { c: cx.fr.u.sc, f: cx.fr.u.f }),
      ]);
    }
    if (fnn.t === 'attribute') {
      name = Tx(m, F(fnn, 'attribute'));
      base = ev(F(fnn, 'object'));
      const s = base.t.find((x) => x.k === 'sup');
      if (s) {
        let host = s.f;
        while (host && !host.c) {
          host = host.h;
        }
        const cls = host?.c;
        const A = args(n);
        const f = cls && s.c ? findM(s.c, name, cls) : null;
        if (f) {
          const u = unit(f, s.c);
          const self = mk({ k: 'this' }, [T.inst(s.c)]);
          if (name === '__init__' && cx.fr.u.f.n === '__init__' && !cx.fr.dry) {
            cx.fr.line = n.l;
            const a = bind(u, A);
            cx.fr.inf.dl = { id: u.id, a: a.map((v) => v.e) };
            P.push('calls', { id: u.id, l: n.l });
            P.push('sites', { ids: [u.id], a: a.map((v) => v.e), r: { k: 'this' }, l: n.l, c: cs() });
            return mk(UNK);
          }
          return callU([u], self, null, null, n, { A });
        }
        return P.superCall?.(s.c, cls, name, A, n) || mk(UNK);
      }
    }
    const pre = base ? P.preCall?.(base, name, n) : null;
    if (pre) {
      return pre;
    }
    if (base) {
      c = attr(base, name, fnn);
    } else {
      c = ev(fnn);
    }
    const A = args(n);
    const sp = P.call?.(c, base, name, A, n);
    if (sp) {
      return sp;
    }
    if (c.part) {
      const q = c.part;
      return apply(q.v, base, name, { ...A, a: [...q.a, ...A.a], kw: new Map([...q.kw, ...A.kw]) }, line);
    }
    return apply(c, base, name, A, line);
  };
  cx.call = call;
  const apply = (c, base, name, A, n) => {
    if (c.rd && A.a[0]) {
      P.regR?.(c.rd, A.a[0], n);
      return A.a[0];
    }
    const fns = c.t.filter((x) => x.k === 'fn');
    const clss = c.t.filter((x) => x.k === 'cls');
    const out = [];
    // 引数で受け取った関数の呼び出し
    if (fns.length && c.e.k === 'p' && !cx.fr.dry) {
      (cx.fr.inf.fcs ||= []).push({ r: c.e, a: A.a.map((v) => v.e), l: n.l, c: cs() });
      const us = fns.map((t) => unit(t.f, t.b?.c, t.hu));
      for (const u of us) {
        bind(u, A);
        u.used = 1;
        P.push('calls', { id: u.id, l: n.l, multi: us.length > 1 });
      }
      P.stat.ok++;
      return mk(
        { k: 'x', o: 'java/util/function/Function', n: 'apply', r: c.e, a: A.a.map((v) => v.e) },
        uni(...us.map((u) => u.rt)),
      );
    }
    if (fns.length) {
      P.stat.ok++;
      const us = [...new Set(fns.map((t) => unit(t.f, t.b?.c, t.hu)))];
      const self = fns[0].b ? c.self || base || mk({ k: 'cls', o: fns[0].b.c?.own || '' }, [fns[0].b]) : null;
      let A1 = A;
      if (!self && fns[0].f.c && !fns[0].f.st && !fns[0].f.cm && A.a.length && !fns[0].b) {
        A1 = { ...A, a: A.a.slice(1) };
        return callU(
          us.map((u) => (A.a[0].t[0]?.k === 'inst' ? unit(u.f, A.a[0].t[0].c) : u)),
          A.a[0],
          null,
          null,
          n,
          { A: A1 },
        );
      }
      out.push(callU(us, self, null, null, n, { A: A1 }));
    }
    for (const t of clss) {
      P.stat.ok++;
      out.push(construct(t.c, A, n));
    }
    if (out.length) {
      return out.length === 1 ? out[0] : out.reduce((x, y) => mergeV(x, y));
    }
    const ins = c.t.find((x) => x.k === 'inst');
    if (ins) {
      const f = findM(ins.c, '__call__');
      if (f) {
        P.stat.ok++;
        return callU([unit(f, ins.c)], c, null, null, n, { A });
      }
    }
    // 関数を引数に受け取る外部の関数。渡した関数の呼び出しとして扱う
    P.callbacks?.(c, base, name, A, n);
    if (c.dyf && P.emit) {
      dynAt(n, 'getattr');
      return mk(UNK);
    }
    const ex = c.t.find((x) => x.k === 'ext');
    if (ex) {
      P.stat.ext++;
      return P.extE(ex.p, A, n);
    }
    if (base) {
      return cx.method(base, name, A, n, c);
    }
    unAt(n);
    if (P.dbg && P.emit) {
      P.dbg.push(['()', Tx(cx.fr.m, F(n, 'function')).replace(/\s+/g, ' ').slice(0, 70), cx.fr.m.path + ':' + n.l]);
    }
    return mk(
      SQ(
        Tx(cx.fr.m, F(n, 'function')).slice(0, 40),
        A.a.map((x) => x.e),
      ),
    );
  };
  P.apply = apply;
  /** 関数として渡した処理の呼び出しを記録する。 */
  P.callbacks = (c, base, name, A, n) => {
    const l = [...A.a.map((v, i) => [v, i, null]), ...[...A.kw].map(([k, v]) => [v, -1, k])];
    for (const [v, i, k] of l) {
      const fs = v.t.filter((x) => x.k === 'fn');
      if (!fs.length) {
        continue;
      }
      if (k && /^on_|^(key|default|default_factory|callback_url)$/.test(k) && /^on_/.test(k)) {
        continue;
      }
      if (P.bindEvent?.(c, base, name, v, n)) {
        continue;
      }
      const args2 =
        k === 'target' || k === 'func'
          ? A.kw.get('args')?.items || []
          : i >= 0 &&
              /^(submit|to_thread|run_in_executor|call_soon|call_later|add_task|apply_async|run_sync|run_in_threadpool|add_job|do|run_task|run_thread|map|starmap|imap|imap_unordered|apply)$/.test(
                name || last(c.t[0]?.p),
              )
            ? /map$/.test(name || last(c.t[0]?.p))
              ? A.a.slice(i + 1).map(elOf)
              : A.a.slice(i + 1)
            : P.cbArgs?.(c, base, name) || [];
      const p = v.part;
      for (const t of fs) {
        const u = unit(t.f, t.b?.c, t.hu);
        if (u.f.lam) {
          const el0 =
            base && /^(apply|map|filter|sort|then)$/.test(name || '')
              ? elOf(base)
              : A.a[1 - i] && i >= 0 && !A.a[1 - i]?.t.some((x) => x.k === 'fn')
                ? elOf(A.a[1 - i])
                : null;
          const a = bind(u, { a: el0 ? [el0] : args2, kw: new Map(), ks: [] });
          P.push('calls', { id: u.id, l: n.l, ref: 1 });
          P.push('sites', { ids: [u.id], a: a.map((x) => x.e), r: null, l: n.l, c: cs() });
          u.used = 1;
          continue;
        }
        P.stat.ok++;
        const self = t.b
          ? v.self || mk(v.e.k === 'lam' && v.e.inst ? v.e.cap[0] : { k: 'cls', o: t.b.c?.own }, [t.b])
          : null;
        callU([u], self, p ? [...p.a, ...args2] : args2, p?.kw || new Map(), n);
      }
    }
  };
}

/** 標準の型のメソッドを扱う。 */
export function defineMethods(cx) {
  const { T, P, mk, NONE, Tx, cs, elOf, strs, tup, unAt } = cx;

  const STRM = {
    strip: 'strip',
    lstrip: 'strip',
    rstrip: 'strip',
    upper: 'toUpperCase',
    lower: 'toLowerCase',
    casefold: 'toLowerCase',
  };
  const method = (b, name, A, n, c) => {
    const a = A.a;
    const a0 = a[0];
    if (STRM[name] && !a.length) {
      return mk({ k: 'x', o: 'java/lang/String', n: STRM[name], r: b.e, a: [] }, [T.str]);
    }
    const lst = b.t.some((x) => x.k === 'lst' || x.k === 'tup') || b.items || (b.e.k === 'new' && /List$/.test(b.e.o));
    const dct = b.t.some((x) => x.k === 'dct') || b.kv;
    if (
      /^(append|add|appendleft|insert|push|put|put_nowait)$/.test(name) &&
      a.length &&
      (lst || name === 'append' || b.t.some((x) => x.k === 'lst'))
    ) {
      const v = a[a.length - 1];
      if (b.items) {
        if (!b.gen) {
          if (name === 'insert' && a0.e.v === 0) {
            b.items.unshift(v);
          } else {
            b.items.push(v);
          }
          if (cx.fr.cs.some((x) => x.loop)) {
            b.dyn = 1;
          }
        }
      } else {
        b.items = null;
      }
      const lt = b.t.find((x) => x.k === 'lst');
      b.t = [T.lst(uni(lt?.l || [], v.t)), ...b.t.filter((x) => x.k !== 'lst')];
      P.push('muts', { r: b.e, k: 'add', a: [v.e], l: n.l, c: cs() });
      return NONE();
    }
    if (name === 'extend' && a0) {
      if (b.items) {
        if (a0.items && !a0.dyn) {
          b.items.push(...a0.items);
        } else {
          b.items.push(...(a0.items || []));
          b.dyn = 1;
        }
      }
      const lt = b.t.find((x) => x.k === 'lst');
      b.t = [T.lst(uni(lt?.l || [], elOf(a0).t)), ...b.t.filter((x) => x.k !== 'lst')];
      P.push('muts', { r: b.e, k: 'all', a: [a0.e], l: n.l, c: cs() });
      return NONE();
    }
    if (name === 'update' && (dct || !b.t.length) && (a0 || A.kw.size)) {
      for (const [k, v] of [...(a0?.kv || []), ...A.kw]) {
        (b.kv ||= new Map()).set(k, v);
        if (typeof k === 'string') {
          P.push('muts', { r: b.e, k: 'put', a: [Cn(k), v.e], l: n.l, c: cs() });
        }
      }
      if (a0 && !a0.kv) {
        P.push('muts', { r: b.e, k: 'cp', q: 0, a: [a0.e], l: n.l, c: cs() });
      }
      return NONE();
    }
    if (
      (name === 'get' || name === 'pop' || name === 'setdefault') &&
      a0 &&
      (dct || b.t.length === 0 || b.t.some((x) => x.k === 'row'))
    ) {
      const k = P.str1(a0);
      const h = k !== null && b.kv?.get(k);
      if (name === 'pop' && k !== null) {
        b.kv?.delete(k);
        b.t = b.t.map((x) =>
          x.k === 'dmp' && x.fs?.includes(k)
            ? T.other('dmp', x.id + '-' + k, { ...x, k: undefined, id: undefined, fs: x.fs.filter((z) => z !== k) })
            : x.k === 'dmp' && x.of?.length && !x.ex.includes(k)
              ? T.other('dmp', x.id + '-' + k, { ...x, k: undefined, id: undefined, ex: [...x.ex, k] })
              : x,
        );
      }
      const v =
        h ||
        mk(
          k !== null && a0.e.k === 'c'
            ? typeof a0.e.v === 'number'
              ? el(b.e)
              : { k: 'f', o: '', n: k, r: b.e }
            : { k: 'x', o: 'java/util/Map', n: 'get', r: b.e, a: [a0.e] },
          uni(...b.t.map((x) => (x.k === 'dct' ? x.l : []))),
        );
      if (name === 'setdefault' && a[1]) {
        P.push('muts', { r: b.e, k: 'put', a: [a0.e, a[1].e], l: n.l, c: cs() });
      }
      return a[1] && !(a[1].e.k === 'c' && a[1].e.v === null) && !h
        ? { ...v, e: { k: 'alt', c: null, a: [v.e, a[1].e] }, t: uni(v.t, a[1].t) }
        : v;
    }
    if (name === 'pop' && lst) {
      return elOf(b);
    }
    if (/^(items|iteritems)$/.test(name) && !a.length) {
      const vt = uni(...b.t.map((x) => (x.k === 'dct' ? x.l : [])));
      const kv = b.kv && [...b.kv].filter(([k]) => typeof k === 'string');
      const K = mk(
        kv?.length
          ? { k: 'alt', c: null, a: kv.map(([k]) => Cn(k)) }
          : { k: 'x', o: 'java/util/Map', n: 'getKey', r: el(b.e), a: [] },
        [T.str],
        { keyOf: b },
      );
      const V = mk(kv?.length ? { k: 'alt', c: null, a: kv.map(([, v]) => v.e) } : el(b.e), vt, { valOf: b });
      return mk(b.e, [T.lst([T.tup([[T.str], vt])])], { el: tup([K, V]), itemsOf: b });
    }
    if (name === 'keys' && !a.length) {
      return mk(b.e, [T.lst([T.str])], {
        el: elOf({ ...b, t: [T.dct([])] }),
        ...(b.kv
          ? { items: [...b.kv.keys()].filter((k) => typeof k === 'string').map((k) => mk(Cn(k), [T.str])) }
          : {}),
      });
    }
    if (name === 'values' && !a.length && dct) {
      return mk(
        b.e,
        [T.lst(uni(...b.t.map((x) => (x.k === 'dct' ? x.l : []))))],
        b.kv ? { items: [...b.kv.values()] } : {},
      );
    }
    if (name === 'copy' && !a.length) {
      return b;
    }
    if (name === 'join' && a0) {
      const s = P.str1(b);
      const it = a0.items;
      if (it?.length && s !== null) {
        const l = it.map((x) => strs(x)[0]);
        return mk(
          {
            ...SQ(
              '連結した文字列',
              it.map((x) => x.e),
            ),
            jn: (a0.gen && l.length === 1 ? [l[0]] : l).join(s),
          },
          [T.str],
        );
      }
      return mk(SQ('連結した文字列', [a0.e]), [T.str]);
    }
    if (name === 'format' && (b.t.some((x) => x.k === 'str') || b.e.k === 'c' || b.e.k === 'cat' || b.sq)) {
      const f = strs(b)[0];
      let i = 0;
      const ar = [];
      const r = f.replace(/\{(\w*)(?:[.[][^}:]*)?(?:![rs])?(?::[^}]*)?\}/g, (z, k) => {
        const v = k === '' ? a[i++] : /^\d+$/.test(k) ? a[+k] : A.kw.get(k);
        if (!v) {
          return z;
        }
        if (v.e.k === 'c' && typeof v.e.v === 'string') {
          return v.e.v;
        }
        ar.push(v.e);
        return '\u0001';
      });
      return mk({ k: 'cat', r, a: ar }, [T.str]);
    }
    if (/^(split|rsplit|splitlines|partition|findall)$/.test(name)) {
      return mk(b.e, [T.lst([T.str])], { el: mk(b.e, [T.str]) });
    }
    if (
      /^(replace|zfill|ljust|rjust|title|capitalize|encode|decode|removeprefix|removesuffix|center|expandtabs|translate|isoformat|strftime)$/.test(
        name,
      )
    ) {
      return mk(
        /^(encode|decode|isoformat|strftime)$/.test(name)
          ? b.e
          : { k: 'x', o: 'java/lang/String', n: name, r: b.e, a: a.map((x) => x.e) },
        b.t.some((x) => x.k === 'dt') && name === 'replace' ? [T.dt] : [T.str],
      );
    }
    if (
      /^(startswith|endswith|isdigit|isalpha|isspace|isalnum|exists|is_file|is_dir|issubset|isdisjoint)$/.test(name)
    ) {
      return mk({ k: 'x', o: 'java/lang/String', n: name, r: b.e, a: a.map((x) => x.e) }, [T.bool]);
    }
    if (
      /^(date|timestamp|astimezone|time|total_seconds|weekday|total_seconds)$/.test(name) &&
      b.t.some((x) => x.k === 'dt')
    ) {
      return mk(b.e, name === 'timestamp' || name === 'total_seconds' ? [T.num] : [T.dt]);
    }
    if (
      /^(read|read_text|readlines|getvalue)$/.test(name) &&
      (b.path || b.t.some((x) => x.k === 'xi' || x.k === 'str'))
    ) {
      const p = b.path ? P.strs(b.path)[0] : P.strs(b)[0];
      const f = p && P.textFile?.(p);
      if (f) {
        return mk(Cn(f), [T.str]);
      }
      return mk({ k: 'ses', n: '内容', lb: 'ファイル' }, [T.str]);
    }
    if (
      /^(dict|model_dump|to_dict|asdict|_asdict|copy|model_copy|json|model_dump_json|get_json|as_dict|scalar_one_or_none)$/.test(
        name,
      ) &&
      b.t.some((x) => x.k === 'inst')
    ) {
      P.stat.ok++;
      const w = /copy$/.test(name) && A.kw.get('update');
      if (w) {
        const e = { k: 'new', o: 'java/util/HashMap', a: [] };
        for (const x of [b, w]) {
          P.push('muts', { r: e, k: 'cp', q: 0, a: [x.e], l: n.l, c: [] });
        }
        return mk(e, b.t);
      }
      return mk(
        ['exclude_unset', 'exclude_defaults', 'exclude_none', 'skip_defaults'].some((k) => A.kw.get(k)?.e.v === true)
          ? { k: 'us', r: b.e }
          : b.e,
        /json$/.test(name)
          ? [T.str]
          : /copy$/.test(name)
            ? b.t
            : (() => {
                const x = A.kw.get('exclude');
                const ex = x?.items?.map((z) => P.str1(z)).filter(Boolean) || [];
                const inc = A.kw
                  .get('include')
                  ?.items?.map((z) => P.str1(z))
                  .filter(Boolean);
                return [
                  T.other('dmp', b.t.map((z) => z.id).join() + ex.join() + '|' + (inc || ''), { of: b.t, ex, inc }),
                ];
              })(),
      );
    }
    const g = c?.un === undefined || c.un ? cx.guess(b, name, A, n, c) : null;
    if (g) {
      return g;
    }
    if (b.t.length && !n.same) {
      P.stat.ext++;
    } else {
      unAt(n);
    }
    if (!b.t.length && P.dbg && P.emit) {
      P.dbg.push([name, Tx(cx.fr.m, F(n, 'function')).replace(/\s+/g, ' ').slice(0, 70), cx.fr.m.path + ':' + n.l]);
    }
    if (!a.length && /^(__\w+__)$/.test(name)) {
      return mk(UNK);
    }
    return mk(
      { k: 'x', o: 'py/Object', n: name, r: b.e, a: a.map((x) => x.e) },
      b.t.some((x) => x.k === 'xi') ? [T.xi(b.t.find((x) => x.k === 'xi').p + '.' + name)] : [],
    );
  };
  cx.method = method;
}

/** 型を特定できない呼び出しと、with の開始を扱う。 */
export function defineGuess(cx) {
  const { P, mk, mro, findM, unit, callU, isAbs } = cx;

  /** 型を特定できない呼び出しは、名前が一致するメソッドが少ない場合だけ、推定として対応付ける。 */
  const guess = (b, name, A, n, c) => {
    if (
      b.t.some((x) => /^(xi|str|num|lst|dct|dt|ext|df|ser|sa|dj|rows|cur|ctl|tup|row|bool|none)$/.test(x.k)) &&
      !b.t.some((x) => x.k === 'inst')
    ) {
      return null;
    }
    if (COMMON.has(name) || /^_/.test(name) || name.length < 4) {
      return null;
    }
    if (!P.mByN) {
      P.mByN = new Map();
      for (const k of P.classes) {
        for (const f of k.fn.values()) {
          (P.mByN.get(f.n) || P.mByN.set(f.n, []).get(f.n)).push(f);
        }
      }
    }
    const l0 = P.mByN.get(name) || [];
    const l = l0.filter((f) => !f.m.test || cx.fr.m.test);
    if (!l.length) {
      return null;
    }
    const need = A.a.length + A.kw.size;
    const fit = l.filter(
      (f) =>
        f.ps.length >= Math.min(need, f.ps.length) &&
        (f.ps.some((p) => p.st) || (need <= f.ps.length && [...A.kw.keys()].every((k) => f.ps.some((p) => p.n === k)))),
    );
    if (!fit.length) {
      return null;
    }
    const top = fit.filter((f) => !isAbs(f));
    const h = top.length ? top : fit;
    const rel = new Set(h.map((f) => mro(f.c)[mro(f.c).length - 1]));
    if (h.length > 3 && rel.size > 1) {
      n.same = h.length;
      return null;
    }
    P.stat.guess++;
    void c;
    return callU(
      h.slice(0, 4).map((f) => unit(f, f.c)),
      b,
      null,
      null,
      n,
      { A, guess: 1 },
    );
  };
  cx.guess = guess;
  /** with で開始する処理の値。 */
  const enter = (v, n, a) => {
    const p = P.enter?.(v, n, a);
    if (p) {
      return p;
    }
    const cm = v.t.find((x) => x.k === 'cm');
    if (cm) {
      return mk(v.e, cm.u.rt);
    }
    const i = v.t.find((x) => x.k === 'inst');
    if (i) {
      const f = findM(i.c, '__enter__') || findM(i.c, '__aenter__');
      const q = findM(i.c, '__exit__') || findM(i.c, '__aexit__');
      let r = v;
      if (f) {
        const x = callU([unit(f, i.c)], v, [], new Map(), n);
        r = x.t.length && !x.t.some((y) => y.k === 'inst' && y.c === i.c) ? x : { ...v };
      }
      if (q) {
        callU([unit(q, i.c)], v, [], new Map(), n);
      }
      return r;
    }
    return v;
  };
  cx.enter = enter;
}
