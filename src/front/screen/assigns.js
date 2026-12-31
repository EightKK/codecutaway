// 変数への代入と、一覧への追加の収集。
import ts from 'typescript';

const strip = (n) => {
  while (n && (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n))) {
    n = n.expression;
  }
  return n;
};

/** 代入の一覧を、代入する変数の宣言ごとに求める。 */
export function assignIndex(symAt) {
  const memo = new Map();
  /** 代入の左辺を、変数と属性の経路に分ける。ref の value は経路に含めない。 */
  const target = (n) => {
    const path = [];
    n = strip(n);
    while (ts.isPropertyAccessExpression(n)) {
      if (n.name.text !== 'value') {
        path.unshift(n.name.text);
      }
      n = strip(n.expression);
    }
    if (n.kind === ts.SyntaxKind.ThisKeyword) {
      return path.length ? { root: 'this.' + path[0], path: path.slice(1) } : null;
    }
    const root = ts.isIdentifier(n) ? symAt(n)?.valueDeclaration : null;
    return root ? { root, path } : null;
  };
  return (sf) => {
    let m = memo.get(sf);
    if (m) {
      return m;
    }
    memo.set(sf, (m = new Map()));
    const put = (left, x) => {
      const t = target(left);
      if (t) {
        (m.get(t.root) || m.set(t.root, []).get(t.root)).push({ path: t.path, ...x });
      }
    };
    const w = (n) => {
      if (
        ts.isBinaryExpression(n) &&
        (n.operatorToken.kind === ts.SyntaxKind.EqualsToken ||
          n.operatorToken.kind === ts.SyntaxKind.QuestionQuestionEqualsToken)
      ) {
        put(n.left, { rhs: n.right });
      } else if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
        const name = n.expression.name.text;
        if (/^(push|unshift)$/.test(name)) {
          n.arguments.forEach((x) => put(n.expression.expression, { rhs: x, push: 1 }));
        } else if (name === 'assign' && n.expression.expression.getText() === 'Object' && n.arguments.length > 1) {
          n.arguments.slice(1).forEach((x) => put(n.arguments[0], { rhs: x }));
        } else if (name === '$patch' && n.arguments[0]) {
          put(n.expression.expression, { rhs: n.arguments[0] });
        }
      }
      ts.forEachChild(n, w);
    };
    w(sf);
    return m;
  };
}
