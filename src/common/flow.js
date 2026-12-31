// メソッドの複雑度と、分岐・繰り返しの範囲を求める。
// 複雑度の数え方：1 に、if・繰り返し・case・三項演算子・&&・||・ラムダ式（名前のない関数）の数を加える。
// 範囲の形式：['L', 条件, 開始行, 終了行]（繰り返し）、['A', [[条件, 開始行, 終了行], …]]（分岐）。範囲の 4 番目は、中身の最後の文（1：return・throw、2：continue、3：break）。
const tidy = (s, n = 70) => {
  s = (s || '')
    .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  while (s[0] === '(' && close(s) === s.length - 1) {
    s = s.slice(1, -1).trim();
  }
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};
const close = (s) => {
  let d = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') {
      d++;
    } else if (s[i] === ')' && !--d) {
      return i;
    }
  }
  return -1;
};

const JT = [
  'if_statement',
  'for_statement',
  'enhanced_for_statement',
  'while_statement',
  'do_statement',
  'switch_expression',
  'switch_label',
  'catch_clause',
  'ternary_expression',
  'lambda_expression',
  '&&',
  '||',
];
const LOOP = /^(forEach|forEachOrdered)$/;
/** Java。ファイル全体から一度に取り出し、行と位置で各メソッドに割り当てる。 */
export function flowJava(root, methods) {
  if (!methods.length) {
    return;
  }
  const ms = methods.slice().sort((a, b) => a.a - b.a || b.z - a.z);
  for (const m of ms) {
    m.o.cx = 1;
    m.o.bl = [];
  }
  const own = (i) => {
    let lo = 0;
    let hi = ms.length - 1;
    let k = -1;
    while (lo <= hi) {
      const q = (lo + hi) >> 1;
      if (ms[q].a <= i) {
        k = q;
        lo = q + 1;
      } else {
        hi = q - 1;
      }
    }
    while (k >= 0 && ms[k].z < i) {
      k--;
    }
    return ms[k];
  };
  const L = (n) => n.startPosition.row + 1;
  const E = (n) => n.endPosition.row + 1;
  const last = (n) =>
    /^(return|throw)_statement$/.test(n.type)
      ? [1]
      : n.type === 'continue_statement'
        ? [2]
        : n.type === 'break_statement'
          ? [3]
          : [];
  /** 中身の範囲。{ } の行は含めない。 */
  const body = (n) => {
    if (!n) {
      return null;
    }
    if (n.type !== 'block') {
      return [L(n), E(n), ...last(n)];
    }
    const k = n.namedChildren.filter((x) => !/comment/.test(x.type));
    return k.length ? [L(k[0]), E(k[k.length - 1]), ...last(k[k.length - 1])] : null;
  };
  const F = (n, k) => n.childForFieldName(k);
  for (const n of root.descendantsOfType(JT)) {
    const t = n.type;
    if (t === 'switch_label' && !/^case\b/.test(n.text)) {
      continue;
    }
    const m = own(n.startIndex);
    if (!m) {
      continue;
    }
    const o = m.o;
    if (t !== 'switch_expression' && t !== 'catch_clause') {
      o.cx++;
    }
    if (t === '&&' || t === '||' || t === 'ternary_expression' || t === 'switch_label') {
      continue;
    }
    if (t === 'lambda_expression') {
      const c = n.parent?.parent;
      if (c?.type === 'method_invocation' && LOOP.test(F(c, 'name')?.text || '')) {
        const b = body(F(n, 'body'));
        if (b) {
          o.bl.push(['L', tidy(F(c, 'object')?.text), ...b]);
        }
      }
      continue;
    }
    if (t === 'if_statement') {
      if (n.parent?.type === 'if_statement' && F(n.parent, 'alternative')?.id === n.id) {
        continue;
      }
      const r = [];
      let q = n;
      for (;;) {
        const b = body(F(q, 'consequence'));
        if (b) {
          r.push([tidy(F(q, 'condition')?.text), ...b]);
        }
        const a = F(q, 'alternative');
        if (a?.type === 'if_statement') {
          q = a;
          continue;
        }
        const c = body(a);
        if (c) {
          r.push(['その他', ...c]);
        }
        break;
      }
      if (r.length) {
        o.bl.push(['A', r]);
      }
      continue;
    }
    if (t === 'switch_expression') {
      const r = [];
      const v = tidy(F(n, 'condition')?.text, 40);
      for (const g of F(n, 'body')?.namedChildren || []) {
        const lb = g.namedChildren.filter((x) => x.type === 'switch_label');
        const k = g.namedChildren.filter((x) => x.type !== 'switch_label' && !/comment/.test(x.type));
        if (!k.length) {
          continue;
        }
        const b = k.length === 1 && k[0].type === 'block' ? body(k[0]) : [L(k[0]), E(k[k.length - 1])];
        if (b) {
          r.push([
            lb.some((x) => /^default/.test(x.text))
              ? 'その他'
              : `${v} = ${tidy(lb.map((x) => x.text.replace(/^case\s+/, '')).join('、'), 50)}`,
            ...b,
          ]);
        }
      }
      if (r.length) {
        o.bl.push(['A', r]);
      }
      continue;
    }
    if (t === 'catch_clause') {
      const b = body(F(n, 'body'));
      if (b) {
        o.bl.push([
          'A',
          [
            [
              `例外が発生した場合：${tidy(n.namedChildren.find((x) => x.type === 'catch_formal_parameter')?.namedChildren.find((x) => x.type === 'catch_type')?.text)}`,
              ...b,
            ],
          ],
        ]);
      }
      continue;
    }
    const b = body(F(n, 'body'));
    if (b) {
      o.bl.push([
        'L',
        t === 'enhanced_for_statement'
          ? tidy(F(n, 'value')?.text)
          : t === 'for_statement'
            ? tidy([F(n, 'init')?.text, F(n, 'condition')?.text, F(n, 'update')?.text].filter(Boolean).join(' '))
            : tidy(F(n, 'condition')?.text),
        ...b,
      ]);
    }
  }
}

