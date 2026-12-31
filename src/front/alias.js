// Vite・Vue CLI の設定ファイルで定義した、パスの別名。
import ts from 'typescript';
import { norm } from './common.js';

/** 別名の一覧を [別名, フォルダまたはファイル] で返す。別名は「/」で終わる。base は設定ファイルのフォルダ。 */
export function aliases(file, base) {
  const source = ts.createSourceFile('config.ts', file.text, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS);
  const vars = new Map();
  const nodes = [];
  const walk = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
      vars.set(n.name.text, n.initializer);
    } else if (ts.isFunctionDeclaration(n) && n.name) {
      vars.set(n.name.text, n);
    }
    nodes.push(n);
    ts.forEachChild(n, walk);
  };
  walk(source);

  const strip = (e) => {
    while (e && (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e))) {
      e = e.expression;
    }
    return e;
  };
  /** 関数が返す式。 */
  const returned = (f) =>
    f.body && ts.isBlock(f.body) ? f.body.statements.find(ts.isReturnStatement)?.expression : f.body;
  /** 設定ファイルのフォルダを基準にしたパス。特定できない場合は null。 */
  const pathOf = (e, args = new Map(), depth = 0) => {
    e = strip(e);
    if (!e || depth > 10) {
      return null;
    }
    const at = (x) => pathOf(x, args, depth + 1);
    const all = (l, sep) => {
      const v = l.map(at);
      return v.includes(null) ? null : v.join(sep);
    };
    if (ts.isStringLiteralLike(e)) {
      return e.text;
    }
    if (ts.isTemplateExpression(e)) {
      const v = e.templateSpans.map((s) => [at(s.expression), s.literal.text]);
      return v.some(([x]) => x === null) ? null : e.head.text + v.flat().join('');
    }
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      return all([e.left, e.right], '');
    }
    if (ts.isIdentifier(e)) {
      if (args.has(e.text)) {
        return args.get(e.text);
      }
      return e.text === '__dirname' ? '.' : vars.has(e.text) ? at(vars.get(e.text)) : null;
    }
    if (ts.isPropertyAccessExpression(e)) {
      if (e.getText() === 'import.meta.dirname') {
        return '.';
      }
      return /^(pathname|href)$/.test(e.name.text) ? at(e.expression) : null;
    }
    if (ts.isNewExpression(e)) {
      return /^URL$/.test(e.expression.getText()) ? at(e.arguments?.[0]) : null;
    }
    if (ts.isCallExpression(e)) {
      const name = ts.isPropertyAccessExpression(e.expression) ? e.expression.name.text : e.expression.getText();
      const local = ts.isIdentifier(e.expression) && vars.get(name);
      if (local && (ts.isArrowFunction(local) || ts.isFunctionLike(local))) {
        const v = local.parameters.map((p, i) => [p.name.getText(), at(e.arguments[i])]);
        return pathOf(returned(local), new Map(v), depth + 1);
      }
      if (name === 'cwd') {
        return '.';
      }
      if (/^(resolve|join)$/.test(name)) {
        return all([...e.arguments], '/');
      }
      return /^(fileURLToPath|normalizePath)$/.test(name) ? at(e.arguments[0]) : null;
    }
    return null;
  };

  const found = new Map();
  const add = (key, value) => {
    const name = key?.replace(/\$$|\/$/g, '');
    const path = value && pathOf(value);
    // 「vue: 'vue/dist/vue.esm-bundler.js'」のような、パッケージの置き換えは対象にしない
    if (name && path && (/^[./]/.test(path) || !ts.isStringLiteralLike(strip(value)))) {
      found.set(`${name}/`, norm(`${base}/${path}`));
    }
  };
  const literal = (e) => ((e = strip(e)) && ts.isStringLiteralLike(e) ? e.text : null);
  /** 「/^@lib\//」のような、先頭の文字だけを指定した正規表現を文字列にする。 */
  const find = (e) => {
    const m = e && ts.isRegularExpressionLiteral(strip(e)) && /^\/\^([\w@~#-]+)(\\\/)?\/$/.exec(strip(e).text);
    return m ? m[1] : literal(e);
  };
  const props = (o) =>
    new Map(
      o.properties
        .filter((p) => ts.isPropertyAssignment(p))
        .map((p) => [ts.isComputedPropertyName(p.name) ? literal(p.name.expression) : p.name.text, p.initializer]),
    );
  const read = (e) => {
    e = strip(e);
    if (e && ts.isIdentifier(e)) {
      e = strip(vars.get(e.text));
    }
    if (e && ts.isObjectLiteralExpression(e)) {
      props(e).forEach((value, key) => add(key, value));
    } else if (e && ts.isArrayLiteralExpression(e)) {
      for (const x of e.elements.filter(ts.isObjectLiteralExpression)) {
        const p = props(x);
        add(find(p.get('find')), p.get('replacement'));
      }
    }
  };
  for (const n of nodes) {
    if (ts.isPropertyAssignment(n) && n.name.getText().replace(/['"]/g, '') === 'alias') {
      read(n.initializer);
    } else if (ts.isShorthandPropertyAssignment(n) && n.name.text === 'alias') {
      read(n.name);
    } else if (
      // Vue CLI の chainWebpack: config.resolve.alias.set('@lib', …)
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === 'set' &&
      /\balias\b/.test(n.expression.expression.getText())
    ) {
      add(literal(n.arguments[0]), n.arguments[1]);
    }
  }
  return [...found].sort((a, b) => b[0].length - a[0].length);
}
