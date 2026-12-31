// HTML・JSP・Thymeleaf の画面を、画面の再現に使用する要素の木に変換する。形式は src/front/screen/index.js の結果と同じ。

import { includeOf, included, insertOf, layouts, macro, sharedTiles, tagFile } from './web-layout.js';
import { pathIn } from './web-path.js';
import { isJava, javaExpr, nest, scriptVars } from './web-scriptlet.js';
import { composite, loopEnv } from './web-composite.js';
import { messageOf, refText } from './web-messages.js';
import { MESSAGE, bound, fixedList, tagOf } from './web-tags.js';

const SKIP =
  /^(script|noscript|style|link|meta|base|title|head|noframes|c:(set|remove|param)|fmt:(set\w*|param|requestencoding)|spring:(argument|param|hasbinderrors|htmlescape)|jsp:(usebean|setproperty|params?|attribute|directive\.(page|taglib|tag|attribute|variable)|output|declaration|scriptlet|expression)|s:(set|param|append|merge|debug|token|head)|form:errors|s:(fielderror|actionerror|actionmessage)|sx:(head|bind)|html:(errors|messages|base|javascript|xhtml)|stripes:(messages|errors|param|layout-component-?)|tiles:(import|use|put|add|define)\w*|decorator:(head|usepage)|f:(validat|convert|ajax|param|attribute|metadata|loadbundle|setproperty)\w*|[hp]:(message|messages|growl|head|outputscript|outputstylesheet|ajaxstatus|ajax)|ui:(param|remove)|ftl:macro)$/i;
const LOOP = /^(c:foreach|c:fortokens|s:iterator|logic:iterate|nested:iterate|ui:repeat|jsp:each)$/i;
const WHEN =
  /^(c:if|c:when|s:if|s:elseif|jsp:if|jsp:elseif|logic:(?!iterate|redirect|forward)\w+|sec:authorize|shiro:\w+)$/i;
const ELSE = /^(c:otherwise|s:else|jsp:else)$/i;
const VALUE =
  /^(c:out|s:property|s:date|bean:write|nested:write|fmt:format\w+|jsp:getproperty|spring:(transform|eval)|h:output(text|format))$/i;
