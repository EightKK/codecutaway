// 画面の再現に使用する情報の仕上げ。応答を受け取る API を対応付け、スタイルのファイルを加える。

/** スタイルのファイル1つと、全体の大きさの上限（文字数）。 */
const FILE_MAX = 600_000;
const TOTAL_MAX = 3_000_000;

export function finishScreens(cx) {
  const s = merge(cx.F2?.screens, cx.W?.screens);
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
      if (o.u) {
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

/** Vue の画面と HTML・JSP の画面の情報を、1つにまとめる。 */
function merge(a, b) {
  const l = [a, b].filter((x) => x && Object.keys(x.list).length);
  if (l.length < 2) {
    return l[0] || null;
  }
  const at = a.files.length;
  const move = (n) => {
    if (typeof n === 'object' && n) {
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
  return { ...a, list: { ...a.list, ...b.list }, files: [...a.files, ...b.files] };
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
