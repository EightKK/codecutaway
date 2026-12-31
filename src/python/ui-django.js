// Django の URL とビューの解析。
import { F } from './ast.js';
import { UNK, last, req } from './common.js';
import { hook } from './db-common.js';
import { ACT, HTTP, join, miniYaml } from './ui.js';

/** Django の画面・API のクラスを扱う。 */
export function defineDjangoViews(cx) {
  const { P, T, mk, strOf } = cx;

  // ---------- Django ----------
  const VB =
    /(^|\.)(View|APIView|TemplateView|ListView|DetailView|CreateView|UpdateView|DeleteView|FormView|RedirectView|GenericAPIView|ViewSet|GenericViewSet|ModelViewSet|ReadOnlyModelViewSet|ListAPIView|CreateAPIView|RetrieveAPIView|DestroyAPIView|UpdateAPIView|ListCreateAPIView|RetrieveUpdateAPIView|RetrieveDestroyAPIView|RetrieveUpdateDestroyAPIView|MethodView|Resource|LoginView|LogoutView|\w+Mixin|\w+View)$/;
  const VIEW = (c) => P.extBase(c, VB);
  cx.VIEW = VIEW;
  P.isView = VIEW;
  const EB = (c, re) => P.mro(c).some((k) => k.bx.some((p) => re.test(last(p))));
  cx.EB = EB;
  /** 画面・APIのクラスが対象とするモデル。 */
  const viewM = (c) => {
    for (const k of ['queryset', 'model']) {
      const a = P.attrD(c, k);
      if (a?.v) {
        const v = P.evIn(a.c.m, a.v, a.c.env, a.c);
        const t = v.t.find((x) => x.k === 'dj' || x.k === 'mgr');
        if (t) {
          return t.m;
        }
        const q = v.t.find((x) => x.k === 'cls' && P.modelOf(x.c));
        if (q) {
          return q.c;
        }
      }
    }
    const s = P.attrD(c, 'serializer_class') || P.attrD(c, 'form_class');
    if (s?.v) {
      const v = P.evIn(s.c.m, s.v);
      const t = v.t.find((x) => x.k === 'cls');
      if (t) {
        return P.metaM(t.c);
      }
    }
    const g = P.findM(c, 'get_queryset');
    if (g) {
      const t = P.unit(g, c).rt.find((x) => x.k === 'dj' || x.k === 'mgr');
      if (t) {
        return t.m;
      }
    }
    return null;
  };
  cx.viewM = viewM;
  const qsOf = (c, self, n) => {
    const g = P.findM(c, 'get_queryset');
    if (g) {
      return P.callU([P.unit(g, c)], self, [], new Map(), n);
    }
    const m = viewM(c);
    const a = P.attrD(c, 'queryset');
    if (a?.v) {
      const v = P.evIn(a.c.m, a.v, a.c.env, a.c);
      if (v.t.some((x) => x.k === 'dj' || x.k === 'mgr')) {
        return { ...v, ran: 0 };
      }
    }
    return m ? mk(P.rowE(P.modelOf(m).t), [T.mgr(m)]) : null;
  };
  const one = (c, self, n) => {
    const g = P.findM(c, 'get_object');
    if (g) {
      return P.callU([P.unit(g, c)], self, [], new Map(), n);
    }
    const q = qsOf(c, self, n);
    const t = q?.t.find((x) => x.k === 'dj' || x.k === 'mgr');
    if (!t) {
      return mk(UNK);
    }
    const lf = P.attrD(c, 'lookup_field');
    const k = (lf?.v && strOf(lf.c.m, lf.v)) || 'pk';
    return P.djM(q, t.m, 'get', { a: [], kw: new Map([[k, mk(req('path', k))]]), ks: [] }, n) || mk(UNK);
  };
  const serC = (c) => {
    const g = P.findM(c, 'get_serializer_class') || P.findM(c, 'get_form_class');
    if (g) {
      const l = P.unit(g, c)
        .rt.filter((x) => x.k === 'cls')
        .map((x) => x.c);
      if (l.length) {
        return l;
      }
    }
    const a = P.attrD(c, 'serializer_class') || P.attrD(c, 'form_class');
    const t = a?.v && P.evIn(a.c.m, a.v).t.find((x) => x.k === 'cls');
    return t ? [t.c] : [];
  };
  const serI = (c, inst) => {
    const l = serC(c);
    return l.length
      ? mk(
          { k: 'new', o: l[0].own, a: [] },
          l.map((x) => T.inst(x, 'new')),
          { kwv: inst ? new Map([['instance', inst]]) : new Map() },
        )
      : null;
  };
  hook(P, 'call', (c, b, name, A, n) => {
    if (c.asv && !b) {
      const h = HTTP.test(P.fr().u.f.n) ? P.fr().u.f.n : 'get';
      const u = P.emit ? cx.viewFns(c.asv).get(h) : null;
      if (u) {
        P.push('calls', { id: u.id, l: n.l });
        P.push('sites', { ids: [u.id], a: [], r: null, l: n.l, c: P.cs() });
      }
      return mk(UNK, [T.xi('http.Response')]);
    }
    if (!b || c.t.some((x) => x.k === 'fn')) {
      return null;
    }
    const it = b.t.find((x) => x.k === 'inst' && VIEW(x.c));
    if (it) {
      if (name === 'get_queryset') {
        return qsOf(it.c, b, n);
      }
      if (name === 'get_object') {
        return one(it.c, b, n);
      }
      if (/^(get_serializer|get_form)$/.test(name)) {
        const v = serI(
          it.c,
          A.kw.get('instance') || (A.a[0] && !(A.a[0].e.k === 'c' && A.a[0].e.v === null) ? A.a[0] : null),
        );
        if (v) {
          return v;
        }
      }
      if (/^(filter_queryset|paginate_queryset)$/.test(name) && A.a[0]) {
        P.used(A.a[0]);
        return A.a[0];
      }
      if (name === 'render_to_response') {
        return mk(UNK);
      }
    }
    if (name === 'as_view') {
      const t = b.t.find((x) => x.k === 'cls');
      if (t) {
        return mk(UNK, [], { asv: t.c, kw: A.kw });
      }
    }
    const f = b.t.find((x) => x.k === 'fn');
    if (f && /^(delay|apply_async|send|kiq|enqueue|s|si|send_with_options)$/.test(name)) {
      const u = P.unit(f.f, f.b?.c, f.hu);
      u.used = 1;
      const as = name === 'apply_async' ? A.a[0]?.items || [] : A.a;
      const kw = name === 'apply_async' ? A.a[1]?.kv || new Map() : A.kw;
      P.callU([u], null, as, kw, n);
      return mk(UNK);
    }
    return null;
  });
  Object.assign(cx, { qsOf, one, serI });
}

