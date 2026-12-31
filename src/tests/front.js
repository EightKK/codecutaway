// Vitest・Playwright のテストの解析。
import ts from 'typescript';
import { Q, W, cross, pathOf, segRe, uniq, wild } from './common.js';
import { HTTP } from './java.js';

// ---------- TypeScript・JavaScript ----------
const dirOf = (p) => p.replace(/\/?[^/]*$/, '');
const norm = (p) => {
  const o = [];
  for (const x of p.split('/')) {
    if (x === '..') {
      o.pop();
    } else if (x && x !== '.') {
      o.push(x);
    }
  }
  return o.join('/');
};
const ACT =
  /^(click|dblclick|tap|press|check|uncheck|setChecked|selectOption|fill|type|trigger|clear|dragTo|change|submit)$/;
const HOOK = /^(beforeEach|beforeAll|before)$/;
const RUN = /^(test|it|setup|specify)$/;
const SUITE = /^(describe|suite|context)$/;
export function frontTests({ files, main, nodes, hit, pages, aliasPaths, wantTest }) {
  const cx = { files, main, nodes, hit, pages, aliasPaths, wantTest };
  indexTargets(cx);
  defineImports(cx);
  defineEvaluator(cx);
  defineSelectors(cx);
  return collectFrontTests(cx);
}

/** テストの対象になる関数と部品を登録する。 */
function indexTargets(cx) {
  const { files, main, nodes, aliasPaths } = cx;

  const sf = new Map();
  const S = (p) => {
    if (!sf.has(p)) {
      const f = files.get(p) || main.get(p);
      sf.set(
        p,
        f
          ? ts.createSourceFile(
              p,
              f.text,
              ts.ScriptTarget.Latest,
              true,
              /\.[jt]sx$/.test(p) ? ts.ScriptKind.TSX : /\.[cm]?js$/.test(p) ? ts.ScriptKind.JS : ts.ScriptKind.TS,
            )
          : null,
      );
    }
    return sf.get(p);
  };
  const known = (p) => files.has(p) || main.has(p);
  const probe = (b) => {
    for (const x of ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.vue', '/index.ts', '/index.js']) {
      if (known(b + x)) {
        return b + x;
      }
    }
    return /\.m?js$/.test(b) && known(b.replace(/\.(m?)js$/, '.$1ts')) ? b.replace(/\.(m?)js$/, '.$1ts') : null;
  };
  const mains = [...main.keys()];
  const resolve = (s, from) => {
    if (s.startsWith('.')) {
      return probe(norm(dirOf(from) + '/' + s));
    }
    for (const p of aliasPaths(s, from)) {
      const r = probe(p);
      if (r) {
        return r;
      }
    }
    const m = /^(~~|@@|~|@)\/(.*)$/.exec(s);
    if (!m) {
      return null;
    }
    const top = dirOf(from).split('/');
    for (let i = top.length; i >= 0; i--) {
      for (const a of ['app', 'src', '']) {
        const r = probe([...top.slice(0, i), a, m[2]].filter(Boolean).join('/'));
        if (r) {
          return r;
        }
      }
    }
    return null;
  };
  void mains;
  const byFile = new Map();
  for (const n of nodes) {
    if (n.f && ['func', 'comp', 'page', 'module'].includes(n.k)) {
      (byFile.get(n.f) || byFile.set(n.f, []).get(n.f)).push(n);
    }
  }
  const byName = new Map();
  for (const n of nodes) {
    if (n.k === 'func' && n.ex) {
      (byName.get(n.n) || byName.set(n.n, []).get(n.n)).push(n);
    }
  }
  const txt = (e) => (e && (ts.isStringLiteralLike(e) || ts.isNoSubstitutionTemplateLiteral(e)) ? e.text : null);
  const strip = (e) => {
    while (
      e &&
      (ts.isAwaitExpression(e) ||
        ts.isParenthesizedExpression(e) ||
        ts.isAsExpression(e) ||
        ts.isNonNullExpression(e) ||
        ts.isSatisfiesExpression?.(e))
    ) {
      e = e.expression;
    }
    return e;
  };
  Object.assign(cx, { S, resolve, byFile, byName, txt, strip });
}

