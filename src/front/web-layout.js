// JSP・Thymeleaf・JSF の画面の、共通のレイアウト・読み込むファイル・タグファイルの展開。画面の再現に使用する。
import { pathIn } from './web-path.js';
import { bodyOf, childrenOf, clean, head, pack, under } from './web-screen.js';
import { tagField, tagLabel, tagPage } from './web-tags.js';

const MAX_DEPTH = 8;
const attr = (a, ...names) => names.map((n) => a[n]).find((v) => v !== undefined);
const th = (a, n) => attr(a, 'th:' + n, 'data-th-' + n);
const strings = (l) => l.filter((x) => typeof x === 'string' || !x.n);

/** 別の画面の内容を、env の値を使用して展開する。 */
function contents(st, q, env, o = {}) {
  if (env.d >= MAX_DEPTH) {
    return [];
  }
  const e = { ...env, ...o, q, kids: childrenOf(q), d: env.d + 1 };
  head(st, q);
  return st.nodes(st, bodyOf(e).l, e);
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
const pageAt = (cx, u, from) => {
  const p = u && /\.\w+$/.test(u) && cx.findPage(u, from);
  return (p && cx.P.get(p)) || null;
};

// ---------- 共通のレイアウト

/** 画面を配置するレイアウト。レイアウトがない場合は、env をそのまま返す。 */
export function layouts(st, q, env) {
  return decorated(st, q, env) || composed(st, q, env) || tiled(st, q, env) || meshed(st, q, env) || env;
}
/** レイアウトの画面の中で、画面の内容を配置する環境。 */
function within(st, q, env, ins, o = {}) {
  head(st, q);
  return { ...env, ...o, q, kids: childrenOf(q), ins, d: env.d + 1 };
}

/** Thymeleaf の layout:decorate。 */
function decorated(st, q, env) {
  const html = (env.kids.get(null) || []).find((x) => /^html$/i.test(x.n || ''));
  const v = html && attr(html.a, 'layout:decorate', 'layout:decorator', 'data-layout-decorate');
  const lay = v && templateOf(st.cx, v, q);
  if (!lay) {
    return null;
  }
  const parts = new Map();
  for (const x of q.els) {
    const f = x.n && attr(x.a, 'layout:fragment', 'data-layout-fragment');
    if (f) {
      parts.set(f, { x, env });
    }
  }
  return within(st, lay.q, env, env.ins, { parts });
}

/** JSF の ui:composition と ui:define。 */
function composed(st, q, env) {
  const x = q.els.find((y) => /^ui:(composition|decorate)$/i.test(y.n || '') && y.a.template);
  const t = x && pageAt(st.cx, x.a.template, q.f.path);
  if (!t || env.d >= MAX_DEPTH) {
    return null;
  }
  const ins = new Map(env.ins);
  const lits = new Map(env.lits);
  for (const y of env.kids.get(x) || []) {
    if (/^ui:define$/i.test(y.n || '')) {
      const { ins: outer } = env;
      ins.set(y.a.name, () => st.nodes(st, under(env, y), { ...env, ins: outer }));
    } else if (/^ui:param$/i.test(y.n || '')) {
      lits.set(y.a.name, pack(st.split(st, y.a.value || '', env)));
    }
  }
  const e = within(st, t, env, ins, { lits });
  return composed(st, t, e) || e;
}

/** Tiles の定義の、継承した内容を含む一覧。 */
function definitions(cx) {
  if (!cx.tdefs) {
    const { tiles } = cx.conf;
    cx.tdefs = new Map();
    for (const [n, d] of tiles || []) {
      let u;
      const put = {};
      for (let t = d, g = 0; t && g < 8; t = tiles.get(t.ex), g++) {
        u ??= t.u;
        for (const [k, v] of Object.entries(t.put || {})) {
          put[k] ??= v;
        }
      }
      cx.tdefs.set(n, { u, put });
    }
  }
  return cx.tdefs;
}
/** Tiles の定義で、本文以外の位置（ヘッダー・メニューなど）に配置する画面のファイル。 */
export function sharedTiles(cx) {
  const main = /body|content|main/i;
  const s = new Set();
  for (const { put } of definitions(cx).values()) {
    const l = Object.entries(put);
    if (l.some(([k]) => main.test(k))) {
      l.filter(([k, v]) => !main.test(k) && /\.\w+$/.test(v)).forEach(([, v]) => s.add('f:' + cx.findPage(v)));
    }
  }
  return s;
}
/** Tiles の属性の値（画面のファイル・別の定義・文字列）の内容。 */
function tileValue(st, v, env) {
  const { cx } = st;
  const q = pageAt(cx, v, env.q.f.path);
  if (q) {
    return () => contents(st, q, env);
  }
  const d = definitions(cx).get(v);
  if (d) {
    return () => tilesOf(st, d, env);
  }
  return () => (v ? [cx.T(v, env.q) || v] : []);
}
function tilesOf(st, d, env, more = new Map()) {
  const q = pageAt(st.cx, d.u, env.q.f.path);
  if (!q) {
    return [];
  }
  const ins = new Map(Object.entries(d.put).map(([k, v]) => [k, tileValue(st, v, env)]));
  more.forEach((v, k) => ins.set(k, v));
  return contents(st, q, env, { ins });
}
function tiled(st, q, env) {
  const { cx } = st;
  const d = [...definitions(cx).values()].find(
    (x) => x.u && Object.values(x.put).some((v) => /\.\w+$/.test(v) && cx.findPage(v) === q.f.path),
  );
  const t = d && pageAt(cx, d.u);
  if (!t || t === q) {
    return null;
  }
  return within(st, t, env, new Map(Object.entries(d.put).map(([k, v]) => [k, tileValue(st, v, env)])));
}

/** SiteMesh のデコレーター。 */
function meshed(st, q, env) {
  const { cx } = st;
  const l = cx.conf.decor || [];
  if (!l.length || !/\.(jsp|html?|ftl)$/i.test(q.f.path)) {
    return null;
  }
  const path = cx.root(q.f.path);
  const pages = l.map((d) => pageAt(cx, d.u));
  if (pages.includes(q)) {
    return null;
  }
  const hit = (p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(path);
  const i = l.findIndex((d) => d.p.some(hit));
  if (i < 0 || !pages[i]) {
    return null;
  }
  const ti = q.els.find((x) => /^title$/i.test(x.n || ''));
  const ins = new Map([
    ['body', () => st.nodes(st, bodyOf(env).l, env)],
    ['title', () => (ti ? strings(st.nodes(st, env.kids.get(ti) || [], env)) : [])],
  ]);
  return within(st, pages[i], env, ins);
}

// ---------- レイアウトの中の、内容を配置する位置

/** レイアウトの中の、画面の内容を配置するタグ。 */
export function insertOf(st, x, n, env) {
  const a = x.a;
  const kids = () => st.nodes(st, under(env, x), env);
  const put = (k) => env.ins.get(k)?.() ?? null;
  switch (n) {
    case 'jsp:dobody':
      return put('#body') || [];
    case 'jsp:invoke':
      return put(a.fragment) || [];
    case 'jsp:body':
      return kids();
    case 'ui:insert':
      return (a.name && put(a.name)) || kids();
    case 'stripes:layout-component':
      return put(a.name) || kids();
    case 'decorator:body':
      return put('body') || [];
    case 'decorator:title':
      return put('title') || (a.default ? [a.default] : []);
    case 'sitemesh:write':
    case 'decorator:getproperty':
    case 'page:applydecorator':
      return n === 'page:applydecorator' ? kids() : put(a.property) || [];
    case 'tiles:insertattribute':
    case 'tiles:getasstring':
    case 'tiles:get':
      return put(a.name) || kids();
    case 'tiles:insertdefinition':
    case 'tiles:inserttemplate':
    case 'tiles:insert':
      return tilesTag(st, x, env, put);
    case 'stripes:layout-render': {
      const q = pageAt(st.cx, a.name, env.q.f.path);
      return q
        ? contents(st, q, env, { ins: parts(st, x, env, /^stripes:layout-component$/), lits: litsOf(st, a, env).lits })
        : kids();
    }
    default:
      return null;
  }
}
/** 子のタグで指定した、名前の付いた内容。 */
function parts(st, x, env, re) {
  const m = new Map();
  for (const y of under(env, x)) {
    if (re.test((y.n || '').toLowerCase()) && y.a.name) {
      const v = y.a.value ?? y.a.content;
      m.set(y.a.name, v !== undefined ? tileValue(st, v, env) : () => st.nodes(st, under(env, y), env));
    }
  }
  return m;
}
function tilesTag(st, x, env, put) {
  const { a } = x;
  if (a.attribute || (a.name && env.ins.has(a.name) && !a.definition)) {
    return put(a.attribute || a.name) || [];
  }
  const more = parts(st, x, env, /^tiles:put(attribute)?$/);
  const u = a.template || a.page || a.component;
  const d = u ? { u, put: {} } : definitions(st.cx).get(a.definition || a.name);
  return d ? tilesOf(st, d, env, more) : [];
}

// ---------- タグファイル

/** タグの属性の値。1つの式だけの場合は、値の取得元を引き継ぐ。 */
function litsOf(st, a, env) {
  const vars = new Map();
  const lits = new Map();
  for (const [k, v] of Object.entries(a)) {
    const m = /^\s*[$#]?\{([^{}]+)\}\s*$/.exec(v);
    const p = m ? pathIn(m[1]) : [];
    if (p.length && !env.lits.has(p[0]) && !/[=<>?]/.test(m[1])) {
      vars.set(k, env.vars.has(p[0]) ? [...env.vars.get(p[0]), ...p.slice(1)] : p);
    } else {
      lits.set(k, pack(st.split(st, v, env)));
    }
  }
  return { vars, lits };
}

/** タグファイル（WEB-INF/tags の .tag）を展開する。 */
export function tagFile(st, x, n, env) {
  const q = tagPage(st.cx, env.q, x.n);
  if (!q) {
    return null;
  }
  const { vars, lits } = litsOf(st, x.a, env);
  for (const k of q.h.tags.attrs) {
    if (!vars.has(k) && !lits.has(k)) {
      lits.set(k, '');
    }
  }
  const ins = parts(st, x, env, /^jsp:attribute$/);
  ins.set('#body', () => st.nodes(st, under(env, x), env));
  // 入力欄の位置は、画面でタグを使用している箇所とする
  const use = env.use || { f: env.q.f.path, l: x.l };
  const lb = tagLabel((k) => lits.get(k));
  const field = (y) => {
    const z = q.fields.find((w) => w.x === y);
    return z && { ...tagField(q, z, lb), ...use };
  };
  return contents(st, q, env, { vars, lits, ins, field, use, parts: null });
}

// ---------- FreeMarker のマクロ

/** タグに対応する、FreeMarker のマクロの定義と、定義したファイルの画面。 */
function macroOf(cx, q, n, d = 0) {
  const [prefix, name] = n.split(':');
  const own = (y) => y.n === 'ftl:macro' && y.a.name === name;
  if (prefix !== 'ftl') {
    const i = q.h.tags.macros.find((y) => y.prefix === prefix);
    const p = i && cx.findPage(i.p, q.f.path);
    const t = p && cx.P.get(p);
    return t && t !== q ? macroOf(cx, t, `ftl:${name}`, d + 1) : null;
  }
  const x = q.els.find(own);
  if (x || d > 4) {
    return x ? { q, x } : null;
  }
  for (const i of q.h.inc) {
    const p = cx.findPage(i.p, q.f.path);
    const t = p && p !== q.f.path && cx.P.get(p);
    const m = t && macroOf(cx, t, n, d + 1);
    if (m) {
      return m;
    }
  }
  return null;
}
/** FreeMarker のマクロを展開する。 */
export function macro(st, x, env) {
  const m = x.n.includes(':') && x.a && env.d < MAX_DEPTH ? macroOf(st.cx, env.q, x.n) : null;
  if (!m) {
    return null;
  }
  // 名前のない引数は、定義の順番で対応付ける
  const names = m.x.a.args.split(' ').filter(Boolean);
  const { vars, lits } = litsOf(
    st,
    Object.fromEntries(Object.entries(x.a).map(([k, v]) => [/^arg\d+$/.test(k) ? names[k.slice(3)] || k : k, v])),
    env,
  );
  for (const k of names) {
    if (!vars.has(k) && !lits.has(k)) {
      lits.set(k, '');
    }
  }
  const ins = new Map(env.ins).set('#body', () => st.nodes(st, under(env, x), env));
  const e = { ...env, q: m.q, kids: childrenOf(m.q), vars, lits, ins, d: env.d + 1, parts: null };
  if (m.q !== env.q) {
    head(st, m.q);
  }
  // 画面全体のレイアウトを定義したマクロは、body の中だけを配置する
  const find = (l, re) => l.find((y) => re.test(y.n || ''));
  const l = under(e, m.x);
  const html = find(l, /^html$/i);
  const body = html && find(under(e, html), /^body$/i);
  return st.nodes(st, body ? under(e, body) : l, e);
}

// ---------- 別のファイルの読み込み

/** 別のファイルを読み込む指定。{ q：読み込む画面、name：画面の中の部分、whole：要素自体を置き換えるか } を返す。 */
export function includeOf(cx, x, n, env) {
  const a = x.a;
  const v =
    n === 'jsp:directive.include'
      ? a.file
      : n === 'jsp:include'
        ? a.page
        : /^(s:include|c:import|stripes:include)$/.test(n)
          ? a.value || a.url
          : /^(ui:include|include)$/.test(n)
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
export function included(st, x, inc, env) {
  let k = [];
  if (inc.q && env.d < MAX_DEPTH) {
    if (inc.name) {
      const e = { ...env, q: inc.q, kids: childrenOf(inc.q), d: env.d + 1 };
      head(st, inc.q);
      const id = inc.name.replace(/^#/, '');
      const f = inc.q.els.find(
        (y) =>
          y.n &&
          ((th(y.a, 'fragment') || '').replace(/\s*\(.*$/, '') === inc.name || y.a.id === id || y.n === inc.name),
      );
      k = f ? st.element(st, f, f.n.toLowerCase(), e) : [];
    } else {
      // jsp:param と c:param で渡す値は、${param.名前} で参照する
      const lits = new Map(env.lits);
      for (const y of under(env, x)) {
        if (/^(jsp|c|s):param$/i.test(y.n || '') && y.a.name && y.a.value !== undefined) {
          lits.set('param.' + y.a.name, pack(st.split(st, y.a.value, env)));
        }
      }
      k = contents(st, inc.q, env, { lits });
    }
  }
  if (inc.whole) {
    return k;
  }
  return [
    { n: x.n.toLowerCase(), l: x.l, f: st.fileNo(env.q.f.path), ...(x.a.class ? { c: clean(x.a.class) } : {}), k },
  ];
}