/** Django が提供する標準の処理を扱う。 */
export function defineDjangoBuiltins(cx) {
  const { P, T, mk, strOf, VIEW, EB, viewM, qsOf, one, serI } = cx;

  hook(P, 'superCall', (sc, cls, name, A, n) => {
    if (!sc || !VIEW(sc)) {
      return null;
    }
    const b = mk({ k: 'this' }, [T.inst(sc)]);
    if (name === 'get_queryset') {
      const m = viewM(sc);
      const a = P.attrD(sc, 'queryset');
      const v = a?.v && P.evIn(a.c.m, a.v, a.c.env, a.c);
      return v?.t.length ? { ...v, ran: 0 } : m ? mk(P.rowE(P.modelOf(m).t), [T.mgr(m)]) : null;
    }
    if (/^(form_valid|perform_create|perform_update)$/.test(name) && A.a[0]) {
      const o = name === 'perform_update' || EB(sc, /^UpdateView$/) ? 'U' : 'C';
      const i = A.a[0].t.find((x) => x.k === 'inst' && P.isForm(x.c));
      const f = i && P.findM(i.c, 'save');
      if (EB(sc, /^FormView$/)) {
        return mk(UNK);
      }
      if (f) {
        return P.callU([P.unit(f, i.c)], A.a[0], [], new Map(), n);
      }
      if (i) {
        return P.formSave(A.a[0], i.c, n, o) || mk(UNK);
      }
      const m = viewM(sc);
      if (m) {
        sv(sc, mk(UNK, [], { m }), o, n);
      }
      return mk(UNK);
    }
    if (/^(create|update|partial_update|destroy|list|retrieve|get|post|delete|put|patch)$/.test(name)) {
      impl(sc, name, b, n);
      return mk(UNK, [T.xi('http.Response')]);
    }
    if (name === 'get_context_data') {
      return mk({ k: 'new', o: 'java/util/HashMap', a: [] }, [T.dct([])], { kv: new Map() });
    }
    if (name === 'get_object') {
      return one0(sc, b, n);
    }
    return null;
  });
  const one0 = (c, self, n) => {
    const q = qsOf(c, self, n);
    const t = q?.t.find((x) => x.k === 'dj' || x.k === 'mgr');
    return t ? P.djM(q, t.m, 'get', { a: [], kw: new Map([['pk', mk(req('path', 'pk'))]]), ks: [] }, n) : mk(UNK);
  };
  /** Django が提供する標準の処理（一覧・登録・更新・削除）。 */
  const impl = (c, name, self, n) => {
    const call = (k, a) => {
      const f = P.findM(c, k);
      return f ? P.callU([P.unit(f, c)], self, a, new Map(), n) || true : null;
    };
    const cv = EB(c, /^(CreateView|CreateAPIView)$/);
    const uv = EB(c, /^UpdateView$/);
    const fv = EB(c, /^FormView$/);
    if (name === 'get') {
      name = EB(c, /^(ListView|ListAPIView|ListCreateAPIView)$/)
        ? 'list'
        : cv || fv || EB(c, /^TemplateView$/)
          ? 'none'
          : 'retrieve';
    }
    if (name === 'post') {
      name = uv ? 'update' : EB(c, /^DeleteView$/) ? 'destroy' : 'create';
    }
    if (name === 'put' || name === 'patch') {
      name = 'update';
    }
    if (name === 'delete') {
      name = 'destroy';
    }
    if (name === 'list') {
      const q = qsOf(c, self, n);
      if (q) {
        P.used({ ...q, t: q.t.map((x) => (x.k === 'mgr' ? T.dj({ m: x.m, md: 'inst', f: [] }) : x)), ran: 0, ql: n.l });
      }
    } else if (name === 'retrieve') {
      one(c, self, n);
    } else if (name === 'create') {
      const s = serI(c, null) || (viewM(c) ? mk(UNK, [], { m: viewM(c) }) : null);
      if (s && !call('form_valid', [s]) && !call('perform_create', [s])) {
        sv(c, s, 'C', n);
      }
    } else if (name === 'update' || name === 'partial_update') {
      const o = one(c, self, n);
      const s = serI(c, o) || (viewM(c) ? mk(UNK, [], { m: viewM(c) }) : null);
      if (s && !call('form_valid', [s]) && !call('perform_update', [s])) {
        sv(c, s, 'U', n);
      }
    } else if (name === 'destroy') {
      const o = one(c, self, n);
      if (!call('perform_destroy', [o])) {
        const m = viewM(c);
        if (m && P.modelOf(m)?.t) {
          P.op(P.modelOf(m).t, 'D', n.l);
        }
      }
    }
    call('get_context_data', []);
    call('get_success_url', []);
  };
  const sv = (c, s, o, n) => {
    if (s.t.length) {
      P.call(mk(UNK), s, 'save', { a: [], kw: new Map(), ks: [] }, n);
      return;
    }
    const M = P.modelOf(s.m);
    if (M?.t) {
      P.op(M.t, o, n.l);
      const a = P.attrD(c, 'fields');
      const fs =
        a?.v && /^(list|tuple)$/.test(a.v.t)
          ? a.v.c.map((x) => strOf(a.c.m, x)).filter(Boolean)
          : [...M.cols].filter(([, x]) => !x.pk && !x.now).map((x) => x[0]);
      for (const f of fs) {
        const q = M.cols.get(f)?.c || M.rel.get(f)?.fk;
        if (q) {
          P.colr(M.t, q, n.l, o);
          P.push('vals', { t: M.t, q, op: o, e: req('body', f), l: n.l, c: P.cs(), st: o === 'U' ? { w: [] } : null });
        }
      }
    }
  };
  const VS = {
    ModelViewSet: ['list', 'create', 'retrieve', 'update', 'partial_update', 'destroy'],
    ReadOnlyModelViewSet: ['list', 'retrieve'],
    CreateModelMixin: ['create'],
    ListModelMixin: ['list'],
    RetrieveModelMixin: ['retrieve'],
    UpdateModelMixin: ['update', 'partial_update'],
    DestroyModelMixin: ['destroy'],
    ListAPIView: ['get'],
    CreateAPIView: ['post'],
    RetrieveAPIView: ['get'],
    DestroyAPIView: ['delete'],
    UpdateAPIView: ['put', 'patch'],
    ListCreateAPIView: ['get', 'post'],
    RetrieveUpdateAPIView: ['get', 'put', 'patch'],
    RetrieveDestroyAPIView: ['get', 'delete'],
    RetrieveUpdateDestroyAPIView: ['get', 'put', 'patch', 'delete'],
    ListView: ['get'],
    DetailView: ['get'],
    CreateView: ['get', 'post'],
    UpdateView: ['get', 'post'],
    DeleteView: ['get', 'post'],
    FormView: ['get', 'post'],
    TemplateView: ['get'],
  };
  Object.assign(cx, { impl, VS });
}