/** ファイルが取り込んでいる名前の定義を求める。 */
function defineImports(cx) {
  const { files, S, resolve, txt } = cx;

  /** ファイルが取り込んでいる名前。 */
  const imps = new Map();
  const importsOf = (p) => {
    if (imps.has(p)) {
      return imps.get(p);
    }
    const m = new Map();
    imps.set(p, m);
    const s = S(p);
    if (!s) {
      return m;
    }
    const put = (n, x, spec) => m.set(n, { x, spec, f: resolve(spec, p) });
    const w = (n) => {
      if (ts.isImportDeclaration(n)) {
        const c = n.importClause;
        const spec = txt(n.moduleSpecifier);
        if (!c || c.isTypeOnly || !spec) {
          return;
        }
        if (c.name) {
          put(c.name.text, 'default', spec);
        }
        const b = c.namedBindings;
        if (b && ts.isNamespaceImport(b)) {
          put(b.name.text, '*', spec);
        } else {
          for (const e of b?.elements || []) {
            if (!e.isTypeOnly) {
              put(e.name.text, (e.propertyName || e.name).text, spec);
            }
          }
        }
        return;
      }
      if (
        ts.isCallExpression(n) &&
        (n.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(n.expression) && n.expression.text === 'require')) &&
        txt(n.arguments[0])
      ) {
        const spec = txt(n.arguments[0]);
        let q = n.parent;
        while (q && (ts.isAwaitExpression(q) || ts.isParenthesizedExpression(q) || ts.isAsExpression(q))) {
          q = q.parent;
        }
        const prop = q && ts.isPropertyAccessExpression(q) ? q.name.text : null;
        if (prop) {
          q = q.parent;
        }
        const L = q && ts.isVariableDeclaration(q) ? q.name : q && ts.isBinaryExpression(q) ? q.left : null;
        if (L && ts.isIdentifier(L)) {
          put(L.text, prop || '*', spec);
        } else if (L && ts.isObjectBindingPattern(L)) {
          for (const e of L.elements) {
            if (ts.isIdentifier(e.name)) {
              put(e.name.text, (e.propertyName || e.name).text, spec);
            } else {
            }
          }
        } else if (L && ts.isObjectLiteralExpression(L)) {
          for (const e of L.properties) {
            if (ts.isShorthandPropertyAssignment(e)) {
              put(e.name.text, e.name.text, spec);
            } else if (ts.isPropertyAssignment(e) && ts.isIdentifier(e.initializer)) {
              put(e.initializer.text, e.name.getText(), spec);
            }
          }
        }
      }
      ts.forEachChild(n, w);
    };
    w(s);
    return m;
  };
  /** 公開している名前の定義。別のファイルからの再公開もたどる。 */
  const exported = (p, x, d = 0) => {
    const s = S(p);
    if (!s || d > 5) {
      return null;
    }
    for (const st of s.statements) {
      if (ts.isExportDeclaration(st) && st.moduleSpecifier) {
        const f = resolve(txt(st.moduleSpecifier), p);
        if (!f) {
          continue;
        }
        if (!st.exportClause) {
          const r = exported(f, x, d + 1);
          if (r) {
            return r;
          }
        } else if (ts.isNamedExports(st.exportClause)) {
          for (const e of st.exportClause.elements) {
            if (e.name.text === x) {
              return exported(f, (e.propertyName || e.name).text, d + 1) || { f, x: (e.propertyName || e.name).text };
            }
          }
        }
      }
    }
    const v = top(p, x);
    return v ? { f: p, x, d: v } : null;
  };
  const names = (b, o = []) => {
    if (ts.isIdentifier(b)) {
      o.push(b.text);
    } else {
      for (const e of b.elements || []) {
        if (e.name) {
          names(e.name, o);
        }
      }
    }
    return o;
  };
  const declIn = (l, x) => {
    for (const st of l) {
      if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name?.text === x) {
        return st;
      }
      if (ts.isVariableStatement(st)) {
        for (const v of st.declarationList.declarations) {
          if (names(v.name).includes(x)) {
            return v;
          }
        }
      }
      if (ts.isExportAssignment(st) && x === 'default') {
        return st;
      }
    }
    return null;
  };
  function top(p, x) {
    const s = S(p);
    return s ? declIn(s.statements, x) : null;
  }
  /** 名前の定義を、内側の範囲から順に探す。 */
  const lookup = (id) => {
    const x = id.text;
    for (let n = id.parent, c = id; n; c = n, n = n.parent) {
      if (ts.isFunctionLike(n)) {
        for (const a of n.parameters) {
          if (names(a.name).includes(x)) {
            return a;
          }
        }
      }
      if (
        (ts.isForOfStatement(n) || ts.isForStatement(n) || ts.isForInStatement(n)) &&
        n.initializer &&
        ts.isVariableDeclarationList(n.initializer) &&
        c !== n.expression
      ) {
        for (const v of n.initializer.declarations) {
          if (names(v.name).includes(x)) {
            return n;
          }
        }
      }
      if (n.statements) {
        const d = declIn(n.statements, x);
        if (d) {
          return d;
        }
      }
    }
    return null;
  };
  const classes = new Map();
  for (const [p] of files) {
    const s = S(p);
    const w = (n) => {
      if (ts.isClassDeclaration(n)) {
        for (const m of n.members) {
          if (ts.isMethodDeclaration(m) && m.body) {
            (classes.get(m.name.getText()) || classes.set(m.name.getText(), []).get(m.name.getText())).push(m);
          }
        }
      }
      ts.forEachChild(n, w);
    };
    if (s && /\bclass\s/.test(files.get(p).text)) {
      w(s);
    }
  }
  Object.assign(cx, { importsOf, exported, lookup, classes });
}