/** TypeScript・JavaScript。別の要素として扱う関数（stop が真を返すもの）の中は数えない。 */
export function flowTs(ts, fn, line, end, stop) {
  let cx = 1;
  const bl = [];
  const K = ts.SyntaxKind;
  const last = (n) =>
    ts.isReturnStatement(n) || ts.isThrowStatement(n)
      ? [1]
      : ts.isContinueStatement(n)
        ? [2]
        : ts.isBreakStatement(n)
          ? [3]
          : [];
  const body = (n) => {
    if (!n) {
      return null;
    }
    if (!ts.isBlock(n)) {
      return [line(n), end(n), ...last(n)];
    }
    const s = n.statements;
    return s.length ? [line(s[0]), end(s[s.length - 1]), ...last(s[s.length - 1])] : null;
  };
  const T = (n) => (n ? n.getText() : '');
  const w = (n) => {
    if (n !== fn && stop(n)) {
      return;
    }
    if (ts.isIfStatement(n)) {
      cx++;
      if (!(ts.isIfStatement(n.parent) && n.parent.elseStatement === n)) {
        const r = [];
        let q = n;
        for (;;) {
          const b = body(q.thenStatement);
          if (b) {
            r.push([tidy(T(q.expression)), ...b]);
          }
          const a = q.elseStatement;
          if (a && ts.isIfStatement(a)) {
            q = a;
            continue;
          }
          const c = body(a);
          if (c) {
            r.push(['その他', ...c]);
          }
          break;
        }
        if (r.length) {
          bl.push(['A', r]);
        }
      }
    } else if (
      ts.isForOfStatement(n) ||
      ts.isForInStatement(n) ||
      ts.isForStatement(n) ||
      ts.isWhileStatement(n) ||
      ts.isDoStatement(n)
    ) {
      cx++;
      const b = body(n.statement);
      if (b) {
        bl.push([
          'L',
          tidy(ts.isForStatement(n) ? [n.initializer, n.condition, n.incrementor].map(T).join('; ') : T(n.expression)),
          ...b,
        ]);
      }
    } else if (ts.isSwitchStatement(n)) {
      const r = [];
      for (const c of n.caseBlock.clauses) {
        if (ts.isCaseClause(c)) {
          cx++;
        }
        const s = c.statements;
        if (s.length) {
          r.push([
            ts.isCaseClause(c) ? tidy(`${T(n.expression)} = ${T(c.expression)}`) : 'その他',
            line(s[0]),
            end(s[s.length - 1]),
          ]);
        }
      }
      if (r.length) {
        bl.push(['A', r]);
      }
    } else if (ts.isCatchClause(n)) {
      const b = body(n.block);
      if (b) {
        bl.push(['A', [['例外が発生した場合', ...b]]]);
      }
    } else if (
      ts.isConditionalExpression(n) ||
      (ts.isBinaryExpression(n) &&
        (n.operatorToken.kind === K.AmpersandAmpersandToken || n.operatorToken.kind === K.BarBarToken))
    ) {
      cx++;
    } else if (n !== fn && (ts.isArrowFunction(n) || ts.isFunctionExpression(n))) {
      cx++;
      const c = n.parent;
      if (ts.isCallExpression(c) && ts.isPropertyAccessExpression(c.expression) && LOOP.test(c.expression.name.text)) {
        const b = body(n.body);
        if (b) {
          bl.push(['L', tidy(T(c.expression.expression)), ...b]);
        }
      }
    }
    ts.forEachChild(n, w);
  };
  try {
    w(fn);
  } catch {
    return {};
  }
  return { cx, bl };
}

/** 呼び出しやテーブルの操作を含まない範囲を除く。 */
export function trimBlocks(nodes, edges) {
  const ls = new Map();
  for (const e of edges) {
    if (!/^(call|http|db|ref|pub)$/.test(e.k)) {
      continue;
    }
    const s = ls.get(e.s) || ls.set(e.s, new Set()).get(e.s);
    s.add(e.l);
    for (const x of e.ls || []) {
      s.add(x[0]);
    }
  }
  for (const n of nodes) {
    if (n.bl) {
      const s = ls.get(n.id);
      const has = (a, z) => {
        for (const l of s) {
          if (l >= a && l <= z) {
            return true;
          }
        }
        return false;
      };
      const r = s ? n.bl.filter((b) => (b[0] === 'L' ? has(b[2], b[3]) : b[1].some((x) => has(x[1], x[2])))) : [];
      if (r.length) {
        n.bl = r;
      } else {
        delete n.bl;
      }
    }
  }
}
