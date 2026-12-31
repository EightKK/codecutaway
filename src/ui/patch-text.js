// Git・SVN・CVS の差分の対応付けに使用する、ソースコードの読み取り。コメント・import・アノテーション・SQL の文の範囲を求める。
import { PY, REGEX, STR, gap } from './code-text.js';

export const SQL = /\.(sql|ddl|db2|pks|pkb|prc|trg)$/i;
const isPy = (f) => /\.pyi?$/.test(f);
const RE = {
  sql: /('(?:[^']|'')*')|(--[^\n]*|\/\*[\s\S]*?\*\/)/g,
  xml: /((?!))|(<!--[\s\S]*?-->)/g,
  conf: /((?!))|(^[ \t]*[#!][^\n]*)/gm,
  code: new RegExp(
    `(${STR}|\`(?:\\\\[\\s\\S]|[^\\\\\`])*\`|${REGEX})|((?<!:)\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/|<!--[\\s\\S]*?-->|<%--[\\s\\S]*?--%>)`,
    'g',
  ),
};
const reOf = (f) =>
  isPy(f)
    ? PY
    : SQL.test(f)
      ? RE.sql
      : /\.xml$/i.test(f)
        ? RE.xml
        : /\.(ya?ml|properties|toml|conf)$/i.test(f)
          ? RE.conf
          : RE.code;

/** 行ごとに読み取るための、ファイルの内容。 */
export class Text {
  constructor(text, file) {
    this.file = file;
    this.text = text;
    /** 文字ごとの種類。0：コード、1：文字列、2：コメント */
    this.kinds = new Uint8Array(text.length);
    for (const m of text.matchAll(reOf(file))) {
      const k = m[1] !== undefined ? 1 : /^\s*(#|\/\/|--|\/\*|<|!)/.test(m[2] ?? '') ? 2 : 0;
      if (k) {
        this.kinds.fill(k, m.index, m.index + m[0].length);
      }
    }
    this.starts = [0];
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) {
      this.starts.push(i + 1);
    }
  }

  get lines() {
    return this.starts.length;
  }

  /** 行の先頭の位置。行の番号は 1 から始まる。 */
  at(line) {
    return this.starts[line - 1] ?? this.text.length;
  }

  lineAt(pos) {
    let a = 0;
    let b = this.starts.length;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (this.starts[m] <= pos) {
        a = m;
      } else {
        b = m;
      }
    }
    return a + 1;
  }

  /** コメントを空白に置き換えた文字列。strings を指定すると、文字列の内容も置き換える。改行は残す。 */
  blank(strings = false) {
    const key = strings ? '_all' : '_code';
    return (this[key] ??= [...this.kinds.keys()]
      .map((i) => (this.text[i] !== '\n' && (this.kinds[i] === 2 || (strings && this.kinds[i])) ? ' ' : this.text[i]))
      .join(''));
  }

  /** 行の内容。コメントを除く。 */
  line(n) {
    return this.blank()
      .slice(this.at(n), this.at(n + 1))
      .replace(/\n$/, '');
  }

  /** 行がコードを含むか。複数行の文字列の中の空行も、コードとみなす。 */
  hasCode(n) {
    return /\S/.test(this.line(n));
  }

  /** 範囲の内容。コメントと、意味を変えない空白を除く。end は最後の行の次の行。 */
  code(from, end) {
    if (isPy(this.file)) {
      // Python のインデントは、処理の範囲を変える
      return Array.from({ length: end - from }, (_, i) => this.line(from + i).trimEnd())
        .filter(Boolean)
        .join('\n');
    }
    let out = '';
    let space = false;
    for (let i = this.at(from); i < this.at(end); i++) {
      const c = this.text[i];
      if (this.kinds[i] === 2 || (this.kinds[i] === 0 && /\s/.test(c))) {
        space = true;
        continue;
      }
      if (space && out && gap(out.at(-1), c)) {
        out += ' ';
      }
      out += c;
      space = false;
    }
    return out;
  }

  /** 宣言の直前にある、アノテーション・デコレーターの最初の行。ない場合は line を返す。 */
  annotationStart(line) {
    const masked = this.blank(true);
    let first = line;
    let depth = 0;
    for (let n = line - 1; n > 0; n--) {
      const s = masked.slice(this.at(n), this.at(n + 1));
      for (const c of s) {
        depth += ')]}'.includes(c) ? 1 : '([{'.includes(c) ? -1 : 0;
      }
      if (depth < 0) {
        break;
      }
      if (depth === 0 && /^\s*@[\w$]/.test(s)) {
        first = n;
      } else if (depth === 0 && /\S/.test(s)) {
        break;
      }
    }
    return first;
  }

  /** import の行と、取り込む名前。names：名前 → 参照先 */
  imports() {
    return (this._imports ??= importsOf(this));
  }

  /** 行を含む SQL の文。 */
  statements(n) {
    this._statements ??= statementsOf(this);
    return this._statements.filter((s) => s.from <= n && n <= s.to);
  }
}

