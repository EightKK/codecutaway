// 画面の入力欄と、リクエストの値の取得元の対応付け。
import ts from 'typescript';
import { REACT, SK } from './common.js';

/** 入力欄と変数の対応を求める。 */
export function defineInputs(cx) {
  const { segs, sfc, prog, evNodes, vpath, isFn, symAt, ev, prop, returns, exprAt, tidy, label, compOf } = cx;

  const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  // リクエストの各項目が、画面のどの入力から来るか
  const evOf = new Map(evNodes.map((e) => [e.id, e]));
  const models = new Map();
  const propIn = new Map();
  const childModel = new Map();
  const camel = (x) => x.replace(/-(\w)/g, (_, c) => c.toUpperCase());
  const strip = (n) => {
    while (
      n &&
      (ts.isParenthesizedExpression(n) ||
        ts.isAsExpression(n) ||
        ts.isNonNullExpression(n) ||
        ts.isSatisfiesExpression(n) ||
        ts.isAwaitExpression(n))
    ) {
      n = n.expression;
    }
    return n;
  };
  const roots2 = new Map();
  const rk = (d) => {
    const k = d.getSourceFile().fileName + ':' + d.pos;
    roots2.set(k, d);
    return k;
  };
  function canon(n, d = 0) {
    n = strip(n);
    if (!n || d > 12) {
      return null;
    }
    if (ts.isIdentifier(n)) {
      const v = symAt(n)?.valueDeclaration;
      if (!v) {
        return null;
      }
      if (ts.isVariableDeclaration(v)) {
        if (ts.isForOfStatement(v.parent.parent)) {
          let x = v.parent.parent.expression;
          if (ts.isCallExpression(x) && x.expression.getText() === '__iter') {
            x = x.arguments[0];
          }
          return canon(x, d + 1);
        }
        const i = strip(v.initializer);
        if (
          i &&
          v.parent.flags & ts.NodeFlags.Const &&
          (ts.isIdentifier(i) || ts.isPropertyAccessExpression(i) || ts.isElementAccessExpression(i))
        ) {
          return canon(i, d + 1) || { r: rk(v), p: [] };
        }
        return { r: rk(v), p: [] };
      }
      if (ts.isBindingElement(v)) {
        const q = v.parent.parent;
        const key = v.propertyName?.text ?? v.name.text;
        if (ts.isVariableDeclaration(q) && q.initializer && ts.isObjectBindingPattern(v.parent)) {
          const i = strip(q.initializer);
          if (ts.isIdentifier(i) || ts.isPropertyAccessExpression(i)) {
            const c = canon(i, d + 1);
            if (c) {
              return { r: c.r, p: [...c.p, key] };
            }
          }
        }
        return { r: rk(v), p: [] };
      }
      if (ts.isParameter(v)) {
        const f = v.parent;
        const c = f.parent;
        if (
          ts.isCallExpression(c) &&
          ts.isPropertyAccessExpression(c.expression) &&
          /^(map|forEach|filter|flatMap|some|every|find|sort)$/.test(c.expression.name.text) &&
          f.parameters[0] === v
        ) {
          return canon(c.expression.expression, d + 1) || { r: rk(v), p: [] };
        }
      }
      return { r: rk(v), p: [] };
    }
    if (ts.isPropertyAccessExpression(n)) {
      if (n.expression.kind === SK.ThisKeyword) {
        const v = symAt(n.name)?.valueDeclaration;
        return v ? { r: rk(v), p: [] } : null;
      }
      const c = canon(n.expression, d + 1);
      if (!c) {
        return null;
      }
      return n.name.text === 'value' ? c : { r: c.r, p: [...c.p, n.name.text] };
    }
    if (ts.isElementAccessExpression(n)) {
      return canon(n.expression, d + 1);
    }
    if (
      ts.isBinaryExpression(n) &&
      (n.operatorToken.kind === SK.QuestionQuestionToken || n.operatorToken.kind === SK.BarBarToken)
    ) {
      return canon(n.left, d + 1);
    }
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      /^(at|find|filter|slice|map|flatMap|toSorted|sort|concat)$/.test(n.expression.name.text)
    ) {
      return canon(n.expression.expression, d + 1);
    }
    return null;
  }
  const ck2 = (c) => c.r + '|' + c.p.join('.');
  for (const [vf, g] of sfc) {
    const at = exprAt.get(vf);
    if (!at) {
      continue;
    }
    for (const b of g.binds) {
      const ch = compOf(vf, b.tag);
      if (ch) {
        const k = ch + '|' + camel(b.arg);
        (propIn.get(k) || propIn.set(k, []).get(k)).push([vf, b.gs]);
      }
    }
    for (const m of g.models) {
      const ch = compOf(vf, m.tag);
      if (ch) {
        const k = ch + '|' + camel(m.arg);
        (propIn.get(k) || propIn.set(k, []).get(k)).push([vf, m.gs]);
      }
    }
  }
  // ラベルを props で受け取っている部品は、親の画面で渡している値を使う
  const labelUp = (vf, parts) => {
    for (const p of parts) {
      const e = p.gs && exprAt.get(vf).get(p.gs);
      if (!e) {
        continue;
      }
      let x = strip(e);
      let call = false;
      if (ts.isCallExpression(x)) {
        x = x.expression;
        call = true;
      }
      const c = canon(x);
      const v = c && roots2.get(c.r);
      const i = v && ts.isVariableDeclaration(v) ? strip(v.initializer) : null;
      let pp = c?.p;
      let direct = false;
      if (!v && ts.isPropertyAccessExpression(x)) {
        const q = [];
        let z = x;
        while (ts.isPropertyAccessExpression(z)) {
          q.unshift(z.name.text);
          z = z.expression;
        }
        if (ts.isIdentifier(z)) {
          pp = [z.text, ...q];
          direct = true;
        }
      } else if (!v && ts.isIdentifier(x)) {
        pp = [x.text];
        direct = true;
      }
      if (!(direct || (i && ts.isCallExpression(i) && /^(defineProps|withDefaults)$/.test(i.expression.getText())))) {
        continue;
      }
      for (const [pf, gs] of propIn.get(vf + '|' + pp[0]) || []) {
        const pe = exprAt.get(pf).get(gs);
        if (!pe) {
          continue;
        }
        let it = ev(pe);
        for (const k of pp.slice(1)) {
          it = it.flatMap((z) => (z.box ? z.box : [z])).flatMap((z) => prop(z, k, 0));
        }
        if (call) {
          it = it.flatMap((z) => (z.n && isFn(z.n) ? returns(z.n).flatMap((q) => ev(q, z.env)) : []));
        }
        const t = it.filter((z) => z.s && !/[\u0001{]/.test(z.s)).map((z) => tidy(z.s))[0];
        if (t) {
          return t;
        }
      }
    }
    return '';
  };
  for (const [vf, g] of sfc) {
    const at = exprAt.get(vf);
    if (!at) {
      continue;
    }
    for (const m of g.models) {
      const e = at.get(m.gs);
      const c = e && canon(e);
      if (!c) {
        continue;
      }
      const lb = label(vf, m.label) || label(vf, m.anc) || labelUp(vf, m.label) || labelUp(vf, m.anc) || '';
      const o = { t: lb, f: vpath(vf), l: m.line, ch: compOf(vf, m.tag), arg: camel(m.arg) };
      const k = ck2(c);
      (models.get(k) || models.set(k, []).get(k)).push(o);
    }
  }
  const modelVar = (vf) => {
    if (childModel.has(vf)) {
      return childModel.get(vf);
    }
    const o = {};
    const sf = prog.getSourceFile(vf);
    const w = (n) => {
      if (
        ts.isVariableDeclaration(n) &&
        n.initializer &&
        ts.isCallExpression(n.initializer) &&
        n.initializer.expression.getText(sf) === 'defineModel'
      ) {
        const a = n.initializer.arguments[0];
        o[a && ts.isStringLiteralLike(a) ? camel(a.text) : 'modelValue'] = rk(n);
      }
      if (n.pos < (segs.get(vf)?.tplStart ?? 1e9)) {
        ts.forEachChild(n, w);
      }
    };
    if (sf) {
      w(sf);
    }
    childModel.set(vf, o);
    return o;
  };
  /** 変数に対応する入力欄。lb は、項目名を特定できたか。 */
  const field = (c, d = 0) => {
    if (d > 4) {
      return null;
    }
    for (let i = c.p.length; i >= 0; i--) {
      const h = models.get(c.r + '|' + c.p.slice(0, i).join('.'));
      if (!h) {
        continue;
      }
      const rest = c.p.slice(i);
      for (const m of h) {
        if (m.ch) {
          const r = modelVar(m.ch)[m.arg];
          const q = r && field({ r, p: rest }, d + 1);
          if (q) {
            // 値をそのまま渡す部品は、画面で部品を指定した箇所を入力欄とする
            return rest.length ? q : { t: m.t || (q.lb ? q.t : nameOf(c)), lb: m.t || q.lb, f: m.f, l: m.l };
          }
        }
      }
      const m = h.find((x) => x.t) || h[0];
      if (!rest.length || !m.ch) {
        return { t: m.t || nameOf(c), lb: m.t, f: m.f, l: m.l };
      }
      return { t: (m.t ? m.t + ' の ' : '') + rest.join('.'), lb: m.t, f: m.f, l: m.l };
    }
    return null;
  };
  const nameOf = (c) => c.p.at(-1) || roots2.get(c.r)?.name?.getText?.() || '入力欄';
  const inputs = (c) => {
    const x = field(c);
    return x && { k: 'input', t: x.t, f: x.f, l: x.l };
  };
  const uniS = (l) => {
    const o = [];
    for (const x of l) {
      if (x && x.k !== 'none' && !o.some((y) => y.k === x.k && y.t === x.t)) {
        o.push(x);
      }
    }
    return o;
  };
  Object.assign(cx, { kebab, evOf, models, propIn, camel, strip, roots2, rk, canon, ck2, inputs, uniS });
}

