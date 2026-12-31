// API の呼び出しの検出と、URL・HTTP メソッドの特定。
import ts from 'typescript';
import { SK } from './common.js';

/** API を呼び出す関数の判定と、URL の補正を用意する。 */
export function defineRequestHelpers(cx) {
  const { nodes, fnId, files2, symAt, ev, prop } = cx;

  const funcsIn = new Map();
  for (const x of nodes) {
    if (x.k === 'func') {
      const k = x.f + '\n' + x.n.split('.').pop();
      (funcsIn.get(k) || funcsIn.set(k, []).get(k)).push(x);
    }
  }
  const byLast = new Map();
  for (const x of nodes) {
    if (x.k === 'func' && x.n.includes('.')) {
      const k = x.n.split('.').pop().replace(/#\d+$/, '');
      (byLast.get(k) || byLast.set(k, []).get(k)).push(x);
    }
  }
  let decls;
  const declOf = (id) => {
    decls ||= new Map([...fnId].map(([n, i]) => [i, n]));
    return decls.get(id);
  };
  const fnEv = new Map();
  const callsTo = new Map();
  cx.callsTo = callsTo;
  const sums = new Map();
  const METH = /^(get|post|put|patch|delete|del|head)(?=$|[A-Z_])/i;
  const GEN = /^(\$fetch|fetch|useFetch|useLazyFetch|ofetch|request|axios|ajax|sendBeacon|open|EventSource)$/;
  const httpish = (n) => {
    const t = n.expression.getText().replace(/\((?:[\w$.?]+\s*(?:\?\?|\|\|)\s*)?([\w$.]+)\)/g, '$1');
    return /(^|[.\s(])(\w*(api|http|axios|client|fetch|rest|request)\w*)(\(\))?\.[\w$]+$|^(\$fetch|fetch|useFetch|useLazyFetch|axios)$/i.test(
      t,
    );
  };
  const optMethod = (n) => {
    for (const a of n.arguments.slice(0, 3)) {
      for (const x of ev(a)) {
        if (x.m && a === n.arguments[0] && n.arguments.length > 1) {
          continue;
        }
        const l = prop(x, 'method', 0).flatMap((y) => y.box || [y]);
        const c = [...new Set(l.filter((y) => y.s && !/[{\u0001]/.test(y.s)).map((y) => y.s.toUpperCase()))];
        if (c.length) {
          return c.join(',');
        }
        if (l.some((y) => y.s?.includes('\u0001'))) {
          return l.find((y) => y.s?.includes('\u0001')).s;
        }
        if (l.length) {
          return 'ANY?';
        }
      }
    }
    return null;
  };
  const optBase = (n) => {
    for (const a of n.arguments.slice(1, 3)) {
      for (const x of ev(a)) {
        const l = [...prop(x, 'baseURL', 0), ...prop(x, 'baseUrl', 0)].flatMap((y) => y.box || [y]);
        if (l.length) {
          const s = l.find((y) => y.s && !/^\{/.test(y.s) && !y.s.includes('\u0001'))?.s;
          return { s: s ? s.replace(/\/$/, '') : '' };
        }
      }
    }
    return null;
  };
  // $fetch.create などで作成した関数と、プラグインが提供する関数
  const provided = new Map();
  for (const f of files2) {
    if (/(^|\/)plugins\//.test(f.fileName)) {
      const w = (n) => {
        if (
          ts.isPropertyAssignment(n) &&
          n.name.getText(f) === 'provide' &&
          ts.isObjectLiteralExpression(n.initializer)
        ) {
          for (const p of n.initializer.properties) {
            const k = p.name?.getText(f);
            if (k) {
              provided.set('$' + k, ts.isShorthandPropertyAssignment(p) ? p.name : p.initializer);
            }
          }
        }
        if (
          ts.isCallExpression(n) &&
          /(^|\.)(provide|inject)$/.test(n.expression.getText(f)) &&
          n.arguments.length === 2 &&
          ts.isStringLiteralLike(n.arguments[0])
        ) {
          provided.set('$' + n.arguments[0].text.replace(/^\$/, ''), n.arguments[1]);
        }
        ts.forEachChild(n, w);
      };
      w(f);
    }
  }
  const maker = (e, d = 0) => {
    if (!e || d > 5) {
      return null;
    }
    while (ts.isAsExpression(e) || ts.isParenthesizedExpression(e)) {
      e = e.expression;
    }
    if (ts.isCallExpression(e)) {
      if (
        /(^|\.)(\$fetch|ofetch|axios|createFetch|fetch|http)\.(create|extend)$|^(createFetch|createUseFetch)$/.test(
          e.expression.getText(),
        )
      ) {
        for (const a of e.arguments) {
          for (const x of ev(a)) {
            for (const y of [...prop(x, 'baseURL', 0), ...prop(x, 'baseUrl', 0)]) {
              if (y.s && !/[{\u0001]/.test(y.s)) {
                return { s: y.s.replace(/\/$/, '') };
              }
            }
          }
        }
        return { s: '' };
      }
      return null;
    }
    if (ts.isIdentifier(e)) {
      if (provided.has(e.text) && provided.get(e.text) !== e) {
        return maker(provided.get(e.text), d + 1);
      }
      const v = symAt(e)?.valueDeclaration;
      return v && ts.isVariableDeclaration(v) ? maker(v.initializer, d + 1) : null;
    }
    if (ts.isPropertyAccessExpression(e) && provided.has(e.name.text)) {
      return maker(provided.get(e.name.text), d + 1);
    }
    return null;
  };
  const baseUrl = (e) => {
    if (!ts.isPropertyAccessExpression(e)) {
      return '';
    }
    const r = e.expression;
    const s = ts.isIdentifier(r) ? symAt(r) : null;
    const i = s?.valueDeclaration?.initializer;
    if (i && ts.isCallExpression(i) && /(create|extend)$/.test(i.expression.getText())) {
      const b = i.arguments.flatMap((a) =>
        ev(a).flatMap((x) => [...prop(x, 'baseURL', 0), ...prop(x, 'baseUrl', 0)]),
      )[0];
      if (b?.s && !b.s.includes('{')) {
        return b.s.replace(/\/$/, '');
      }
    }
    return '';
  };
  /** 先頭の「/」を省略した URL（baseURL と組み合わせる書き方）。 */
  const lead = (s) => (/^[\w-]+(\/|$)/.test(s) ? '/' + s : s);
  const looksUrl = (s) => /^(https?:\/\/|\/|\{[^}]*\}\/|\u0001)/.test(s);
  // オブジェクトに直接書いた url を、後に続く ...options に含まれる可能性のある url より優先する。
  const urlProp = (x) => {
    const p = x.n.properties.find((q) => ts.isPropertyAssignment(q) && q.name.getText().replace(/['"]/g, '') === 'url');
    return p ? ev(p.initializer, x.env) : prop(x, 'url', 0);
  };
  Object.assign(cx, {
    funcsIn,
    byLast,
    declOf,
    fnEv,
    sums,
    METH,
    GEN,
    httpish,
    optMethod,
    optBase,
    maker,
    baseUrl,
    lead,
    looksUrl,
    urlProp,
  });
}

/** 関数の呼び出しと API のリクエストを登録する。 */
export function defineCalls(cx) {
  const doCall = (n) => {
    const ca = Object.create(cx);
    ca.cx = cx;
    ca.n = n;
    if (callProject(ca)) {
      return;
    }
    callLoose(ca);
    callNavigation(ca);
    if (callConfigured(ca)) {
      return;
    }
    if (callRequest(ca)) {
      return;
    }
    callResolved(ca);
  };
  cx.doCall = doCall;
}

/** プロジェクトの関数と Vuex の呼び出しを対応付ける。 */
function callProject(ca) {
  const {
    n,
    hostOf,
    pos,
    store,
    ev,
    prop,
    strs,
    storeTo,
    vpath,
    sfc,
    compOf,
    funcsIn,
    edges,
    callTargets,
    fnId,
    isFn,
    callsTo,
  } = ca;

  const h = hostOf(n);
  const e = n.expression;
  const line = pos(n);
  const nm = ts.isPropertyAccessExpression(e) ? e.name.text : ts.isIdentifier(e) ? e.text : '';
  if (nm === '__ev' || nm === '__iter') {
    return true;
  }
  if (/^(dispatch|commit)$/.test(nm) && store.size && n.arguments[0]) {
    const kd = nm === 'dispatch' ? 'a' : 'm';
    const a = ev(n.arguments[0]).flatMap((x) => (x.n && ts.isObjectLiteralExpression(x.n) ? prop(x, 'type', 0) : [x]));
    let k = 0;
    for (const z of strs(a)) {
      if (z && !z.includes('{') && !z.includes('\u0001')) {
        k += storeTo(kd, z, h, line, vpath(n.getSourceFile().fileName), n, n.arguments[1]);
      }
    }
    if (k) {
      return true;
    }
  }
  {
    const g = sfc.get(n.getSourceFile().fileName);
    if (
      g?.opt &&
      nm &&
      Object.hasOwn(g.opt.maps, nm) &&
      (ts.isIdentifier(e) || e.expression.kind === SK.ThisKeyword) &&
      storeTo(...g.opt.maps[nm], h, line, '', n, n.arguments[0])
    ) {
      return true;
    }
    const rf =
      g &&
      ts.isPropertyAccessExpression(e) &&
      /^this\.\$refs\??\.([\w$]+)$/.exec(e.expression.getText().replace(/!|\[0\]/g, ''));
    const ch = rf && g.refs[rf[1]] && compOf(n.getSourceFile().fileName, g.refs[rf[1]]);
    const c = ch && funcsIn.get(vpath(ch) + '\n' + nm);
    if (c?.length === 1) {
      edges.push({ s: h, t: c[0].id, k: 'call', l: line });
      return true;
    }
  }
  const tg = callTargets(n);
  ca.hit = false;
  for (let t of tg) {
    let id = fnId.get(t);
    if (!id && t.body && isFn(t)) {
      id = null;
    }
    if (!id && !t.body && t.getSourceFile && !t.getSourceFile().fileName.startsWith('__')) {
      const c = funcsIn.get(vpath(t.getSourceFile().fileName) + '\n' + (t.name?.getText?.() || nm)) || [];
      if (c.length === 1) {
        edges.push({ s: h, t: c[0].id, k: 'call', l: line, c: 1 });
        ca.hit = true;
      }
    }
    if (id) {
      edges.push({ s: h, t: id, k: 'call', l: line });
      ca.hit = true;
      (callsTo.get(id) || callsTo.set(id, []).get(id)).push(n);
    }
  }
  Object.assign(ca, { h, e, line, nm, tg });
  return false;
}

/** 型から特定できない呼び出しを、名前で対応付ける。 */
function callLoose(ca) {
  const { n, h, e, line, nm, vpath, funcsIn, edges, tg, fnId, callsTo, byLast, symAt, declOf, ck } = ca;

  // interface などの型だけを通して呼び出す場合は、同じ名前の関数がプロジェクトに1つだけで、引数と戻り値の型も合うときに対応付ける（推定）
  if (
    !ca.hit &&
    nm &&
    ts.isPropertyAccessExpression(e) &&
    tg.some(
      (t) =>
        (ts.isMethodSignature(t) || ts.isFunctionTypeNode(t) || ts.isPropertySignature(t)) &&
        !t.getSourceFile().fileName.startsWith('__'),
    )
  ) {
    const c = byLast.get(nm) || [];
    const rv = ts.isIdentifier(e.expression) && symAt(e.expression)?.valueDeclaration;
    const fd = c.length === 1 && rv && ts.isParameter(rv) ? declOf(c[0].id) : null;
    let ok = false;
    try {
      ok = !!fd && ck.isTypeAssignableTo(ck.getTypeAtLocation(fd), ck.getTypeAtLocation(e));
    } catch {
      /* 型が決まらない */
    }
    if (ok && c[0].id !== h) {
      edges.push({ s: h, t: c[0].id, k: 'call', l: line, c: 1 });
      ca.hit = true;
    }
  }
  // 包んだ関数（const x = guard(async () => …)）を変数名で呼び出す場合
  if (!ca.hit && ts.isIdentifier(e)) {
    const v = symAt(e)?.valueDeclaration;
    const i = v && ts.isVariableDeclaration(v) && v.initializer;
    const a = i && ts.isCallExpression(i) ? i.arguments.find((x) => fnId.has(x)) : null;
    if (a && fnId.get(a) !== h) {
      const id = fnId.get(a);
      edges.push({ s: h, t: id, k: 'call', l: line });
      ca.hit = true;
      (callsTo.get(id) || callsTo.set(id, []).get(id)).push(n);
    }
  }
  if (!ca.hit && nm && ts.isPropertyAccessExpression(e) && e.expression.kind === SK.ThisKeyword) {
    const f = vpath(n.getSourceFile().fileName);
    const c = funcsIn.get(f + '\n' + nm) || [];
    if (c.length === 1) {
      edges.push({ s: h, t: c[0].id, k: 'call', l: line, c: 1 });
    }
  }
}

/** イベントの発生と、画面の移動を登録する。 */
function callNavigation(ca) {
  const { n, h, e, line, nm, ev, strs, emits, cx } = ca;

  // イベントの発火
  if (/^(emit|\$emit|emits)$/.test(nm) && n.arguments[0]) {
    for (const s of strs(ev(n.arguments[0]))) {
      if (!s.includes('{')) {
        emits.push({ a: n.arguments, h, n: s, f: n.getSourceFile().fileName, l: line });
      }
    }
  }
  // 画面の移動
  if (nm === 'navigateTo' || ((nm === 'push' || nm === 'replace') && /router/i.test(e.getText()))) {
    cx.navTo(n.arguments[0], h, line);
  }
}

/** 「解析の設定」で指定した関数の呼び出しを登録する。 */
function callConfigured(ca) {
  const { n, h, e, line, nm, ev, prop, strs, isFn, cx, conf, urlProp, returns, optMethod, METH, http } = ca;

  // 「解析の設定」で指定した、API を呼び出す共通関数
  {
    const et = e
      .getText()
      .replace(/\s+/g, '')
      .replace(/^this\./, '')
      .replace(/\?\./g, '.');
    const cf = (conf.calls || []).find((x) => et === x.fn || et.endsWith('.' + x.fn));
    if (cf) {
      const isP = !/^\d+$/.test(cf.u);
      const a = isP ? n.arguments[0] : n.arguments[+cf.u];
      if (a) {
        let it = ev(a);
        if (isP) {
          it = n.arguments
            .slice(0, 3)
            .flatMap((z) => ev(z))
            .flatMap((x) =>
              x.n && ts.isObjectLiteralExpression(x.n) ? (cf.u === 'url' ? urlProp(x) : prop(x, cf.u, 0)) : [],
            );
        }
        it = it.flatMap((x) => (x.n && isFn(x.n) ? returns(x.n).flatMap((q) => ev(q)) : x.box || [x]));
        const bs = (cf.base || '').replace(/\/$/, '');
        const l = strs(it)
          .filter((s) => s && !/^\{\?\}$/.test(s))
          .map((s) =>
            /^https?:|^\{[^}]*\}\//.test(s)
              ? s
              : bs + (/^[/\u0001]/.test(s) && !(bs && s[0] === '\u0001') ? s : '/' + s),
          );
        const vb = (z) => ts.isStringLiteralLike(z) && /^(get|post|put|patch|delete)$/i.test(z.text);
        const arg = (
          n.arguments.slice(0, 4).find(vb) ||
          n.arguments
            .slice(0, 4)
            .filter(ts.isObjectLiteralExpression)
            .flatMap((z) => z.properties)
            .find((z) => ts.isPropertyAssignment(z) && vb(z.initializer))?.initializer
        )?.text;
        const mt =
          cf.m ||
          optMethod(n) ||
          arg?.toUpperCase() ||
          METH.exec(nm)?.[1]?.toUpperCase().replace(/^DEL$/, 'DELETE') ||
          null;
        if (l.length) {
          cx.used.add(n);
          cx.addHttp(h, line, l, mt, a.getText().slice(0, 80), n, 2);
          for (const x of http) {
            if (x.node === n) {
              x.cu = cf.u;
            }
          }
          return true;
        }
      }
      http.push({ h, l: line, u: [], m: cf.m || null, txt: (a || n).getText().slice(0, 80) });
      return true;
    }
  }

  return false;
}

/** 関数の中に、リクエストを送信する可能性のある処理があることを表す名前。 */
const SENDS = /fetch|axios|ajax|request|http|api|client|send|call|invoke|query|\.(get|post|put|patch|delete|head)\(/i;

/** API の呼び出しの、HTTP メソッドと URL を求める。 */
function callRequest(ca) {
  const { n, h, e, line, nm, ev, strs, isFn, cx, urlProp, returns, optMethod, METH, http, GEN, maker } = ca;

  // API の呼び出し
  ca.m = METH.exec(nm)?.[1]?.toUpperCase();
  if (ca.m === 'DEL') {
    ca.m = 'DELETE';
  }
  // getUsers や deleteItem のように、名前の先頭だけがメソッドと一致する関数
  ca.word = !!ca.m && !/^(get|post|put|patch|delete|del|head)(_?(json|form|raw|blob|text|data))?$/i.test(nm);
  if (ca.word && ca.tg.some((t) => t.body && !SENDS.test(t.body.getText()))) {
    return true;
  }
  const mk = ca.m || GEN.test(nm) || !nm ? null : maker(e);
  if (!ca.m && /^\$(get|post|put|patch|delete|head)$/.test(nm)) {
    ca.m = nm.slice(1).toUpperCase();
  }
  const g = GEN.test(nm) || !!mk;
  if (!ca.m && !g) {
    return true;
  }
  const a0 = n.arguments[0];
  if (!a0) {
    return true;
  }
  ca.items = ev(a0);
  ca.om = null;
  // 引数で受け取る関数の名前が fetch などと一致するだけで、URL を渡していない場合は、API の呼び出しではない
  if (
    g &&
    ts.isIdentifier(e) &&
    ca.symAt(e)?.valueDeclaration?.kind === SK.Parameter &&
    !ca.strs(ca.items).some((s) => s?.includes('/'))
  ) {
    return true;
  }
  if (g) {
    const u = ca.items.flatMap((x) => (x.n && ts.isObjectLiteralExpression(x.n) ? urlProp(x) : []));
    if (u.length) {
      ca.items = u
        .flatMap((x) => x.box || [x])
        .map((x) =>
          x.s && !x.m && /^[\w{][\w{}.$-]*(\/|$)/.test(x.s) && !/^\{[^}]*\}\/|^\{[^}]*\}$|^https?:/.test(x.s)
            ? { ...x, s: '/' + x.s }
            : x,
        );
    }
    ca.items = ca.items.flatMap((x) => (x.n && isFn(x.n) ? returns(x.n).flatMap((q) => ev(q)) : x.box ? x.box : [x]));
    ca.om = optMethod(n);
    if (nm === 'open' && !/window/.test(e.getText())) {
      return true;
    }
    if (nm === 'open') {
      const l = strs(ca.items).filter((x) => /^(https?:\/\/|\/|\{[^}]*\}\/)/.test(x));
      if (l.length) {
        http.push({ h, l: line, u: l, m: 'GET', txt: a0.getText().slice(0, 80), open: 1 });
      }
      cx.navTo(a0, h, line);
      return true;
    }
  }
  Object.assign(ca, { mk, g, a0 });
  return false;
}

/** URL を確定し、リクエストを登録する。 */
function callResolved(ca) {
  const {
    n,
    h,
    e,
    line,
    nm,
    ev,
    strs,
    fnId,
    symAt,
    cx,
    urlProp,
    http,
    mk,
    g,
    a0,
    looksUrl,
    baseUrl,
    optBase,
    httpish,
    lead,
  } = ca;

  // URL をオブジェクトで渡す書き方（client.post({ url: '/api/…', ...options })。OpenAPI から生成したクライアントなど）
  if (ca.m && !g) {
    const u = ca.items
      .flatMap((x) => (x.n && ts.isObjectLiteralExpression(x.n) ? urlProp(x) : []))
      .flatMap((x) => x.box || [x])
      .filter((x) => x.s && looksUrl(x.s));
    if (u.length) {
      ca.items = u;
    }
  }
  let us = strs(ca.items);
  const b = mk ? mk.s : baseUrl(e);
  const ob = g ? optBase(n) : null;
  if (ob) {
    us = us.map((s) =>
      /^https?:/.test(s) || /^\{\?\}$/.test(s) ? s : (ob.s || '') + (s.startsWith('/') ? s : '/' + s),
    );
  }
  if (nm !== 'open' && (g || httpish(n))) {
    // tableApi.getColumn('status') のような、URL ではない値を除く
    us = us.map((s) => (ca.word && !s.includes('/') ? s : lead(s)));
  }
  if (ca.word && !httpish(n)) {
    // 固定の部分がない値は、URL かどうかを判定できない
    us = us.filter((s) => s.includes('\u0001') || /\w/.test(s.replace(/\{[^}]*\}/g, '')));
  }
  const good = us.filter(looksUrl);
  if (!good.length) {
    if (!ca.hit && httpish(n) && !us.some((s) => s && !s.includes('{'))) {
      http.push({ h, l: line, u: [], m: ca.m || ca.om, txt: a0.getText().slice(0, 80) });
    }
    return;
  }
  // 値を代入した別の関数の引数は、この呼び出しの引数ではないため、名前だけを残す
  const encl = new Set();
  for (let p = n.parent; p; p = p.parent) {
    if (fnId.has(p)) {
      encl.add(fnId.get(p));
    }
  }
  const own = (s) =>
    s.replace(/\u0001([^|]*)\|(\d+)\|([^\u0002]*)\u0002/g, (z, f0, i, k) =>
      encl.has(f0) ? z : `{${k.split('.').pop() || 'x'}}`,
    );
  const full = good.map((s) => own(b && s.startsWith('/') ? b + s : s));
  const mt = ca.m || ca.om || (nm === 'request' ? null : 'GET');
  // URL とメソッドを同じ条件で切り替える書き方
  const cd = (x, d = 0) => {
    while (x && (ts.isParenthesizedExpression(x) || ts.isAsExpression(x))) {
      x = x.expression;
    }
    if (x && ts.isConditionalExpression(x)) {
      return x;
    }
    if (x && d < 3 && ts.isIdentifier(x)) {
      const v = symAt(x)?.valueDeclaration;
      if (v && ts.isVariableDeclaration(v)) {
        return cd(v.initializer, d + 1);
      }
    }
    return null;
  };
  if (g && mt?.includes(',') && full.length > 1) {
    const uc = cd(a0);
    let mc = null;
    for (const a of n.arguments.slice(0, 3)) {
      for (const x of ev(a)) {
        if (x.n && ts.isObjectLiteralExpression(x.n)) {
          for (const p of x.n.properties) {
            if (p.name?.getText() === 'method') {
              mc = cd(
                ts.isShorthandPropertyAssignment(p) ? symAt(p.name)?.valueDeclaration?.initializer : p.initializer,
              );
            }
          }
        }
      }
    }
    if (uc && mc && uc.condition.getText() === mc.condition.getText()) {
      for (const k of ['whenTrue', 'whenFalse']) {
        const u2 = strs(ev(uc[k]))
          .filter(looksUrl)
          .map(own)
          .map((s) => (b && s.startsWith('/') ? b + s : s));
        const m2 = strs(ev(mc[k]))[0];
        if (u2.length && m2) {
          cx.addHttp(h, line, u2, m2.toUpperCase(), a0.getText().slice(0, 80), n);
        }
      }
      return;
    }
  }
  cx.addHttp(h, line, full, mt, a0.getText().slice(0, 80), n);
}

/** リクエストの登録と、画面の移動の登録を用意する。 */
export function defineHttp(cx) {
  const { http, navs, strs, ev, prop, sums, httpish } = cx;
  Object.assign(cx, { navTo, addHttp });
  const seenSum = new Set();
  const used = new Set();
  cx.used = used;
  // URL の全体を引数で受け取る、API の共通処理
  const wraps = new Set();
  cx.wraps = wraps;
  let sumCount = 0;
  let grp = 0;
  function addHttp(h, line, us, m, txt, n, ok0, gp, og = { n, via: [] }) {
    if (m && m.includes(',')) {
      const g = ++grp;
      for (const x of m.split(',')) {
        addHttp(h, line, us, x, txt, n, ok0, g, og);
      }
      return;
    }
    if (m === 'ANY?') {
      m = null;
    }
    if (m && m.includes('\u0001')) {
      if (!us.some((s) => s.includes('\u0001'))) {
        m = null;
      }
    }
    const pm = m && m.includes('\u0001') ? null : m;
    us = us.map((s) => s.replace(/(^|[^:/])\/{2,}/g, '$1/'));
    const plain = us.filter((s) => !s.includes('\u0001'));
    if (plain.length) {
      http.push({
        h,
        l: line,
        u: plain,
        m: pm,
        txt,
        gp: gp || (us.length > 1 ? ++grp : 0),
        sure: ok0 || (n && httpish(n)) ? 1 : 0,
        node: ok0 === 1 ? null : n,
        og,
      });
    }
    for (const s of us) {
      if (s.includes('\u0001')) {
        const f = /\u0001([^|]*)\|/.exec(s)[1];
        const key = f + '\n' + s + '\n' + m;
        if (seenSum.has(key) || sumCount > 20000 || /\|[^|\u0002]*(\.[^.\u0002]*){3}\u0002/.test(s)) {
          continue;
        }
        seenSum.add(key);
        if (/^\u0001[^|]*\|\d+\|\u0002/.test(s)) {
          wraps.add(f);
        }
        sumCount++;
        (sums.get(f) || sums.set(f, []).get(f)).push({
          s,
          m,
          h,
          l: line,
          txt,
          og,
          ok: /\//.test(s.replace(/\u0001[^\u0002]*\u0002/g, '')) || ok0 || httpish(n),
        });
      }
    }
  }
  const unbox = (l) => l.flatMap((x) => x.box || [x]);
  const isObj = (x) => x.n && ts.isObjectLiteralExpression(x.n);
  /** 画面の移動を登録する。el は、リンクの要素の行。 */
  function navTo(a, h, line, el) {
    if (!a) {
      return;
    }
    for (const x of unbox(ev(a))) {
      const qs = isObj(x) ? queries(x) : [''];
      for (const s of strs(isObj(x) ? unbox(prop(x, 'path', 0)) : [x])) {
        if (!s.startsWith('/')) {
          continue;
        }
        const [u, rest = ''] = s.split('#')[0].split('?');
        const fixed = rest.split('&').filter((z) => /^[\w.-]+=[\w.-]+$/.test(z));
        for (const q of fixed.length ? [fixed.join('&')] : qs) {
          navs.push({ h, l: line, u, ...(el ? { el } : {}), ...(q ? { q } : {}) });
        }
      }
    }
  }
  /** 移動先のクエリーのうち、値が決まっているもの。値の候補が複数ある場合は、組み合わせの一覧とする。 */
  function queries(x) {
    let out = [''];
    for (const o of unbox(prop(x, 'query', 0))
      .filter(isObj)
      .slice(0, 1)) {
      for (const p of o.n.properties) {
        const k = p.name && ts.isIdentifier(p.name) ? p.name.text : p.name?.text;
        const l = k ? strs(unbox(prop(o, k, 0))).filter((s) => /^[\w-]+$/.test(s)) : [];
        if (l.length) {
          out = out.flatMap((a) => l.map((v) => `${a}${a && '&'}${k}=${v}`)).slice(0, 12);
        }
      }
    }
    return out;
  }
  cx.cnt = 0;
}

/** すべての呼び出しと、関数の参照を対応付ける。 */
export function linkCalls(cx) {
  const {
    onProgress,
    sfc,
    errors,
    ck,
    edges,
    fnId,
    vpath,
    pos,
    files2,
    isFn,
    evId,
    hostOf,
    symAt,
    storeTo,
    fnEv,
    doCall,
  } = cx;

  for (const f of files2) {
    if (++cx.cnt % 40 === 0) {
      onProgress('front-calls', cx.cnt / files2.length);
    }
    const w = (n) => {
      if (ts.isCallExpression(n) || (ts.isNewExpression(n) && n.arguments)) {
        try {
          doCall(n);
        } catch (e) {
          errors.push({ f: vpath(f.fileName), m: String(e.message || e), l: pos(n) });
        }
      }
      if (ts.isIdentifier(n)) {
        fref(n);
      }
      ts.forEachChild(n, w);
    };
    w(f);
  }
  function fref(n) {
    // 関数を値として渡している箇所
    const p = n.parent;
    if (!p) {
      return;
    }
    if ((ts.isCallExpression(p) || ts.isNewExpression(p)) && p.expression === n) {
      return;
    }
    if (ts.isPropertyAccessExpression(p) && p.name === n) {
      const pp = p.parent;
      if (ts.isCallExpression(pp) && pp.expression === p) {
        return;
      }
      if (!evId.has(enclosingFn(n)) && !ts.isCallExpression(pp)) {
        const g = sfc.get(n.getSourceFile().fileName);
        const q = pp.parent?.parent;
        const r = q && (ts.isReturnStatement(q) || ts.isArrowFunction(q));
        if (
          !(g && n.pos >= g.segs.tplStart && ts.isParenthesizedExpression(pp)) &&
          !(ts.isPropertyAssignment(pp) && pp.initializer === p && !r)
        ) {
          return;
        }
      }
    } else if (ts.isPropertyAccessExpression(p)) {
      return;
    }
    if (
      (p.name === n && !ts.isPropertyAccessExpression(p)) ||
      p.propertyName === n ||
      ts.isImportSpecifier(p) ||
      ts.isExportSpecifier(p) ||
      ts.isImportClause(p) ||
      ts.isTypeNode(p) ||
      ts.isExpressionWithTypeArguments(p) ||
      ts.isTypeQueryNode?.(p)
    ) {
      if (!ts.isShorthandPropertyAssignment(p)) {
        return;
      }
    }
    if (ts.isShorthandPropertyAssignment(p) || ts.isPropertyAssignment(p)) {
      let q = p.parent.parent;
      while (q && (ts.isParenthesizedExpression(q) || ts.isAsExpression(q))) {
        q = q.parent;
      }
      if (q && (ts.isReturnStatement(q) || ts.isArrowFunction(q))) {
        return;
      }
    }
    if (ts.isReturnStatement(p)) {
      return;
    }
    {
      const g = sfc.get(n.getSourceFile().fileName);
      if (
        g?.opt &&
        ts.isIdentifier(n) &&
        Object.hasOwn(g.opt.maps, n.text) &&
        n.pos >= g.segs.tplStart &&
        storeTo(...g.opt.maps[n.text], hostOf(n), pos(n), '')
      ) {
        return;
      }
    }
    const s = symAt(n);
    const v = s?.valueDeclaration;
    const sig = () => {
      try {
        const d = ck.getTypeAtLocation(n).getCallSignatures()[0]?.declaration;
        return d && fnId.has(d) ? d : null;
      } catch {
        return null;
      }
    };
    if (!v) {
      if (!(ts.isPropertyAccessExpression(p) && p.name === n && sig())) {
        return;
      }
    }
    let fn = !v
      ? null
      : fnId.has(v)
        ? v
        : ts.isVariableDeclaration(v) && v.initializer && fnId.has(v.initializer)
          ? v.initializer
          : ts.isVariableDeclaration(v) && v.initializer && ts.isCallExpression(v.initializer)
            ? v.initializer.arguments.find((x) => fnId.has(x)) || null
            : null;
    if (!fn && ((v && ts.isBindingElement(v)) || (ts.isPropertyAccessExpression(p) && p.name === n))) {
      fn = sig();
    }
    if (!fn) {
      return;
    }
    const h = hostOf(n);
    const id = fnId.get(fn);
    if (h === id) {
      return;
    }
    const tp = ts.isPropertyAccessExpression(p) ? p.parent : p;
    const inEv =
      evId.has(enclosingFn(n)) && ts.isExpressionStatement(tp.kind === SK.ParenthesizedExpression ? tp.parent : tp);
    if (inEv) {
      (fnEv.get(id) || fnEv.set(id, []).get(id)).push(h);
    }
    edges.push({ s: h, t: id, k: inEv ? 'call' : 'ref', l: pos(n) });
  }
  function enclosingFn(n) {
    let p = n.parent;
    while (p && !isFn(p)) {
      p = p.parent;
    }
    return p;
  }
  cx.enclosingFn = enclosingFn;
}

/** URL を引数で受け取る関数を、呼び出し元の値で置き換える。 */
export function expandRequests(cx) {
  const { http, pos, hostOf, UNK, strs, ev, prop, idx, callsTo, sums, lead, looksUrl, addHttp } = cx;

  // URL を引数で受け取る関数は、呼び出し元の値で置き換える
  for (let round = 0; round < 6; round++) {
    const cur = [...sums];
    sums.clear();
    if (!cur.length) {
      break;
    }
    for (const [f, list] of cur) {
      for (const q of list) {
        if (!q.ok && round > 1) {
          continue;
        }
        const cs = callsTo.get(f) || [];
        if (!cs.length) {
          if (q.ok) {
            const u = q.s.replace(
              /\u0001([^|]*)\|(\d+)\|([^\u0002]*)\u0002/g,
              (z, f0, i, k) =>
                `{${
                  k.split('.').pop() ||
                  idx
                    .get(f0)
                    ?.sig?.replace(/^[^(]*\(/, '')
                    .split(',')
                    .at(+i)
                    ?.trim()
                    .match(/^[\w$]+/)?.[0] ||
                  'x'
                }}`,
            );
            const known = /[a-z0-9]/i.test(u.replace(/\{[^}]*\}/g, '')) && looksUrl(u);
            http.push({
              h: q.h,
              l: q.l,
              u: known ? [u] : [],
              m: q.m?.includes('\u0001') ? null : q.m,
              txt: q.txt,
              noCaller: 1,
            });
          }
          continue;
        }
        for (const c of cs) {
          let us = [q.s];
          for (let g = 0; g < 4 && us.some((s) => s.includes('\u0001' + f + '|')); g++) {
            us = us
              .flatMap((s) => {
                const m = new RegExp(
                  '\u0001' + f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\|(\\d+)\\|([^\u0002]*)\u0002',
                ).exec(s);
                if (!m) {
                  return [s];
                }
                const a = c.arguments?.[+m[1]];
                let it = a ? ev(a) : UNK;
                if (m[2]) {
                  for (const k of m[2].split('.')) {
                    it = it.flatMap((x) => (x.box ? x.box : [x])).flatMap((x) => prop(x, k, 0));
                  }
                }
                return strs(it.length ? it : UNK).map(
                  (v) =>
                    s.slice(0, m.index) +
                    (v === '' && /\/$/.test(s.slice(0, m.index)) ? '{x}' : v) +
                    s.slice(m.index + m[0].length),
                );
              })
              .slice(0, 24);
          }
          if (q.ok) {
            us = us.map(lead);
          }
          const good = us.filter(looksUrl);
          let qm = q.m;
          if (qm?.includes('\u0001' + f + '|')) {
            const mm = /\u0001[^|]*\|(\d+)\|([^\u0002]*)\u0002/.exec(qm);
            const a = c.arguments?.[+mm[1]];
            let it = a ? ev(a) : [];
            if (mm[2]) {
              for (const k of mm[2].split('.')) {
                it = it.flatMap((x) => (x.box ? x.box : [x])).flatMap((x) => prop(x, k, 0));
              }
            }
            const l = [
              ...new Set(
                it
                  .filter((x) => x.s && !x.s.includes('{'))
                  .map((x) => (x.s.includes('\u0001') ? x.s : x.s.toUpperCase())),
              ),
            ];
            qm = l.length ? l.join(',') : 'GET';
          }
          if (good.length) {
            addHttp(hostOf(c), pos(c), good, qm, c.getText().slice(0, 80), c, q.ok, undefined, {
              n: q.og.n,
              via: [...q.og.via, [f, c]],
            });
          }
        }
      }
    }
  }
}