/** 文字列の候補を求める。 */
function defineEvaluator(cx) {
  const { files, txt, strip, importsOf, exported, lookup } = cx;

  // ---------- 文字列の評価 ----------
  const fileOf = (n) => n.getSourceFile().fileName;
  const fnOf = (d) => {
    if (!d) {
      return null;
    }
    if (ts.isFunctionLike(d)) {
      return d;
    }
    if (ts.isVariableDeclaration(d) && ts.isIdentifier(d.name)) {
      const i = strip(d.initializer);
      return i && ts.isFunctionLike(i) ? i : null;
    }
    return null;
  };
  const dyn = (d) => {
    const i = d && ts.isVariableDeclaration(d) ? strip(d.initializer) : null;
    const c = i && (ts.isPropertyAccessExpression(i) ? strip(i.expression) : i);
    return (
      !!c &&
      ts.isCallExpression(c) &&
      (c.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(c.expression) && c.expression.text === 'require'))
    );
  };
  const local = (id) => {
    const d = lookup(id);
    if (d && !(importsOf(fileOf(id)).has(id.text) && (dyn(d) || (ts.isVariableDeclaration(d) && !d.initializer)))) {
      return { d };
    }
    const i = importsOf(fileOf(id)).get(id.text);
    if (!i?.f) {
      return i ? { i } : null;
    }
    const r = files.has(i.f) || i.x !== '*' ? exported(i.f, i.x) : null;
    return { i, d: r?.d, f: r?.f || i.f, x: r?.x || i.x };
  };
  const str = (e, env, d = 0) => {
    e = strip(e);
    if (!e || d > 14) {
      return [Q];
    }
    const t = txt(e);
    if (t !== null) {
      return [t];
    }
    if (ts.isNumericLiteral(e)) {
      return [e.text];
    }
    const R = (x) => str(x, env, d + 1);
    if (ts.isTemplateExpression(e)) {
      let o = [e.head.text];
      for (const s of e.templateSpans) {
        o = cross(cross(o, R(s.expression)), [s.literal.text]);
      }
      return o;
    }
    if (ts.isBinaryExpression(e)) {
      return e.operatorToken.kind === ts.SyntaxKind.PlusToken
        ? cross(R(e.left), R(e.right))
        : /^(\|\||\?\?)$/.test(e.operatorToken.getText())
          ? uniq([...R(e.left).filter((x) => x !== Q), ...R(e.right)])
          : [Q];
    }
    if (ts.isConditionalExpression(e)) {
      return uniq([...R(e.whenTrue), ...R(e.whenFalse)]);
    }
    if (ts.isIdentifier(e)) {
      const q = local(e)?.d;
      if (!q) {
        return [Q];
      }
      if (ts.isParameter(q)) {
        const v = env?.get(q);
        return v ? str(v.e, v.env, d + 1) : q.initializer ? R(q.initializer) : [Q];
      }
      if (ts.isForOfStatement(q)) {
        const b = q.initializer.declarations[0].name;
        const l = cx.items(q.expression, env, d + 1);
        if (ts.isIdentifier(b)) {
          return l.length ? uniq(l.flatMap((x) => str(x, env, d + 2))).slice(0, 60) : [Q];
        }
        const i = b.elements.findIndex((z) => z.name && ts.isIdentifier(z.name) && z.name.text === e.text);
        const k = b.elements[i];
        if (!k) {
          return [Q];
        }
        const v = ts.isArrayBindingPattern(b)
          ? l
              .map((x) => strip(x))
              .flatMap((x) => (ts.isArrayLiteralExpression(x) && x.elements[i] ? str(x.elements[i], env, d + 2) : []))
          : l
              .flatMap((x) => cx.objs(x, env, d + 1))
              .flatMap((o) => {
                const p = o.properties.find(
                  (z) => z.name?.getText().replace(/['"]/g, '') === (k.propertyName || k.name).getText(),
                );
                return p && ts.isPropertyAssignment(p) ? str(p.initializer, env, d + 2) : [];
              });
        return v.length ? uniq(v).slice(0, 60) : [Q];
      }
      if (ts.isVariableDeclaration(q) && ts.isIdentifier(q.name) && q.initializer) {
        return str(q.initializer, env, d + 1);
      }
      return [Q];
    }
    if (ts.isPropertyAccessExpression(e) || (ts.isElementAccessExpression(e) && txt(e.argumentExpression))) {
      const k = ts.isPropertyAccessExpression(e) ? e.name.text : txt(e.argumentExpression);
      const os = cx.objs(e.expression, env, d + 1);
      const l = os.flatMap((o) => {
        const p = o.properties.find((z) => z.name?.getText().replace(/['"]/g, '') === k);
        return p && ts.isPropertyAssignment(p) ? R(p.initializer) : [];
      });
      return l.length ? uniq(l).slice(0, 40) : [Q];
    }
    if (ts.isCallExpression(e)) {
      if (ts.isIdentifier(e.expression) && /^(encodeURIComponent|String|encodeURI)$/.test(e.expression.text)) {
        return R(e.arguments[0]).map((x) => (x.includes('{') ? Q : x));
      }
      const f = ts.isIdentifier(e.expression) ? fnOf(local(e.expression)?.d) : null;
      if (f) {
        const v = cx.bindArgs(f, e.arguments, env);
        if (f.body && !ts.isBlock(f.body)) {
          return str(f.body, v, d + 2);
        }
        const r = [];
        const w = (n) => {
          if (ts.isReturnStatement(n)) {
            r.push(n.expression);
          } else if (!ts.isFunctionLike(n)) {
            ts.forEachChild(n, w);
          }
        };
        if (f.body) {
          w(f.body);
        }
        if (r.length && r.length < 5) {
          return uniq(r.flatMap((x) => str(x, v, d + 2)));
        }
      }
      if (ts.isPropertyAccessExpression(e.expression) && /^(toString|trim|valueOf)$/.test(e.expression.name.text)) {
        return R(e.expression.expression);
      }
    }
    return [Q];
  };
  Object.assign(cx, { fileOf, fnOf, local, str });
}

/** 画面の操作の対象を指定する条件を求める。 */
function defineSelectors(cx) {
  const { files, wantTest, strip, importsOf, fnOf, local, str } = cx;

  const items = (e, env, d = 0) => {
    e = strip(e);
    if (!e || d > 10) {
      return [];
    }
    if (ts.isArrayLiteralExpression(e)) {
      return e.elements.flatMap((x) => (ts.isSpreadElement(x) ? items(x.expression, env, d + 1) : [x])).slice(0, 60);
    }
    if (ts.isIdentifier(e)) {
      const q = local(e)?.d;
      return q && ts.isVariableDeclaration(q) ? items(q.initializer, env, d + 1) : [];
    }
    if (ts.isPropertyAccessExpression(e)) {
      return [];
    }
    if (
      ts.isCallExpression(e) &&
      ts.isPropertyAccessExpression(e.expression) &&
      /^(filter|slice|sort|concat|flat)$/.test(e.expression.name.text)
    ) {
      return items(e.expression.expression, env, d + 1);
    }
    return [];
  };
  cx.items = items;
  const objs = (e, env, d = 0) => {
    e = strip(e);
    if (!e || d > 10) {
      return [];
    }
    if (ts.isObjectLiteralExpression(e)) {
      return [e];
    }
    if (ts.isIdentifier(e)) {
      const q = local(e)?.d;
      if (!q) {
        return [];
      }
      if (ts.isForOfStatement(q)) {
        return items(q.expression, env, d + 1).flatMap((x) => objs(x, env, d + 1));
      }
      if (ts.isParameter(q)) {
        const v = env?.get(q);
        return v ? objs(v.e, v.env, d + 1) : [];
      }
      return ts.isVariableDeclaration(q) && ts.isIdentifier(q.name) ? objs(q.initializer, env, d + 1) : [];
    }
    if (ts.isPropertyAccessExpression(e)) {
      return objs(e.expression, env, d + 1).flatMap((o) => {
        const p = o.properties.find((z) => z.name?.getText().replace(/['"]/g, '') === e.name.text);
        return p && ts.isPropertyAssignment(p) ? objs(p.initializer, env, d + 1) : [];
      });
    }
    return [];
  };
  cx.objs = objs;
  const bindArgs = (f, a, env) => {
    const m = new Map(env || []);
    f.parameters.forEach((p, i) => {
      m.delete(p);
      if (a[i]) {
        m.set(p, { e: a[i], env });
      }
    });
    return m;
  };
  cx.bindArgs = bindArgs;
  const optOf = (o, k, env) => {
    o = strip(o);
    const p = o && ts.isObjectLiteralExpression(o) && o.properties.find((z) => z.name?.getText() === k);
    return p
      ? (ts.isShorthandPropertyAssignment(p)
          ? str(p.name, env)
          : p.initializer &&
            (ts.isRegularExpressionLiteral(strip(p.initializer))
              ? [strip(p.initializer).text.replace(/^\/|\/\w*$|[\^$]/g, '')]
              : str(p.initializer, env))) || []
      : [];
  };
  /** 操作の対象を指定する条件。[種類, 値] */
  const selectors = (e, env, d = 0, o = []) => {
    e = strip(e);
    if (!e || d > 12) {
      return o;
    }
    if (ts.isIdentifier(e)) {
      const q = local(e)?.d;
      if (q && ts.isVariableDeclaration(q)) {
        selectors(q.initializer, env, d + 1, o);
      } else if (q && ts.isParameter(q)) {
        const v = env?.get(q);
        if (v) {
          selectors(v.e, v.env, d + 1, o);
        }
      }
      return o;
    }
    if (!ts.isCallExpression(e)) {
      return ts.isPropertyAccessExpression(e) ? selectors(e.expression, env, d + 1, o) : o;
    }
    const c = e.expression;
    const n = ts.isPropertyAccessExpression(c) ? c.name.text : ts.isIdentifier(c) ? c.text : '';
    const A = (i) => str(e.arguments[i], env);
    if (/^(get|find|query)(All)?ByRole$/.test(n)) {
      o.push(...optOf(e.arguments[1], 'name', env).map((v) => ['t', v]));
    } else if (/^(get|find|query)(All)?By(Text|Label|LabelText|Title|PlaceholderText|Placeholder|AltText)$/.test(n)) {
      o.push(...A(0).map((v) => ['t', v]));
    } else if (/^(get|find|query)(All)?ByTestId$/.test(n)) {
      o.push(...A(0).map((v) => ['i', v]));
    } else if (/^(locator|find|get|findComponent|\$|contains)$/.test(n) && e.arguments.length) {
      for (const s of A(n === 'contains' && e.arguments.length > 1 ? 1 : 0)) {
        for (const m of s.matchAll(/\[data-(?:testid|test|cy)=["']?([^\]"']+)["']?\]/g)) {
          o.push(['i', m[1]]);
        }
        const m = /^text=["']?(.+?)["']?$|:has-text\(["'](.+?)["']\)/.exec(s);
        if (m) {
          o.push(['t', m[1] || m[2]]);
        } else if (n === 'contains') {
          o.push(['t', s]);
        }
      }
    }
    if (n === 'filter' || n === 'locator') {
      o.push(...optOf(e.arguments[n === 'filter' ? 0 : 1], 'hasText', env).map((v) => ['t', v]));
    }
    if (ts.isPropertyAccessExpression(c)) {
      selectors(c.expression, env, d + 1, o);
    } else if (ts.isIdentifier(c)) {
      const f = fnOf(local(c)?.d);
      if (f?.body && !ts.isBlock(f.body)) {
        selectors(f.body, bindArgs(f, e.arguments, env), d + 1, o);
      }
    }
    return o;
  };
  const fwOf = (p, d = 0) => {
    const t = files.get(p)?.text || '';
    if (/['"](@playwright\/test|@nuxt\/test-utils\/playwright)['"]/.test(t)) {
      return 'Playwright';
    }
    if (/['"]vitest['"]/.test(t)) {
      return 'Vitest';
    }
    if (/['"]@jest\/globals['"]|\bjest\./.test(t)) {
      return 'Jest';
    }
    if (/\bcy\.\w+\(/.test(t) || /(^|\/)cypress\//.test(p)) {
      return 'Cypress';
    }
    if (/['"]node:test['"]/.test(t)) {
      return 'node:test';
    }
    if (d < 3) {
      for (const i of importsOf(p).values()) {
        if (i.f && files.has(i.f)) {
          const r = fwOf(i.f, d + 1);
          if (r !== '?') {
            return r;
          }
        }
      }
    }
    return d ? '?' : wantTest('jest') ? 'Jest' : 'Vitest';
  };
  const out = [];
  Object.assign(cx, { optOf, selectors, fwOf, out });
}

/** テストごとに、呼び出しと画面の操作を集める。 */
function collectFrontTests(cx) {
  const { files, out } = cx;

  for (const [p, F] of files) {
    collectFrontFile(cx, F, p);
  }
  return out;
}

/** 1つのテストのファイルから、テストと、テストが呼び出す処理を取り出す。 */
function collectFrontFile(cx, F, p) {
  const {
    S,
    fwOf,
    byFile,
    fileOf,
    strip,
    str,
    pages,
    local,
    main,
    exported,
    byName,
    fnOf,
    txt,
    resolve,
    hit,
    optOf,
    selectors,
    bindArgs,
    classes,
    files,
    out,
  } = cx;

  if (
    !/\b(test|it|setup|specify)\b[\s\S]{0,400}?\(/.test(F.text) ||
    !/\.(test|spec|cy|setup|e2e)\.\w+$|(^|\/)__tests__\/|(^|\/)(tests?|e2e)\//.test(p)
  ) {
    return;
  }
  const s = S(p);
  const fw = fwOf(p);
  const e2e = /^(Playwright|Cypress)$/.test(fw);
  const line = (n) => s.getLineAndCharacterOfPosition(n.getStart(s)).line + 1;
  const reqOk = e2e || /['"]supertest['"]/.test(F.text) || /\.inject\(/.test(F.text);
  let no = 0;
  const analyze = (body, pre, env0) => {
    const to = new Map();
    const un = new Map();
    const mk = new Set();
    const acts = [];
    const pg = new Set();
    const called = new Set();
    let steps = 0;
    const seen = new Set();
    const touch = (id, l, st) => {
      const o = to.get(id);
      if (!o) {
        to.set(id, [id, l, st]);
      } else if (o[2] && !st) {
        o[1] = l;
        o[2] = 0;
      }
    };
    const useMain = (f, x, l, st) => {
      const ns = byFile.get(f) || [];
      const n =
        x === 'default' || x === '*'
          ? ns.find((z) => z.k === 'comp' || z.k === 'page') || ns.find((z) => z.k === 'module')
          : ns.find((z) => z.k === 'func' && z.n === x) || ns.find((z) => z.k === 'module');
      if (n) {
        touch(n.id, l, st);
      }
    };
    const walk = (fn, env, d, st, at) => {
      if (!fn || d > 10 || steps++ > 3000) {
        return;
      }
      const file = fileOf(fn);
      const key =
        file +
        ':' +
        fn.pos +
        '|' +
        st +
        '|' +
        [...env]
          .filter(([k]) => fn.parameters?.includes(k))
          .map(([, v]) => (ts.isFunctionLike(strip(v.e) || {}) ? v.e.pos : str(v.e, v.env).join('/')))
          .join('|');
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      const L = (n) => at || line(n);
      const page = (us, l) => {
        let ok = 0;
        for (const u of us) {
          const r = pages(u);
          for (const z of r) {
            pg.add(z.id);
            touch(z.id, l, st);
            ok = 1;
          }
        }
        if (!ok) {
          const u = us.find((x) => x !== Q);
          if (!u || (u.startsWith('/') && !/\.\w+$/.test(pathOf(u)))) {
            un.set(u ? u.replace(/\{\?\}/g, '…') : '', l);
          }
        }
      };
      const w = (n) => {
        if (ts.isTypeNode(n) || ts.isImportDeclaration(n)) {
          return;
        }
        if (ts.isIdentifier(n)) {
          const q = n.parent;
          if (
            (ts.isPropertyAccessExpression(q) && q.name === n) ||
            (ts.isPropertyAssignment(q) && q.name === n) ||
            (ts.isVariableDeclaration(q) && q.name === n) ||
            ts.isParameter(q) ||
            ts.isBindingElement(q)
          ) {
            return;
          }
          const r = local(n);
          if (!r) {
            return;
          }
          if (r.i && r.f && main.has(r.f)) {
            if (r.x === '*' && ts.isPropertyAccessExpression(q)) {
              const e = exported(r.f, q.name.text);
              useMain(e?.f || r.f, q.name.text, L(n), st);
            } else {
              useMain(r.f, r.x, L(n), st);
            }
          } else if (r.i?.spec === '#imports') {
            for (const z of byName.get(r.i.x) || []) {
              touch(z.id, L(n), st);
            }
          } else if (!(ts.isCallExpression(q) && q.expression === n)) {
            const f = fnOf(r.d);
            if (f && f !== fn) {
              walk(f, new Map(env), d + 1, st, L(n));
            }
          }
          return;
        }
        if (ts.isCallExpression(n)) {
          const c = n.expression;
          const a = n.arguments;
          const nm = ts.isPropertyAccessExpression(c) ? c.name.text : ts.isIdentifier(c) ? c.text : '';
          const rcv = ts.isPropertyAccessExpression(c) ? c.expression.getText() : '';
          if (nm) {
            called.add(nm);
          }
          if (/^(vi|jest)$/.test(rcv) && /^(mock|doMock)$/.test(nm)) {
            const f = txt(a[0]) && resolve(txt(a[0]), file);
            if (f) {
              mk.add(f);
            }
            return;
          }
          if ((nm === 'goto' || (nm === 'visit' && rcv === 'cy')) && a[0]) {
            page(
              str(a[0], env).map((u) => (/^(\/|https?:|\{\?\})/.test(u) ? u : '/' + u.replace(/^\.\//, ''))),
              L(n),
            );
          } else if (/^(waitForURL|toHaveURL)$/.test(nm) && a[0]) {
            const x0 = strip(a[0]);
            const rs = ts.isRegularExpressionLiteral(x0)
              ? x0.text
                  .replace(/^\/|\/\w*$/g, '')
                  .replace(/\\\//g, '/')
                  .replace(/^\^|\$$/g, '')
              : null;
            const us = rs !== null ? (/^\/[\w/-]*$/.test(rs) ? [rs] : []) : str(a[0], env);
            for (const u of us) {
              if (u !== Q && !u.includes('*')) {
                for (const z of pages(u)) {
                  pg.add(z.id);
                  touch(z.id, L(n), st);
                }
              }
            }
          } else if (e2e && /^(route|intercept)$/.test(nm) && a[0] && a.length > 1) {
            const mm = nm === 'intercept' && a.length > 2 ? str(a[0], env)[0].toUpperCase() : '';
            for (const u of str(a[mm ? 1 : 0], env)) {
              if (u !== Q) {
                for (const e of hit(u.replace(/^\*+\/?/, '/').replace(/\*+/g, Q), HTTP.test(mm) ? mm : 'ANY')) {
                  mk.add(e.an.id);
                }
              }
            }
            return;
          } else if (
            reqOk &&
            /^(get|post|put|patch|delete|head|fetch|request)$/.test(nm) &&
            a[0] &&
            !/^(new )?(Map|Set|URLSearchParams)/.test(rcv)
          ) {
            let m = nm.toUpperCase();
            let u = a[0];
            if (nm === 'request' && rcv === 'cy' && a.length > 1 && HTTP.test(str(a[0], env)[0])) {
              m = str(a[0], env)[0];
              u = a[1];
            } else if (!HTTP.test(m)) {
              m =
                optOf(a[1], 'method', env).find((x) => HTTP.test(x)) ||
                (optOf(a[1], 'method', env).length ? 'ANY' : 'GET');
            }
            for (const x of str(u, env)) {
              if (/^(\/|https?:|\{\?\}\/)/.test(x)) {
                const r = hit(x, m);
                for (const e of r) {
                  touch(e.an.id, L(n), st);
                }
                if (!r.length && /\/api\//.test(x)) {
                  un.set(`${m} ${x.replace(/\{\?\}/g, '…')}`, L(n));
                }
              }
            }
          }
          if (ACT.test(nm)) {
            const r = ts.isPropertyAccessExpression(c)
              ? selectors(/^(userEvent|fireEvent|user)$/.test(rcv) ? a[0] : c.expression, env)
              : [];
            if (r.length) {
              acts.push([r, L(n), st]);
            }
          }
          let f = null;
          if (ts.isIdentifier(c)) {
            const q = local(c)?.d;
            f = fnOf(q);
            if (!f && q && ts.isParameter(q)) {
              const v = env.get(q);
              const g = v && strip(v.e);
              if (g && ts.isFunctionLike(g)) {
                walk(g, bindArgs(g, a, v.env), d + 1, st, at);
              }
            }
          } else if (ts.isPropertyAccessExpression(c) && classes.has(nm)) {
            const l = classes.get(nm);
            if (l.length === 1 && !/^(page|cy|expect|request|context|browser)$/.test(rcv)) {
              f = l[0];
            }
          }
          if (f && files.has(fileOf(f))) {
            walk(f, bindArgs(f, a, env), d + 1, st, L(n));
          }
        }
        ts.forEachChild(n, w);
      };
      if (fn.body) {
        w(fn.body);
      }
    };
    for (const b of pre) {
      walk(b.fn, new Map(), 0, 1, line(b.at));
    }
    seen.clear();
    walk(body, env0 || new Map(), 0, 0, 0);
    // 戻り値のオブジェクトを介した関数の呼び出し（const x = useApi(); x.post(…)）
    for (const [id, l, st] of [...to.values()]) {
      const n = id.startsWith('f:') && id.includes('#') ? id.split('#') : null;
      if (n) {
        for (const z of byFile.get(n[0].slice(2)) || []) {
          if (
            z.k === 'func' &&
            z.n.startsWith(n[1] + '.') &&
            called.has(z.n.slice(n[1].length + 1).split('.')[0]) &&
            !z.n.slice(n[1].length + 1).includes('.')
          ) {
            touch(z.id, l, st);
          }
        }
      }
    }
    return { to: [...to.values()], un: [...un], mk: [...mk], acts, pg: [...pg] };
  };
  const title = (e, env) => {
    const t = str(e, env);
    return (
      (t.length > 1
        ? e
            .getText()
            .replace(/^[`'"]|[`'"]$/g, '')
            .replace(/\$\{[^}]*\}/g, '…')
        : t[0].replace(/\{\?\}/g, '…')) || '（名前なし）'
    );
  };
  const scan = (n, path, pre) => {
    if (ts.isCallExpression(n)) {
      let c = n.expression;
      let mods = [];
      while (ts.isPropertyAccessExpression(c) || ts.isCallExpression(c) || ts.isTaggedTemplateExpression(c)) {
        if (ts.isPropertyAccessExpression(c)) {
          mods.push(c.name.text);
          c = c.expression;
        } else {
          if (
            ts.isCallExpression(c) &&
            !mods.includes('each') &&
            !/\.(each|extend|runIf|skipIf|for)$/.test(c.expression.getText())
          ) {
            c = null;
            break;
          }
          c = ts.isCallExpression(c) ? c.expression : c.tag;
        }
      }
      const base = c && ts.isIdentifier(c) ? c.text : '';
      const m0 = mods[0];
      const fnArg = [...n.arguments].reverse().find((x) => ts.isFunctionLike(strip(x)));
      const kind =
        mods.includes('describe') || SUITE.test(base)
          ? 'd'
          : HOOK.test(base) || (RUN.test(base) && HOOK.test(m0 || ''))
            ? 'h'
            : RUN.test(base) &&
                !/^(step|use|extend|info|expect|afterEach|afterAll|setTimeout|slow|configure)$/.test(m0 || '')
              ? 't'
              : '';
      if (kind === 'd' && fnArg) {
        const f = strip(fnArg);
        const t = n.arguments[0] !== fnArg ? title(n.arguments[0]) : '';
        const inner = pre.slice();
        if (f.body) {
          scanAll(f.body, t ? [...path, t] : path, inner);
        }
        return;
      }
      if (kind === 'h' && fnArg) {
        pre.push({ fn: strip(fnArg), at: n });
        return;
      }
      if (kind === 't' && n.arguments.length && (fnArg || mods.includes('todo') || n.arguments.length > 1)) {
        let fn = fnArg ? strip(fnArg) : null;
        if (!fn && n.arguments[1] && ts.isIdentifier(n.arguments[1])) {
          fn = fnOf(local(n.arguments[1])?.d);
        }
        const t = title(n.arguments[0]);
        if (fn) {
          const r = analyze(fn, pre.slice());
          out.push({
            id: `T:${p}#${++no}`,
            k: 'test',
            n: [...path, t].join(' › '),
            t,
            g: p,
            fw,
            f: p,
            l: line(n),
            e: s.getLineAndCharacterOfPosition(n.getEnd()).line + 1,
            d: '',
            ...r,
            ...(/skip|todo|fixme/.test(mods.join()) ? { sk: 1 } : {}),
          });
        }
        return;
      }
    }
    ts.forEachChild(n, (x) => scan(x, path, pre));
  };
  const scanAll = (b, path, pre) => {
    const l = [];
    ts.forEachChild(b, (x) => {
      l.push(x);
    });
    const hook = (x) => ts.isExpressionStatement(x) && /^\s*(?:test\.)?before/.test(x.getText(s));
    for (const x of l.filter(hook)) {
      scan(x, path, pre);
    }
    for (const x of l.filter((x) => !hook(x))) {
      scan(x, path, pre);
    }
  };
  scanAll(s, [], []);
}

/** 画面の URL に一致する画面。 */
export function pageMatcher(nodes) {
  const l = nodes.filter((n) => n.k === 'page' && n.route).map((n) => ({ n, s: n.route.split('/').filter(Boolean) }));
  const w = (s) => /^[:[{]/.test(s) || s === '*';
  return (u) => {
    const p = pathOf(u);
    if (!p.startsWith('/')) {
      return [];
    }
    const us = p.split('/').filter(Boolean);
    if (us.length && us.every((x) => x === W)) {
      return [];
    }
    let best = [];
    let bs = -1;
    for (const { n, s } of l) {
      if (/\.\.\.|\*|\(\.\*\)/.test(n.route)) {
        continue;
      }
      const min = s.filter((x) => !/\?$|^\[\[/.test(x)).length;
      if (us.length > s.length || us.length < min) {
        continue;
      }
      let sc = 0;
      if (
        !us.every((x, i) => {
          const a = s[i];
          if (w(a)) {
            sc += wild(x) ? 2 : 1;
            return true;
          }
          if (wild(x)) {
            if (x === W) {
              return false;
            }
            const ok = segRe(x).test(a);
            sc += 1;
            return ok;
          }
          sc += 3;
          return a === x;
        })
      ) {
        continue;
      }
      if (sc > bs) {
        bs = sc;
        best = [n];
      } else if (sc === bs) {
        best.push(n);
      }
    }
    return best;
  };
}

/** 画面の操作に付いた名前と、テスト用の識別子。 */
export function eventIndex(nodes, text) {
  const t = new Map();
  const i = new Map();
  const nth = new Map();
  const put = (m, k, n) => {
    if (k) {
      (m.get(k) || m.set(k, []).get(k)).push(n);
    }
  };
  for (const n of nodes) {
    if (n.k !== 'event') {
      continue;
    }
    const q = /「(.*)」/.exec(n.n);
    if (q) {
      for (const x of q[1].split('／')) {
        put(t, x.trim(), n);
      }
    }
    const s = text(n.f);
    if (!s || !n.tag) {
      continue;
    }
    const ls = s.split('\n');
    let a = Math.min(n.l, ls.length) - 1;
    const open = new RegExp('<' + n.tag.replace(/[^\w-]/g, '') + '(?![\\w-])', 'i');
    while (a > 0 && n.l - a < 40 && !open.test(ls[a])) {
      a--;
    }
    const nk = [n.f, n.l, n.tag, n.ev].join('|');
    const no = nth.get(nk) || 0;
    nth.set(nk, no + 1);
    const z = ls.slice(a, n.l + 40).join('\n');
    let k = z.search(open);
    for (let j = 0; j < no && k >= 0; j++) {
      const m = z.slice(k + 1).search(open);
      if (m < 0 || z.slice(0, k + 1 + m).split('\n').length > n.l - a) {
        break;
      }
      k += 1 + m;
    }
    if (k < 0) {
      continue;
    }
    let e = k;
    let qu = '';
    for (; e < z.length; e++) {
      const c = z[e];
      if (qu) {
        if (c === qu) {
          qu = '';
        }
      } else if (c === '"' || c === "'") {
        qu = c;
      } else if (c === '>') {
        break;
      }
    }
    const m = /\sdata-(?:testid|test|cy)="([^"]+)"/.exec(z.slice(k, e));
    if (m) {
      put(i, m[1], n);
    }
  }
  return { t, i };
}
