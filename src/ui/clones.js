// 重複するコードの検出。構造が同じメソッド・関数を、変数名と値の違いを除いて比較する。
import { REGEX, codeText } from './code-text.js';
import { G } from './model.js';

/** 比較する長さの下限（トークンの数）。短い処理は、偶然に一致することが多い。 */
const MIN = 30;
const STR = String.raw`[rbfuRBFU]{0,2}(?:"""(?:\\[\s\S]|(?!""")[^\\])*"""|'''(?:\\[\s\S]|(?!''')[^\\])*'''|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*')|\x60(?:\\[\s\S]|[^\\\x60])*\x60|${REGEX}`;
const TOKEN = new RegExp(
  String.raw`(${STR})|(\d[\w.]*)|([\p{L}_$][\p{L}\p{N}_$]*)|(\n\d+:)|([=!<>]=+|=>|->|&&|\|\||\+\+|--|\?\.|::)|\S`,
  'gu',
);
const WORDS = new Set(
  (
    'abstract and as assert async await boolean break byte case catch char class const continue def default del delete do double ' +
    'elif else enum except export extends final finally float for function global if implements import in instanceof int interface is ' +
    'lambda let long new nonlocal None not null or pass private protected public raise return self short static super switch ' +
    'synchronized this throw throws try typeof undefined var void when while with yield'
  ).split(' '),
);
const FLAG = /^(true|false|True|False)$/;

/** ソースを、[種類, 文字列] の一覧に分ける。種類は、s：値、i：名前、k：そのほか。 */
function tokens(text) {
  return [...text.matchAll(TOKEN)].map((m) => {
    if (m[1] !== undefined || m[2] !== undefined || FLAG.test(m[3])) {
      return ['s', m[0]];
    }
    return m[3] !== undefined && !WORDS.has(m[3]) ? ['i', m[0]] : ['k', m[0]];
  });
}

/** 名前から始まる部分だけを残し、アノテーションと修飾子を除く。 */
function fromName(l, name) {
  const i = l.findIndex(([k, x], j) => k === 'i' && x === name && l[j - 1]?.[1] !== '@');
  return i < 0 ? l : l.slice(i + 1);
}

/** 閉じる括弧が多い箇所と、末尾の区切りを除く。関数を引数やプロパティに指定した場合に、外側の括弧が含まれるため。 */
function balanced(l) {
  let depth = 0;
  let end = l.length;
  for (let i = 0; i < l.length; i++) {
    if ('([{'.includes(l[i][1])) {
      depth++;
    } else if (')]}'.includes(l[i][1]) && --depth < 0) {
      end = i;
      break;
    }
  }
  while (end && /^[;,]$/.test(l[end - 1][1])) {
    end--;
  }
  return l.slice(0, end);
}

/** 引数と、処理の中で宣言した変数の位置か。それ以外の名前は、クラス・関数・フィールドなどを指す。 */
function declares(l, i, params) {
  const p = l[i - 1]?.[1] || '';
  const n = l[i + 1]?.[1] || '';
  if (i < params) {
    return /^[,)=:]$/.test(n);
  }
  return (
    /^(let|const|var|for|as)$/.test(p) ||
    /^(=>|->)$/.test(n) ||
    (/^\n/.test(p) && n === '=') ||
    // Java の「型 変数 =」「for (型 変数 :」「catch (型 変数)」
    ((l[i - 1]?.[0] === 'i' || /^(>|\]|int|long|short|byte|char|boolean|double|float)$/.test(p)) && /^[=:;)]$/.test(n))
  );
}

/** 引数の終わりの位置。 */
function paramsEnd(l) {
  const a = l.findIndex(([, x]) => x === '(');
  let depth = 0;
  for (let i = a; i >= 0 && i < l.length; i++) {
    if (l[i][1] === '(') {
      depth++;
    } else if (l[i][1] === ')' && !--depth) {
      return i + 1;
    }
  }
  return 0;
}

/**
 * 比較用の形式。key：変数名と値を除いた構造、vals：値、names：名前（出現した順）、local：引数と変数の名前。
 * 「.」に続く名前と、キーワード引数・プロパティの名前は、処理の内容を表すため、構造に含める。
 */
