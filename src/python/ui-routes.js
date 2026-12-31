// FastAPI・Flask などのルーティングと、リクエストの解析。
import { F, FF } from './ast.js';
import { Cn, SQ, UNK, el, last, req } from './common.js';
import { hook } from './db-common.js';
import { HTTP } from './ui.js';

/** FastAPI・Flask などのルーティングを扱う。 */
export function defineRouting(cx) {
  const { P, T, mk, S1, Tx, strOf, kwN, posN, fnT, live, pathOf } = cx;

  // ---------- ルーティング（FastAPI・Flask など） ----------
  const RT =
    /(^|\.)(FastAPI|APIRouter|Flask|Blueprint|APIBlueprint|Quart|Starlette|Sanic|Api|Namespace|APIGatewayRestResolver|APIGatewayHttpResolver|ALBResolver|LambdaFunctionUrlResolver|Router|Chalice|NinjaAPI|FastMCP|Bottle)$/;
  const mkR = (n, kind, prefix) => {
    let r = n.router;
    if (!r) {
      r = n.router = { routes: [], kids: [], par: 0, deps: [] };
    }
    r.ep = cx.ep;
    r.kind = kind;
    if (!P.fr().dry) {
      r.deps = [];
    }
    r.prefix = prefix;
    (P.routers ||= new Set()).add(r);
    return r;
  };
  const depV = (v) => v.dep || null;
  const isRoute = (p) => RT.test(p) && !/^(django|rest_framework)\./.test(p);
  /** 継承したクラスの __init__ から、super().__init__(…) に渡す引数を求める。 */
  const superArgs = (c, A) => {
    const o = { p: S1(A.kw.get('prefix') || A.kw.get('url_prefix')), deps: [] };
    const f = P.findM(c, '__init__');
    if (!f) {
      return o;
    }
    let s = null;
    const w = (n) => {
      if (n.t === 'call' && /(^super\([^)]*\)|\w)\.__init__$/.test(Tx(f.m, F(n, 'function')))) {
        s ||= n;
      }
      n.c.forEach(w);
    };
    w(F(f.node, 'body'));
    const x = s && (kwN(f.m, s, 'prefix') || kwN(f.m, s, 'url_prefix'));
    if (x) {
      const i = f.ps.findIndex((q) => q.n === Tx(f.m, x));
      const v = i < 0 ? null : A.kw.get(f.ps[i].n) || A.a[i];
      o.p = v ? S1(v) : strOf(f.m, i < 0 ? x : f.ps[i].df);
    }
    for (const d of (s && kwN(f.m, s, 'dependencies')?.c) || []) {
      const r = d.t === 'call' && /(^|\.)(Depends|Security)$/.test(fnT(f.m, d)) && P.deref(P.refOf(f.m, posN(d)[0]));
      if (r?.k === 'fn') {
        o.deps.push(T.fn(r.f));
      }
    }
    return o;
  };
  /** ルーターのクラスに追加したメソッドの中の、self.add_resource(…) などによる登録。 */
  const ownReg = (R, f, A, n) => {
    const w = (x) => {
      const fn = x.t === 'call' && F(x, 'function');
      if (
        fn?.t === 'attribute' &&
        Tx(f.m, F(fn, 'object')) === f.self &&
        /^(add_resource|add_url_rule|add_api_route)$/.test(Tx(f.m, F(fn, 'attribute')))
      ) {
        const k = Tx(f.m, F(fn, 'attribute'));
        const val = (y) => {
          const i = f.ps.findIndex((q) => q.n === Tx(f.m, y).replace(/^\*/, ''));
          return i < 0
            ? [strOf(f.m, y) === null ? mk(UNK) : mk(Cn(strOf(f.m, y)), [T.str])]
            : y.t === 'list_splat'
              ? A.a.slice(i)
              : [A.kw.get(f.ps[i].n) || A.a[i]];
        };
        const kw = (F(x, 'arguments')?.c || []).filter((y) => y.t === 'keyword_argument');
        addRoute(
          R,
          k,
          {
            a: posN(x)
              .filter((y) => y.t !== 'dictionary_splat')
              .flatMap(val),
            kw: new Map(kw.map((y) => [Tx(f.m, F(y, 'name')), val(F(y, 'value'))[0]])),
          },
          n,
        );
      }
      x.c.forEach(w);
    };
    w(F(f.node, 'body'));
  };
  const addRoute = (R, name, A, n) => {
    const kw = (k) => A.kw.get(k);
    if (name === 'add_resource') {
      for (const u of A.a.slice(1)) {
        // self.add_resource(resource, *urls) の URL は、呼び出し元の引数から求める（ownReg）
        const p = S1(u);
        if (p !== null && A.a[0]) {
          reg(R, p, A.a[0], [], n);
        }
      }
      return;
    }
    const v = kw('view_func') || kw('endpoint') || A.a[name === 'add_url_rule' ? 2 : 1];
    if (v && A.a[0]) {
      reg(R, S1(A.a[0]), v, (kw('methods')?.items || []).map(S1).filter(Boolean), n);
    }
  };
  hook(P, 'call', (c, b, name, A, n) => {
    const ex = c.t.find((x) => x.k === 'ext');
    const p = ex?.p || '';
    const ln = last(p);
    const a0 = A.a[0];
    const kw = (k) => A.kw.get(k);
    // FastAPI・APIRouter・Flask などと、それらを継承したクラス
    const cls = !ex && c.t.find((x) => x.k === 'cls')?.c;
    const cp = cls && P.mro(cls).flatMap((x) => x.bx.filter(isRoute))[0];
    if (cp || (ex && isRoute(p))) {
      const ln = last(cp || p);
      const own = cp ? superArgs(cls, A) : null;
      const r = mkR(
        n,
        ln,
        pathOf(
          (own ? own.p : S1(kw('prefix') || kw('url_prefix') || (ln === 'Namespace' ? kw('path') : null))) ||
            (ln === 'Namespace' && a0 ? S1(a0) : '') ||
            '',
        ),
      );
      r.name = a0 && S1(a0);
      if (!P.fr().dry) {
        r.deps.push(...(own?.deps || []));
      }
      r.m = P.fr().m;
      for (const d of kw('dependencies')?.items || []) {
        if (depV(d)) {
          r.deps.push(...depV(d));
        }
      }
      if (ln === 'Api' && a0?.router && live()) {
        r.par = 1;
        a0.router.kids.push({ r, p: '' });
      }
      const lf = kw('lifespan');
      if (lf) {
        for (const t of lf.t) {
          if (t.k === 'fn') {
            const u = P.unit(t.f, t.b?.c, t.hu);
            u.en = '起動時';
          }
        }
      }
      return cp ? { ...P.construct0(cls, A, n), router: r } : mk({ k: 'ses', n: '', lb: ln }, [T.xi(p)], { router: r });
    }
    if (ex && /^(fastapi|starlette)\b/.test(p) && /^(Depends|Security)$/.test(ln)) {
      return mk(UNK, [], { dep: a0 ? a0.t.filter((x) => x.k === 'fn' || x.k === 'cls') : [] });
    }
    const mf = b?.router && c.t.find((x) => x.k === 'fn')?.f;
    if (mf?.self && live()) {
      ownReg(b.router, mf, A, n);
    }
    if (b?.router && !mf) {
      const R = b.router;
      const lv = live();
      // 作成した後に、アプリケーションに対応付ける書き方
      if (name === 'init_app' && a0?.router && R.kind === 'Api') {
        if (lv) {
          R.par = 1;
          a0.router.kids.push({ r: R, p: '' });
        }
        return mk(UNK);
      }
      // Flask-RESTX の api.namespace(…)
      if (name === 'namespace' && a0) {
        const r = mkR(n, 'Namespace', pathOf(S1(kw('path')) ?? '/' + (S1(a0) || '')));
        r.name = S1(a0);
        r.m = P.fr().m;
        if (lv) {
          r.par = 1;
          R.kids.push({ r, p: '' });
        }
        return mk({ k: 'ses', n: '', lb: 'Namespace' }, [T.xi('flask_restx.Namespace')], { router: r });
      }
      if (/^(include_router|register_blueprint|mount|add_namespace|add_router|register|include_routes)$/.test(name)) {
        const r = (name === 'mount' ? A.a[1] || kw('app') : a0)?.router;
        const px =
          name === 'mount'
            ? S1(a0)
            : S1(kw('prefix') || kw('url_prefix') || kw('path') || (name === 'add_namespace' ? A.a[1] : null));
        if (r && lv) {
          r.par = 1;
          R.kids.push({ r, p: pathOf(px || ''), ov: name !== 'include_router' && px !== null });
          for (const d of kw('dependencies')?.items || []) {
            if (depV(d)) {
              (R.kids[R.kids.length - 1].deps ||= []).push(...depV(d));
            }
          }
        }
        return mk(UNK);
      }
      if (HTTP.test(name) && a0) {
        return mk(UNK, [], { rd: { R, p: S1(a0) || '', ms: [name.toUpperCase()] } });
      }
      if (/^(add_api_route|add_url_rule|add_route|add_api_websocket_route)$/.test(name) && a0) {
        if (lv) {
          addRoute(R, name, A, n);
        }
        return mk(UNK);
      }
      if (name === 'add_resource' && a0) {
        if (lv) {
          addRoute(R, name, A, n);
        }
        return mk(UNK);
      }
      if (name === 'add_event_handler' && A.a[1]) {
        for (const t of A.a[1].t) {
          if (t.k === 'fn') {
            P.unit(t.f, t.b?.c, t.hu).en = '起動時';
          }
        }
        return mk(UNK);
      }
      if (
        /^(run|resolve|add_middleware|middleware|url_path_for|cli|config|test_client|app_context)$/.test(name) &&
        name !== 'url_path_for'
      ) {
        return mk(UNK, [T.xi('app.' + name)], name === 'test_client' ? { client: 1 } : {});
      }
    }
    if (ex && /^(flask|quart)\.(jsonify|make_response)$/.test(p) && a0) {
      return a0;
    }
    if (
      ex &&
      /^(flask|fastapi|starlette|django|rest_framework)/.test(p) &&
      /Response$/.test(ln) &&
      ln !== 'TemplateResponse'
    ) {
      return a0 || mk(UNK);
    }
    // テンプレートの表示と、画面の移動
    if (
      (ex &&
        /(^|\.)(render_template|render|render_to_string|render_to_response|render_template_string)$/.test(p) &&
        !/_string$/.test(p)) ||
      name === 'TemplateResponse' ||
      (name === 'get_template' && a0)
    ) {
      const s =
        A.a.map(S1).find((x) => x && /\.(html?|jinja2?|j2|txt|xml)$/.test(x)) || S1(kw('name') || kw('template_name'));
      if (s && live()) {
        P.navs.push({ u: P.fr().u, to: s, l: n.l });
      }
      return mk(UNK, [T.xi('http.Response')]);
    }
    if (ex && /(^|\.)(redirect|RedirectResponse|HttpResponseRedirect)$/.test(p) && (a0 || kw('url'))) {
      const v = a0 || kw('url');
      const s = v.url || S1(v);
      if (s && live()) {
        P.navs.push({ u: P.fr().u, to: s, rd: 1, l: n.l });
      }
      return mk(UNK);
    }
    if (((ex && /(^|\.)(url_for|reverse|reverse_lazy|resolve_url)$/.test(p)) || name === 'url_path_for') && a0) {
      return mk(SQ('URL'), [T.str], { url: '\u0004' + (S1(a0) || ''), urls: S1(a0) ? null : P.strs(a0) });
    }
    return null;
  });
  P.regR = (d, v, n) => {
    if (live()) {
      reg(d.R, d.p, v, d.ms, n);
    }
  };
  const reg = (R, p, v, ms, n, deps) => {
    const cl = v.t.find((x) => x.k === 'cls') || (v.asv && T.cls(v.asv));
    if (cl) {
      for (const k of new Set(P.mro(cl.c).flatMap((x) => [...x.fn.keys()]))) {
        if (HTTP.test(k) && (!ms.length || ms.includes(k.toUpperCase()))) {
          const f = P.findM(cl.c, k);
          R.routes.push({ u: P.unit(f, cl.c), p, ms: [k.toUpperCase()], l: f.nl });
        }
      }
      return;
    }
    for (const t of v.t) {
      if (t.k === 'fn') {
        R.routes.push({ u: P.unit(t.f, t.b?.c, t.hu), p, ms: ms.map((x) => x.toUpperCase()), l: n.l, deps });
      }
    }
  };
  /** クラスに付ける @ns.route(…)（Flask-RESTX など）。 */
  P.clsDeco = (c) => {
    if (!live()) {
      return;
    }
    for (const d of c.dec) {
      const fn = d.t === 'call' ? F(d, 'function') : null;
      if (fn?.t === 'attribute' && Tx(c.m, F(fn, 'attribute')) === 'route') {
        const R = P.ev(F(fn, 'object')).router;
        if (R) {
          for (const u of P.args(d).a) {
            reg(R, S1(u) || '', mk(UNK, [T.cls(c)]), [], d);
          }
        }
      }
    }
  };
  hook(P, 'after', (us, v) => {
    if (us.length === 1 && us[0].rv?.router) {
      return { ...v, router: us[0].rv.router };
    }
    return null;
  });
  Object.assign(cx, { RT, depV });
}

