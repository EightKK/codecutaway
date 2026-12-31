// 関数・変数の一覧、呼び出し先、式の値の取得。
import ts from 'typescript';
import { flowTs } from '../common/flow.js';
import { BOX, REACT, SK } from './common.js';
import { TRIG } from '../ui/callers.js';

/** 関数と部品を登録し、処理がどの関数に属するかを求める。 */
export function indexFunctions(cx) {
  const { sfc, ck, nodes, fnId, idNode, hostCache, vpath, pos, endLine, isPage, files2 } = cx;

  // 1. 関数の一覧
  const isFn = (n) =>
    ts.isFunctionDeclaration(n) ||
    ts.isMethodDeclaration(n) ||
    ts.isArrowFunction(n) ||
    ts.isFunctionExpression(n) ||
    ts.isGetAccessorDeclaration(n) ||
    ts.isSetAccessorDeclaration(n) ||
    ts.isConstructorDeclaration(n);
  const nameOf = (n) => {
    if (n.name && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name))) {
      return n.name.text;
    }
    if (ts.isConstructorDeclaration(n)) {
      return 'constructor';
    }
    let p = n.parent;
    while (p && (ts.isParenthesizedExpression(p) || ts.isAsExpression(p) || ts.isSatisfiesExpression(p))) {
      p = p.parent;
    }
    if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) {
      return p.name.text;
    }
    if (ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) {
      return p.name.text;
    }
    if (ts.isPropertyDeclaration(p) && ts.isIdentifier(p.name)) {
      return p.name.text;
    }
    if (ts.isExportAssignment(p)) {
      return 'default';
    }
    // const x = useDebounceFn(() => ...) のように、関数を包んで変数に入れる形
    if (
      ts.isCallExpression(p) &&
      ts.isVariableDeclaration(p.parent) &&
      ts.isIdentifier(p.parent.name) &&
      /^define[A-Z]\w*$/.test(p.expression.getText())
    ) {
      return p.parent.name.text;
    }
    if (
      ts.isCallExpression(p) &&
      p.arguments[0] === n &&
      ts.isVariableDeclaration(p.parent) &&
      ts.isIdentifier(p.parent.name) &&
      !REACT.has(p.expression.getText()) &&
      /(debounce|throttle|memo|once)/i.test(p.expression.getText())
    ) {
      return p.parent.name.text;
    }
    // const x = guard(async () => ...) のように、独自の関数で包んだ結果も関数になる形
    if (
      ts.isCallExpression(p) &&
      p.arguments[0] === n &&
      ts.isVariableDeclaration(p.parent) &&
      ts.isIdentifier(p.parent.name) &&
      !REACT.has(p.expression.getText())
    ) {
      try {
        if (ck.getTypeAtLocation(p.parent.name).getCallSignatures().length) {
          return p.parent.name.text;
        }
      } catch {
        /* 型が決まらない */
      }
    }
    return null;
  };
  const docOf = (n) => {
    let t = n;
    while (t && !(ts.isStatement(t) || ts.isMethodDeclaration(t) || ts.isPropertyAssignment(t))) {
      t = t.parent;
    }
    const f = n.getSourceFile();
    const r = t && ts.getLeadingCommentRanges(f.text, t.getFullStart());
    if (!r?.length) {
      return '';
    }
    const c = r[r.length - 1];
    const s = f.text.slice(c.pos, c.end);
    if (s.startsWith('/**')) {
      return s
        .slice(3, -2)
        .split('\n')
        .map((l) => l.replace(/^\s*\*? ?/, ''))
        .join('\n')
        .trim();
    }
    if (s.startsWith('//') && !/eslint|prettier|@ts-/.test(s)) {
      return r
        .filter((x) => f.text.startsWith('//', x.pos))
        .map((x) => f.text.slice(x.pos + 2, x.end).trim())
        .join('\n');
    }
    return '';
  };
  for (const f of files2) {
    const p = vpath(f.fileName);
    const isVue = p.endsWith('.vue');
    const base = p.split('/').pop();
    const fid = 'f:' + p;
    const node = {
      id: fid,
      k: isVue ? (isPage(p) ? 'page' : 'comp') : 'module',
      n: base,
      f: p,
      l: 1,
      e: isVue ? sfc.get(f.fileName).orig.split('\n').length : f.text.split('\n').length,
      d: '',
    };
    if (isVue) {
      const m = /^\s*(?:\/\*\*([\s\S]*?)\*\/)/.exec(sfc.get(f.fileName).script.trimStart());
      if (m) {
        node.d = m[1]
          .split('\n')
          .map((l) => l.replace(/^\s*\*? ?/, ''))
          .join('\n')
          .trim();
      }
    }
    if (isVue && isPage(p)) {
      const q = p
        .replace(/^.*?(?:^|\/)(pages|views|screens)\//, '')
        .replace(/\.vue$/, '')
        .replace(/(^|\/)index$/, '');
      node.route = '/' + q.replace(/\[\.\.\.(\w+)\]/g, ':$1*').replace(/\[\[?(\w+)\]?\]/g, ':$1');
    }
    nodes.push(node);
    idNode.set(f, fid);
    const used = new Map();
    const fl = [];
    const walk = (n, qual) => {
      if (isFn(n)) {
        const nm = nameOf(n);
        if (nm && !(isVue && nm === '__tpl')) {
          let q = qual ? qual + '.' + nm : nm;
          const c = used.get(q) || 0;
          used.set(q, c + 1);
          if (c) {
            q += '#' + (c + 1);
          }
          const id = 'f:' + p + '#' + q;
          fnId.set(n, id);
          let ps = '';
          try {
            ps = '(' + n.parameters.map((x) => x.getText()).join(', ') + ')';
          } catch {
            /* 引数なし */
          }
          nodes.push({
            id,
            k: 'func',
            n: q,
            f: p,
            l: pos(n.parent && ts.isVariableDeclaration(n.parent) ? n.parent : n),
            e: endLine(n),
            d: docOf(n),
            sig:
              (n.modifiers?.some((x) => x.kind === SK.AsyncKeyword) ? 'async ' : '') +
              nm +
              ps.slice(0, 600) +
              (n.type ? ': ' + n.type.getText().slice(0, 200) : ''),
            ex: ts.isFunctionDeclaration(n) && n.modifiers?.some((x) => x.kind === SK.ExportKeyword) ? 1 : 0,
          });
          fl.push([nodes[nodes.length - 1], n]);
          qual = q;
        }
      }
      if (ts.isClassDeclaration(n) && n.name) {
        qual = n.name.text;
      }
      ts.forEachChild(n, (c) => walk(c, qual));
    };
    // 後で実行する処理（watch・onMounted など）の範囲。画面の処理が動く時期の判定に使う
    {
      const tr = [];
      const w = (n) => {
        if (ts.isCallExpression(n)) {
          const c = ts.isPropertyAccessExpression(n.expression)
            ? n.expression.name.text
            : ts.isIdentifier(n.expression)
              ? n.expression.text
              : '';
          if (TRIG.test(c)) {
            tr.push([pos(n), endLine(n), c]);
          }
        }
        if (!isVue || n.pos < sfc.get(f.fileName).segs.tplStart) {
          ts.forEachChild(n, w);
        }
      };
      ts.forEachChild(f, w);
      if (tr.length) {
        node.tr = tr;
      }
    }
    walk(f, '');
    for (const [x, n] of fl) {
      const r = flowTs(ts, n, pos, endLine, (z) => fnId.has(z));
      if (r.cx) {
        x.cx = r.cx;
        if (r.bl.length) {
          x.bl = r.bl;
        }
      }
    }
  }
  const evId = new Map();
  const hostOf = (n) => {
    const st = [];
    let p = n;
    while (p) {
      if (hostCache.has(p)) {
        break;
      }
      st.push(p);
      if (fnId.has(p) || evId.has(p) || ts.isSourceFile(p)) {
        break;
      }
      p = p.parent;
    }
    const id = hostCache.get(p) || fnId.get(p) || evId.get(p) || idNode.get(p);
    for (const x of st) {
      hostCache.set(x, id);
    }
    return id;
  };
  Object.assign(cx, { isFn, evId, hostOf });
}