/** Django の URL の定義を読み取る。 */
export function defineDjangoUrls(cx) {
  const { P, T, mk, Tx, strOf, kwN, posN, fnT, pathOf, EB, viewM, impl, VS } = cx;

  /** 継承した標準の処理を、仮のメソッドとして作る。 */
  const virt = (c, name) => {
    const k = `${c.own}.${name}`;
    const h = (P.virts ||= new Map()).get(k);
    if (h) {
      return h;
    }
    const u = {
      key: k,
      virt: 1,
      f: {
        n: name,
        nm: name,
        m: c.m,
        l: c.nl,
        nl: c.nl,
        e: c.nl,
        c,
        dec: [],
        ps: [],
        doc: 'フレームワークが提供する標準の処理。',
        kd: [],
        own: c.own,
        loc: new Set(),
        use: new Set(),
      },
      sc: c,
      m: c.m,
      own: c.own,
      caps: [],
      nc: 0,
      pt: [],
      pl: [],
      rt: [],
      env: new Map(),
      id: `${c.own}.${name}()Ljava/lang/Object;`,
    };
    P.virtRun(u, () => impl(c, name, mk({ k: 'this' }, [T.inst(c)]), { l: c.nl, t: '', c: [], p: {} }));
    P.virts.set(k, u);
    return u;
  };
  const viewFns = (c) => {
    const o = new Map();
    for (const k of P.mro(c)) {
      for (const [n, f] of k.fn) {
        if ((HTTP.test(n) || ACT[n]) && !o.has(n)) {
          o.set(n, P.unit(f, c));
        }
      }
    }
    for (const k of P.mro(c)) {
      for (const p of k.bx) {
        for (const n of VS[last(p)] || []) {
          if (!o.has(n)) {
            o.set(n, virt(c, n));
          }
        }
      }
    }
    return o;
  };
  cx.viewFns = viewFns;
  const djUrls = (out) => {
    const names = (P.urlNames = new Map());
    const vals = (b) => b;
    void vals;
    // [*router.urls] は、構文解析では (*router).urls になる
    const objOf = (n) => {
      const o = F(n, 'object');
      return o?.t === 'list_splat' ? o.c[0] : o;
    };
    /** DRF のルーターの urls。 */
    const isRouter = (m, n) =>
      n?.t === 'attribute' &&
      Tx(m, F(n, 'attribute')) === 'urls' &&
      !/admin\.site/.test(Tx(m, n)) &&
      P.refOf(m, objOf(n))?.k === 'var';
    const listOf = (m, n, d = 0) => {
      if (!n || d > 6) {
        return [];
      }
      if (isRouter(m, n)) {
        return [[m, n]];
      }
      if (n.t === 'list' || n.t === 'tuple') {
        return n.c.map((x) => [m, x]);
      }
      if (n.t === 'binary_operator') {
        return n.c.flatMap((x) => listOf(m, x, d + 1));
      }
      if (n.t === 'identifier' || n.t === 'attribute') {
        const b = P.refOf(m, n);
        return b?.k === 'var' ? listV(b.m, b.n, d + 1) : [];
      }
      if (n.t === 'call') {
        const f = last(fnT(m, n));
        return /^(i18n_patterns|format_suffix_patterns|list)$/.test(f)
          ? posN(n).flatMap((x) => (/call|string/.test(x.t) ? [[m, x]] : listOf(m, x, d + 1)))
          : [];
      }
      return [];
    };
    const listV = (m, name, d = 0) => {
      const o = [];
      for (const s of m.ast.c) {
        const a = s.t === 'expression_statement' && s.c[0];
        if (a && /assignment/.test(a.t) && Tx(m, F(a, 'left')) === name) {
          o.push(...listOf(m, F(a, 'right'), d));
        }
      }
      return o;
    };
    const rtr = (m, name) => {
      const o = [];
      const w = (n) => {
        if (n.t === 'call') {
          const f = F(n, 'function');
          if (f?.t === 'attribute' && Tx(m, F(f, 'attribute')) === 'register' && Tx(m, F(f, 'object')) === name) {
            const a = posN(n);
            o.push([
              strOf(m, a[0] || kwN(m, n, 'prefix')) || '',
              a[1] || kwN(m, n, 'viewset'),
              n.l,
              strOf(m, kwN(m, n, 'basename')),
            ]);
          }
        }
        n.c.forEach(w);
      };
      w(m.ast);
      return o;
    };
    const rx = (s, re) =>
      re
        ? pathOf(
            s
              .replace(/^\^|\$$/g, '')
              .replace(/\(\?P<(\w+)>(?:[^()]|\([^()]*\))*\)/g, '{$1}')
              .replace(/\((?!\?)[^()]*\)/g, '{x}')
              .replace(/\\([./-])/g, '$1')
              .replace(/[?*+]$/g, '')
              .replace(/\/\?/g, '/'),
          )
        : pathOf(s);
    const seen = new Set();
    const add = (u, ms, p, l, m) => {
      for (const h of ms) {
        out.push({ m: h, p, u, l, f: m.path });
      }
    };
    const vset = (m, pre, vn, l, bn) => {
      const r = P.deref(P.refOf(m, vn));
      if (r?.k !== 'cls') {
        return;
      }
      const c = r.c;
      const g = viewFns(c);
      const lf = P.attrD(c, 'lookup_url_kwarg') || P.attrD(c, 'lookup_field');
      const lk = (lf?.v && strOf(lf.c.m, lf.v)) || 'pk';
      const base = bn || pre.replace(/.*\//, '');
      for (const [k, [h, d]] of Object.entries(ACT)) {
        if (g.has(k)) {
          const p = join(pre, d.replace('pk', lk));
          add(g.get(k), [h], p, l, m);
          names.set(`${base}-${d ? 'detail' : 'list'}`, p);
        }
      }
      for (const k of P.mro(c)) {
        for (const f of k.fn.values()) {
          const d = f.dec.find(
            (x) => x.t === 'call' && /(^|\.)(action|detail_route|list_route)$/.test(Tx(f.m, F(x, 'function'))),
          );
          if (!d) {
            continue;
          }
          const ms = (kwN(f.m, d, 'methods')?.c || []).map((x) => (strOf(f.m, x) || '').toUpperCase()).filter(Boolean);
          const det = /detail_route/.test(Tx(f.m, F(d, 'function'))) || Tx(f.m, kwN(f.m, d, 'detail')) === 'True';
          const up = strOf(f.m, kwN(f.m, d, 'url_path')) || f.n;
          add(P.unit(f, c), ms.length ? ms : ['GET'], join(pre, det ? `{${lk}}` : '', rx(up, 1)), l, m);
        }
      }
    };
    /** 変数に代入した View と、デコレーターで包んだ View（login_required(X.as_view()) など）から、元の View を求める。 */
    const viewOf = (m, n, d = 0) => {
      if (!n || d > 6) {
        return [m, n];
      }
      if (n.t === 'call') {
        if (/(^|\.)(as_view|include)$/.test(fnT(m, n)) || P.deref(P.refOf(m, F(n, 'function')))?.k === 'cls') {
          return [m, n];
        }
        const a = posN(n)[0];
        return a && a.t !== 'string' ? viewOf(m, a, d + 1) : [m, n];
      }
      const b = /^(identifier|attribute)$/.test(n.t) && !isRouter(m, n) ? P.refOf(m, n) : null;
      return b?.k === 'var' && b.v?.t === 'call' ? viewOf(b.m, b.v, d + 1) : [m, n];
    };
    const go = (m, l, pre, ns, d) => {
      for (const [mm, n] of l) {
        if (d > 8) {
          return;
        }
        if (n.t !== 'call') {
          if (isRouter(mm, n)) {
            router(mm, n, pre);
          } else if (n.t === 'list_splat' || n.t === 'attribute' || n.t === 'identifier') {
            go(mm, listOf(mm, n.t === 'list_splat' ? n.c[0] : n), pre, ns, d + 1);
          }
          continue;
        }
        const f = last(fnT(mm, n));
        if (!/^(path|re_path|url)$/.test(f)) {
          continue;
        }
        const a = posN(n);
        const s = strOf(mm, a[0]) ?? '';
        const p = join(pre, rx(s, f !== 'path'));
        const [vm, v] = viewOf(mm, a[1] || kwN(mm, n, 'view'));
        const nm = strOf(mm, kwN(mm, n, 'name'));
        if (nm) {
          names.set((ns ? ns + ':' : '') + nm, p);
          if (!names.has(nm)) {
            names.set(nm, p);
          }
        }
        const vf = fnT(vm, v);
        if (/(^|\.)include$/.test(vf)) {
          let x = posN(v)[0];
          let ns2 = strOf(vm, kwN(vm, v, 'namespace'));
          if (x?.t === 'tuple') {
            ns2 ||= strOf(vm, x.c[1]);
            x = x.c[0];
          }
          const str = strOf(vm, x);
          if (str) {
            const q =
              P.mods.find((k) => k.name.replace(/\//g, '.') === str) ||
              P.mods.find((k) => k.path.endsWith(str.replace(/\./g, '/') + '.py'));
            if (q) {
              seen.add(q);
              const an = q.top.get('app_name')?.v;
              go(q, listV(q, 'urlpatterns'), p, ns2 || (an && strOf(q, an)) || ns, d + 1);
            }
          } else if (x && /\.urls$/.test(Tx(vm, x))) {
            router(vm, x, p);
          } else if (x) {
            const b = P.refOf(vm, x);
            if (b?.k === 'mod') {
              seen.add(b.m);
              go(b.m, listV(b.m, 'urlpatterns'), p, ns2 || ns, d + 1);
            } else {
              go(vm, listOf(vm, x), p, ns2 || ns, d + 1);
            }
          }
          continue;
        }
        if (!v) {
          continue;
        }
        if (/\.as_view$/.test(vf)) {
          const c = P.deref(P.refOf(vm, F(F(v, 'function'), 'object')))?.c;
          if (!c) {
            continue;
          }
          const mp = posN(v)[0];
          if (mp?.t === 'dictionary') {
            const g = viewFns(c);
            for (const x of mp.c) {
              const h = strOf(vm, F(x, 'key'));
              const k = strOf(vm, F(x, 'value'));
              if (g.has(k)) {
                add(g.get(k), [h.toUpperCase()], p, n.l, mm);
              }
            }
            continue;
          }
          for (const [k, u] of viewFns(c)) {
            if (HTTP.test(k)) {
              add(u, [k.toUpperCase()], p, n.l, mm);
              const tn = P.attrD(c, 'template_name');
              const tv = tn?.v
                ? strOf(tn.c.m, tn.v)
                : kwN(vm, v, 'template_name')
                  ? strOf(vm, kwN(vm, v, 'template_name'))
                  : EB(c, /^(ListView|DetailView|CreateView|UpdateView|DeleteView)$/) && viewM(c)
                    ? `${appD(c)}/${viewM(c).n.toLowerCase()}_${EB(c, /^ListView$/) ? 'list' : EB(c, /^DetailView$/) ? 'detail' : EB(c, /^DeleteView$/) ? 'confirm_delete' : 'form'}.html`
                    : null;
              if (tv && k === 'get') {
                P.navs.push({ u, to: tv, l: u.f.nl, ft: 1 });
              }
              const su = P.attrD(c, 'success_url');
              if (su?.v && k === 'post') {
                const s0 = strOf(su.c.m, su.v) || (su.v.t === 'call' ? '\u0004' + strOf(su.c.m, posN(su.v)[0]) : null);
                if (s0) {
                  P.navs.push({ u, to: s0, rd: 1, l: su.l });
                }
              }
            }
          }
          continue;
        }
        if (/\.urls$/.test(Tx(vm, v))) {
          if (!/admin\.site/.test(Tx(vm, v))) {
            router(vm, v, p);
          }
          continue;
        }
        const r = P.deref(P.refOf(vm, v));
        if (r?.k === 'inst') {
          // View をクラスのインスタンスで指定する書き方（フィードなど）
          const g = ['__call__', 'items', 'get_object'].map((k) => P.findM(r.c, k)).find(Boolean);
          if (g) {
            add(P.unit(g, r.c), [g.n === '__call__' ? 'ANY' : 'GET'], p, n.l, mm);
          }
        }
        if (r?.k === 'fn') {
          const g = r.f;
          const av = g.dec.find(
            (x) => x.t === 'call' && /(^|\.)(api_view|require_http_methods)$/.test(Tx(g.m, F(x, 'function'))),
          );
          const rq = g.kd.includes('require_POST')
            ? ['POST']
            : g.kd.some((x) => /^require_(GET|safe)$/.test(x))
              ? ['GET']
              : null;
          const ms = av
            ? (posN(av)[0]?.c || []).map((x) => (strOf(g.m, x) || '').toUpperCase()).filter(Boolean)
            : rq || [];
          add(P.unit(g, null), ms.length ? ms : av ? ['GET'] : ['ANY'], p, n.l, mm);
        }
      }
    };
    const router = (m, x, p) => {
      const o = objOf(x);
      const nm = Tx(m, o);
      let b = o.t === 'identifier' ? P.refOf(m, o) : null;
      const mm = b?.k === 'var' ? b.m : m;
      for (const [pre, v, l, bn] of rtr(mm, b?.k === 'var' ? b.n : nm)) {
        if (v) {
          vset(mm, join(p, rx(pre, 1)), v, l, bn);
        }
      }
    };
    const appD = (c) => {
      const q = c.m.path.split('/');
      const i = q.findIndex((x) => /^views/.test(x));
      return q[(i < 0 ? q.length - 1 : i) - 1] || '';
    };
    const L = P.mods.filter((m) => !m.test && m.top.has('urlpatterns'));
    if (!L.length) {
      return;
    }
    const roots = new Set();
    for (const m of P.mods) {
      const s = m.top.get('ROOT_URLCONF');
      const v = s?.v && strOf(m, s.v);
      const q =
        v &&
        P.mods.find(
          (k) =>
            k.path.endsWith(v.replace(/\./g, '/') + '.py') &&
            (m.path.split('/')[0] === k.path.split('/')[0] || true) &&
            k.path.startsWith(
              m.path
                .split('/')
                .slice(0, -2)
                .join('/')
                .replace(/\/settings$/, ''),
            ),
        );
      if (q) {
        roots.add(q);
      }
    }
    for (const m of roots) {
      seen.add(m);
      go(m, listV(m, 'urlpatterns'), '', '', 0);
    }
    for (const m of L) {
      if (!seen.has(m)) {
        const inc = L.some((x) => x !== m && x.text.includes(m.name.replace(/\//g, '.')));
        if (!inc) {
          seen.add(m);
          go(m, listV(m, 'urlpatterns'), '', '', 0);
        }
      }
    }
    for (const m of L) {
      if (!seen.has(m)) {
        seen.add(m);
        go(m, listV(m, 'urlpatterns'), '', '', 0);
      }
    }
  };
  cx.djUrls = djUrls;
}

/** 入口の一覧を作る。 */
export function defineEntries(cx) {
  const { P, pathOf, djUrls } = cx;

  hook(P, 'round', () => {
    P.virts = new Map();
    const nv = P.navs;
    P.navs = [];
    djUrls([]);
    P.navs = nv;
  });
  hook(P, 'begin', () => {
    P.virts = new Map();
  });

  // ---------- 入口の一覧 ----------
  P.entries = () => {
    const out = [];
    djUrls(out);
    const L = [...(P.routers || [])].filter((r) => r.ep === cx.ep);
    const go = (r, pre, deps, d) => {
      if (d > 8) {
        return;
      }
      for (const x of r.routes) {
        for (const h of x.ms.length ? x.ms : ['GET']) {
          out.push({
            m: h,
            p: join(pre, pathOf(x.p)),
            u: x.u,
            l: x.l,
            deps: [...deps, ...r.deps, ...(x.deps || [])],
            d: x.d,
            bp: r.name,
            nm: x.nm,
          });
        }
      }
      for (const k of r.kids) {
        go(k.r, join(pre, k.ov ? k.p : k.p + '/' + k.r.prefix), [...deps, ...r.deps, ...(k.deps || [])], d + 1);
      }
    };
    for (const r of L) {
      if (!r.par) {
        go(r, r.prefix, [], 0);
      }
    }
    // AWS Lambda
    const hs = [];
    const ev = (c) => {
      for (const f of P.others) {
        if (!/\.ya?ml$/.test(f.path) || !/\bhandler:/i.test(f.text)) {
          continue;
        }
        const y = miniYaml(f.text);
        const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
        const g = y.Globals?.Function || {};
        for (const [n, r] of Object.entries(y.Resources || {})) {
          const p = r?.Properties;
          if (!p || !/^AWS::(Serverless|Lambda)::Function$/.test(r.Type)) {
            continue;
          }
          hs.push({
            h: p.Handler || g.Handler,
            d: [dir, typeof (p.CodeUri || g.CodeUri) === 'string' ? p.CodeUri || g.CodeUri : ''],
            n,
            ev: Object.values(p.Events || {}).map((e) => ({ t: e?.Type, p: e?.Properties || {} })),
          });
        }
        for (const [n, r] of Object.entries(y.functions || {})) {
          if (r?.handler) {
            hs.push({
              h: r.handler,
              d: [dir],
              n,
              ev: [].concat(r.events || []).map((e) => {
                const k = typeof e === 'string' ? e : Object.keys(e)[0];
                const v = e[k];
                return /^http(Api)?$/.test(k)
                  ? {
                      t: 'Api',
                      p:
                        typeof v === 'string'
                          ? { Method: v.split(' ')[0], Path: v.split(' ')[1] || '' }
                          : { Method: v?.method, Path: v?.path },
                    }
                  : { t: k === 'schedule' ? 'Schedule' : k, p: typeof v === 'string' ? { Schedule: v } : v || {} };
              }),
            });
          }
        }
      }
      void c;
    };
    ev();
    const used = new Set();
    for (const h of hs) {
      if (typeof h.h !== 'string') {
        continue;
      }
      const i = h.h.lastIndexOf('.');
      const fn = h.h.slice(i + 1);
      const mp = h.h.slice(0, i).replace(/\./g, '/');
      const norm = (s) => {
        const o = [];
        for (const x of s.split('/')) {
          if (x === '..') {
            o.pop();
          } else if (x && x !== '.') {
            o.push(x);
          }
        }
        return o.join('/');
      };
      const m =
        P.modOf.get(norm([...h.d, mp].join('/')) + '.py') ||
        P.mods.find((k) => k.path.endsWith('/' + mp + '.py') || k.path === mp + '.py');
      const f = m?.top.get(fn)?.f;
      if (!f) {
        continue;
      }
      const u = P.unit(f, null);
      used.add(u);
      let any = 0;
      for (const e of h.ev) {
        if (/^(Api|HttpApi|HttpApiEvent)$/.test(e.t) && typeof e.p.Path === 'string') {
          any = 1;
          out.push({
            m: (e.p.Method || 'ANY').toUpperCase().replace('*', 'ANY'),
            p: join(pathOf(e.p.Path)),
            u,
            l: u.f.nl,
            lam: 1,
          });
        } else if (/^Schedule(V2)?$/.test(e.t)) {
          u.en = '定期処理';
          any = 1;
        } else if (e.t) {
          u.en = /SQS|sqs|SNS|sns|Kinesis|stream|MQ|IoTRule/.test(e.t) ? 'メッセージ受信' : 'Lambda関数';
          any = 1;
        }
      }
      if (!any) {
        u.en = 'Lambda関数';
      }
    }
    for (const m of P.mods) {
      if (!m.test) {
        for (const f of m.fns) {
          const u = P.units.get(f.key);
          if (
            u &&
            !used.has(u) &&
            f.ps.length === 2 &&
            f.ps[0].n === 'event' &&
            f.ps[1].n === 'context' &&
            !out.some((x) => x.u === u)
          ) {
            u.en ||= 'Lambda関数';
          }
        }
      }
    }
    // コマンド
    for (const c of P.classes) {
      if (P.extBase(c, /management\.base\.(BaseCommand|AppCommand|LabelCommand)$|(^|\.)BaseCommand$/)) {
        const f = P.findM(c, 'handle');
        if (f && c.fn.has('handle')) {
          P.unit(f, c).en = 'コマンド';
        }
      }
    }
    for (const m of P.mods) {
      if (m.main && !m.test) {
        const u = P.units.get(m.init0.key);
        if (u) {
          u.en = u.st ? '' : 'コマンド';
        }
      }
    }
    return out;
  };
}