/** デコレーターによる登録を扱う。 */
export function defineDecorators(cx) {
  const { P, Tx, S1, posN, live, depV } = cx;

  /** デコレーター。 */
  hook(P, 'deco', (f, hu, nu) => {
    if (!hu || P.fr().dry) {
      return undefined;
    }
    const m = f.m;
    const u = nu || P.unit(f, f.c);
    const lv = live();
    f.dec.forEach((d) => {
      const call = d.t === 'call';
      const fn = call ? F(d, 'function') : d;
      const nm = last(Tx(m, fn));
      const obj = fn.t === 'attribute' ? P.ev(F(fn, 'object')) : null;
      const A = call ? P.args(d) : { a: [], kw: new Map(), ks: [] };
      const a0 = A.a[0];
      const kw = (k) => A.kw.get(k);
      if (obj?.router) {
        const R = obj.router;
        if (HTTP.test(nm) || nm === 'websocket') {
          if (lv) {
            R.routes.push({
              u,
              p: S1(a0 || kw('path') || kw('rule')) ?? '',
              ms: [nm === 'websocket' ? 'WS' : nm.toUpperCase()],
              l: d.l,
              deps: (kw('dependencies')?.items || []).flatMap((x) => depV(x) || []),
              d: S1(kw('summary')) || '',
              nm: S1(kw('name')),
            });
          }
        } else if (/^(route|api_route|rule)$/.test(nm)) {
          if (lv) {
            const ms = (kw('methods') || (A.a[1]?.items ? A.a[1] : null))?.items?.map(S1).filter(Boolean) || ['GET'];
            R.routes.push({ u, p: S1(a0 || kw('path')) ?? '', ms: ms.map((x) => x.toUpperCase()), l: d.l, deps: [] });
          }
        } else if (/^(on_event|startup|before_first_request|on_startup)$/.test(nm)) {
          u.en = '起動時';
        } else if (
          /^(before_request|before_app_request|after_request|teardown_request|middleware|teardown_appcontext|context_processor|user_loader|errorhandler|exception_handler|app_errorhandler)$/.test(
            nm,
          )
        ) {
          u.en = u.en || (/error|exception/.test(nm) ? 'エラー処理' : 'リクエストの前後の処理');
        }
        return;
      }
      const r = P.deref(P.refOf(m, fn, null));
      const p = r?.p || (obj?.t.find((x) => x.k === 'xi' || x.k === 'ext')?.p || '') + '.' + nm;
      if (/^(click|typer|asyncclick|rich_click)\b/.test(p) && /(^|\.)(command|callback|group)$/.test(p)) {
        u.en = 'コマンド';
      } else if (call && nm === 'command' && fn.t === 'attribute') {
        u.en = 'コマンド';
      } else if (/(^|\.)(scheduled_job|repeat_every|periodic_task|cron|repeat_at|interval)$/.test(p)) {
        u.en = '定期処理';
      } else if (/(^|\.)(shared_task|task|actor|job)$/.test(p) && !/pytest|invoke|airflow|prefect|luigi/.test(p)) {
        u.en = '非同期タスク';
      } else if (/(^|\.)receiver$/.test(p)) {
        u.en = 'イベント';
        const s = kw('sender');
        const c = s?.t.find((x) => x.k === 'cls') || (s && { c: null });
        const mdl = c?.c;
        if (mdl && P.modelOf(mdl)?.t && lv) {
          (P.recv ||= new Map()).set(u, { t: P.modelOf(mdl).t, ev: A.a.map((x) => Tx(m, posN(d)[0])).join() });
        }
      } else if (/(^|\.)(user_loader|user_lookup_loader|user_loader_callback_loader)$/.test(p)) {
        u.en = 'リクエストの前後の処理';
        P.login = u;
      } else if (/(^|\.)(listens_for|on_message|topic_callback|subscriber|subscribe|listener)$/.test(p)) {
        u.en = /message|topic|subscri/.test(p) ? 'メッセージ受信' : 'イベント';
      } else if (
        /^(transaction\.)?atomic$|(^|\.)transaction\.atomic$|(^|\.)(transactional|atomic|in_transaction)$/i.test(p)
      ) {
        u.txn = 1;
      }
      // プロジェクトのデコレーター。前後の処理として扱う
      const df = r?.k === 'fn' ? r.f : null;
      if (df && !df.m.test && lv) {
        const w = [...P.units.values()].find((x) => x.f.h === df);
        (u.wrap ||= new Set()).add(w && (w.f.loc.size || 1) ? P.unit(w.f, null, w.hu) : P.unit(df, null));
      }
    });
    return undefined;
  });
}