/** 値がどの入力から来たかを求める。 */
export function defineOrigins(cx) {
  const {
    ck,
    emits,
    fnId,
    isFn,
    evId,
    real,
    symAt,
    strs,
    ev,
    assigns,
    returns,
    callTargets,
    exprAt,
    callsTo,
    fnEv,
    METH,
    looksUrl,
    kebab,
    evOf,
    propIn,
    camel,
    strip,
    roots2,
    canon,
    ck2,
    inputs,
    uniS,
  } = cx;

  function fromCanon(c, d, seen, node) {
    const k = ck2(c);
    if (d > 16 || seen.has(k)) {
      return [];
    }
    seen.add(k);
    const i = inputs(c);
    if (i) {
      return [i];
    }
    const v = roots2.get(c.r);
    if (!v) {
      return [];
    }
    const sf = v.getSourceFile();
    const out = [];
    const nm = v.name && ts.isIdentifier(v.name) ? v.name.text : '';
    if (ts.isParameter(v)) {
      const fn = v.parent;
      const id = fnId.get(fn);
      const ix = fn.parameters.indexOf(v);
      const e0 = evId.get(fn) && evOf.get(evId.get(fn));
      const fromEmit = (e, n) => {
        if (!e?.child) {
          return;
        }
        for (const x of emits) {
          if (x.f === e.child && kebab(x.n) === kebab(e.name.split('.')[0]) && x.a[n + 1]) {
            out.push(...cx.withPath(x.a[n + 1], c.p, d + 1, seen));
          }
        }
      };
      if (e0) {
        fromEmit(e0, 0);
      }
      if (id) {
        for (const h of fnEv.get(id) || []) {
          fromEmit(evOf.get(h), ix);
        }
        for (const q of (callsTo.get(id) || []).slice(0, 6)) {
          if (q.arguments?.[ix]) {
            out.push(...cx.withPath(q.arguments[ix], c.p, d + 1, seen));
          }
        }
      } else if (ts.isCallExpression(fn.parent) && fn.parent.arguments.includes(fn)) {
        const F = callTargets(fn.parent).find((f) => isFn(f) && f.body);
        const P = F?.parameters[fn.parent.arguments.indexOf(fn)];
        const ps = P && ts.isIdentifier(P.name) ? ck.getSymbolAtLocation(P.name) : null;
        if (ps) {
          const w = (z) => {
            if (
              ts.isCallExpression(z) &&
              ts.isIdentifier(z.expression) &&
              symAt(z.expression) === ps &&
              z.arguments[ix]
            ) {
              out.push(...cx.withPath(z.arguments[ix], c.p, d + 1, seen));
            }
            ts.forEachChild(z, w);
          };
          w(F.body);
        }
      }
      return uniS(out);
    }
    const init = ts.isVariableDeclaration(v)
      ? strip(v.initializer)
      : ts.isBindingElement(v) && ts.isVariableDeclaration(v.parent.parent)
        ? strip(v.parent.parent.initializer)
        : null;
    if (init && ts.isCallExpression(init)) {
      const t = init.expression.getText(sf);
      const last = t.split('.').pop();
      if (t === 'useRoute') {
        return [{ k: 'url', t: c.p.filter((x) => !/^(params|query)$/.test(x)).join('.') }];
      }
      if (METH.test(last) && init.arguments[0]) {
        const u = strs(ev(init.arguments[0]))
          .filter(looksUrl)
          .filter((x) => !x.includes('\u0001'));
        if (u.length) {
          return [
            {
              k: 'resp',
              t:
                METH.exec(last)[1].toUpperCase() +
                ' ' +
                u[0] +
                ' の応答' +
                (c.p.filter((x) => !/^(data|items)$/.test(x)).length
                  ? '：' + c.p.filter((x) => !/^(data|items)$/.test(x)).join('.')
                  : ''),
            },
          ];
        }
      }
      if (/^(defineProps|withDefaults)$/.test(t) || t === 'defineModel') {
        const pn =
          t === 'defineModel'
            ? init.arguments[0] && ts.isStringLiteralLike(init.arguments[0])
              ? camel(init.arguments[0].text)
              : 'modelValue'
            : c.p[0];
        const rest = t === 'defineModel' ? c.p : c.p.slice(1);
        for (const [vf, gs] of (propIn.get(sf.fileName + '|' + pn) || []).slice(0, 6)) {
          const e = exprAt.get(vf).get(gs);
          if (e) {
            out.push(...cx.withPath(e, rest, d + 1, seen));
          }
        }
        return uniS(out);
      }
      if (REACT.has(t) && init.arguments.length) {
        let a = strip(init.arguments[t === 'useState' ? 1 : 0]);
        for (const q of (assigns(sf).get(nm) || []).slice(0, 6)) {
          out.push(...cx.withPath(q, c.p, d + 1, seen));
        }
        for (const q of [
          ...(assigns(sf).get(nm + '.value') || []),
          ...(c.p.length ? assigns(sf).get(nm + '.value.' + c.p.join('.')) || [] : []),
        ].slice(0, 6)) {
          out.push(
            ...cx.withPath(
              q,
              assigns(sf)
                .get(nm + '.value')
                ?.includes(q)
                ? c.p
                : [],
              d + 1,
              seen,
            ),
          );
        }
        if (a && !(ts.isLiteralExpression(a) && out.length) && a.kind !== SK.NullKeyword) {
          if (isFn(a)) {
            for (const r of returns(a)) {
              out.push(...cx.withPath(r, c.p, d + 1, seen));
            }
          } else if (!(out.length && ts.isStringLiteralLike(a) && !a.text)) {
            out.push(...cx.withPath(a, c.p, d + 1, seen));
          }
        }
        return uniS(out);
      }
      for (const f of callTargets(init)) {
        const F = isFn(f) && f.body ? f : null;
        if (F) {
          for (const r of returns(F).slice(0, 4)) {
            out.push(
              ...cx.withPath(r, ts.isBindingElement(v) ? [v.propertyName?.text ?? nm, ...c.p] : c.p, d + 1, seen),
            );
          }
        }
      }
      if (!out.length && !c.p.length && !ts.isBindingElement(v)) {
        out.push(
          ...uniS(
            [
              ...(ts.isPropertyAccessExpression(init.expression) ? [init.expression.expression] : []),
              ...init.arguments.filter((a) => !isFn(a)),
            ].flatMap((a) => cx.origin(a, d + 1, seen)),
          ),
        );
      }
      return uniS(out);
    }
    if (init) {
      for (const q of (pushes(sf).get(nm) || []).slice(0, 6)) {
        out.push(...cx.withPath(q, c.p, d + 1, seen));
      }
      for (const q of (assigns(sf).get(nm) || []).slice(0, 6)) {
        out.push(...cx.withPath(q, c.p, d + 1, seen));
      }
      out.push(...cx.withPath(init, c.p, d + 1, seen));
      return uniS(out);
    }
    if (ts.isPropertyAssignment(v)) {
      return cx.origin(v.initializer, d + 1, seen);
    }
    return out;
  }
  /** 変数名ごとの、push・unshift で追加する要素。 */
  const pushMemo = new Map();
  const pushes = (sf) => {
    let m = pushMemo.get(sf);
    if (m) {
      return m;
    }
    m = new Map();
    const w = (n) => {
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        /^(push|unshift)$/.test(n.expression.name.text)
      ) {
        const k = n.expression.expression.getText(sf).replace(/\.value$/, '');
        (m.get(k) || m.set(k, []).get(k)).push(...n.arguments);
      }
      ts.forEachChild(n, w);
    };
    w(sf);
    pushMemo.set(sf, m);
    return m;
  };
  /** 配列の要素の式。push で組み立てた配列と、配列を返す関数にも対応する。 */
  const elemsOf = (n, d = 0) => {
    n = strip(n);
    if (!n || d > 6) {
      return [];
    }
    if (isFn(n)) {
      return returns(n)
        .slice(0, 5)
        .flatMap((x) => elemsOf(x, d + 1));
    }
    if (ts.isArrayLiteralExpression(n)) {
      return n.elements.slice(0, 8).filter((x) => !ts.isSpreadElement(x));
    }
    if (ts.isConditionalExpression(n)) {
      return [...elemsOf(n.whenTrue, d + 1), ...elemsOf(n.whenFalse, d + 1)];
    }
    if (ts.isBinaryExpression(n)) {
      return [...elemsOf(n.left, d + 1), ...elemsOf(n.right, d + 1)];
    }
    if (ts.isCallExpression(n)) {
      if (ts.isPropertyAccessExpression(n.expression)) {
        const m = n.expression.name.text;
        if (m === 'map' && n.arguments[0] && isFn(n.arguments[0])) {
          return returns(n.arguments[0]).map(strip);
        }
        if (/^(filter|slice|sort|toSorted|reverse|toReversed)$/.test(m)) {
          return elemsOf(n.expression.expression, d + 1);
        }
      }
      const f = callTargets(n).find((x) => isFn(x) && x.body);
      return f
        ? returns(f)
            .slice(0, 5)
            .flatMap((x) => elemsOf(x, d + 1))
        : [];
    }
    const c = canon(n);
    const v =
      c && !c.p.length
        ? roots2.get(c.r) || real(symAt(n))?.valueDeclaration
        : ts.isIdentifier(n)
          ? real(symAt(n))?.valueDeclaration
          : null;
    if (!v || !ts.isVariableDeclaration(v) || !ts.isIdentifier(v.name)) {
      return [];
    }
    const i = strip(v.initializer);
    const a = i && ts.isCallExpression(i) && REACT.has(i.expression.getText()) ? i.arguments[0] : i;
    return [
      ...(a && !ts.isIdentifier(strip(a)) ? elemsOf(a, d + 1) : []),
      ...(pushes(v.getSourceFile()).get(v.name.text) || []),
    ];
  };
  Object.assign(cx, { fromCanon, elemsOf });
}

