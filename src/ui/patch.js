// Git・SVN・CVS の差分の読み取り。ファイルごとの変更箇所と、変更前後の内容を求める。unified 形式と、cvs diff の既定の形式に対応する。
import { decode } from '../common/zip.js';

/**
 * ファイルを文字列にする。ファイルごとに文字コードが異なる場合があるため、1 ファイル分ずつ変換する。
 * SVN では、見出しと属性の変更だけが OS の文字コードになるため、変更の内容とも分ける。
 */
export function decodeDiff(bytes) {
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
    return decode(bytes);
  }
  const text = new TextDecoder('latin1').decode(bytes);
  const at = [0];
  let head = true;
  for (const m of text.matchAll(/^(?:diff --|Index: )|^(?:@@ |\d+(?:,\d+)?[acd]\d)|^[^\n]*\n_{60,}\r?$/gm)) {
    const body = /^[@\d]/.test(m[0]) && !m[0].includes('\n');
    if (!body || head) {
      at.push(m.index);
    }
    head = !body;
  }
  return at.map((a, i) => decode(bytes.subarray(a, at[i + 1]))).join('');
}

const ESCAPE = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 };
/** 「"a/\346\227\245.sql"」のように、引用符で囲まれたパスを元に戻す。 */
function unquote(s) {
  if (!/^".*"$/.test(s)) {
    return s;
  }
  const out = [];
  for (const m of s.slice(1, -1).matchAll(/\\([0-7]{3})|\\(.)|[^\\]+/g)) {
    if (m[1]) {
      out.push(parseInt(m[1], 8));
    } else if (m[2]) {
      out.push(ESCAPE[m[2]] ?? m[2].charCodeAt(0));
    } else {
      out.push(...new TextEncoder().encode(m[0]));
    }
  }
  return new TextDecoder().decode(new Uint8Array(out));
}

/** 「diff --git a/x b/x」の 2 つのパス。空白を含むパスは、前半と後半が一致する位置で分ける。 */
function headerPaths(s) {
  const q = /^("(?:[^"\\]|\\.)*"|\S+) ("(?:[^"\\]|\\.)*"|\S+)$/.exec(s);
  if (q) {
    return [unquote(q[1]), unquote(q[2])];
  }
  const m = (s.length - 1) / 2;
  const [a, b] = [s.slice(0, m), s.slice(m + 1)];
  return s[m] === ' ' && (a === b || a.slice(2) === b.slice(2)) ? [a, b] : null;
}

const NONE = '/dev/null';
/** 「a/」「b/」などの接頭辞を除く。接頭辞がない差分（diff.noprefix）では、両方のパスが同じになる。 */
function stripPrefix(a, b) {
  const p = (x) => /^([a-z\d])\//.exec(x)?.[1];
  const has = a === NONE || b === NONE ? /^[abciow]\//.test(a === NONE ? b : a) : p(a) && p(b) && p(a) !== p(b);
  return [a, b].map((x) => (has && x !== NONE ? x.slice(2) : x));
}

/**
 * 差分をファイルごとに分ける。
 * from・to：変更前後のパス（追加・削除の場合は null）、hunks：変更箇所、bin：バイナリー、combined：マージの差分、context：コンテキスト形式の差分、broken：途中で切れた差分
 */