/** API の引数と、依存する処理を扱う。 */
export function defineParameters(cx) {
  const { P, T, mk, Tx, strOf, kwN, posN, fnT } = cx;

  /** Depends で渡す処理。引数の値は、その処理の戻り値になる。 */
  const alias = (m, an, d = 0) => {
    if (!an || d > 5) {
      return null;
    }
    const n = an.t === 'type' ? an.c[0] : an;
    if (n.t === 'subscript' || n.t === 'generic_type') {
      const h = Tx(m, n.t === 'subscript' ? F(n, 'value') : n.c[0]);
      if (/(^|\.)Annotated$/.test(h)) {
        const l =
          n.t === 'subscript'
            ? FF(n, 'subscript').flatMap((x) => (x.t === 'tuple' ? x.c : [x]))
            : n.c[1].c.map((x) => (x.t === 'type' ? x.c[0] : x));
        return { m, ty: l[0], meta: l.slice(1) };
      }
      return null;
    }
    if (n.t === 'identifier' || n.t === 'attribute') {
      const b = P.refOf(m, n);
      if (b?.k === 'var') {
        const v = b.v || b.al;
        return v ? alias(b.m, v, d + 1) : null;
      }
    }
    return null;
  };
  const meta = (u, p) => {
    const a = p.an && alias(u.m, p.an);
    const l = [
      ...(p.df?.t === 'call' ? [[u.m, p.df]] : []),
      ...(a?.meta || []).filter((x) => x.t === 'call').map((x) => [a.m, x]),
    ];
    for (const [m, c] of l) {
      const nm = last(fnT(m, c));
      if (/^(Depends|Security)$/.test(nm)) {
        return { k: 'dep', m, n: c, a: posN(c)[0] || kwN(m, c, 'dependency') };
      }
      if (/^(Query|Path|Header|Cookie|Body|Form|File)$/.test(nm)) {
        const al = kwN(m, c, 'alias');
        return { k: nm.toLowerCase(), al: al && strOf(m, al) };
      }
      if (/^Provide$/.test(nm)) {
        return { k: 'prov', m, a: posN(c)[0] };
      }
    }
    if (p.df?.t === 'subscript' && /(^|\.)Provide$/.test(Tx(u.m, F(p.df, 'value')))) {
      return { k: 'prov', m: u.m, a: FF(p.df, 'subscript')[0] };
    }
    return null;
  };
  hook(P, 'param', (u, p, j, ann) => {
    const q = p.mt !== undefined ? p.mt : (p.mt = meta(u, p));
    const m = u.m;
    if (q?.k === 'dep') {
      const l = { l: q.m === m ? q.n.l : u.f.nl };
      const v = q.a
        ? P.evIn(q.m, q.a)
        : mk(
            UNK,
            ann.flatMap((x) => (x.k === 'inst' ? [T.cls(x.c)] : [])),
          );
      const f = v.t.find((x) => x.k === 'fn');
      const c = v.t.find((x) => x.k === 'cls');
      const it = v.t.find((x) => x.k === 'inst');
      if (f || (it && P.findM(it.c, '__call__'))) {
        const du = f ? P.unit(f.f, f.b?.c, f.hu) : P.unit(P.findM(it.c, '__call__'), it.c);
        const r = P.callU([du], f?.b || it ? v.self || v : null, [], new Map(), l);
        const t = P.uni(
          du.rt.filter((x) => x.k !== 'none'),
          ann.filter((x) => !(x.k === 'inst' && du.rt.some((y) => y.k === 'inst'))),
        );
        if (P.emit && (du.txd || ((du.inf.cm?.length || du.inf.tw?.length) && du.f.yl))) {
          u.txd = 1;
        }
        return { ...r, t };
      }
      if (c) {
        return P.construct0(c.c, { a: [], kw: new Map(), ks: [] }, l);
      }
      if (!q.a && /RequestForm/.test(ann[0]?.p || '')) {
        return mk(req('body'), ann);
      }
      return v.t.length ? P.extE(v.t[0].p || '', { a: [], kw: new Map(), ks: [] }) && mk(UNK, ann) : null;
    }
    if (q?.k === 'prov' && q.a) {
      const v = P.evIn(q.m, q.a);
      if (v.prov) {
        return { ...v, t: v.prov };
      }
    }
    if (p.an && /(^|\.)(Request|HTTPConnection)$/.test(Tx(m, p.an)) && !ann.some((x) => x.k === 'inst')) {
      return mk({ k: 'ses', n: '', lb: 'リクエスト' }, [T.other('hreq', '', {})]);
    }
    if (!p.an && p.n === 'request' && j <= 1 && !u.pt[j + u.nc]?.length) {
      return mk({ k: 'ses', n: '', lb: 'リクエスト' }, [T.other('hreq', '', {})]);
    }
    if (p.n === 'event' && j === 0 && u.f.ps[1]?.n === 'context') {
      return mk({ k: 'ses', n: '', lb: 'イベント' }, [T.other('lev', '', {})]);
    }
    if (/^flet\./.test(ann[0]?.p || '')) {
      return mk({ k: 'p', i: j + u.nc, n: p.n }, [ann[0], ...(u.pt[j + u.nc] || [])]);
    }
    return null;
  });
  /** dependency_injector のコンテナー。 */
  hook(P, 'call', (c, b, name, A) => {
    const p = c.t.find((x) => x.k === 'ext')?.p || '';
    if (
      /^dependency_injector\.providers\.(Factory|Singleton|ThreadSafeSingleton|Resource|Callable|ContextLocalSingleton)$/.test(
        p,
      ) &&
      A.a[0]
    ) {
      const v = A.a[0];
      const t = v.t.flatMap((x) => (x.k === 'cls' ? [T.inst(x.c)] : x.k === 'fn' ? P.unit(x.f, x.b?.c, x.hu).rt : []));
      for (const x of v.t) {
        if (x.k === 'cls') {
          P.construct0(
            x.c,
            {
              ...A,
              a: A.a.slice(1).map((y) => (y.prov ? { ...y, t: y.prov } : y)),
              kw: new Map([...A.kw].map(([k, y]) => [k, y.prov ? { ...y, t: y.prov } : y])),
            },
            { l: 1 },
          );
        }
      }
      return mk(UNK, [T.other('prov', t.map((x) => x.id).join(), { r: t })], { prov: t });
    }
    const q = c.t.find((x) => x.k === 'prov');
    if (q) {
      return mk(UNK, q.r);
    }
    if (b?.prov && name === 'provided') {
      return b;
    }
    return null;
  });
  cx.meta = meta;
}