/** オブジェクトの項目ごとの取得元を求める。 */
export function definePaths(cx) {
  const { ck, isFn, real, returns, callTargets, strip, rk, canon, uniS, fromCanon } = cx;
  Object.assign(cx, { withPath, origin });
  /** 式の、指定したプロパティの取得元。 */
  function withPath(n, p, d, seen) {
    n = strip(n);
    if (!n || d > 18) {
      return [];
    }
    if (!p.length) {
      return origin(n, d, seen);
    }
    if (ts.isObjectLiteralExpression(n)) {
      for (const q of [...n.properties].reverse()) {
        if (ts.isSpreadAssignment(q)) {
          const r = withPath(q.expression, p, d + 1, seen);
          if (r.length) {
            return r;
          }
          continue;
        }
        if (q.name?.getText().replace(/['"]/g, '') !== p[0]) {
          continue;
        }
        if (ts.isPropertyAssignment(q)) {
          return withPath(q.initializer, p.slice(1), d + 1, seen);
        }
        if (ts.isShorthandPropertyAssignment(q)) {
          const v = real(ck.getShorthandAssignmentValueSymbol(q))?.valueDeclaration;
          return v ? fromCanon({ r: rk(v), p: p.slice(1) }, d + 1, seen) : [];
        }
      }
      return [];
    }
    if (ts.isArrayLiteralExpression(n)) {
      return uniS(n.elements.slice(0, 5).flatMap((x) => withPath(x, p, d + 1, seen)));
    }
    if (ts.isConditionalExpression(n)) {
      return uniS([...withPath(n.whenTrue, p, d + 1, seen), ...withPath(n.whenFalse, p, d + 1, seen)]);
    }
    if (ts.isBinaryExpression(n)) {
      return uniS([...withPath(n.left, p, d + 1, seen), ...withPath(n.right, p, d + 1, seen)]);
    }
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      /^(at|find|filter|slice|toSorted|sort|concat|reverse|toReversed|flat)$/.test(n.expression.name.text)
    ) {
      return withPath(n.expression.expression, p, d + 1, seen);
    }
    if (ts.isCallExpression(n)) {
      if (
        ts.isPropertyAccessExpression(n.expression) &&
        n.expression.name.text === 'map' &&
        n.arguments[0] &&
        isFn(n.arguments[0])
      ) {
        return uniS(returns(n.arguments[0]).flatMap((x) => withPath(x, p, d + 1, seen)));
      }
      const F = callTargets(n).find((f) => isFn(f) && f.body);
      if (F) {
        const r = uniS(
          returns(F)
            .slice(0, 4)
            .flatMap((x) => withPath(x, p, d + 1, seen)),
        );
        if (r.length) {
          return r;
        }
      }
    }
    const c = canon(n);
    return c ? fromCanon({ r: c.r, p: [...c.p, ...p] }, d + 1, seen) : [];
  }
  function origin(n, d = 0, seen = new Set()) {
    n = strip(n);
    if (!n || d > 18) {
      return [];
    }
    const go = (x) => origin(x, d + 1, seen);
    if (ts.isStringLiteralLike(n) || ts.isNumericLiteral(n)) {
      return [{ k: 'const', t: ts.isNumericLiteral(n) ? n.text : `「${n.text}」` }];
    }
    if (n.kind === SK.TrueKeyword || n.kind === SK.FalseKeyword) {
      return [{ k: 'const', t: n.getText() }];
    }
    if (n.kind === SK.NullKeyword) {
      return [{ k: 'const', t: 'NULL' }];
    }
    if (ts.isIdentifier(n) && n.text === 'undefined') {
      return [{ k: 'none', t: '' }];
    }
    const go2 = (x) => {
      const r = go(x);
      return r.length ? r : [{ k: 'other', t: x.getText().replace(/\s+/g, ' ').slice(0, 80) }];
    };
    if (ts.isConditionalExpression(n)) {
      return uniS([...go2(n.whenTrue), ...go2(n.whenFalse)]);
    }
    if (ts.isBinaryExpression(n)) {
      const o = n.operatorToken.kind;
      return [
        SK.BarBarToken,
        SK.QuestionQuestionToken,
        SK.PlusToken,
        SK.MinusToken,
        SK.AsteriskToken,
        SK.SlashToken,
      ].includes(o)
        ? uniS([...go2(n.left), ...go2(n.right)])
        : o === SK.AmpersandAmpersandToken
          ? go(n.right)
          : uniS([...go(n.left), ...go(n.right)]).map((x) => ({ ...x }));
    }
    if (ts.isPrefixUnaryExpression(n)) {
      return go(n.operand);
    }
    if (ts.isTemplateExpression(n)) {
      return uniS(n.templateSpans.flatMap((x) => go(x.expression)));
    }
    if (ts.isArrayLiteralExpression(n)) {
      return uniS(n.elements.slice(0, 6).flatMap((x) => go(ts.isSpreadElement(x) ? x.expression : x)));
    }
    if (ts.isObjectLiteralExpression(n)) {
      return uniS(n.properties.slice(0, 12).flatMap((q) => (ts.isPropertyAssignment(q) ? go(q.initializer) : [])));
    }
    const c = canon(n);
    if (c && !ts.isCallExpression(n)) {
      return fromCanon(c, d + 1, seen, n);
    }
    if (ts.isNewExpression(n)) {
      return n.expression.getText() === 'Date' && !n.arguments?.length
        ? [{ k: 'now', t: '' }]
        : uniS((n.arguments || []).flatMap(go));
    }
    if (ts.isCallExpression(n)) {
      const e = n.expression;
      const nm = e.getText();
      if (/^(Date\.now)$/.test(nm)) {
        return [{ k: 'now', t: '' }];
      }
      if (/randomUUID/.test(nm)) {
        return [{ k: 'gen', t: 'UUID' }];
      }
      if (ts.isPropertyAccessExpression(e) && e.name.text === 'map' && n.arguments[0] && isFn(n.arguments[0])) {
        return uniS(returns(n.arguments[0]).flatMap(go));
      }
      const F = callTargets(n).find((f) => isFn(f) && f.body && !f.getSourceFile().fileName.startsWith('__'));
      const o = [];
      if (F) {
        o.push(...returns(F).slice(0, 4).flatMap(go));
      }
      if (!o.length) {
        if (ts.isPropertyAccessExpression(e)) {
          o.push(...go(e.expression));
        }
        o.push(
          ...n.arguments
            .slice(0, 4)
            .filter((a) => !isFn(a))
            .flatMap(go),
        );
      }
      return uniS(o);
    }
    return [];
  }
}

/** リクエストの項目と、画面の入力を対応付ける。 */
export function defineRequestFields(cx) {
  const { fnId, isFn, real, symAt, ev, returns, callsTo, models, strip, canon, ck2, uniS, fromCanon, origin, elemsOf } =
    cx;

  function reqOf(n, cu, via = []) {
    const out = new Map();
    let np = 0;
    const put = (s, p, e, cc) => {
      np++;
      const k = s + '\n' + p.join('.');
      if (out.size > 150) {
        return;
      }
      const r = (
        cc && models.has(ck2(cc))
          ? uniS([
              ...fromCanon(cc, 1, new Set(), e),
              ...(ts.isStringLiteralLike(e) || ts.isNumericLiteral(e) ? origin(e) : []).filter(
                (x) => !/^(「」|NULL|0|false|true)$/.test(x.t),
              ),
            ])
          : origin(e)
      ).filter((x) => x.k !== 'none' || !e.kind);
      if (!r.length && /^undefined$/.test(strip(e).getText())) {
        return;
      }
      const src = r.length ? r.slice(0, 5) : [{ k: 'other', t: e.getText().replace(/\s+/g, ' ').slice(0, 80) }];
      const h = out.get(k);
      out.set(k, [s, p.join('.'), uniS([...(h?.[2] || []), ...src])]);
    };
    // 関数の引数は、呼び出し元で渡す値までさかのぼる（URL をオブジェクトで渡す書き方で使う）。
    const given = (e) => {
      if (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression)) {
        return given(e.expression)
          .map(strip)
          .filter((x) => x && ts.isObjectLiteralExpression(x))
          .map((x) => x.properties.find((q) => q.name?.getText() === e.name.text))
          .filter(Boolean)
          .map((q) =>
            ts.isPropertyAssignment(q) ? q.initializer : ts.isShorthandPropertyAssignment(q) ? q.name : null,
          )
          .filter(Boolean);
      }
      if (!ts.isIdentifier(e)) {
        return [];
      }
      const v = real(symAt(e))?.valueDeclaration;
      const id = v && ts.isParameter(v) && fnId.get(v.parent);
      const pin = via.find((x) => x[0] === id);
      if (pin) {
        return [pin[1].arguments?.[v.parent.parameters.indexOf(v)]].filter(Boolean);
      }
      return id
        ? (callsTo.get(id) || [])
            .slice(0, 6)
            .map((q) => q.arguments?.[v.parent.parameters.indexOf(v)])
            .filter(Boolean)
        : [];
    };
    const flat = (e, s, p, d, cc) => {
      e = strip(e);
      if (!e || d > 7) {
        return;
      }
      // JSON の文字列に変換して送信する本文は、変換する前の値の項目に分ける
      if (
        ts.isCallExpression(e) &&
        e.arguments[0] &&
        /^((window|globalThis)\.)?JSON\.stringify$/.test(e.expression.getText())
      ) {
        flat(e.arguments[0], s, p, d + 1);
        return;
      }
      if (!cc && (ts.isIdentifier(e) || ts.isPropertyAccessExpression(e))) {
        cc = canon(e);
      }
      const sub = (k) => cc && { r: cc.r, p: [...cc.p, k] };
      {
        const l = given(e);
        const z = np;
        if (l.length) {
          l.forEach((x) => flat(x, s, p, d + 1));
          if (np > z) {
            return;
          }
        }
      }
      const it = ev(e)
        .flatMap((x) => (x.box ? x.box : [x]))
        .filter((x) => x.n && ts.isObjectLiteralExpression(x.n));
      if (it.length) {
        for (const x of it.slice(0, 3)) {
          for (const q of x.n.properties) {
            if (ts.isSpreadAssignment(q)) {
              flat(q.expression, s, p, d + 1);
              continue;
            }
            const k = q.name && (ts.isIdentifier(q.name) || ts.isStringLiteral(q.name)) ? q.name.text : null;
            if (!k) {
              continue;
            }
            if (ts.isPropertyAssignment(q)) {
              flat(q.initializer, s, [...p, k], d + 1, it[0].n === e ? undefined : sub(k));
            } else if (ts.isShorthandPropertyAssignment(q)) {
              flat(q.name, s, [...p, k], d + 1);
            }
          }
        }
        return;
      }
      {
        const l = elemsOf(e)
          .map(strip)
          .filter((x) => x && ts.isObjectLiteralExpression(x));
        if (l.length) {
          l.slice(0, 6).forEach((x) => flat(x, s, p, d + 1));
          return;
        }
      }
      if (
        ts.isCallExpression(e) &&
        ts.isPropertyAccessExpression(e.expression) &&
        e.expression.name.text === 'map' &&
        e.arguments[0] &&
        isFn(e.arguments[0])
      ) {
        const r = returns(e.arguments[0])
          .map(strip)
          .filter((x) => ts.isObjectLiteralExpression(x));
        if (r.length) {
          r.forEach((x) => flat(x, s, p, d + 1));
          return;
        }
      }
      if (ts.isConditionalExpression(e)) {
        flat(e.whenTrue, s, p, d + 1);
        flat(e.whenFalse, s, p, d + 1);
        return;
      }
      put(s, p, e, cc);
    };
    let a = n.arguments?.[1] || (ts.isObjectLiteralExpression(strip(n.arguments?.[0]) || n) ? n.arguments[0] : null);
    if (a && isFn(a)) {
      a = strip(returns(a)[0]);
    }
    if (cu !== undefined) {
      if (/^\d+$/.test(cu)) {
        a = n.arguments.slice(+cu + 1).find((z) => !ts.isStringLiteralLike(z) && !isFn(z));
      } else {
        a = n.arguments[0];
        const x = a && ev(a).find((z) => z.n && ts.isObjectLiteralExpression(z.n));
        if (!x?.n.properties.some((q) => ['body', 'data', 'params', 'query'].includes(q.name?.getText()))) {
          return [];
        }
      }
    }
    if (!a) {
      return [];
    }
    if (
      n.arguments.length === 1 &&
      ts.isObjectLiteralExpression(strip(a)) &&
      strip(a).properties.some((q) => q.name?.getText() === 'url')
    ) {
      const part = (e, d) => {
        e = strip(e);
        if (!e || d > 5) {
          return;
        }
        const l = given(e);
        if (l.length) {
          l.forEach((x) => part(x, d + 1));
          return;
        }
        const L = ts.isObjectLiteralExpression(e)
          ? [e]
          : ev(e)
              .filter((x) => x.n && ts.isObjectLiteralExpression(x.n))
              .map((x) => x.n);
        for (const x of L.slice(0, 3)) {
          for (const q of x.properties) {
            if (ts.isSpreadAssignment(q)) {
              part(q.expression, d + 1);
              continue;
            }
            const k = q.name?.getText().replace(/['"]/g, '');
            const s = { body: 'body', data: 'body', path: 'path', query: 'query', params: 'query' }[k];
            if (s && (ts.isPropertyAssignment(q) || ts.isShorthandPropertyAssignment(q))) {
              flat(ts.isPropertyAssignment(q) ? q.initializer : q.name, s, [], 0);
            }
          }
        }
      };
      part(a, 0);
      return [...out.values()];
    }
    const o = ev(a).find((x) => x.n && ts.isObjectLiteralExpression(x.n));
    const has = (k, l = o?.n, g = 0) => {
      if (!l || g > 4) {
        return undefined;
      }
      const q = l.properties.find((z) => z.name?.getText() === k);
      if (q) {
        return q;
      }
      for (const z of l.properties) {
        if (ts.isSpreadAssignment(z)) {
          for (const x of [...given(z.expression).map(strip), ...ev(z.expression).map((y) => y.n)]) {
            if (x && ts.isObjectLiteralExpression(x)) {
              const y = has(k, x, g + 1);
              if (y) {
                return y;
              }
            }
          }
        }
      }
      return undefined;
    };
    const val = (q) => (ts.isPropertyAssignment(q) ? q.initializer : q.name);
    if (o && ['body', 'params', 'query', 'data', 'method', 'headers', 'baseURL'].some((k) => has(k))) {
      for (const k of ['body', 'data']) {
        if (has(k)) {
          flat(val(has(k)), 'body', [], 0);
        }
      }
      if (has('query')) {
        flat(val(has('query')), 'query', [], 0);
      }
      if (has('params')) {
        const q = ev(val(has('params'))).find((x) => x.n && ts.isObjectLiteralExpression(x.n));
        const sub = (k) => q?.n.properties.find((z) => z.name?.getText() === k);
        if (q && (sub('path') || sub('query') || sub('header'))) {
          if (sub('path')) {
            flat(val(sub('path')), 'path', [], 0);
          }
          if (sub('query')) {
            flat(val(sub('query')), 'query', [], 0);
          }
        } else {
          flat(val(has('params')), 'query', [], 0);
        }
      }
    } else {
      flat(a, 'body', [], 0);
    }
    return [...out.values()];
  }
  cx.reqOf = reqOf;
}