/** 名前の定義元と、文言・文字列の候補を求める処理を用意する。 */
export function defineSymbols(cx) {
  const { i18n, i18nLocal, auto, autoDef, prog, ck } = cx;

  // 2. 値の評価
  const real = (s) => {
    if (s && s.flags & ts.SymbolFlags.Alias) {
      try {
        s = ck.getAliasedSymbol(s);
      } catch {
        return s;
      }
    }
    const d = s?.valueDeclaration;
    if (d && d.getSourceFile().fileName === '__auto.d.ts') {
      const sf = prog.getSourceFile(auto.get(s.name));
      const m = sf && ck.getSymbolAtLocation(sf);
      const e = m && ck.getExportsOfModule(m).find((x) => x.name === (autoDef.has(s.name) ? 'default' : s.name));
      return e && e.flags & ts.SymbolFlags.Alias ? ck.getAliasedSymbol(e) : e || s;
    }
    return s;
  };
  /** オプション形式の部品（export default { data, methods, … }）で、テンプレートの名前を、部品の中の定義に対応付ける。 */
  const inst = (s, d = 0) => {
    const v = s?.valueDeclaration;
    if (
      !v ||
      d > 2 ||
      !ts.isBindingElement(v) ||
      !ts.isVariableDeclaration(v.parent.parent) ||
      v.parent.parent.initializer?.getText() !== '__c.__i'
    ) {
      return s;
    }
    const p = ck.getTypeAtLocation(v.parent.parent.initializer).getProperty(v.name.text);
    const q = p?.valueDeclaration || p?.declarations?.[0];
    if (!q) {
      return s;
    }
    if (ts.isShorthandPropertyAssignment(q)) {
      return real(ck.getShorthandAssignmentValueSymbol(q)) || p;
    }
    if (ts.isPropertyAssignment(q) && ts.isIdentifier(q.initializer)) {
      return real(ck.getSymbolAtLocation(q.initializer)) || p;
    }
    return p.valueDeclaration ? p : s;
  };
  const symAt = (n) => {
    try {
      if (n.parent && ts.isShorthandPropertyAssignment(n.parent)) {
        return inst(real(ck.getShorthandAssignmentValueSymbol(n.parent)));
      }
      return inst(real(ck.getSymbolAtLocation(n)));
    } catch {
      return undefined;
    }
  };
  const UNK = [{ s: '{?}' }];
  const lit = (s) => [{ s }];
  const strs = (it) => [...new Set(it.map((x) => (x.s !== undefined ? x.s : x.box ? '{?}' : '{?}')))].slice(0, 24);
  const cat = (a, b) => {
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
  // 初期値が空文字の変数は、パスの変数とみなす（条件で空文字にする書き方は除く）
  const initial = (e, d = 0) => {
    while (e && (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e))) {
      e = e.expression;
    }
    if (!e || ts.isConditionalExpression(e) || ts.isBinaryExpression(e) || ts.isStringLiteralLike(e)) {
      return false;
    }
    if (ts.isCallExpression(e)) {
      return (
        /^(encodeURIComponent|String|unref|toValue|encodeURI)$/.test(e.expression.getText()) &&
        initial(e.arguments[0], d + 1)
      );
    }
    if (ts.isIdentifier(e) && d < 3) {
      const v = symAt(e)?.valueDeclaration;
      if (v && ts.isVariableDeclaration(v) && v.initializer && v.parent.flags & ts.NodeFlags.Const) {
        return initial(v.initializer, d + 1);
      }
    }
    return true;
  };
  const seg = (a, vs, e) =>
    vs.includes('') && a.some((x) => /^(https?:\/)?\/.*\/$/.test(x)) && initial(e)
      ? vs.map((v) => (v === '' ? '{x}' : v))
      : vs;
  /** 文言。キーの一部が実行時に決まる場合（t(`a.b.${x}`)）は、当てはまる文言をすべて返す。 */
  const i18nPat = new Map();
  /** 部品の <i18n> ブロックで定義した文言。f は、型検査に使用するファイルの名前。 */
  const i18nIn = (f) => i18nLocal.get(f.replace(/^\//, '').replace(/(\.vue)\.ts$/, '$1'));
  const i18nOf = (k, f = '') => {
    if (!/\{[^}]*\}/.test(k || '')) {
      const v = i18nIn(f)?.get(k) ?? i18n.get(k);
      return v ? [v] : [];
    }
    if (!/^[\w-]+\.[\w.-]*\{/.test(k)) {
      return [];
    }
    let l = i18nPat.get(k);
    if (!l) {
      const re = new RegExp(
        '^' +
          k
            .split(/\{[^}]*\}/)
            .map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
            .join('[^.]+') +
          '$',
      );
      l = [];
      for (const [a, b] of i18n) {
        if (re.test(a)) {
          l.push(b);
        }
      }
      if (l.length > 8) {
        l = [];
      }
      i18nPat.set(k, l);
    }
    return l;
  };
  const symMemo = new Map();
  cx.budget = 0;
  const LIMIT = 3000; // 1回の評価で展開する式の数の上限
  Object.assign(cx, { real, symAt, UNK, lit, strs, cat, seg, i18nIn, i18nOf, symMemo, LIMIT });
}

/** 式の値の候補を求める。 */
export function defineEvaluator(cx) {
  const { ck, fnId, real, symAt, UNK, lit, strs, cat, seg, symMemo, LIMIT } = cx;

  // 1回の評価で展開する式の数の上限
  function ev(n, env, d = 0) {
    if (d === 0) {
      cx.budget = LIMIT;
    }
    if (!n || d > 24 || --cx.budget < 0) {
      return UNK;
    }
    const go = (m, e = env) => ev(m, e, d + 1);
    if (ts.isStringLiteralLike(n)) {
      return lit(n.text);
    }
    if (ts.isNumericLiteral(n)) {
      return lit(n.text);
    }
    if (
      ts.isParenthesizedExpression(n) ||
      ts.isAsExpression(n) ||
      ts.isNonNullExpression(n) ||
      ts.isSatisfiesExpression(n) ||
      ts.isAwaitExpression(n) ||
      ts.isTypeAssertionExpression?.(n)
    ) {
      return go(n.expression);
    }
    if (ts.isTemplateExpression(n)) {
      return n.templateSpans
        .reduce(
          (a, s) => cat(a, seg(a, strs(go(s.expression)), s.expression)).map((z) => z + s.literal.text),
          [n.head.text],
        )
        .map((s) => ({ s }));
    }
    if (ts.isBinaryExpression(n)) {
      const o = n.operatorToken.kind;
      if (o === SK.PlusToken) {
        const a = strs(go(n.left));
        return cat(a, seg(a, strs(go(n.right)), n.right)).map((s) => ({ s }));
      }
      if (o === SK.QuestionQuestionToken || o === SK.BarBarToken) {
        return [...go(n.left), ...go(n.right)];
      }
      if (o === SK.AmpersandAmpersandToken) {
        return go(n.right);
      }
      return UNK;
    }
    if (ts.isConditionalExpression(n)) {
      return [...go(n.whenTrue), ...go(n.whenFalse)];
    }
    if (
      ts.isObjectLiteralExpression(n) ||
      ts.isArrayLiteralExpression(n) ||
      ts.isArrowFunction(n) ||
      ts.isFunctionExpression(n)
    ) {
      return [{ n, env }];
    }
    if (ts.isIdentifier(n)) {
      if (n.text === 'undefined') {
        return [];
      }
      const s = symAt(n);
      return s ? evSym(s, env, d + 1) : UNK;
    }
    if (ts.isPropertyAccessExpression(n)) {
      const nm = n.name.text;
      const base = go(n.expression);
      if (nm === 'value') {
        const u = base.flatMap((x) => (x.box ? x.box : x.m ? [x] : []));
        if (u.length) {
          return u;
        }
      }
      const r = base.flatMap((x) => (x.box ? x.box : [x])).flatMap((x) => prop(x, nm, d));
      if (r.length) {
        return r;
      }
      const s = symAt(n.name);
      if (s?.valueDeclaration) {
        const v = evSym(s, env, d + 1);
        if (!(v.length === 1 && v[0].s === '{?}')) {
          return v;
        }
      }
      return UNK;
    }
    if (ts.isElementAccessExpression(n)) {
      const base = go(n.expression).flatMap((x) => (x.box ? x.box : [x]));
      const ki = go(n.argumentExpression);
      const ks = strs(ki);
      if (!ki.some((x) => x.mut) && !ks.some((k) => k.includes('{?}') || k.includes('\u0001'))) {
        const r = base.flatMap((x) => ks.flatMap((k) => prop(x, k, d)));
        if (r.length) {
          return r;
        }
      }
      const r = base.flatMap((x) =>
        x.n && ts.isObjectLiteralExpression(x.n)
          ? x.n.properties.flatMap((p) => (ts.isPropertyAssignment(p) ? ev(p.initializer, x.env, d + 1) : []))
          : x.n && ts.isArrayLiteralExpression(x.n)
            ? x.n.elements.flatMap((q) => ev(q, x.env, d + 1))
            : [],
      );
      return r.length ? r : UNK;
    }
    if (ts.isCallExpression(n)) {
      return cx.evCall(n, env, d);
    }
    return UNK;
  }
  function prop(x, nm, d) {
    if (d === 0) {
      cx.budget = LIMIT;
    }
    if (x.m) {
      return [
        {
          m: 1,
          s: x.s.replace(
            /\u0002$/,
            (x.s.split('|')[2] === '\u0002' || x.s.endsWith('|\u0002') ? '' : '.') + nm + '\u0002',
          ),
        },
      ];
    }
    if (!x.n) {
      return [];
    }
    if (ts.isObjectLiteralExpression(x.n)) {
      for (const p of [...x.n.properties].reverse()) {
        if (ts.isSpreadAssignment(p)) {
          const r = ev(p.expression, x.env, d + 1).flatMap((y) => prop(y, nm, d + 1));
          if (r.length) {
            return r;
          }
          continue;
        }
        const k =
          p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) || ts.isNumericLiteral(p.name))
            ? p.name.text
            : p.name && ts.isComputedPropertyName(p.name)
              ? strs(ev(p.name.expression, x.env, d + 1))[0]
              : null;
        if (k !== nm) {
          continue;
        }
        if (ts.isPropertyAssignment(p)) {
          return ev(p.initializer, x.env, d + 1);
        }
        if (ts.isShorthandPropertyAssignment(p)) {
          const s = real(ck.getShorthandAssignmentValueSymbol(p));
          return s ? evSym(s, x.env, d + 1) : [];
        }
        if (ts.isMethodDeclaration(p)) {
          return [{ n: p, env: x.env }];
        }
      }
    }
    return [];
  }
  function evSym(s, env, d) {
    if (env?.has(s)) {
      return env.get(s);
    }
    if (d > 24) {
      return UNK;
    }
    const v = s.valueDeclaration;
    if (!v) {
      return UNK;
    }
    if (ts.isParameter(v)) {
      const fn = v.parent;
      const id = fnId.get(fn);
      if (id && ts.isIdentifier(v.name)) {
        return [{ m: 1, s: `\u0001${id}|${fn.parameters.indexOf(v)}|\u0002` }];
      }
      return lit('{' + (ts.isIdentifier(v.name) ? v.name.text : '?') + '}');
    }
    if (ts.isBindingElement(v)) {
      let p = v.parent.parent;
      const key = v.propertyName?.text ?? (ts.isIdentifier(v.name) ? v.name.text : null);
      if (key && ts.isObjectBindingPattern(v.parent)) {
        if (ts.isVariableDeclaration(p) && p.initializer) {
          const r = ev(p.initializer, env, d + 1)
            .flatMap((x) => (x.box ? x.box : [x]))
            .flatMap((x) => prop(x, key, d));
          if (r.length) {
            return r;
          }
        } else if (ts.isParameter(p)) {
          const id = fnId.get(p.parent);
          if (id) {
            return [{ m: 1, s: `\u0001${id}|${p.parent.parameters.indexOf(p)}|${key}\u0002` }];
          }
        }
      }
      return lit('{' + (key || '?') + '}');
    }
    if (
      ts.isVariableDeclaration(v) ||
      ts.isPropertyDeclaration(v) ||
      ts.isEnumMember(v) ||
      ts.isPropertyAssignment(v)
    ) {
      if (!v.initializer) {
        if (ts.isVariableDeclaration(v) && ts.isForOfStatement(v.parent.parent)) {
          return ev(v.parent.parent.expression, env, d + 1).flatMap((x) =>
            x.n && ts.isArrayLiteralExpression(x.n) ? x.n.elements.flatMap((q) => ev(q, x.env, d + 1)) : UNK,
          );
        }
        return lit('{' + s.name + '}');
      }
      const memo = !env || !env.size;
      if (memo && symMemo.has(s)) {
        return symMemo.get(s);
      }
      if (memo) {
        symMemo.set(s, UNK);
      }
      let r = ev(v.initializer, env, d + 1);
      if (r.length === 1 && r[0].s === '{?}' && ts.isIdentifier(v.name)) {
        r = lit('{' + v.name.text + '}');
      }
      // 後から代入される変数と ref は、代入される値も候補に加える
      const isLet = ts.isVariableDeclaration(v) && !(v.parent.flags & ts.NodeFlags.Const);
      const box = r.some((x) => x.box);
      if (ts.isVariableDeclaration(v) && ts.isIdentifier(v.name) && (isLet || box)) {
        const as = cx.assigns(v.getSourceFile()).get(v.name.text + (isLet ? '' : '.value')) || [];
        if (as.length || isLet) {
          const more = as
            .slice(0, 12)
            .flatMap((q) => ev(q, env, d + 1))
            .map((x) => (x.s !== undefined ? { ...x, mut: 1 } : x));
          if (box) {
            r = r.map((x) =>
              x.box ? { box: [...x.box.map((y) => (y.s !== undefined ? { ...y, mut: 1 } : y)), ...more] } : x,
            );
          } else {
            r = [...r.map((x) => (as.length && x.s !== undefined ? { ...x, mut: 1 } : x)), ...more];
          }
        }
      }
      if (memo) {
        symMemo.set(s, r);
      }
      return r;
    }
    if (ts.isFunctionDeclaration(v) || ts.isMethodDeclaration(v)) {
      return [{ n: v, env }];
    }
    return UNK;
  }
  Object.assign(cx, { ev, prop });
}