function importsOf(t) {
  const lines = new Set();
  const names = new Map();
  const src = t.blank();
  const each = (re, f) => {
    for (const m of src.matchAll(re)) {
      const a = t.lineAt(m.index + /^\s*/.exec(m[0])[0].length);
      for (let i = a; i <= t.lineAt(m.index + m[0].length - 1); i++) {
        lines.add(i);
      }
      f(m, a);
    }
  };
  /** 「a, b as c」の形式の名前を登録する。 */
  const list = (s, from, line) => {
    for (const x of s.split(',')) {
      const m = /^\s*(?:type\s+)?([\w$.*]+)(?:\s+as\s+([\w$]+))?\s*$/.exec(x);
      if (m) {
        names.set(m[2] || m[1], { from: `${from}#${m[1]}`, spec: from, line });
      }
    }
  };
  if (/\.java$/.test(t.file)) {
    each(/^[ \t]*package\s+[\w.]+\s*;/gm, () => {});
    each(/^[ \t]*import\s+(?:static\s+)?([\w.]+)\.([\w*]+)\s*;/gm, (m, line) => {
      if (m[2] !== '*') {
        names.set(m[2], { from: `${m[1]}.${m[2]}`, spec: `${m[1]}.${m[2]}`, line });
      }
    });
  } else if (isPy(t.file)) {
    each(/^[ \t]*from[ \t]+([\w.]+)[ \t]+import[ \t]+(?:\(([^)]*)\)|([^\n]*))/gm, (m, line) =>
      list(m[2] ?? m[3], m[1], line),
    );
    each(/^[ \t]*import[ \t]+([^\n]+)/gm, (m, line) => {
      for (const x of m[1].split(',')) {
        const q = /^\s*([\w.]+)(?:\s+as\s+(\w+))?\s*$/.exec(x);
        if (q) {
          names.set(q[2] || q[1], { from: q[1], spec: q[1], line });
        }
      }
    });
  } else if (/\.(vue|[cm]?[jt]sx?)$/.test(t.file)) {
    each(
      /^[ \t]*(?:import|export)\b((?:(?!\b(?:import|export)\b)[\s\w$*{},])*?)\bfrom\s*(['"])(.+?)\2[ \t]*;?/gm,
      (m, line) => {
        const [, head, body] = /^([^{]*)(?:\{([^}]*)\})?/.exec(m[1].replace(/^\s*type\b(?=\s*[\w{*])/, ''));
        list(head.replace(/^\s*([\w$]+)/, 'default as $1'), m[3], line);
        list(body || '', m[3], line);
      },
    );
  }
  return { lines, names };
}

/** セミコロン・GO・「/」だけの行で、SQL を文に分ける。$$ で囲まれた範囲と文字列の中では分けない。 */
function statementsOf(t) {
  const src = t.blank(true);
  const out = [];
  let a = 0;
  const push = (b) => {
    const s = src.slice(a, b);
    const skip = /^\s*/.exec(s)[0].length;
    if (skip < s.length) {
      out.push({ from: t.lineAt(a + skip), to: t.lineAt(a + s.trimEnd().length - 1), text: s.trim() });
    }
  };
  for (const m of src.matchAll(/(\$\w*\$)[\s\S]*?\1|;|^[ \t]*(?:go|\/)[ \t]*$/gim)) {
    if (!m[1]) {
      push(m.index);
      a = m.index + m[0].length;
    }
  }
  push(src.length);
  return out;
}

const DECLARATION = {
  java: /^\s*(?:(?:public|protected|private|static|final|abstract|synchronized|default)\s+)+(?:<[^>]+>\s*)?[\w<>[\],.? ]+\s+(\w+)\s*\(/,
  py: /^\s*(?:async\s+)?def\s+(\w+)/,
  front:
    /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+([\w$]+)|^\s*(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:function\b|\([^()]*\)\s*(?::[^=]+)?=>|\([^()]*$|[\w$]+\s*=>)/,
};
/** 行で宣言している、メソッド・関数の名前。 */
export function declared(line, file) {
  const re = /\.java$/.test(file) ? DECLARATION.java : isPy(file) ? DECLARATION.py : DECLARATION.front;
  const m = re.exec(line);
  return m ? m[1] || m[2] : null;
}
