// 画面の再現に使用する情報。画面ごとの要素の木と、スタイルを求める。
import ts from 'typescript';
import { Frame, evaluator } from './evaluate.js';
import { expander } from './expand.js';
import { tabStates } from './tabs.js';
import { Obj, Unk, plain } from './values.js';

/** 1画面の要素の数と、評価する式の数の上限。 */
const MAX = 6000;
const STEPS = 400000;

/** API の呼び出しの箇所を記録する（この情報は、リクエストの項目を求めた後に削除される）。 */
export function recordRequests(cx) {
  cx.apiAt = new Map();
  for (const h of cx.http) {
    if (h.node && h.u.length && !cx.apiAt.has(h.node)) {
      cx.apiAt.set(h.node, { m: h.m, u: h.u[0] });
    }
  }
}

export function buildScreens(cx) {
  const { sfc, vpath, nodes, errors, onProgress } = cx;
  const x = evaluator(cx);
  x.used = new Set();
  x.max = MAX;
  x.limit = STEPS;
  const files = [];
  const no = new Map();
  x.fileNo = (vf) => {
    if (!no.has(vf)) {
      no.set(vf, files.length);
      files.push(vpath(vf));
    }
    return no.get(vf);
  };
  x.scope = (vf) => x.fileNo(vf);
  const ex = expander(cx, x);
  const list = {};
  const pages = nodes.filter((n) => n.k === 'page' && sfc.has(n.f + '.ts'));
  let done = 0;
  for (const n of pages) {
    onProgress('front-screen', Math.round((done++ / pages.length) * 100));
    try {
      list[n.id] = screenOf(cx, x, ex, n);
    } catch (e) {
      errors.push({ f: n.f, m: '画面の再現: ' + String(e.message || e), l: 1 });
    }
  }
  const styles = [...sfc]
    .filter(([vf, g]) => no.has(vf) && g.styles.length)
    .map(([vf, g]) => ({ i: no.get(vf), l: g.styles }));
  return { list, files, styles, css: globalStyles(cx, x), ui: uiSettings(cx, x) };
}

/** 画面が属するプロジェクトの、最上位の部品（app.vue・App.vue）。 */
function appOf(cx, vf) {
  const { sfc, rootOf } = cx;
  const r = rootOf(vf);
  const p = r.app ? r.app + '/' : '';
  return [`${p}app.vue.ts`, `${p}App.vue.ts`, `${r.base ? r.base + '/' : ''}app.vue.ts`].find((f) => sfc.has(f));
}

function screenOf(cx, x, ex, n) {
  const { sfc } = cx;
  const vf = n.f + '.ts';
  const meta = pageMeta(cx, x, vf);
  const os = [];
  const ids = new Map();
  Object.assign(x, { chains: [], groups: [], steps: 0, depth: 0, count: 0, over: false, route: routeOf(n, meta) });
  x.origins = (l) => {
    const o = l
      .filter(
        (z, i) => l.findIndex((y) => y.k === z.k && y.u === z.u && y.t === z.t && y.p.join() === z.p.join()) === i,
      )
      .slice(0, 4)
      .map((z) => {
        const k = JSON.stringify([z.k, z.m, z.u, z.t, z.p]);
        if (!ids.has(k)) {
          ids.set(k, os.length);
          os.push({ k: z.k, ...(z.u ? { m: z.m, u: z.u } : {}), ...(z.t ? { t: z.t } : {}), p: z.p });
        }
        return ids.get(k);
      });
    return o;
  };
  const layout = plain(meta.get('layout'));
  x.layoutOf = (name) => {
    const r = cx.rootOf(vf);
    const s = String(plain(name) ?? layout ?? 'default');
    return meta.get('layout') === false ? null : [`${r.app}/layouts/${s}.vue.ts`].find((f) => sfc.has(f));
  };
  const env = { vf, f: null, inst: null, lab: [], row: null, d: 0, page: null };
  let shown = false;
  const page = (e) => {
    shown = true;
    // 全画面に共通する部分（ヘッダーなど）と区別するため、画面の部分に印を付ける
    return ex.component(vf, new Map(), {}, e).map((n) => (n?.n ? { ...n, pg: 1 } : n));
  };
  const app = appOf(cx, vf);
  let k = app && app !== vf ? ex.component(app, new Map(), {}, { ...env, vf: app, page }) : [];
  // 認証の判定などで画面の部分に到達しない場合は、画面だけを表示する
  if (!shown || !k.length) {
    k = page(env);
  }
  const html = app ? htmlAttrs(cx, x, app) : {};
  // すべての分岐が表示されない場合は、入力欄のある分岐を表示する
  const t = tabStates(x);
  const w = x.chains.map(({ or, t: _, ...g }) => (g.d < 0 && or !== undefined ? { ...g, d: or } : g));
  return {
    k,
    o: os,
    w,
    ...(t.length ? { t } : {}),
    ...(Object.keys(html).length ? { html } : {}),
    ...(x.over ? { over: 1 } : {}),
  };
}

function routeOf(n, meta) {
  const params = new Obj();
  for (const m of (n.route || '').matchAll(/:(\w+)/g)) {
    params.m.set(m[1], new Unk([{ k: 'url', t: m[1], p: [] }]));
  }
  // クエリーは、画面の中の操作でも変わる
  const query = new Obj();
  query.state = true;
  return new Obj([
    ['path', n.route || '/'],
    ['fullPath', n.route || '/'],
    ['params', params],
    ['query', query],
    ['hash', ''],
    ['name', undefined],
    ['meta', meta],
  ]);
}