/** 関数の戻り値と、変数への代入を求める。 */
export function defineReturns(cx) {
  const { ck, isFn, UNK, lit, strs, cat, i18nOf, ev, prop } = cx;
  Object.assign(cx, { evCall, assigns });
  const asgn = new Map();
  function assigns(f) {
    let m = asgn.get(f);
    if (m) {
      return m;
    }
    asgn.set(f, (m = new Map()));
    const w = (n) => {
      if (
        ts.isBinaryExpression(n) &&
        n.operatorToken.kind === SK.EqualsToken &&
        (ts.isIdentifier(n.left) || ts.isPropertyAccessExpression(n.left))
      ) {
        const k = n.left.getText(f);
        (m.get(k) || m.set(k, []).get(k)).push(n.right);
      }
      ts.forEachChild(n, w);
    };
    w(f);
    return m;
  }
  function returns(fn) {
    if (fn.body && !ts.isBlock(fn.body)) {
      return [fn.body];
    }
    const o = [];
    const w = (n) => {
      if (ts.isReturnStatement(n)) {
        if (n.expression) {
          o.push(n.expression);
        }
        return;
      }
      if (n !== fn && isFn(n)) {
        return;
      }
      ts.forEachChild(n, w);
    };
    if (fn.body) {
      ts.forEachChild(fn.body, w);
    }
    return o;
  }
  const callTargets = (n) => {
    try {
      const t = ck.getTypeAtLocation(n.expression);
      const out = new Set();
      for (const u of t.isUnion?.() ? t.types : [t]) {
        for (const s of u.getCallSignatures()) {
          if (s.declaration) {
            out.add(s.declaration);
          }
        }
      }
      return [...out];
    } catch {
      return [];
    }
  };
  function evCall(n, env, d) {
    const nm = n.expression.getText();
    const last = nm.split('.').pop();
    if ((last === 't' || last === '$t') && n.arguments.length) {
      const ks = strs(ev(n.arguments[0], env, d + 1));
      const r = ks.flatMap((k) => i18nOf(k, n.getSourceFile().fileName)).filter(Boolean);
      return r.length ? r.map((s) => ({ s })) : UNK;
    }
    if (REACT.has(nm) || nm === 'useState') {
      const a = n.arguments[nm === 'useState' ? 1 : 0];
      if (!a) {
        return UNK;
      }
      let r = ev(a, env, d + 1);
      if (nm === 'computed' || nm === 'useState' || nm === 'toRef' || nm === 'toValue') {
        r = r.flatMap((x) => {
          let q = x.n;
          if (q && ts.isObjectLiteralExpression(q)) {
            const g = prop(x, 'get', d)[0];
            q = g?.n;
          }
          return q && isFn(q) ? returns(q).flatMap((e) => ev(e, x.env, d + 1)) : [x];
        });
      }
      return BOX.has(nm)
        ? [{ box: r }]
        : r.flatMap((x) => (x.box && (nm === 'unref' || nm === 'toValue') ? x.box : [x]));
    }
    if (nm === 'encodeURIComponent' || nm === 'String' || nm === 'encodeURI') {
      const r = ev(n.arguments[0], env, d + 1);
      return r;
    }
    if (ts.isPropertyAccessExpression(n.expression)) {
      if (/^(toString|trim|valueOf)$/.test(last)) {
        return ev(n.expression.expression, env, d + 1);
      }
      if (last === 'concat') {
        return n.arguments
          .reduce((a, x) => cat(a, strs(ev(x, env, d + 1))), strs(ev(n.expression.expression, env, d + 1)))
          .map((s) => ({ s }));
      }
      if (last === 'join') {
        const b = ev(n.expression.expression, env, d + 1)[0];
        const sep = n.arguments[0] ? strs(ev(n.arguments[0], env, d + 1))[0] : ',';
        if (b?.n && ts.isArrayLiteralExpression(b.n)) {
          return b.n.elements
            .reduce((a, x, i) => cat(i ? cat(a, [sep]) : a, strs(ev(x, b.env, d + 1))), [''])
            .map((s) => ({ s }));
        }
      }
    }
    const fns = [
      ...ev(n.expression, env, d + 1).filter((x) => x.n && isFn(x.n)),
      ...callTargets(n)
        .filter((x) => isFn(x) && x.body)
        .map((x) => ({ n: x, env: undefined })),
    ];
    const fn = fns[0];
    if (!fn || !fn.n.body) {
      return UNK;
    }
    const e2 = new Map(fn.env || []);
    fn.n.parameters.forEach((p, i) => {
      if (ts.isIdentifier(p.name)) {
        const s = ck.getSymbolAtLocation(p.name);
        if (!s) {
          return;
        }
        const a = n.arguments[i];
        let v = a ? ev(a, env, d + 1) : p.initializer ? ev(p.initializer, e2, d + 1) : lit('{' + p.name.text + '}');
        if (v.length === 1 && v[0].s === '{?}') {
          v = lit('{' + p.name.text + '}');
        }
        e2.set(s, v);
      }
    });
    const r = returns(fn.n).flatMap((x) => ev(x, e2, d + 1));
    return r.length ? r : UNK;
  }
  Object.assign(cx, { returns, callTargets });
}
