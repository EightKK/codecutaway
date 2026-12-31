// Python の構文木（tree-sitter）を、繰り返したどりやすい単純な形に変換する。
// 節の形式：{ t：種類, s・z：開始・終了の位置, l・e：開始・終了の行, fn：親から見た項目名, c：子, o：演算子 }
export function parsePy(parser, text) {
  const tree = parser.parse(text);
  if (!tree) {
    return null;
  }
  const cm = new Map();
  const cur = tree.rootNode.walk();
  const conv = () => {
    const n = {
      t: cur.nodeType,
      s: cur.startIndex,
      z: cur.endIndex,
      l: cur.startPosition.row + 1,
      e: cur.endPosition.row + 1,
      fn: cur.currentFieldName,
      c: [],
    };
    if (n.t === 'comment') {
      cm.set(
        n.l,
        text
          .slice(n.s, n.z)
          .replace(/^#+[:!]?\s*/, '')
          .trim(),
      );
      return null;
    }
    if (cur.gotoFirstChild()) {
      do {
        if (cur.nodeIsNamed) {
          const k = conv();
          if (k) {
            k.p = n;
            n.c.push(k);
          }
        } else {
          const fn = cur.currentFieldName;
          if (fn === 'operator' || fn === 'operators' || (n.t === 'function_definition' && cur.nodeType === 'async')) {
            (n.o ||= []).push(cur.nodeType);
          }
        }
      } while (cur.gotoNextSibling());
      cur.gotoParent();
    }
    return n;
  };
  const root = conv();
  const err = tree.rootNode.hasError;
  let el = 0;
  if (err) {
    const w = (n) => {
      if (el) {
        return;
      }
      if (n.t === 'ERROR') {
        el = n.l;
        return;
      }
      n.c.forEach(w);
    };
    w(root);
  }
  cur.delete();
  tree.delete();
  return { root, cm, err, el };
}

export const F = (n, k) => n?.c.find((x) => x.fn === k) || null;

export const FF = (n, k) => n?.c.filter((x) => x.fn === k) || [];

const ESC = { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"', '\n': '' };
/** 文字列の内容。式の埋め込みがある場合は、部分ごとに返す。[文字列 | 式の節, …] */
export function strParts(n, text) {
  if (n.t === 'concatenated_string') {
    return n.c.flatMap((x) => strParts(x, text));
  }
  const q = /^([a-zA-Z]*)('''|"""|'|")/.exec(text.slice(n.s, n.s + 8));
  if (!q) {
    return [];
  }
  const raw = /r/i.test(q[1]);
  const f = /[ft]/i.test(q[1]);
  const o = [];
  let p = n.s + q[0].length;
  const end = Math.max(p, n.z - q[2].length);
  const put = (s) => {
    if (!s) {
      return;
    }
    if (!raw) {
      s = s.replace(/\\(\r?\n|[nrt\\'"])/g, (z, c) => ESC[c] ?? c);
    }
    if (f) {
      s = s.replace(/\{\{/g, '{').replace(/\}\}/g, '}');
    }
    if (typeof o[o.length - 1] === 'string') {
      o[o.length - 1] += s;
    } else {
      o.push(s);
    }
  };
  for (const c of n.c) {
    if (c.t === 'interpolation') {
      put(text.slice(p, c.s));
      const e = F(c, 'expression') || c.c[0];
      if (e) {
        o.push(e);
      }
      p = c.z;
    }
  }
  put(text.slice(p, end));
  return o;
}

const tidy = (s, n = 70) => {
  s = (s || '')
    .replace(/#[^\n]*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};
/** 複雑度と、分岐・繰り返しの範囲。形式は flow.js と同じ。 */
export function flowPy(fn, text) {
  let cx = 1;
  const bl = [];
  const T = (n) => (n ? text.slice(n.s, n.z) : '');
  const last = (n) =>
    /^(return|raise)_statement$/.test(n.t)
      ? [1]
      : n.t === 'continue_statement'
        ? [2]
        : n.t === 'break_statement'
          ? [3]
          : [];
  const body = (b) => (b?.c.length ? [b.c[0].l, b.c[b.c.length - 1].e, ...last(b.c[b.c.length - 1])] : null);
  const w = (n) => {
    if (n !== fn && (n.t === 'function_definition' || n.t === 'class_definition')) {
      return;
    }
    if (n.t === 'if_statement') {
      cx++;
      const r = [];
      const b = body(F(n, 'consequence'));
      if (b) {
        r.push([tidy(T(F(n, 'condition'))), ...b]);
      }
      for (const a of FF(n, 'alternative')) {
        if (a.t === 'elif_clause') {
          cx++;
          const c = body(F(a, 'consequence'));
          if (c) {
            r.push([tidy(T(F(a, 'condition'))), ...c]);
          }
        } else {
          const c = body(F(a, 'body'));
          if (c) {
            r.push(['その他', ...c]);
          }
        }
      }
      if (r.length) {
        bl.push(['A', r]);
      }
    } else if (n.t === 'for_statement' || n.t === 'while_statement') {
      cx++;
      const b = body(F(n, 'body'));
      if (b) {
        bl.push(['L', tidy(T(F(n, n.t[0] === 'f' ? 'right' : 'condition'))), ...b]);
      }
    } else if (n.t === 'match_statement') {
      const r = [];
      for (const c of F(n, 'body')?.c || []) {
        if (c.t !== 'case_clause') {
          continue;
        }
        const p = T(c.c.find((x) => x.t === 'case_pattern'));
        if (p !== '_') {
          cx++;
        }
        const b = body(F(c, 'consequence'));
        if (b) {
          r.push([p === '_' ? 'その他' : tidy(`${T(F(n, 'subject'))} = ${p}`), ...b]);
        }
      }
      if (r.length) {
        bl.push(['A', r]);
      }
    } else if (n.t === 'except_clause') {
      const b = body(n.c.find((x) => x.t === 'block'));
      if (b) {
        bl.push(['A', [[`例外が発生した場合：${tidy(T(n.c.find((x) => x.t !== 'block')))}`.replace(/：$/, ''), ...b]]]);
      }
    } else if (/^(conditional_expression|boolean_operator|lambda|for_in_clause|if_clause)$/.test(n.t)) {
      cx++;
    }
    n.c.forEach(w);
  };
  w(fn);
  return { cx, bl };
}
