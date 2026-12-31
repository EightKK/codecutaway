// 画面の再現に使用する情報の仕上げ。応答を受け取る API を対応付け、スタイルのファイルを加える。

import { ln, walk } from '../common/xml.js';

/** スタイルのファイル1つと、全体の大きさの上限（文字数）。 */
const FILE_MAX = 600_000;
const TOTAL_MAX = 3_000_000;

export function finishScreens(cx) {
  const gwt = cx.GW?.screens;
  if (gwt) {
    hostPages(cx, gwt);
  }
  const s = merge([cx.F2?.screens, cx.W?.screens, gwt]);
  if (!s) {
    return null;
  }
  const { urlEps } = cx;
  const memo = new Map();
  const apis = (m, u) => {
    const k = `${m} ${u}`;
    if (!memo.has(k)) {
      const r = urlEps ? urlEps(u.replace(/\{\?\}/g, '{x}'), m) : [];
      memo.set(
        k,
        r.slice(0, 3).map(([e]) => e.an.id),
      );
    }
    return memo.get(k);
  };
  for (const v of Object.values(s.list)) {
    for (const o of v.o) {
      if (o.u && !o.a) {
        const a = apis(o.m, o.u);
        if (a.length) {
          o.a = a;
        }
      }
    }
  }
  const files = new Map(cx.files.filter((f) => /\.css$/i.test(f.path)).map((f) => [f.path, f.text || '']));
  let total = 0;
  const seen = new Set();
  const out = [];
  const miss = [];
  const add = (p) => {
    if (seen.has(p)) {
      return;
    }
    seen.add(p);
    const t = files.get(p);
    if (t === undefined) {
      miss.push(p);
      return;
    }
    for (const m of t.matchAll(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)/g)) {
      if (/^\.{0,2}\/?[\w-]/.test(m[1]) && !/^https?:|^\/\//.test(m[1])) {
        add(resolvePath(p, m[1]));
      }
    }
    if (t.length < FILE_MAX && total + t.length < TOTAL_MAX) {
      total += t.length;
      out.push({ p, t: bare(t) });
    } else {
      miss.push(p);
    }
  };
  s.css.forEach(add);
  /** HTML・JSP の link の URL に対応するファイル。 */
  const findCss = (u) => {
    const b = '/' + u.replace(/^(\.{0,2}\/)+/, '');
    return [...files.keys()].find((p) => ('/' + p).endsWith(b));
  };
  for (const v of Object.values(s.list)) {
    v.css = [...new Set((v.css || []).map(findCss))].filter((p) => p && (add(p), out.some((x) => x.p === p)));
    if (!v.css?.length) {
      delete v.css;
    }
  }
  return { ...s, css: out, ...(miss.length ? { miss } : {}) };
}

/** 解析の方法ごとの画面の情報を、1つにまとめる。 */
function merge(l) {
  const [a, ...rest] = l.filter((x) => x && Object.keys(x.list).length);
  if (!a) {
    return null;
  }
  const out = { ...a, list: { ...a.list }, files: [...a.files] };
  for (const b of rest) {
    const at = out.files.length;
    const seen = new Set();
    const move = (n) => {
      if (typeof n === 'object' && n && !seen.has(n)) {
        seen.add(n);
        if (n.f !== undefined) {
          n.f += at;
        }
        n.k?.forEach(move);
      }
    };
    for (const v of Object.values(b.list)) {
      v.k.forEach(move);
      v.w.forEach((w) => (w.f += at));
    }
    Object.assign(out.list, b.list);
    out.files.push(...b.files);
  }
  return out;
}

/** GWT の画面を、画面を読み込む HTML・JSP の中に配置する。 */
function hostPages(cx, gwt) {
  const pages = cx.files.filter((f) => /\.(html?|jspx?|ftl)$/i.test(f.path) && /\.nocache\.js/.test(f.text || ''));
  const mods = cx.orm.xmls.filter((x) => /\.gwt\.xml$/.test(x.f.path));
  const own = mods.flatMap((x) => [...walk(x.root)].filter((y) => ln(y) === 'stylesheet').map((y) => y.a.src || ''));
  const bundles = cx.files.filter((f) => /\.(css|gss)$/i.test(f.path) && /\/(client|resources?)\//.test(f.path));
  const links = (f) =>
    [...(f?.text || '').matchAll(/<link\b[^>]*?href\s*=\s*["']([^"'?#]+\.css)/gi)].map((m) =>
      m[1].replace(/[$%]\{[^}]*\}|<%.*?%>/g, ''),
    );
  for (const [id, v] of Object.entries(gwt.list)) {
    const n = cx.nIdx.get(id);
    const page =
      (n?.route && pages.find((f) => f.text.includes(`${n.route}.nocache.js`))) ||
      (n?.k === 'comp' && pages[0]) ||
      null;
    const at = v.at || {};
    delete v.at;
    const hid = page && `f:${page.path}`;
    const host = n?.k === 'page' && cx.W?.screens?.list[hid];
    if (host) {
      embed(gwt, v, host, cx.W.screens, at);
      delete cx.W.screens.list[hid];
    } else {
      v.k.unshift(...Object.values(at).flat());
    }
    const text = JSON.stringify(v.k);
    const used = new Set([...text.matchAll(/"c":"([^"]+)"/g)].flatMap((m) => m[1].split(' ')));
    v.css = [
      ...new Set([
        ...(host?.css || []),
        ...links(page),
        ...own,
        ...bundles
          .filter((f) => [...(f.text || '').matchAll(/\.([A-Za-z][\w-]*)/g)].some((m) => used.has(m[1])))
          .map((f) => f.path),
      ]),
    ].filter((u) => u && !/^https?:|^\/\//.test(u));
  }
}
/** host（HTML の画面）の要素のうち、ID が一致するものの中に、GWT の部品を追加する。 */
function embed(gwt, v, host, web, at) {
  const [os, ws] = [v.o.length, v.w.length];
  const file = (i) => {
    const p = web.files[i];
    if (!gwt.files.includes(p)) {
      gwt.files.push(p);
    }
    return gwt.files.indexOf(p);
  };
  const value = (x) =>
    !x || typeof x !== 'object' ? x : x.o ? { ...x, o: x.o.map((i) => i + os) } : x.x ? { ...x, x: x.x.map(value) } : x;
  const left = new Set(Object.keys(at));
  const copy = (n) => {
    if (typeof n !== 'object' || !n.n) {
      return value(n);
    }
    const o = { ...n, f: file(n.f) };
    if (n.w) {
      o.w = n.w.map(([g, i]) => [g + ws, i]);
    }
    if (n.a) {
      o.a = Object.fromEntries(Object.entries(n.a).map(([k, x]) => [k, value(x)]));
    }
    o.k = (n.k || []).map(copy);
    if (left.has(n.a?.id)) {
      left.delete(n.a.id);
      o.k.push(...at[n.a.id]);
    }
    return o;
  };
  const k = host.k.map(copy);
  v.k = [...k, ...[...left].flatMap((i) => at[i]), ...v.k];
  v.o.push(...host.o);
  v.w.push(...host.w.map((w) => ({ ...w, f: file(w.f) })));
  v.html = host.html;
  v.body = host.body;
  if (host.st) {
    v.st = [...host.st, ...(v.st || [])];
  }
}

/** コメントを除く。 */
const bare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n+/g, '\n');

function resolvePath(from, to) {
  const o = to.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const x of to.split(/[?#]/)[0].split('/')) {
    if (x === '..') {
      o.pop();
    } else if (x && x !== '.') {
      o.push(x);
    }
  }
  return o.join('/');
}
