// HTML・JSP・Thymeleaf の画面を、画面の再現に使用する要素の木に変換する。形式は src/front/screen/index.js の結果と同じ。

const SKIP =
  /^(script|noscript|style|link|meta|base|title|head|c:set|c:remove|fmt:set\w*|fmt:bundle|jsp:(use|set)\w*|s:set|s:push|form:errors|s:(fielderror|actionerror|actionmessage|head|token)|html:(errors|messages|base)|tiles:\w+|sitemesh:\w+)$/i;
const LOOP = /^(c:foreach|c:fortokens|s:iterator|logic:iterate|ui:repeat|display:table)$/i;
const WHEN = /^(c:if|c:when|s:if|s:elseif|logic:\w+|sec:authorize|stripes:layout-render)$/i;
const ELSE = /^(c:otherwise|s:else)$/i;
const VALUE = /^(c:out|s:property|bean:write|fmt:format\w+|jsp:getproperty|display:column)$/i;
const MESSAGE = /^(bean:message|fmt:message|spring:message|s:text)$/i;
const MAX = 6000;
/** 普段の画面には表示されない条件（エラーの表示と、データがない場合の表示）か。 */
const rare = (t) =>
  /err|エラー|fail|invalid/i.test(t) ||
  /\bempty\s|isEmpty\(|==\s*null|(size\(\)|length|length\(\w+\))\s*(==|eq)\s*0/i.test(
    t.replace(/(\bnot|!)\s*(empty\s|#?\w+\.isEmpty\()/g, ' '),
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
  for (const q of P.values()) {
    if (idx.get(q.id)?.k !== 'page') {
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

/** 式の中の、項目を表す部分（lot.lotNo など）。 */
export function pathIn(e) {
  const s = e
    .replace(/#?\w+[:.]\w+\(/g, '(')
    .replace(/\b(empty|not|and|or|eq|ne|lt|gt|le|ge|null|true|false|new)\b/g, ' ')
    .replace(/'[^']*'|"[^"]*"/g, ' ');
  const l = [...s.matchAll(/[A-Za-z_][\w]*(?:\??\.[A-Za-z_]\w*|\[[^\]]*\])*/g)].map((m) => m[0]);
  const x = l.find((y) => /[.[]/.test(y)) || l[0];
  return x ? x.replace(/\[(\w+)\]|\[[^\]]*\]/g, (z, k) => (k && !/^\d+$/.test(k) ? '.' + k : '')).split(/\??\./) : [];
}

function pageOf(cx, q, fileNo) {
  const os = [];
  const ids = new Map();
  const st = { cx, fileNo, os, ids, chains: [], count: 0, css: new Set(), style: [], over: false };
  const kids = childrenOf(q);
  const top = kids.get(null) || [];
  const html = top.find((x) => /^(html|html:html)$/i.test(x.n || ''));
  // レイアウトの指定（Thymeleaf の layout:decorate）がある場合は、レイアウトの中に画面の部分を配置する
  const deco = html && attr(html.a, 'layout:decorate', 'layout:decorator', 'data-layout-decorate');
  const env = { q, kids, vars: new Map(), obj: null, d: 0, parts: null };
  let base = env;
  const lay = deco && templateOf(cx, deco, q);
  if (lay) {
    const parts = new Map();
    for (const x of q.els) {
      const f = x.n && attr(x.a, 'layout:fragment', 'data-layout-fragment');
      if (f) {
        parts.set(f, { x, env });
      }
    }
    head(st, q);
    base = { ...env, q: lay.q, kids: childrenOf(lay.q), parts };
  }
  head(st, base.q);
  const root = base.kids.get(null) || [];
  const h = root.find((x) => /^(html|html:html)$/i.test(x.n || ''));
  const inHtml = h ? base.kids.get(h) || [] : root;
  const body = inHtml.find((x) => /^body$/i.test(x.n || ''));
  const k = nodes(st, body ? base.kids.get(body) || [] : inHtml, base);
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
const visible = (n) =>
  typeof n === 'string' || !n.n || /^(input|img|table|button|select|textarea)$/i.test(n.n) || (n.k || []).some(visible);
const clean = (v) =>
  String(v)
    .replace(/\{[^}]*\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** 要素ごとの、直下の要素の一覧。 */
function childrenOf(q) {
  if (!q.kids) {
    q.kids = new Map();
    for (const x of q.els) {
      (q.kids.get(x.up) || q.kids.set(x.up, []).get(x.up)).push(x);
    }
  }
  return q.kids;
}

/** スタイルの指定を集める。href はファイルを特定する前の URL。 */
function head(st, q) {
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

/** テンプレートの指定（~{fragments/header :: menu} など）に対応する画面と、その中の部分の名前。 */
function templateOf(cx, v, from) {
  const m = /^\s*(?:~\{)?\s*([^:}]*?)\s*(?:::\s*([\s\S]*?))?\s*\}?\s*$/.exec(v);
  const u = (m?.[1] || '').replace(/['"]/g, '');
  const name = (m?.[2] || '').replace(/\s*\([\s\S]*$/, '').replace(/['"]/g, '');
  const p = !u || u === 'this' ? from.f.path : cx.findPage(/\.\w+$/.test(u) ? u : u + '.html', from.f.path);
  const q = p && cx.P.get(p);
  return q ? { q, name } : null;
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
  if (ELSE.test(n)) {
    return { t: 'それ以外' };
  }
  if (WHEN.test(n)) {
    const t =
      a.test ??
      a.access ??
      `${n.replace(/^\w+:/, '')} ${a.name || ''}${a.property ? '.' + a.property : ''} ${a.value || ''}`;
    return { t: bare(t), start: n !== 's:elseif' };
  }
  const i = th(a, 'if');
  const u = th(a, 'unless');
  const c = th(a, 'case');
  if (i !== undefined || u !== undefined) {
    return { t: i !== undefined ? bare(i) : `${bare(u)} 以外`, start: true };
  }
  return c !== undefined ? { t: c === '*' ? 'それ以外' : bare(c) } : null;
}

/** 文字と式が混在する文字列を、文字と値に分ける。 */
function split(st, s, env) {
  const o = [];
  let p = 0;
  for (const m of s.matchAll(/#\{([^{}]*)\}|\[?[[(]?\{([^{}]*)\}[\])]?\]?/g)) {
    if (m.index > p) {
      o.push(s.slice(p, m.index));
    }
    p = m.index + m[0].length;
    if (m[1] !== undefined) {
      const k = m[1].replace(/\(.*\)$/, '').trim();
      o.push(st.cx.T(k) || k);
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

/** サーバーから渡される値。取得元は、値の名前と、画面を表示する API から求める。 */
function value(st, e, env) {
  const x = e.replace(/^@/, '').trim();
  const p = pathIn(x);
  const v = env.vars.get(p[0]);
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
  const l = split(st, s.replace(/^\|([\s\S]*)\|$/, '$1'), env);
  if (/^\|/.test(s)) {
    return l;
  }
  if (/\}\s*\?|\?\s*[#$]?\{/.test(s)) {
    return l.filter((x) => typeof x !== 'string').slice(0, 1);
  }
  return l
    .map((x) => (typeof x === 'string' ? [...x.matchAll(/'([^']*)'/g)].map((m) => m[1]).join('') : x))
    .filter((x) => x !== '');
}
const pack = (l) => (l.length === 1 ? l[0] : l.length ? { x: l } : '');

function element(st, x, n, env) {
  const { cx } = st;
  const { q } = env;
  const a = x.a;
  const kids = () => nodes(st, env.kids.get(x) || [], env);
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
  // 一覧の繰り返しは、見本の1行だけを表示する
  const each = th(a, 'each');
  if (LOOP.test(n) || each) {
    const m = /^\s*(\w+)\s*(?:,\s*\w+\s*)?:\s*([\s\S]*)$/.exec(each || '');
    const name = m?.[1] || a.var || a.id;
    const items = m?.[2] || a.items || a.value || a.name || a.list || '';
    const vars = new Map(env.vars);
    const from = pathIn(items);
    if (name && from.length) {
      vars.set(name, vars.get(from[0]) ? [...vars.get(from[0]), ...from.slice(1)] : from);
    }
    const e = { ...env, vars };
    if (!each) {
      return nodes(st, env.kids.get(x) || [], e).map((c) => (c.n ? { ...c, r: 1 } : c));
    }
    return plain(st, x, n, e).map((c) => (c.n ? { ...c, r: 1 } : c));
  }
  if (MESSAGE.test(n)) {
    const t = q.msgOf(x);
    return t ? [t] : [];
  }
  if (VALUE.test(n)) {
    const v = a.value ?? [a.name, a.property].filter(Boolean).join('.');
    return v ? split(st, /\{/.test(v) || n === 'c:out' ? v : `{${v}}`, env) : [];
  }
  if (
    /^(c|s|logic|th|jsp|fmt|spring|sec|stripes|ui|layout|f):/.test(n) &&
    !/^(s|stripes):(\w*field|\w+area|select|check\w*|radio\w*|password|hidden|file|submit|form|a|link|text|button|reset|label|date\w+)$/.test(
      n,
    )
  ) {
    return kids();
  }
  return plain(st, x, n, env);
}

/** 別のファイルを読み込む指定。{ v：指定、whole：要素自体を置き換えるか } を返す。 */
function includeOf(cx, x, n, env) {
  const a = x.a;
  const v =
    n === 'jsp:directive.include'
      ? a.file
      : n === 'jsp:include'
        ? a.page
        : /^(s:include|c:import)$/.test(n)
          ? a.value || a.url
          : n === 'ui:include'
            ? a.src
            : null;
  if (v) {
    const p = cx.findPage(v, env.q.f.path);
    return p && cx.P.has(p) ? { q: cx.P.get(p), name: '', whole: true } : { q: null, whole: true };
  }
  for (const k of ['replace', 'insert', 'include']) {
    const t = th(a, k);
    if (t) {
      const r = templateOf(cx, t, env.q);
      return { ...(r || { q: null }), whole: k === 'replace' };
    }
  }
  return null;
}
function included(st, x, inc, env) {
  let k = [];
  if (inc.q && env.d < 6) {
    const kids = childrenOf(inc.q);
    const e = { ...env, q: inc.q, kids, d: env.d + 1 };
    head(st, inc.q);
    if (inc.name) {
      const id = inc.name.replace(/^#/, '');
      const f = inc.q.els.find(
        (y) =>
          y.n &&
          ((th(y.a, 'fragment') || '').replace(/\s*\(.*$/, '') === inc.name || y.a.id === id || y.n === inc.name),
      );
      k = f ? element(st, f, f.n.toLowerCase(), e) : [];
    } else {
      const down = (l) => {
        const b = l.find((y) => /^(html|html:html|body)$/i.test(y.n || ''));
        return b ? down(kids.get(b) || []) : l;
      };
      k = nodes(st, down(kids.get(null) || []), e);
    }
  }
  if (inc.whole) {
    return k;
  }
  return [
    { n: x.n.toLowerCase(), l: x.l, f: st.fileNo(env.q.f.path), ...(x.a.class ? { c: clean(x.a.class) } : {}), k },
  ];
}

/** 独自のタグに対応する、HTML の要素の名前と種類。 */
const TAGS = [
  [/^(form|sf|html|s|stripes):form$/, 'form'],
  [/:(textarea)$/, 'textarea'],
  [/:(select|combobox|doubleselect)$/, 'select'],
  [/:(option)$/, 'option'],
  [/:(checkbox|checkboxes|checkboxlist|multibox)$/, 'input', 'checkbox'],
  [/:(radio|radiobutton|radiobuttons)$/, 'input', 'radio'],
  [/:(submit|image)$/, 'input', 'submit'],
  [/:(reset)$/, 'input', 'reset'],
  [/:(button)$/, 'button'],
  [/:(password)$/, 'input', 'password'],
  [/:(file)$/, 'input', 'file'],
  [/:(hidden)$/, 'input', 'hidden'],
  [/:(textfield|input|text|datetimepicker|datefield)$/, 'input', 'text'],
  [/:(label)$/, 'label'],
  [/^(s:a|html:link|stripes:link|link:to|h:link)$/, 'a'],
  [/^html:html$/, 'div'],
  [/^html:img$/, 'img'],
];

function plain(st, x, n, env) {
  const { q } = env;
  const a = x.a;
  let tag = n;
  let type = n === 'input' ? (a.type || 'text').toLowerCase() : '';
  if (n.includes(':')) {
    const t = TAGS.find(([re]) => re.test(n));
    if (!t) {
      return nodes(st, env.kids.get(x) || [], env);
    }
    [, tag, type = ''] = t;
  }
  if (type === 'hidden') {
    return [];
  }
  const f = st.fileNo(q.f.path);
  const o = { n: tag, l: x.l, f };
  const obj = th(a, 'object') ?? (/^(form|sf):form$/.test(n) ? (a.modelAttribute ?? a.commandName) : undefined);
  let e = env;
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
  // 入力欄の項目名と、最初に表示する値
  const fd = q.fields.find((z) => z.x === x);
  if (fd) {
    o.i = { t: fd.lb || '', m: [`${q.f.path}:${x.l}`], ...(a.required !== undefined ? { q: 1 } : {}) };
  }
  const bind = th(a, 'field') ?? a.path ?? (/^(s|html|stripes):/.test(n) ? (a.property ?? a.name) : undefined);
  const val = th(a, 'value');
  if (/^(input|select|textarea|option|button)$/.test(tag) && !/^(password|file)$/.test(type)) {
    if (val !== undefined) {
      out.value = pack(thText(st, val, e));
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
  const k = tx !== undefined ? thText(st, tx, e) : nodes(st, env.kids.get(x) || [], e);
  // 選択肢を属性で指定する書き方
  const items = a.items ?? a.list;
  if (tag === 'select' && items && !k.length) {
    k.push(option(st, a, items, e, f, x.l));
  } else if (/:(checkboxes|radiobuttons|checkboxlist|radio)$/.test(n) && items) {
    k.push(option(st, a, items, e, f, x.l));
  } else if (/:options$/.test(n)) {
    return items ? [option(st, a, items, e, f, x.l)] : [];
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
  // 項目名を属性で指定する Struts のタグは、項目名を一緒に表示する
  const lb = /^s:/.test(n) && fd && (a.label || a.key);
  return lb ? [{ n: 'label', l: x.l, f, c: 'label', k: [fd.lb, ' '] }, o] : [o];
}
/** 一覧から作る選択肢の、見本の1件。 */
function option(st, a, items, e, f, l) {
  const from = pathIn(items);
  const col = a.itemLabel ?? a.listValue ?? a.property ?? '';
  const v = value(st, [...from, ...(col ? [col] : [])].join('.'), { ...e, obj: null });
  return { n: 'option', l, f, r: 1, a: { value: v }, k: [v] };
}