export function shapeOf(text, file, name) {
  if (/\.xml$/.test(file)) {
    // MyBatis などの SQL。テーブルとカラムの名前を区別するため、値だけを除く
    const l = tokens(codeText(text, file).replace(/^[^>]*>|<\/[^<]*$/g, ''));
    const key = l.map(([k, x]) => (k === 's' && !/^"/.test(x) ? '#' : x.toLowerCase())).join(' ');
    const vals = l.filter(([k, x]) => k === 's' && !/^"/.test(x)).map((x) => x[1]);
    return { key, size: l.length, vals, names: [], local: new Set() };
  }
  let code = '\n' + codeText(text, file);
  if (/\.pyi?$/.test(file)) {
    // 説明の文字列は、処理に含まれないため除く
    code = code.replace(/\n\d+:[rR]?("""[\s\S]*?"""|'''[\s\S]*?'''|"[^"\n]*"|'[^'\n]*')(?=\n|$)/g, '');
  }
  const l = balanced(fromName(tokens(code), name));
  const params = paramsEnd(l);
  const at = new Map();
  const local = new Set();
  const vals = [];
  const key = l
    .map(([k, x], i) => {
      if (k === 's') {
        vals.push(x);
        return '#';
      }
      const [p, n] = [l[i - 1]?.[1], l[i + 1]?.[1]];
      if (k === 'k' || p === '.' || p === '?.' || p === '::') {
        return x.trim();
      }
      if (i >= params && ((n === ':' && /^[{,]$/.test(p)) || (n === '=' && /^[(,]$/.test(p)))) {
        return x;
      }
      if (declares(l, i, params)) {
        local.add(x);
      }
      if (!at.has(x)) {
        at.set(x, at.size);
      }
      return '$' + at.get(x);
    })
    .join(' ');
  return { key, size: l.length, vals, names: [...at.keys()], local };
}

/** 比較する対象。コンストラクタと、値の取得・設定だけのメソッド、本体がない宣言を除く。 */
const target = (n) =>
  (n.k === 'method' || n.k === 'func') &&
  !n.x &&
  n.f &&
  n.e >= n.l &&
  (n.cx || /\.xml$/.test(n.f)) &&
  !/コンストラクタ|初期化|__init__|モジュールの処理/.test(n.n) &&
  !!G.r.files[n.f];

const shortName = (n) =>
  n.n
    .replace(/[（(].*$/, '')
    .split('.')
    .pop();

/** 要素ごとに異なる名前と値。[種類, 要素ごとの内容][]。種類は、val：値、ref：クラス・関数など、var：変数。 */
function diffsOf(l) {
  const out = new Map();
  const add = (kind, xs) => {
    if (new Set(xs).size > 1) {
      out.set(kind + '\n' + xs.join('\n'), [kind, xs]);
    }
  };
  l[0].shape.vals.forEach((_, i) =>
    add(
      'val',
      l.map((x) => x.shape.vals[i]),
    ),
  );
  l[0].shape.names.forEach((_, i) =>
    add(
      l.every((x) => x.shape.local.has(x.shape.names[i])) ? 'var' : 'ref',
      l.map((x) => x.shape.names[i]),
    ),
  );
  return [...out.values()];
}

/** 呼び出し先。名前が同じでも、クラスごとに別の処理を呼び出す場合を区別するために使用する。 */
const callsOf = (n) =>
  [
    ...new Set(
      G.out
        .get(n.id)
        .filter((e) => /^(call|http|db)$/.test(e.k) && e.t !== n.id)
        .map((e) => e.t),
    ),
  ].sort();

/** 重複するコードの一覧。{ kind, l, size, lines, diffs, calls }[]。l は該当するメソッド・関数。 */
export function clones() {
  if (G.cln) {
    return G.cln;
  }
  const groups = new Map();
  const files = new Map();
  for (const n of G.r.nodes) {
    if (!target(n)) {
      continue;
    }
    if (!files.has(n.f)) {
      files.set(n.f, G.r.files[n.f].split('\n'));
    }
    const shape = shapeOf(
      files
        .get(n.f)
        .slice(n.l - 1, n.e)
        .join('\n'),
      n.f,
      shortName(n),
    );
    if (shape.size >= MIN) {
      const k =
        n.f
          .split('.')
          .pop()
          .replace(/^(vue|tsx?|jsx?|mjs|jsp|html?)$/, 'js') + shape.key;
      (groups.get(k) || groups.set(k, []).get(k)).push({ n, shape });
    }
  }
  const out = [];
  const inside = (a, b) => a.n.f === b.n.f && a.n.l >= b.n.l && a.n.e <= b.n.e;
  for (const l of [...groups.values()].sort((a, b) => b[0].shape.size - a[0].shape.size)) {
    // 同じ箇所を複数の要素として登録している場合は、1つにする
    const u = [...new Map(l.map((x) => [`${x.n.f}:${x.n.l}`, x])).values()];
    // 外側の処理も重複している場合は、外側だけを表示する
    if (u.length < 2 || out.some((g) => g.src.length >= u.length && u.every((x) => g.src.some((y) => inside(x, y))))) {
      continue;
    }
    const diffs = diffsOf(u);
    const calls = u.map((x) => callsOf(x.n));
    const apart = new Set(calls.map((c) => c.join('\n'))).size > 1;
    out.push({
      kind: apart || diffs.some((d) => d[0] !== 'var') ? 'val' : diffs.length ? 'var' : 'same',
      src: u,
      l: u.map((x) => x.n),
      size: u[0].shape.size,
      lines: Math.min(...u.map((x) => x.n.e - x.n.l + 1)),
      diffs,
      calls: apart ? calls : null,
    });
  }
  for (const g of out) {
    delete g.src;
    g.l.sort((a, b) => (a.f === b.f ? a.l - b.l : a.f < b.f ? -1 : 1));
  }
  return (G.cln = out);
}