/** html・body の要素がなくても、画面として表示するファイル。 */
const PART = /\.(jspx?|xhtml|ftl)$/i;
/** Struts 2 のタグの出力を定義する、テーマのテンプレート。 */
const THEME = /(^|\/)template\/[^/]+\/[^/]+\.ftl$/;
const MAX = 6000;
/** 普段の画面には表示されない条件（エラーの表示と、データがない場合の表示）か。 */
const rare = (t) =>
  /err|エラー|fail|invalid/i.test(t) ||
  /\bempty\s|isEmpty\(|==\s*null|(size\(\)|length|length\(\w+\))\s*(==|eq)\s*0/i.test(
    t.replace(/(\bnot|!)\s*(empty\s|#?[\w.]+\.isEmpty\()/g, ' '),
  );

export function webScreens(cx) {
  const { P, idx, errors } = cx;
  const files = [];
  const no = new Map();
  const fileNo = (p) => {
    if (!no.has(p)) {
      no.set(p, files.length);
      files.push(p);
    }
    return no.get(p);
  };
  const list = {};
  // ほかの画面から読み込まれる部品は、読み込む側の画面の中に表示する
  const used = new Set([...sharedTiles(cx), ...cx.edges.filter((e) => e.k === 'child').map((e) => e.t)]);
  for (const q of P.values()) {
    if (idx.get(q.id)?.k !== 'page' && (used.has(q.id) || !PART.test(q.f.path) || THEME.test(q.f.path))) {
      continue;
    }
    try {
      const s = pageOf(cx, q, fileNo);
      if (s) {
        list[q.id] = s;
      }
    } catch (e) {
      errors.push({ f: q.f.path, m: '画面の再現: ' + String(e.message || e), l: 1 });
    }
  }
  return { list, files, styles: [], css: [], ui: {} };
}

/** 属性の一覧から、値のあるものを取り出す（th:value と data-th-value のように、書き方が複数ある属性）。 */
const attr = (a, ...names) => names.map((n) => a[n]).find((v) => v !== undefined);
const th = (a, n) => attr(a, 'th:' + n, 'data-th-' + n);

function pageOf(cx, q, fileNo) {
  const os = [];
  const ids = new Map();
  const st = {
    cx,
    fileNo,
    os,
    ids,
    chains: [],
    count: 0,
    css: new Set(),
    style: [],
    over: false,
    nodes,
    element,
    split,
    include: included,
  };
  const env = {
    q,
    kids: childrenOf(q),
    vars: new Map(),
    lits: new Map(),
    ins: new Map(),
    obj: null,
    d: 0,
    parts: null,
  };
  head(st, q);
  // 共通のレイアウトがある場合は、レイアウトの中に画面の内容を配置する
  const base = layouts(st, q, env);
  if (base !== env) {
    markPage(base.ins, fileNo(q.f.path));
  }
  const { h, body, l } = bodyOf(base);
  const k = nodes(st, l, base);
  if (!k.some(visible)) {
    return null;
  }
  const keep = (x) =>
    Object.fromEntries(
      Object.entries(x?.a || {})
        .filter(([n]) => /^(class|style|lang|dir|bgcolor|data-(?!th-)[\w-]+)$/i.test(n))
        .map(([n, v]) => [n, clean(v)]),
    );
  return {
    k,
    o: os,
    w: st.chains,
    web: 1,
    html: keep(h),
    body: keep(body),
    ...(st.over ? { over: 1 } : {}),
    css: [...st.css],
    ...(st.style.length ? { st: st.style } : {}),
  };
}
/** 共通のレイアウトに配置する内容のうち、画面ごとの部分に pg を付ける。f は、画面のファイルの番号。 */
function markPage(ins, f) {
  const own = (n) => n?.n && (n.f === f || (n.k || []).some(own));
  for (const [name, get] of ins) {
    ins.set(name, () => {
      const l = get();
      return Array.isArray(l) && (/^(body|content|main)$/i.test(name) || l.some(own))
        ? l.map((n) => (n?.n ? { ...n, pg: 1 } : n))
        : l;
    });
  }
}
/** 画面の本文（body の中）の要素の一覧。 */
export function bodyOf(env) {
  const root = env.kids.get(null) || [];
  const down = (l) => {
    const h = l.find((x) => /^(html|html:html|jsp:root|f:view)$/i.test(x.n || ''));
    return h ? { h: /html/i.test(h.n) ? h : null, l: env.kids.get(h) || [] } : { l };
  };
  let { h, l } = down(root);
  if (h || l !== root) {
    const r = down(l);
    h = r.h || h;
    l = r.l;
  }
  // タグの中に body がある場合（<s:head/> や <c:if> の後など）にも対応する
  const body = l.find((x) => /^(body|h:body)$/i.test(x.n || ''));
  return { h, body, l: body ? env.kids.get(body) || [] : l };
}
const visible = (n) =>
  typeof n === 'string' || !n.n || /^(input|img|table|button|select|textarea)$/i.test(n.n) || (n.k || []).some(visible);
export const clean = (v) =>
  String(v)
    .replace(/\{[^}]*\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** 要素ごとの、直下の要素の一覧。 */
export function childrenOf(q) {
  if (!q.kids) {
    q.kids = new Map();
    const put = (x) => (q.kids.get(x.up) || q.kids.set(x.up, []).get(x.up)).push(x);
    const marks = q.h.marks || [];
    let m = 0;
    q.els.forEach((x, i) => {
      for (; m < marks.length && marks[m].at <= i; m++) {
        put({ mark: 1, ...marks[m] });
      }
      put(x);
    });
    marks.slice(m).forEach((x) => put({ mark: 1, ...x }));
    for (const [k, l] of q.kids) {
      q.kids.set(k, nest(l));
    }
  }
  return q.kids;
}
/** 要素の直下の要素。スクリプトレットの条件と繰り返しは、要素自体が一覧を持つ。 */
export const under = (env, x) => x.sub || env.kids.get(x) || [];

/** スタイルの指定を集める。href はファイルを特定する前の URL。 */
export function head(st, q) {
  st.style.push(...(q.h.styles || []));
  for (const x of q.els) {
    if (x.n && /^link$/i.test(x.n) && /stylesheet/i.test(x.a.rel || 'stylesheet')) {
      const h = th(x.a, 'href');
      const u = h ? st.cx.thUrl(h) : x.a.href;
      if (u && !/^https?:|^\/\//.test(u)) {
        st.css.add(u.replace(/[?#].*$/, '').replace(/\{[^}]*\}/g, ''));
      }
    }
  }
}

function nodes(st, l, env) {
  const out = [];
  let chain = {};
  for (const x of l) {
    if (st.count > MAX) {
      st.over = true;
      break;
    }
    if (x.t !== undefined && !x.n) {
      out.push(...text(st, x.t, env));
      continue;
    }
    st.count++;
    const n = x.n.toLowerCase();
    const c = condition(x, n);
    if (!c) {
      chain = {};
      out.push(...element(st, x, n, env));
      continue;
    }
    if (c.start) {
      chain = {};
    }
    if (chain.id === undefined) {
      chain.id = st.chains.length;
      st.chains.push({ c: [], d: -1, f: st.fileNo(env.q.f.path), l: x.l });
    }
    const g = st.chains[chain.id];
    g.c.push(c.t.slice(0, 200));
    const no = g.c.length - 1;
    // エラーの表示と、データがない場合の表示は、最初は表示しない
    if (g.d < 0 && !rare(c.t)) {
      g.d = no;
    }
    out.push(...mark(element(st, x, n, env), [chain.id, no]));
  }
  return out;
}
const mark = (l, w) =>
  l.map((n) => {
    const e = typeof n === 'string' || !n.n ? { n: 'template', k: [n] } : n;
    return { ...e, w: [w, ...(e.w || [])] };
  });

/** 表示の条件。t は条件の文言、start は新しい条件の始まり。 */
function condition(x, n) {
  const a = x.a;
  const bare = (v) => v.replace(/^\s*[$%*]?\{|\}\s*$/g, '').trim();
  if (n === 'c:when') {
    return { t: bare(a.test || '') };
  }
  if (a.rendered !== undefined && /^(h|p|ui|f):/.test(n)) {
    return /^(true|false)$/.test(a.rendered)
      ? null
      : { t: a.rendered.replace(/^\s*#\{|\}\s*$/g, '').trim(), start: true };
  }
  if (ELSE.test(n)) {
    return { t: 'それ以外' };
  }
  if (WHEN.test(n)) {
    const t =
      a.test ??
      a.access ??
      `${n.replace(/^\w+:/, '')} ${a.name || ''}${a.property ? '.' + a.property : ''} ${a.value || ''}`;
    return { t: bare(t), start: !/:elseif$/.test(n) };
  }
  const i = th(a, 'if');
  const u = th(a, 'unless');
  const c = th(a, 'case');
  if (i !== undefined || u !== undefined) {
    return { t: i !== undefined ? bare(i) : `${bare(u)} 以外`, start: true };
  }
  return c !== undefined ? { t: c === '*' ? 'それ以外' : bare(c) } : null;
}

/** 文字と式が混在する文字列を、文字と値に分ける。marked の場合は、#{…} の文言を { m } にする。 */
function split(st, src, env, marked) {
  const s = src.replace(
    /[%$]?\{\s*getText\(\s*['"]?([\w.-]+)['"]?\s*(?:,\s*\{?([^{}()]*)\}?)?\s*\)\s*\}/g,
    (z, k, a) => (a ? `{${a}}` : st.cx.T(k, env.q) || k),
  );
  const o = [];
  let p = 0;
  for (const m of s.matchAll(/(?:\[[[(])?#\{((?:[^{}]|\{[^{}]*\})*)\}(?:[\])]\])?|\[?[[(]?\{([^{}]*)\}[\])]?\]?/g)) {
    if (m.index > p) {
      o.push(s.slice(p, m.index));
    }
    p = m.index + m[0].length;
    if (m[1] !== undefined) {
      const jsf = jsfOf(env.q);
      const t = refText(st.cx, env.q, m[1], jsf);
      if (t === null && jsf) {
        o.push(value(st, m[1], env));
      } else {
        const l = t === null ? [m[1].replace(/\(.*\)$/s, '').trim()] : t.mix ? split(st, t.t, env) : [t.t];
        o.push(...(marked ? [{ m: l }] : l));
      }
    } else {
      o.push(value(st, m[2], env));
    }
  }
  if (p < s.length) {
    o.push(s.slice(p));
  }
  return o;
}
const text = (st, s, env) => split(st, s, env);

/** JSF の画面か。#{…} を、文言ではなく値として扱う。 */
function jsfOf(q) {
  q.jsf ??= q.els.some((x) => /^(h|ui|f):\w/.test(x.n || ''));
  return q.jsf;
}

/** サーバーから渡される値。取得元は、値の名前と、画面を表示する API から求める。 */
function value(st, e, env) {
  let x = e.replace(/^@/, '').trim();
  if (isJava(x)) {
    x = javaExpr(x);
  }
  let p = pathIn(x);
  // spring:bind で対応付けた項目の、名前と値
  if (p[0] === 'status' && p.length > 1 && env.bind) {
    if (p[1] === 'expression') {
      return env.bind.join('.');
    }
    if (/^error/.test(p[1])) {
      return '';
    }
    p = [...env.bind];
  }
  // タグファイルの属性と、読み込む画面に渡す値
  const lit = p[0] === 'param' ? p.join('.') : p.length === 1 ? p[0] : '';
  if (env.lits.has(lit)) {
    return env.lits.get(lit);
  }
  const v = env.vars.get(p[0]) || scriptVars(env.q).get(p[0]);
  const l = v ? [...v, ...p.slice(1)] : env.obj && /^\*/.test(e) ? [...env.obj, ...p] : [...p];
  if (/fn:length\(|\.size\(\)|#lists\.size\(/.test(x) && !/[=<>?]/.test(x)) {
    l.push('length');
  }
  const k = l.join('.') || x;
  if (!st.ids.has(k)) {
    st.ids.set(k, st.os.length);
    st.os.push({ k: 'model', t: x.replace(/^\*/, '').slice(0, 80), p: l });
  }
  return { o: [st.ids.get(k)] };
}
/** Thymeleaf の式（'文字' + ${値}、|文字 ${値}|、#{文言}）。 */
function thText(st, v, env) {
  const s = v.trim();
  if (/^'[^']*'$/.test(s)) {
    return [s.slice(1, -1)];
  }
  const cond = /#\{/.test(s) && /^[^?]*\?(?!:)\s*([\s\S]*?)(?:\s+:\s[\s\S]*)?$/.exec(s);
  if (cond && !/^[|#]/.test(s)) {
    // 条件で文言が変わる場合は、条件を満たす場合の文言を見本とする
    return thText(st, cond[1].replace(/^\(([\s\S]*)\)$/, '$1'), env);
  }
  const l = split(st, s.replace(/^\|([\s\S]*)\|$/, '$1'), env, true);
  if (/^\|/.test(s)) {
    return l.flatMap((x) => x.m || [x]);
  }
  if (/\}\s*\?|\?\s*[#$]?\{/.test(s)) {
    return l
      .filter((x) => typeof x !== 'string')
      .slice(0, 1)
      .flatMap((x) => x.m || [x]);
  }
  return l
    .flatMap((x) => (typeof x === 'string' ? [[...x.matchAll(/'([^']*)'/g)].map((m) => m[1]).join('')] : x.m || [x]))
    .filter((x) => x !== '');
}
export const pack = (l) => (l.length === 1 ? l[0] : l.length ? { x: l } : '');

function element(st, x, n, env) {
  const { cx } = st;
  const { q } = env;
  const a = x.a;
  const kids = () => nodes(st, under(env, x), env);
  if (SKIP.test(n)) {
    return [];
  }
  const include = includeOf(cx, x, n, env);
  if (include) {
    return included(st, x, include, env);
  }
  const part = env.parts?.get(attr(a, 'layout:fragment', 'data-layout-fragment'));
  if (part) {
    return element(st, part.x, part.x.n.toLowerCase(), part.env);
  }
  if (n === 'spring:bind' || n === 'spring:nestedpath') {
    return nodes(st, under(env, x), { ...env, bind: bound(x) });
  }
  const own = insertOf(st, x, n, env) || tagFile(st, x, n, env) || macro(st, x, env) || composite(st, x, n, env);
  if (own) {
    return own;
  }
  // 一覧の繰り返しは、見本の1行だけを表示する
  const each = th(a, 'each');
  if (LOOP.test(n) || each) {
    const m = /^\s*(\w+)\s*(?:,\s*\w+\s*)?:\s*([\s\S]*)$/.exec(each || '');
    const name = m?.[1] || a.var || a.id;
    const items =
      m?.[2] ||
      a.items ||
      a.value ||
      a.list ||
      [n === 'logic:iterate' && a.name, a.property].filter(Boolean).join('.') ||
      a.name ||
      '';
    const e = loopEnv(env, name, items);
    if (!each) {
      return nodes(st, under(env, x), e).map((c) => (c.n ? { ...c, r: 1 } : c));
    }
    return plain(st, x, n, e).map((c) => (c.n ? { ...c, r: 1 } : c));
  }
  if (MESSAGE.test(n)) {
    // キーを変数で指定している場合は、変数の値を求める
    const key = a.key || a.code || a.name || '';
    const l = /\{/.test(key) ? split(st, key, env) : [];
    const known = l.length && l.every((y) => typeof y === 'string');
    const { t, mix } = messageOf(cx, q, known ? { ...x, a: { ...a, key: l.join('') } } : x);
    return !t ? [] : mix ? split(st, t, env) : [t];
  }
  if (VALUE.test(n)) {
    const v = a.value ?? a.expression ?? [a.name, a.property].filter(Boolean).join('.');
    return v ? split(st, /\{/.test(v) || n === 'c:out' ? v : `{${v}}`, env) : [];
  }
  if (n.includes(':') && !tagOf(n)) {
    return kids();
  }
  return plain(st, x, n, env);
}

export function plain(st, x, n, env) {
  const { q } = env;
  const a = x.a;
  let tag = n;
  let type = n === 'input' ? (a.type || 'text').toLowerCase() : '';
  if (n.includes(':')) {
    const t = tagOf(n);
    if (!t) {
      return nodes(st, under(env, x), env);
    }
    [tag, type] = t;
  }
  if (type === 'hidden') {
    return [];
  }
  const f = st.fileNo(q.f.path);
  const o = { n: tag, l: x.l, f };
  const obj = th(a, 'object') ?? (/^(form|sf):form$/.test(n) ? (a.modelAttribute ?? a.commandName) : undefined);
  let e = tag === 'table' && env.rows ? { ...env, rows: 0 } : env;
  if (obj) {
    e = { ...env, obj: pathIn(obj) };
  }
  const cls = clean(a.class ?? a.cssClass ?? a.styleClass ?? '');
  if (cls) {
    o.c = cls;
  }
  const css = clean(a.style ?? a.cssStyle ?? '');
  if (css) {
    o.s = css;
  }
  const out = {};
  for (const [k, v] of Object.entries(a)) {
    if (!/^(class|style|value|name|on\w+|href|src|action|th:.*|data-th-.*|layout:.*|v-.*|:.*|@.*)$/i.test(k)) {
      const l = v ? split(st, v, e) : [];
      out[k.toLowerCase()] = l.length ? pack(l) : '';
    }
  }
  for (const k of ['placeholder', 'title', 'alt', 'label']) {
    const v = th(a, k);
    if (v) {
      out[k] = pack(thText(st, v, e));
    }
  }
  if (type && tag === 'input') {
    out.type = type;
  }
  // リンクの URL。Struts・JSF のタグでは、アクションや画面の名称を指定する
  const href = th(a, 'href') ? st.cx.thUrl(th(a, 'href')) : (a.href ?? a.page ?? a.action ?? a.outcome);
  if (tag === 'a' && href) {
    out.href = pack(split(st, href, e));
  }
  // 入力欄の項目名と、最初に表示する値
  const fd = env.field?.(x) || q.fields.find((z) => z.x === x);
  if (fd) {
    o.i = { t: fd.lb || '', m: [`${fd.f || q.f.path}:${fd.l || x.l}`], ...(a.required !== undefined ? { q: 1 } : {}) };
  }
  const bind =
    th(a, 'field') ??
    a.path ??
    (/^(s|sx|html|nested|stripes):/.test(n) || tagOf(n)?.[2] ? (a.property ?? a.name ?? a.key) : undefined);
  const val = th(a, 'value');
  if (/^(input|select|textarea|option|button)$/.test(tag) && !/^(password|file)$/.test(type)) {
    if (val !== undefined) {
      out.value = pack(thText(st, val, e));
    } else if (a.value !== undefined && /^\s*[#%]?\{[^{}]+\}\s*$/.test(a.value) && jsfOf(q)) {
      out.value = value(st, a.value.replace(/^\s*[#%]?\{|\}\s*$/g, ''), e);
    } else if (a.value !== undefined) {
      out.value = pack(split(st, a.value, e));
    } else if (/^(checkbox|radio)$/.test(type)) {
      delete out.value;
    } else if (bind !== undefined && !/^(submit|reset)$/.test(type) && tag !== 'button' && tag !== 'option') {
      const p = pathIn(bind.replace(/^[*$]?\{|\}$/g, ''));
      out.value = value(st, (e.obj && !/^\$/.test(bind) ? '*' : '') + p.join('.'), e);
    }
  }
  if (x.ev?.length) {
    o.v = x.ev;
  }
  const tx = th(a, 'text') ?? th(a, 'utext');
  const k = tx !== undefined ? thText(st, tx, e) : nodes(st, under(env, x), e);
  if (/^(submit|reset)$/.test(type) && n.includes(':')) {
    // ボタンの文言は、属性・メッセージのキー・タグの中の文字列のいずれかで指定する
    const t = pack(k.filter((y) => typeof y === 'string' || !y.n));
    out.value = (a.key && st.cx.T(a.key, q, x)) || out.value || t || (type === 'reset' ? 'Reset' : 'Submit');
    k.length = 0;
  } else if (/^(button|a|label)$/.test(tag) && n.includes(':') && !k.length && (a.value || a.label || a.key)) {
    const v = a.value ?? a.label;
    k.push(...((a.key && st.cx.T(a.key, q, x) && [st.cx.T(a.key, q, x)]) || (v ? split(st, v, e) : [])));
    delete out.value;
  }
  // 選択肢を属性で指定する書き方
  const items = a.items ?? a.list ?? a.collection;
  let group = null;
  const fixed = tag !== 'option' && fixedList(a.list ?? a.items);
  if (fixed && tag === 'select') {
    if (a.headerValue) {
      k.unshift({ n: 'option', l: x.l, f, a: { value: a.headerKey || '' }, k: [a.headerValue] });
    }
    k.push(...fixed.map((y) => ({ n: 'option', l: x.l, f, a: { value: y.v }, k: [y.t] })));
  } else if (fixed && /^(radio|checkbox)$/.test(type)) {
    group = fixed.flatMap((y) => [
      { ...o, a: { ...out, value: y.v } },
      { n: 'label', l: x.l, f, k: [y.t, ' '] },
    ]);
  } else if (tag === 'select' && items && !k.length) {
    k.push(option(st, a, items, e, f, x.l));
  } else if (/^(radio|checkbox)$/.test(type) && items && n.includes(':')) {
    const { a: one, k: name } = option(st, a, items, e, f, x.l);
    group = [
      { ...o, r: 1, a: { ...out, ...one } },
      { n: 'label', l: x.l, f, r: 1, k: name },
    ];
  }
  if (Object.keys(out).length) {
    o.a = out;
  }
  if (tag === 'label' && n.includes(':') && a.path) {
    out.for = a.path;
  }
  if (k.length) {
    o.k = k;
  }
  // Struts 2 のタグは、項目名を一緒に表示する
  if (/^s:/.test(n)) {
    const lb = (fd || n === 's:label') && (a.label || a.key) ? fd?.lb || a.label || st.cx.T(a.key, q, x) || a.key : '';
    return struts(group ? { n: 'span', l: x.l, f, k: group } : o, { lb, type, rows: env.rows, l: x.l, f });
  }
  return group || [o];
}
/** Struts 2 の入力欄とボタン。rows の場合は、フォームの表の1行にする。 */
function struts(o, { lb, type, rows, l, f }) {
  const el = (n, k, x = {}) => ({ n, l, f, ...x, k });
  const box = type === 'checkbox' && o.n === 'input';
  if (!rows) {
    const t = el('label', [lb, ' '], { c: 'label' });
    return !lb ? [o] : box ? [o, t] : [t, o];
  }
  if (/^(submit|reset)$/.test(type) || o.n === 'button') {
    return [el('tr', [el('td', [o], { a: { colspan: '2', align: 'right' } })])];
  }
  if (!/^(input|select|textarea|label|span)$/.test(o.n)) {
    return [o];
  }
  const t = lb ? [el('label', [box ? lb : `${lb}:`], { c: box ? 'checkboxLabel' : 'label' })] : [];
  return [
    el('tr', box ? [el('td', [o, ...t], { a: { colspan: '2' } })] : [el('td', t, { c: 'tdLabel' }), el('td', [o])]),
  ];
}
/** 一覧から作る選択肢の、見本の1件。 */
export function option(st, a, items, e, f, l) {
  const from = pathIn(items);
  const col = a.itemLabel ?? a.listValue ?? a.labelProperty ?? a.label ?? a.property ?? '';
  const v = value(st, [...from, ...(col ? [col] : [])].join('.'), { ...e, obj: null });
  return { n: 'option', l, f, r: 1, a: { value: v }, k: [v] };
}
