// 差分比較に使用する、コメントと空白を除いたソースコード。文字列の内容と、Python のインデントは残す。

const isPy = (f) => /\.pyi?$/.test(f || '');

/** 単語の間の空白と、`a + +b` のように除くと別の演算子になる空白は残す。 */
export const gap = (a, b) =>
  (/[\w$\u0080-\uffff]/.test(a) && /[\w$\u0080-\uffff]/.test(b)) || (a === b && /[+-]/.test(a));

/** トークンを順につなぐ。re の 1 番目のグループは残す文字列、2 番目のグループは除くコメント。 */
function join(t, re) {
  let out = '';
  let last = '';
  let sp = false;
  const put = (x) => {
    if (sp && gap(last, x[0])) {
      out += ' ';
    }
    out += x;
    last = x[x.length - 1];
    sp = false;
  };
  for (const m of t.matchAll(re)) {
    if (m[2] !== undefined) {
      sp = true;
    } else {
      put(m[0]);
    }
  }
  return out;
}

export const STR = String.raw`"""(?:\\[\s\S]|(?!""")[^\\])*"""|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'`;
export const REGEX = String.raw`(?<=(?:[=(,:;!&|?[{]|\breturn)\s*)\/(?![*\/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^\/\\\n[])+\/`;
const CODE = new RegExp(
  `(${STR}|\`(?:\\\\[\\s\\S]|[^\\\\\`])*\`|${REGEX})|(\\s+|\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/|<!--[\\s\\S]*?-->|<%--[\\s\\S]*?--%>)|[\\s\\S]`,
  'g',
);
const PY_STR = String.raw`"""(?:\\[\s\S]|(?!""")[^\\])*"""|'''(?:\\[\s\S]|(?!''')[^\\])*'''|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'`;
export const PY = new RegExp(String.raw`(${PY_STR})|(\\\n|[^\S\n]+|#[^\n]*)|[\s\S]`, 'g');

/** Python のソースコード。1 行ごとに「インデントの深さ:内容」とする。括弧の中の改行は除く。 */
function python(t) {
  const lines = [];
  let cur = [];
  let depth = 0;
  let col = 0;
  let head = true;
  const flush = () => {
    const x = cur.join('');
    if (x.trim()) {
      lines.push([col, x]);
    }
    cur = [];
    col = 0;
    head = true;
  };
  for (const [x] of t.matchAll(PY)) {
    if (x === '\n' && !depth) {
      flush();
      continue;
    }
    if (head && /^[^\S\n]+$/.test(x)) {
      col = x.replace(/\t/g, '        ').length;
      continue;
    }
    if (x[0] === '#') {
      continue;
    }
    head = false;
    if ('([{'.includes(x)) {
      depth++;
    } else if (')]}'.includes(x)) {
      depth = Math.max(0, depth - 1);
    }
    cur.push(x === '\n' ? ' ' : x);
  }
  flush();
  const st = [];
  return lines
    .map(([c, x]) => {
      while (st.length && st[st.length - 1] > c) {
        st.pop();
      }
      if (st[st.length - 1] !== c) {
        st.push(c);
      }
      return `${st.length - 1}:${join(x, PY)}`;
    })
    .join('\n');
}

/** コメントと空白を除いたソースコード。f はファイルのパス。 */
export const codeText = (t, f) => (isPy(f) ? python(t) : join(t, CODE));

/** 宣言を除いた、処理の部分。区切りを特定できない場合は、全体を返す。 */
export function bodyText(t, f) {
  const x = codeText(t, f);
  const i = isPy(f) ? x.search(/\n1:/) : x.search(/\{|=>/);
  return i < 0 ? x : x.slice(i);
}