export function parseDiff(text) {
  const lines = text
    .replace(/^\ufeff/, '')
    .replace(/\x1b\[[\d;]*[mK]/g, '')
    .split(/\r?\n/);
  const files = [];
  let f = null;
  const open = (o) => files.push((f = { from: null, to: null, hunks: [], ...o }));
  const path = (s) => unquote(s.replace(/\t.*$/, '').trimEnd());
  const paths = (a, b) => {
    // SVN・CVS では「Index:」のパスを使用する。「---」の行は、ファイル名だけの場合や、URL を含む場合がある
    [f.from, f.to] = (f.index ? [a, b].map((x) => (x === NONE ? x : f.index)) : stripPrefix(a, b)).map((x) =>
      x === NONE ? null : x,
    );
  };
  let project = '';
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i];
    let m;
    if ((m = /^diff --git (.+)$/.exec(s))) {
      // svn diff --git では、「Index:」の後に「diff --git」がある
      if (!f?.index || f.hunks.length) {
        open();
      }
      const p = headerPaths(m[1]);
      if (p) {
        paths(...p);
      }
    } else if ((m = /^#P (.+)$/.exec(s))) {
      // Eclipse で作成した、複数のプロジェクトの差分
      project = m[1].trim() + '/';
    } else if ((m = /^Index: (.+)$/.exec(s))) {
      const index = project + m[1].trimEnd().replace(/\\/g, '/').replace(/^\.\//, '');
      open({ from: index, to: index, index });
    } else if ((m = /^diff --(?:cc|combined) (.+)$/.exec(s))) {
      open({ from: unquote(m[1]), to: unquote(m[1]), combined: true });
    } else if (f && (m = /^(rename|copy) (from|to) (.+)$/.exec(s))) {
      if (!f.index || m[2] === 'from') {
        f[m[2]] = unquote(m[3]);
      }
      f.renamed = m[1] === 'rename';
    } else if (f && /^new file mode /.test(s)) {
      f.from = null;
    } else if (f && /^deleted file mode /.test(s)) {
      f.to = null;
    } else if (f && /^(Binary files .* differ|GIT binary patch|svn:mime-type = .*)$/.test(s) && !f.hunks.length) {
      f.bin = true;
    } else if (/^--- /.test(s) && /^\+\+\+ /.test(lines[i + 1] || '')) {
      // diff コマンドで作成した差分には、ファイルの区切りの行がない
      if (!f || f.hunks.length) {
        open();
      }
      if (!f.renamed && !f.combined) {
        paths(path(s.slice(4)), path(lines[i + 1].slice(4)));
      }
      i++;
    } else if (f && !f.combined && (m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(s))) {
      const none = m[1] === '0' && m[2] === '0' ? 'from' : m[3] === '0' && m[4] === '0' ? 'to' : null;
      const h = { from: +m[1], to: +m[3], lines: [], none };
      let [a, b] = [+(m[2] ?? 1), +(m[4] ?? 1)];
      // 行数が 0 の側は、直前の行の番号が記載されている
      h.from += a ? 0 : 1;
      h.to += b ? 0 : 1;
      while ((a > 0 || b > 0) && i + 1 < lines.length) {
        const x = lines[i + 1];
        const sign = x[0] ?? ' ';
        if (!/[ +\\-]/.test(sign) || (sign === '+' && !b) || (sign === '-' && !a)) {
          break;
        }
        i++;
        if (sign !== '\\') {
          h.lines.push([sign, x.slice(1)]);
          a -= sign === '+' ? 0 : 1;
          b -= sign === '-' ? 0 : 1;
        }
      }
      f.broken ||= a > 0 || b > 0;
      f.hunks.push(h);
    } else if (f && /^diff .*-N /.test(s)) {
      f.whole = true;
    } else if (f && /^\*{15}/.test(s)) {
      f.context = true;
    } else if (f?.index && (m = /^(\d+)(?:,(\d+))?([acd])(\d+)(?:,(\d+))?$/.exec(s))) {
      i = readNormal(f, m, lines, i);
    }
  }
  for (const x of files) {
    // 追加・削除したファイルであることが、行の範囲だけに現れる場合がある
    const [h] = x.hunks;
    if (x.index && x.hunks.length === 1 && x.from !== null && x.to !== null) {
      if (h.none === 'from') {
        x.from = null;
      } else if (h.none === 'to') {
        x.to = null;
      }
    }
  }
  return files.filter((x) => x.from !== null || x.to !== null);
}

/** cvs diff の既定の形式（「5c5」と、「<」「>」で始まる行）を読み取る。読み取った最後の行の番号を返す。 */
function readNormal(f, [, a1, a2, op, b1, b2], lines, i) {
  const h = { from: +a1 + (op === 'a' ? 1 : 0), to: +b1 + (op === 'd' ? 1 : 0), lines: [] };
  const read = (sign, n) => {
    for (let k = 0; k < n; k++) {
      if (!new RegExp(`^${sign === '-' ? '<' : '>'}( |$)`).test(lines[i + 1] || '')) {
        f.broken = true;
        return;
      }
      h.lines.push([sign, lines[++i].slice(2)]);
    }
    if (/^\\ /.test(lines[i + 1] || '')) {
      i++;
    }
  };
  if (op !== 'a') {
    read('-', +(a2 ?? a1) - +a1 + 1);
  }
  if (op === 'c' && lines[i + 1] === '---') {
    i++;
  }
  if (op !== 'd') {
    read('+', +(b2 ?? b1) - +b1 + 1);
  }
  // cvs diff -N の場合だけ、追加・削除したファイルを区別できる
  h.none = !f.whole ? null : op === 'a' && a1 === '0' ? 'from' : op === 'd' && b1 === '0' ? 'to' : null;
  f.broken ||= false;
  f.hunks.push(h);
  return i;
}

const KEYWORD =
  /\$(Id|Header|CVSHeader|Revision|Rev|LastChangedRevision|Date|LastChangedDate|Author|LastChangedBy|HeadURL|URL|Source|RCSfile|Name|State|Locker|Log):[^$\n]*\$/g;
/** 「$Id: …$」のような、SVN・CVS が置き換えるキーワードの値を除く。svn diff は、置き換える前の内容を出力する。 */
const plain = (s) => (s.includes('$') ? s.replace(KEYWORD, '$$$1$$') : s);
const same = (a, b) => a === b || plain(a).trimEnd() === plain(b).trimEnd();

/**
 * 変更前後の内容と、変更箇所を求める。
 * source：変更後のファイルの内容。ない場合は、差分に含まれる行だけを使用する。差分と一致しない場合は null を返す。
 * blocks：連続する変更箇所。a・b は変更前後の [最初の行, 最後の行の次の行]。
 */
export function applyDiff(file, source) {
  const now = source === undefined ? [] : source.split('\n');
  const old = [];
  const blocks = [];
  let at = 1; // 変更後の行
  for (const h of file.hunks) {
    let a = h.from;
    let b = h.to;
    if (source !== undefined) {
      if (b < at || a - 1 !== old.length + (b - at)) {
        return null;
      }
      old.push(...now.slice(at - 1, b - 1));
    } else {
      while (old.length < a - 1) {
        old.push('');
      }
      while (now.length < b - 1) {
        now.push('');
      }
    }
    let block = null;
    for (const [sign, text] of h.lines) {
      if (sign === ' ') {
        block = null;
      } else if (!block) {
        blocks.push((block = { a: [a, a], b: [b, b] }));
      }
      if (sign !== '+') {
        old.push(text);
        a++;
      }
      if (sign !== '-') {
        if (source === undefined) {
          now.push(text);
        } else if (
          b > now.length ||
          !same(now[b - 1].replace(b === 1 ? /^\ufeff/ : '', ''), b === 1 ? text.replace(/^\ufeff/, '') : text)
        ) {
          return null;
        }
        b++;
      }
      if (block) {
        block.a[1] = a;
        block.b[1] = b;
      }
    }
    at = b;
  }
  if (source !== undefined) {
    old.push(...now.slice(at - 1));
  }
  return { now: plain(now.join('\n')), old: plain(old.join('\n')), blocks };
}
