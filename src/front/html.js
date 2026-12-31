// HTML・JSP・Thymeleaf と、モジュールを使わない JavaScript（jQuery・Ajax など）の解析。
import { fromFtl, isFtl } from './web-ftl.js';
import { flatten, prefixes } from './web-nested.js';

const ENTITY = {
  copy: '©',
  reg: '®',
  trade: '™',
  laquo: '«',
  raquo: '»',
  middot: '·',
  times: '×',
  yen: '¥',
  hellip: '…',
  larr: '←',
  rarr: '→',
  bull: '•',
  quot: '"',
  ndash: '–',
  mdash: '—',
};
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr|frame)$/i;
export const EV = {
  click: 'クリック',
  dblclick: 'ダブルクリック',
  change: '値の変更',
  submit: '送信',
  keyup: 'キー入力',
  keydown: 'キー入力',
  keypress: 'キー入力',
  blur: 'フォーカス解除',
  focus: 'フォーカス',
  input: '入力',
  load: '初期表示',
  ready: '初期表示',
  mouseover: 'マウスオーバー',
};
export const base = (p) => p.split('/').pop();
/** 名前から、表示用の文言を探す。 */
export function messages(files) {
  const m = new Map();
  const un = (s) =>
    s
      .replace(/\\u([\da-f]{4})/gi, (z, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\([:=#! nt])/g, (z, c) => (c === 'n' ? ' ' : c));
  const l = files
    .filter(
      (f) =>
        /\.properties$/.test(f.path) &&
        !/(^|\/)(application|log4j|gradle|maven|build|jdbc|db)[^/]*\.properties$/.test(f.path),
    )
    .sort(
      (a, b) =>
        (/_ja/.test(b.path) ? 2 : /_[a-z]{2}(_[A-Z]{2})?\.p/.test(b.path) ? 0 : 1) -
        (/_ja/.test(a.path) ? 2 : /_[a-z]{2}(_[A-Z]{2})?\.p/.test(a.path) ? 0 : 1),
    );
  for (const f of l) {
    for (const x of f.text.replace(/\\\n\s*/g, '').split('\n')) {
      const q = /^\s*([^#!\s:=][^:=\s]*)\s*[:=\s]\s*(.*)$/.exec(x);
      if (q && !m.has(q[1])) {
        m.set(q[1], un(q[2]).trim());
      }
    }
  }
  return m;
}

/** タグの一覧にする。スクリプトレットと式は、位置を保ったまま置き換える。 */
export function scanHtml(src, ctx = {}) {
  src = prefixes(isFtl(src) ? fromFtl(src, ctx) : src);
  const vars = new Map();
  const inc = [];
  const scr = [];
  const tags = tagFiles(src);
  // スクリプトレットの条件と繰り返しの、開始と終了
  const blk = [];
  const keepNl = (z) => z.replace(/[^\n]/g, '');
  let s = src;
  // スクリプトレットで変数に入れたコンテキストパス
  const cp = new Set(['basePath', 'path', 'ctx', 'context', 'contextPath', 'cp']);
  for (const m of src.matchAll(/(\w+)\s*=\s*request\.getContextPath\(\)/g)) {
    cp.add(m[1]);
  }
  s = s
    .replace(/<%--[\s\S]*?--%>|<!--(?!\[if)[\s\S]*?-->/g, keepNl)
    .replace(/<%@\s*include\s+file\s*=\s*(["'])(.*?)\1[^%]*%>/g, (z, q, f, i, all) => {
      inc.push({ p: f, l: lineAt(all, i) });
      // 読み込む位置を残すための目印
      return `\u0002${inc.length - 1}\u0003${keepNl(z)}`;
    })
    .replace(/<%@[\s\S]*?%>/g, keepNl)
    .replace(
      /<%=\s*([\s\S]*?)\s*%>/g,
      (z, e) =>
        ((/getContextPath\(\)/.test(e) && !/\+/.test(e)) || cp.has(e)
          ? e === 'basePath'
            ? '/'
            : ''
          : `{${e.replace(/["'<>{}\n]/g, '')}}`) + keepNl(z),
    )
    .replace(/<%([\s\S]*?)%>/g, (z, c, i, all) => {
      const l = lineAt(all, i);
      scr.push({ c, l });
      const b = c[0] === '!' ? [] : blocks(c);
      if (!b.length) {
        return keepNl(z);
      }
      blk.push({ b, l });
      return `\u0004${blk.length - 1}\u0005${keepNl(z)}`;
    });
  // ほかのタグ・属性値・スクリプトの中のタグは、値・文字列にする
  const alts = new Map();
  s = flatten(s, (l) => {
    alts.set(`alt__${alts.size}`, l);
    return `{@alt__${alts.size - 1}}`;
  });
  // c:set・s:set の変数。複数の値があるときは、すべての値を候補とする
  const sets = new Map();
  for (const m of s.matchAll(/<(?:c|s):set\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/g)) {
    const g = (n) => {
      const q = new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(m[1]);
      return q ? (q[1] ?? q[2]) : undefined;
    };
    const n = g('var') || g('name');
    const v = g('value');
    if (
      n &&
      v !== undefined &&
      /^(\$\{pageContext\.request\.contextPath\})?\/?[\w./-]*\.?\w*(\?[^"]*)?$/.test(v) &&
      /[/.]/.test(v)
    ) {
      (sets.get(n) || sets.set(n, new Set()).get(n)).add(v.replace(/^\$\{[^}]*\}/, ''));
    }
  }
  for (const [n, l] of sets) {
    if (l.size === 1) {
      vars.set(n, [...l][0]);
    } else {
      alts.set(n, [...l]);
      vars.set(n, `{@${n}}`);
    }
  }
  // URL を作るタグ
  const tagUrl = (z) => {
    const at = (n) => new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(z);
    const g = (n) => {
      const m = at(n);
      return m ? (m[1] ?? m[2]) : undefined;
    };
    let u;
    if (/^<s:url/.test(z)) {
      const a = g('action');
      const v = g('value');
      u = a !== undefined ? (ctx.s2url?.(a, g('namespace')) ?? '/' + a) : v;
    } else if (/^<(html|stripes|s):(rewrite|url|link)/.test(z) && g('beanclass')) {
      u = ctx.bean?.(g('beanclass')) || '';
    } else if (/^<html:/.test(z)) {
      u =
        g('action') !== undefined
          ? ctx.s1url?.(g('action'))
          : (g('page') ?? g('href') ?? (g('forward') ? '{forward}' : undefined));
    } else {
      u = g('value');
    }
    return { u: u ?? '{url}', v: g('var') || g('id') };
  };
  s = s.replace(
    /<(c:url|spring:url|s:url|html:rewrite|stripes:url|portlet:actionURL)\b((?:"[^"]*"|'[^']*'|[^>"'])*?)(?:\/>|>([\s\S]*?)<\/\1>)/g,
    (z, t, a, b, i) => {
      const r = tagUrl(z);
      let u = r.u;
      for (const p of (b || '').matchAll(
        /<\w+:param\b[^>]*?name\s*=\s*["']([^"']+)["'][^>]*?(?:value\s*=\s*["']([^"']*)["'])?[^>]*>/g,
      )) {
        u = u.includes(`{${p[1]}}`)
          ? u
          : u + (u.includes('?') ? '&' : '?') + p[1] + '=' + (/[$%]\{|^$/.test(p[2] ?? '') ? '{x}' : p[2]);
      }
      if (r.v) {
        vars.set(r.v, u);
        return keepNl(z);
      }
      return u.replace(/["']/g, '') + keepNl(z);
    },
  );
  s = s.replace(/[$%]\{([^{}]*)\}/g, (z, e) => {
    e = e.trim();
    if (/(contextPath|^ctx$|^base(Path|Url)?$|^root$|^cp$)/.test(e)) {
      return '';
    }
    const v = vars.get(e.replace(/^#/, '').replace(/^fn:\w+\((\w+)\)$/, '$1'));
    return v !== undefined ? v : `{${e.replace(/["'<>]/g, '')}}`;
  });
  const els = [];
  const st = [];
  const nl = [0];
  for (let i = s.indexOf('\n'); i >= 0; i = s.indexOf('\n', i + 1)) {
    nl.push(i + 1);
  }
  const line = (p) => {
    let a = 0;
    let b = nl.length - 1;
    while (a < b) {
      const m = (a + b + 1) >> 1;
      if (nl[m] <= p) {
        a = m;
      } else {
        b = m - 1;
      }
    }
    return a + 1;
  };
  const re =
    /<(\/?)([a-zA-Z][\w:.-]*)((?:\s+(?!\s)(?:[^\s=>"'/<]+(?![^\s=>"'/<])(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+(?![^\s"'>])))?)?|\/(?!>))*)\s*(\/?)>/g;
  let m;
  let p = 0;
  const scripts = [];
  const styles = [];
  const marks = [];
  const unmark = (z) => z.replace(/\u0002\d+\u0003|\u0004\d+\u0005/g, '');
  const txt = (t0) => {
    const l = t0.split(/([\u0002\u0004])(\d+)[\u0003\u0005]/);
    for (let i = 0; i < l.length; i += 3) {
      word(l[i]);
      if (l[i + 1] === '\u0004') {
        const { b, l: at } = blk[+l[i + 2]];
        marks.push(...b.map((x) => ({ ...x, l: at, up: st[st.length - 1] || null, at: els.length })));
      } else if (l[i + 1]) {
        const t = l[i + 2];
        const { p: file, l: at } = inc[+t];
        const up = st[st.length - 1] || null;
        els.push({ n: 'jsp:directive.include', a: { file }, l: at, e: at, up, i: els.length, end: els.length + 1 });
      }
    }
  };
  const word = (t) => {
    t = t
      .replace(/&nbsp;|&#160;/g, ' ')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(
        /&(copy|reg|trade|laquo|raquo|middot|times|yen|hellip|larr|rarr|bull|quot|ndash|mdash);/g,
        (z, n) => ENTITY[n],
      )
      .replace(/&#(\d{2,5});/g, (z, n) => String.fromCharCode(+n))
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
    if (t) {
      els.push({ t, up: st[st.length - 1] || null });
    }
  };
  while ((m = re.exec(s))) {
    if (m.index > p) {
      txt(s.slice(p, m.index));
    }
    p = re.lastIndex;
    const n = m[2];
    if (m[1]) {
      for (let i = st.length - 1; i >= 0; i--) {
        if (st[i].n.toLowerCase() === n.toLowerCase()) {
          for (let k = i; k < st.length; k++) {
            st[k].e = line(m.index);
            st[k].end = els.length;
          }
          st.length = i;
          break;
        }
      }
      continue;
    }
    const a = {};
    for (const q of m[3]
      .replace(/\u0004\d+\u0005/g, ' ')
      .matchAll(/([^\s=>"'/<]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
      if (!(q[1] in a)) {
        a[q[1]] = unmark(q[2] ?? q[3] ?? q[4] ?? '')
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, '&')
          .replace(/&#39;/g, "'");
      }
    }
    autoClose(st, n.toLowerCase(), (y) => {
      y.e = line(m.index);
      y.end = els.length;
    });
    const x = { n, a, l: line(m.index), up: st[st.length - 1] || null, i: els.length };
    x.e = x.l;
    x.end = els.length + 1;
    els.push(x);
    if (/^script$/i.test(n) && !m[4]) {
      const e = s.toLowerCase().indexOf('</script', p);
      const c = s.slice(p, e < 0 ? s.length : e);
      if (!a.src && (!a.type || /javascript|module|babel/i.test(a.type))) {
        scripts.push({ c: unmark(c), l: line(p) });
      }
      p = e < 0 ? s.length : e;
      re.lastIndex = p;
    } else if (/^style$/i.test(n) && !m[4]) {
      const e = s.toLowerCase().indexOf('</style', p);
      styles.push(unmark(s.slice(p, e < 0 ? s.length : e)));
      p = e < 0 ? s.length : e;
      re.lastIndex = p;
    } else if (!m[4] && !VOID.test(n)) {
      st.push(x);
    }
  }
  if (p < s.length) {
    txt(s.slice(p));
  }
  return { els, scripts, styles, inc, scr, marks, tags, alts, lines: src.split('\n').length };
}

/** タグファイルの場所と、タグファイルの属性の一覧。 */
function tagFiles(src) {
  const dirs = new Map();
  const attrs = [];
  // FreeMarker の <#import> で読み込むファイル。[接頭辞, ファイル, 行]
  const macros = [];
  const at = (z, n) => new RegExp(`\\b${n}\\s*=\\s*["']([^"']*)`).exec(z)?.[1];
  for (const m of src.matchAll(/<%@\s*(taglib|attribute)\b[^%]*%>|<jsp:directive\.(?:attribute)\b[^>]*>/g)) {
    const [z, k] = m;
    if (k === 'taglib') {
      const p = at(z, 'prefix');
      if (p?.startsWith('ftl.')) {
        macros.push({ prefix: p.slice(4), p: at(z, 'file'), l: lineAt(src, m.index) });
      }
      const d = at(z, 'tagdir');
      if (d) {
        dirs.set(at(z, 'prefix'), d);
      }
    } else if (at(z, 'name')) {
      attrs.push(at(z, 'name'));
    }
  }
  for (const [, p, d] of src.matchAll(/xmlns:(\w+)\s*=\s*["']urn:jsptagdir:([^"']+)/g)) {
    dirs.set(p, d);
  }
  return { dirs, attrs, macros };
}

/** スクリプトレットの中で、開始と終了の対応が完結していない条件と繰り返し。x は終了、t は開始する処理の文。 */
function blocks(c) {
  const s = c.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, (z) =>
    '_'.repeat(z.length),
  );
  const out = [];
  const open = [];
  let from = 0;
  let deep = 0;
  for (let i = 0; i < s.length; i++) {
    const z = s[i];
    if (z === '(') {
      deep++;
    } else if (z === ')') {
      deep--;
    } else if (deep > 0) {
      continue;
    } else if (z === ';') {
      from = i + 1;
    } else if (z === '{') {
      open.push({ t: c.slice(from, i).replace(/\s+/g, ' ').trim() });
      from = i + 1;
    } else if (z === '}') {
      if (open.length) {
        open.pop();
      } else {
        out.push({ x: 1 });
      }
      from = i + 1;
    }
  }
  return [...out, ...open];
}

/** 終了タグを省略できる要素と、対象の範囲。 */
const AUTO = [
  [/^(body|frameset)$/, /^head$/, /^html$/],
  [/^li$/, /^li$/, /^(ul|ol|menu)$/],
  [/^tr$/, /^(tr|td|th)$/, /^(table|thead|tbody|tfoot)$/],
  [/^(td|th)$/, /^(td|th)$/, /^(tr|table)$/],
  [/^(thead|tbody|tfoot)$/, /^(thead|tbody|tfoot|tr|td|th)$/, /^table$/],
  [/^option$/, /^option$/, /^(select|optgroup)$/],
  [/^(dt|dd)$/, /^(dt|dd)$/, /^dl$/],
];
/** 終了タグを省略した要素を、次の要素の前で終了する。 */
function autoClose(st, n, close) {
  const r = AUTO.find(([re]) => re.test(n));
  if (!r) {
    return;
  }
  let to = -1;
  for (let i = st.length - 1; i >= 0; i--) {
    const t = st[i].n.toLowerCase();
    if (r[1].test(t)) {
      to = i;
    } else if (r[2].test(t) || !/^(a|b|i|u|em|strong|font|span|small|label|p)$/.test(t)) {
      break;
    }
  }
  if (to >= 0) {
    st.slice(to).forEach(close);
    st.length = to;
  }
}

const lineAt = (s, i) => {
  let n = 1;
  for (let k = s.indexOf('\n'); k >= 0 && k < i; k = s.indexOf('\n', k + 1)) {
    n++;
  }
  return n;
};
export const isClassic = (f) =>
  /\.js$/.test(f.path) &&
  !/^\s*(import\s*[\w{*'"]|export\s)/m.test(f.text) &&
  !/\bmodule\.exports\b|\brequire\(\s*['"]/.test(f.text);

const LIB =
  /(^|\/)(jquery|bootstrap|angular|react|vue|lodash|underscore|moment|d3|ext-all|prototype|dojo|yui|backbone|handlebars|modernizr|popper|select2|datatables?|chart|tinymce|ckeditor|webjars|smartclient|isomorphic|sc)[\w.-]*(\.js|\/)/i;

/** 公開ライブラリのファイルかどうか。置き場所、UMD の形式、バージョン付きの著作権表示、圧縮の有無で判定する。 */
const libMemo = new WeakMap();
export const isLib = (f, vue) => {
  let r = libMemo.get(f);
  if (r !== undefined) {
    return r;
  }
  const t = f.text || '';
  const p = f.path;
  r =
    !vue &&
    /(^|\/)(plugins?|vendors?|third[-_]?party|bower_components|webjars|webapp\/(ckeditor|tinymce)\w*)\//i.test(p) &&
    /(^|\/)(static|public|webapp|WebContent|WebRoot|assets|resources)\//.test(p);
  if (!r && /\.m?js$/.test(p)) {
    const hd = t.slice(0, 1500);
    const tl = t.slice(-1200);
    r =
      (!vue && LIB.test(p)) ||
      /typeof\s+define\s*={2,3}\s*['"]function['"]|['"]function['"]\s*={2,3}\s*typeof\s+define/.test(
        t.length < 4000 ? '' : t.slice(0, 3000) + tl,
      ) ||
      (/^\s*\/\*[!*]?[\s\S]{0,1200}?(@license|\blicen[sc]ed?\b|copyright|\(c\))/i.test(hd) &&
        /\bv?\d+\.\d+(\.\d+)?\b/.test(hd) &&
        t.length > 8000) ||
      (t.length > 5000 && t.length / t.split('\n').length > 400);
  }
  libMemo.set(f, r);
  return r;
};