/** 部品の中の、指定した名前の関数の呼び出し。 */
function callsIn(sf, name, end = Infinity) {
  const out = [];
  const w = (n) => {
    if (n.pos > end) {
      return;
    }
    if (ts.isCallExpression(n) && n.expression.getText(sf) === name) {
      out.push(n);
    }
    ts.forEachChild(n, w);
  };
  w(sf);
  return out;
}

function pageMeta(cx, x, vf) {
  const sf = cx.prog.getSourceFile(vf);
  const c = callsIn(sf, 'definePageMeta', cx.sfc.get(vf).segs.tplStart)[0];
  const v = c?.arguments[0] && x.ev(c.arguments[0], new Frame(sf, null, null));
  return v instanceof Obj ? v : new Obj();
}

/** <html> の属性。Nuxt の設定と useHead の指定を使用する。 */
function htmlAttrs(cx, x, app) {
  const { prog, rootOf } = cx;
  const o = {};
  const put = (v) => {
    v = x.plainRef(v);
    if (v instanceof Obj) {
      for (const k of v.m.keys()) {
        const w = plain(x.prop(v, k));
        if (typeof w === 'string') {
          o[k] = w;
        }
      }
    }
  };
  const conf = configOf(cx, x, rootOf(app).base);
  put(['app', 'head', 'htmlAttrs'].reduce((v, k) => x.prop(v, k), conf));
  const sf = prog.getSourceFile(app);
  for (const c of callsIn(sf, 'useHead', cx.sfc.get(app).segs.tplStart)) {
    const { inst } = x.appInst || { inst: null };
    let v = x.ev(c.arguments[0], new Frame(sf, null, inst || { props: new Obj(), slots: {}, vf: app }));
    v = x.plainRef(v);
    put(x.prop(v?.node ? x.call(v, []) : v, 'htmlAttrs'));
  }
  return o;
}

/** nuxt.config の内容。 */
function configOf(cx, x, base) {
  const f = [...cx.src.keys()].find((p) => p.replace(/\/?nuxt\.config\.\w+$/, '') === base && /nuxt\.config\./.test(p));
  const sf = f && cx.prog.getSourceFile(f);
  const e = sf?.statements.find((s) => ts.isExportAssignment(s))?.expression;
  if (!e) {
    return undefined;
  }
  return x.ev(ts.isCallExpression(e) ? e.arguments[0] : e, new Frame(sf, null, null));
}

/** すべての画面に適用するスタイルの、ファイルの一覧（読み込む順）。 */
function globalStyles(cx, x) {
  const { nuxt, rootOf, prog, files2 } = cx;
  const out = [];
  const add = (spec, from) => {
    if (typeof spec !== 'string') {
      return;
    }
    const r = rootOf(from);
    const p = /^[~@]\//.test(spec)
      ? `${r.app ? r.app + '/' : ''}${spec.slice(2)}`
      : spec.startsWith('.')
        ? join(from.replace(/[^/]*$/, ''), spec)
        : `node_modules/${spec}`;
    if (!out.includes(p)) {
      out.push(p);
    }
  };
  for (const base of nuxt) {
    const v = x.plainRef(x.prop(configOf(cx, x, base), 'css'));
    (Array.isArray(v) ? v : []).forEach((s) => add(plain(s), `${base ? base + '/' : ''}nuxt.config.ts`));
  }
  for (const f of files2) {
    for (const s of prog.getSourceFile(f.fileName).statements) {
      if (ts.isImportDeclaration(s) && !s.importClause && /\.(css|scss|sass|less)$/.test(s.moduleSpecifier.text)) {
        add(s.moduleSpecifier.text, f.fileName);
      }
    }
  }
  return out;
}
function join(dir, spec) {
  const o = [];
  for (const s of (dir + spec).split('/')) {
    if (s === '..') {
      o.pop();
    } else if (s && s !== '.') {
      o.push(s);
    }
  }
  return o.join('/');
}

/** 部品のライブラリーの設定（Vuetify のテーマの色と、部品の既定値）。 */
function uiSettings(cx, x) {
  for (const f of cx.files2) {
    if (!/createVuetify\(|defineVuetifyConfiguration\(/.test(f.text)) {
      continue;
    }
    const c = [...callsIn(f, 'createVuetify'), ...callsIn(f, 'defineVuetifyConfiguration')][0];
    const v = c?.arguments[0] && x.ev(c.arguments[0], new Frame(f, null, null));
    if (!(v instanceof Obj)) {
      continue;
    }
    x.steps = 0;
    const theme = x.prop(v, 'theme');
    const name = String(plain(x.prop(theme, 'defaultTheme')) ?? 'light');
    const colors = x.plainRef(x.prop(x.prop(x.prop(theme, 'themes'), name), 'colors'));
    const defaults = x.plainRef(x.prop(v, 'defaults'));
    return { colors: simple(x, colors), defaults: simple(x, defaults) };
  }
  return {};
}
function simple(x, v, d = 0) {
  const o = {};
  if (v instanceof Obj && d < 3) {
    for (const k of v.m.keys()) {
      const w = x.plainRef(x.prop(v, k));
      const p = w instanceof Obj ? simple(x, w, d + 1) : plain(w);
      if (p !== undefined && (typeof p !== 'object' || w instanceof Obj)) {
        o[k] = p;
      }
    }
  }
  return o;
}