/** リクエストの内容の参照を扱う。 */
export function defineRequestBody(cx) {
  const { P, T, mk, Tx, S1 } = cx;

  // ---------- リクエストの内容 ----------
  const BODY = {
    json: 'body',
    form: 'body',
    data: 'body',
    POST: 'body',
    body: 'body',
    validated_data: 'body',
    cleaned_data: 'body',
    args: 'query',
    GET: 'query',
    query_params: 'query',
    values: 'query',
    files: 'part',
    FILES: 'part',
    headers: 'header',
    META: 'header',
    path_params: 'path',
    view_args: 'path',
    cookies: 'header',
  };
  hook(P, 'attr', (b, a) => {
    for (const t of b.t) {
      const fl = t.k === 'ext' && /^(flask|quart)\.request$/.test(t.p);
      if (t.k === 'hreq' || fl) {
        if (a in BODY) {
          return mk(req(BODY[a]), [T.dct([])]);
        }
        if (a === 'user') {
          if (P.login) {
            return mk({ k: 'ses', n: '', lb: 'ログイン中の利用者' }, P.login.rt);
          }
          const u = P.authUser();
          if (u.pseudo) {
            u.used = 1;
          }
          return mk({ k: 'ses', n: '', lb: 'ログイン中の利用者' }, [T.inst(u, 'exact')]);
        }
        if (/^(session|state)$/.test(a)) {
          return mk({ k: 'ses', n: '', lb: 'セッション' }, [T.dct([])]);
        }
        if (a === 'method') {
          return mk({ k: 'ses', n: 'HTTPメソッド', lb: 'リクエスト' }, [T.str]);
        }
      }
      if (t.k === 'ext' && /^(flask|quart)\.session$/.test(t.p)) {
        return mk({ k: 'ses', n: '', lb: 'セッション' }, [T.dct([])]);
      }
      if (t.k === 'inst' && a === 'request' && !P.attrD(t.c, a) && !t.c.av.has(a)) {
        return mk({ k: 'ses', n: '', lb: 'リクエスト' }, [T.other('hreq', '', {})]);
      }
      if (
        t.k === 'inst' &&
        (a === 'cleaned_data' || a === 'validated_data' || a === 'initial_data') &&
        !t.c.av.has(a)
      ) {
        return P.isForm(t.c) && a === 'validated_data' ? P.vdata(t.c, null, { l: 1 }) : mk(req('body'), [T.dct([])]);
      }
      if (t.k === 'inst' && a === 'kwargs' && !t.c.av.has(a) && cx.VIEW(t.c)) {
        return mk(req('path'), [T.dct([])]);
      }
      if (t.k === 'inst' && a === 'data' && P.isForm(t.c)) {
        return mk(UNK, [T.dct([])]);
      }
      if (t.k === 'inst' && a === 'instance' && P.isForm(t.c) && !t.c.av.has(a)) {
        const m = P.metaM(t.c);
        const sc = P.fr().u.sc;
        if (m) {
          return sc && cx.VIEW(sc) && !cx.EB(sc, /^UpdateView$/)
            ? mk({ k: 'new', o: m.own, a: [] }, [T.inst(m, 'new')], { fi: 'C' })
            : mk(el(P.rowE(P.modelOf(m).t)), [T.inst(m, 'db')]);
        }
      }
    }
    {
      const sc = P.fr().u?.sc;
      if (a === 'instance' && !b.t.length && sc && cx.VIEW(sc)) {
        const m = cx.viewM(sc);
        if (m && P.modelOf(m)?.t) {
          return cx.EB(sc, /^UpdateView$/)
            ? mk(el(P.rowE(P.modelOf(m).t)), [T.inst(m, 'db')])
            : mk({ k: 'new', o: m.own, a: [] }, [T.inst(m, 'new')], { fi: 'C' });
        }
      }
    }
    return null;
  });
  hook(P, 'getItem', (b, n, s) => {
    if (!b.t.some((x) => x.k === 'lev')) {
      return null;
    }
    const k = S1(P.ev(s[0]));
    return lev(k, b);
  });
  const lev = (k, b) => {
    const m = {
      body: 'body',
      pathParameters: 'path',
      queryStringParameters: 'query',
      multiValueQueryStringParameters: 'query',
      headers: 'header',
    }[k];
    return m ? mk(req(m), [T.dct([])]) : k ? mk({ k: 'f', o: '', n: k, r: b.e }, []) : null;
  };
  hook(P, 'call', (c, b, name, A) => {
    if (!b) {
      return null;
    }
    if (b.t.some((x) => x.k === 'lev') && name === 'get' && A.a[0]) {
      return lev(S1(A.a[0]), b);
    }
    const fl = b.t.some((x) => x.k === 'hreq' || (x.k === 'ext' && /^(flask|quart)\.request$/.test(x.p)));
    if (fl && /^(get_json|json|form|body)$/.test(name)) {
      return mk(req('body'), [T.dct([])]);
    }
    if (/^(getlist|get_list|getall)$/.test(name) && A.a[0]) {
      return mk({ k: 'f', o: '', n: S1(A.a[0]) || '', r: b.e }, [T.lst([])]);
    }
    return null;
  });
  P.extV = (p) => {
    if (!/^(flask_login|flask_jwt_extended|quart_auth)\.current_user$/.test(p) || !P.login) {
      return null;
    }
    const t = P.login.rt.find((x) => x.k === 'inst');
    const M = t && P.modelOf(t.c);
    return t ? mk(M?.t ? el(P.rowE(M.t)) : { k: 'ses', n: '', lb: 'ログイン中の利用者' }, [T.inst(t.c, 'db')]) : null;
  };
  hook(P, 'call', (c, b, name, A) => {
    if (b && /^(user_loader_callback_loader|user_lookup_loader|user_loader|request_loader)$/.test(name || '')) {
      for (const v of A.a) {
        for (const t of v.t) {
          if (t.k === 'fn') {
            P.login = P.unit(t.f, t.b?.c, t.hu);
            P.login.en = 'リクエストの前後の処理';
            return mk(UNK);
          }
        }
      }
    }
    return null;
  });

  // WTForms の入力項目
  const WTF = (c) => P.extBase(c, /^(flask_wtf|wtforms)\b.*Form$/);
  const wtF = (c) => {
    const o = [];
    for (const k of P.mro(c)) {
      for (const [n, a] of k.at) {
        if (a.v?.t === 'call' && /Field$/.test(Tx(k.m, F(a.v, 'function')))) {
          o.push(n);
        }
      }
    }
    return o;
  };
  hook(P, 'attr', (b, a) => {
    const i = b.t.find((x) => x.k === 'inst' && WTF(x.c));
    if (i && wtF(i.c).includes(a)) {
      return mk(req('body', a), [T.other('wtf', a, {})]);
    }
    if (b.t.some((x) => x.k === 'wtf')) {
      return /^(data|raw_data)$/.test(a) ? mk(b.e, []) : mk(UNK, [T.xi('wtforms.x')]);
    }
    return i && a === 'data' ? mk(req('body'), [T.dct([])]) : null;
  });
  hook(P, 'call', (c, b, name, A, n) => {
    const i = b?.t.find((x) => x.k === 'inst' && WTF(x.c));
    if (i && name === 'populate_obj' && A.a[0]) {
      P.writeAll(A.a[0], mk(UNK, [], { kv: new Map(wtF(i.c).map((k) => [k, mk(req('body', k))])) }), n);
      return mk(UNK);
    }
    if (i && /^validate/.test(name || '') && !P.findM(i.c, 'validate')) {
      for (const [k, f] of i.c.fn) {
        if (/^validate_/.test(k)) {
          P.callU([P.unit(f, i.c)], b, [mk(req('body', k.slice(9)), [T.other('wtf', k.slice(9), {})])], new Map(), n);
        }
      }
      return mk(SQ('入力内容のチェック結果'), [T.bool]);
    }
    return null;
  });
}
