// 画面のリクエストと API の対応付け。
import { isClassic, isLib } from '../front/html.js';
import { analyzeFront } from '../front/index.js';
import { analyzeWeb } from '../front/web.js';
import { isJinja, jinja } from '../python/link.js';
import { hostOf, isExternal } from '../common/host.js';
import { routeFinder } from '../common/route.js';
import { byCondition } from './conditions.js';

const STATIC = /\.(json|png|jpe?g|svg|css|js|txt|html?|xml|md|ico|pdf|wasm)$/i;
/** 絶対 URL の、ホストまでの部分を除く。 */
const noHost = (u) => u.replace(/^https?:\/\/[^/]+|^\/\/[^/.]+\.[^/]+/, '');

/** 画面側のファイルと設定を集める。 */
export async function prepareFront(cx) {
  const { tick, guard, by, msg, SE } = cx;

  // 画面
  const dirOf = (p) => p.replace(/\/?[^/]*$/, '');
  const bases = [...new Set([...by(/(^|\/)(nuxt|vite|vue)\.config\.(ts|js|mjs)$/).map((f) => dirOf(f.path))])];
  if (!bases.length) {
    const v = by(/\.vue$/).map((f) => dirOf(f.path));
    if (v.length) {
      let c = v[0].split('/');
      for (const p of v) {
        const q = p.split('/');
        let z = 0;
        while (z < c.length && c[z] === q[z]) {
          z++;
        }
        c = c.slice(0, z);
      }
      bases.push(c.join('/').replace(/(^|\/)src(\/.*)?$/, '$1src'));
    }
  }
  const inBase = (p) => bases.some((b) => !b || p.startsWith(b + '/'));
  const hasVue = by(/\.vue$/).length > 0;
  const webFiles = cx.files.filter(
    (f) =>
      f.text !== undefined &&
      (/\.(jsp|jspx|jspf|tag|html?|xhtml|ftl)$/i.test(f.path) || (isClassic(f) && !(hasVue && inBase(f.path)))) &&
      !(hasVue && inBase(f.path) && /index\.html$/.test(f.path)),
  );
  const frontFiles = by(/\.(vue|ts|mts|js|mjs|jsx|tsx)$/).filter(
    (f) =>
      !webFiles.includes(f) &&
      !isLib(f, hasVue && inBase(f.path)) &&
      (hasVue || !/\.d\.ts$/.test(f.path)) &&
      !(f.path.endsWith('.d.ts') && f.text.length > 3e5) &&
      (!bases.length ||
        bases.some(
          (b) =>
            (!b || f.path.startsWith(b + '/')) &&
            !/^(scripts|public|tests?|cypress|mock)\//.test(f.path.slice(b ? b.length + 1 : 0)),
        )),
  );
  const conf = { ...SE.conf, fwd: new Map() };
  if (cx.PY) {
    for (let i = 0; i < webFiles.length; i++) {
      if (/\.html?$/i.test(webFiles[i].path) && isJinja(webFiles[i].text)) {
        webFiles[i] = { ...webFiles[i], text: jinja(webFiles[i].text, cx.pyUrl) };
      }
    }
  }
  const W = webFiles.length ? guard('画面', null, () => analyzeWeb({ files: webFiles, conf, msg })) : null;
  if (webFiles.length) {
    await tick('HTML・JSP・JavaScript を解析中');
  }
  Object.assign(cx, { bases, frontFiles, conf, W });
}

/** 画面を解析し、API に対応付ける。 */
export async function linkFront(cx) {
  const { GW, frontFiles, W } = cx;

  if (frontFiles.length || W || GW) {
    await connectFront(cx);
  }
}

/** 画面のソースを解析し、リクエストを API に対応付ける。 */
async function connectFront(cx) {
  const fx = Object.create(cx);
  fx.cx = cx;
  fx.cx = cx;
  await analyzeScreens(fx);
  addFrontTables(fx);
  addServerRoutes(fx);
  prepareMatch(fx);
  prepareEntry(fx);
  linkPages(fx);
  linkRequests(fx);
  linkNavigation(fx);
  Object.assign(cx, { F2: fx.F, urlEps: fx.urlEps });
}

/** 画面のソースを解析し、結果を1つにまとめる。 */
async function analyzeScreens(fx) {
  const { cx } = fx;

  const {
    tick,
    by,
    issue,
    frontFiles,
    guard,
    lib,
    cfg,
    progress,
    W,
    GW,
    node,
    ddl,
    tables,
    mkTable,
    nIdx,
    edges,
    bases,
    addApi,
    eps,
    javaFiles,
    C,
    mNode,
    ctx,
    SE,
    conf,
    stat,
    nodes,
  } = cx;

  await tick('Vue と TypeScript を解析中');
  const i18n = new Map();
  const flat = (o, p) => {
    for (const k in o) {
      if (o[k] && typeof o[k] === 'object') {
        flat(o[k], p + k + '.');
      } else if (typeof o[k] === 'string' && !i18n.has(p + k)) {
        i18n.set(p + k, o[k]);
      }
    }
  };
  const loc = by(/(^|\/)(i18n|locales?|lang|messages)\/.*\.json$/).sort(
    (a, b) => (/(^|\/)ja/.test(b.path) ? 1 : 0) - (/(^|\/)ja/.test(a.path) ? 1 : 0),
  );
  for (const f of loc) {
    const s = f.path.split('/');
    const inJa = /(^|[/_.-])ja([/_.-]|$)/i.test(f.path);
    if (!inJa && i18n.size) {
      continue;
    }
    try {
      const o = JSON.parse(f.text);
      flat(o, '');
      void s;
    } catch {
      issue('parse', 'JSON を解析できません。', { f: f.path });
    }
  }
  const F = !frontFiles.length
    ? { nodes: [], edges: [], http: [], navs: [], errors: [] }
    : guard('画面', { nodes: [], edges: [], http: [], navs: [], errors: [] }, () =>
        analyzeFront({
          files: frontFiles,
          configs: cx.tsconfigs,
          prisma: by(/\.prisma$/),
          defineTables: (l) => ddl.names.defineAll(l),
          libText: lib.tsLib,
          i18n,
          conf: cfg,
          onProgress: (s, p) => progress('画面の呼び出しを解析中', p),
        }),
      );
  cx.front = { files: frontFiles.map((f) => f.path), imports: F.imports };
  const F1 = { http: F.http.slice(), navs: F.navs };
  if (W) {
    // 件数が多いと push(...) の引数の上限を超えるため、concat でまとめる
    F.nodes = F.nodes.concat(W.nodes);
    F.edges = F.edges.concat(W.edges);
    F.http = F.http.concat(W.http.map((h) => ({ ...h, web: 1 })));
    F.errors = F.errors.concat(W.errors);
  }
  if (GW) {
    F.http = F.http.concat(GW.http);
  }
  void F1;
  for (const e of F.errors) {
    issue('parse', `画面のソースを解析できません: ${e.m}`, { f: e.f, l: e.l });
  }
  for (const n of F.nodes) {
    node(n);
  }
  Object.assign(fx, {
    issue,
    frontFiles,
    cfg,
    W,
    GW,
    node,
    tables,
    mkTable,
    nIdx,
    edges,
    bases,
    addApi,
    eps,
    javaFiles,
    C,
    mNode,
    ctx,
    SE,
    conf,
    stat,
    nodes,
    F,
  });
}

/** TypeScript からのテーブル操作を登録する。 */
function addFrontTables(fx) {
  const { tables, mkTable, nIdx, edges, F } = fx;

  // TypeScript からのテーブル操作
  for (const t of F.tables || []) {
    const id = tables.get(t.name.toLowerCase());
    const fks = (t.fk || []).map(([c, q, r]) => ({ cols: [c], t: q, r: [r] }));
    if (!id) {
      mkTable({
        name: t.name,
        comment: (t.d || '').split('\n')[0],
        cols: t.cols.map((c) => ({ ...c })),
        fks,
        file: t.f,
        line: t.l,
        end: t.e,
        ...(t.view ? { view: 1, nodef: 1 } : {}),
      });
    } else {
      const n = nIdx.get(id);
      const h = new Set(n.cols.map((c) => c.n.toLowerCase()));
      for (const c of t.cols) {
        if (!h.has(c.n.toLowerCase())) {
          n.cols.push({ ...c });
        }
      }
    }
  }
  {
    const on = new Map();
    for (const d of F.db || []) {
      const n = nIdx.get(d.h);
      const tid = tables.get(d.t.toLowerCase());
      if (!n || !tid) {
        continue;
      }
      const tn = nIdx.get(tid);
      const k = d.h + '\n' + tid;
      let e = on.get(k);
      if (!e && d.op) {
        e = { s: d.h, t: tid, k: 'db', op: '', l: d.l, c: 0, ls: [], v: [] };
        on.set(k, e);
        edges.push(e);
      }
      const cs = (n.cs ||= []);
      let g = cs.find((x) => x[0] === tid);
      if (!g) {
        cs.push((g = [tid, []]));
      }
      const put = (c, op, l) => {
        const q = g[1].find((x) => x[0] === c);
        if (!q) {
          g[1].push([c, op, l, 0]);
        } else {
          for (const o of op) {
            if (!q[1].includes(o)) {
              q[1] += o;
            }
          }
        }
      };
      if (d.op) {
        for (const o of d.op) {
          if (!e.op.includes(o)) {
            e.op += o;
          }
        }
        e.ls.push([d.l, d.op]);
        for (const v of d.v) {
          v.t = tn.n;
          e.v.push(v);
          put(v.q, v.op, v.l);
        }
        for (const o of d.op) {
          if (/[CU]/.test(o) && !d.v.some((v) => v.op === o)) {
            put('?', o, d.l);
          }
        }
        if (d.op === 'R' && !d.cols.length) {
          put('*', 'R', d.l);
        }
      }
      for (const c of d.cols) {
        put(c, 'R', d.l);
      }
    }
    for (const e of on.values()) {
      if (!e.v.length) {
        delete e.v;
      }
    }
    for (const n of F.nodes) {
      if (n.cs) {
        n.cs = n.cs.filter((x) => x[1].length);
      }
    }
  }
}

/** 画面側の呼び出しと、Nuxt のサーバー API を登録する。 */
function addServerRoutes(fx) {
  const { frontFiles, nIdx, edges, bases, addApi, F } = fx;

  const E = new Set();
  for (const e of F.edges) {
    if (!nIdx.has(e.s) || !nIdx.has(e.t) || e.s === e.t) {
      continue;
    }
    const k = [e.s, e.t, e.k, e.l].join('\n');
    if (E.has(k)) {
      continue;
    }
    E.add(k);
    edges.push(e);
  }
  // Nuxt（Nitro）の server/api・server/routes
  const proxies = [];
  for (const f of frontFiles) {
    const b = bases.filter((x) => !x || f.path.startsWith(x + '/')).sort((x, y) => y.length - x.length)[0];
    if (b === undefined) {
      continue;
    }
    const q = /^(?:layers\/[^/]+\/|src\/)?server\/(api|routes)\/(.+)\.(?:ts|js|mjs|mts)$/.exec(
      f.path.slice(b ? b.length + 1 : 0),
    );
    if (!q || !nIdx.has('f:' + f.path)) {
      continue;
    }
    const mm = /\.(get|post|put|patch|delete|head|options|connect|trace)(?:\.(?:dev|prod|prerender))?$/i.exec(q[2]);
    let u = (mm ? q[2].slice(0, mm.index) : q[2])
      .split('/')
      .filter((x) => !/^\(.*\)$/.test(x))
      .map((x) => (/^\[\.\.\./.test(x) ? '**' : x.replace(/\[\[?(\w+)\]?\]/g, '{$1}')))
      .join('/')
      .replace(/(^|\/)index$/, '');
    u = ((q[1] === 'api' ? '/api/' : '/') + u).replace(/(.)\/$/, '$1');
    const mn = nIdx.get('f:' + f.path);
    if (/\*\*$/.test(u) && /\b(proxyRequest|sendProxy|createProxyMiddleware|\$fetch\.raw|fetch)\b/.test(f.text)) {
      mn.srv = 1;
      proxies.push(u);
      continue;
    }
    const id = addApi(mm ? mm[1].toUpperCase() : 'ANY', u, null, { f: f.path, l: 1 });
    mn.srv = 1;
    nIdx.get(id).e = mn.e;
    nIdx.get(id).nt = 1;
    if (!nIdx.get(id).d) {
      nIdx.get(id).d = mn.d || '';
    }
    edges.push({ s: id, t: mn.id, k: 'call', l: 1 });
  }
  for (const n of F.nodes) {
    if (
      (n.k === 'module' || n.k === 'func') &&
      /(^|\/)server\//.test(n.f) &&
      bases.some(
        (b) =>
          new RegExp('^(layers/[^/]+/|src/)?server/').test(n.f.slice(b ? b.length + 1 : 0)) &&
          (!b || n.f.startsWith(b + '/')),
      )
    ) {
      n.srv = 1;
    }
  }
  fx.proxies = proxies;
}

/** 読み込んだソースに処理がない API と、URL の対応付けの処理を準備する。 */
function prepareMatch(fx) {
  const { cfg, node, edges, eps, javaFiles, proxies } = fx;

  /** 読み込んだソースに処理がない API（外部のサービス、サーバー側のソースを含めていない場合）。 */
  const hasEps = eps.length > 0 && !((proxies.length || javaFiles.length) && eps.every((e) => e.an.nt));
  const external = (u) => isExternal(u, cfg.hosts);
  /** パスが API と一致する、外部のホスト。自社のホストの場合は「解析の設定」に登録する必要があるため、診断で表示する。 */
  const extHosts = new Map();
  fx.cx.extHosts = extHosts;
  const extApi = (h, u, c) => {
    if (external(u)) {
      const p = noHost(u).split(/[?#]/)[0];
      if (/^\/[^{]/.test(p) && match(p, h.m).some(([, g]) => !g)) {
        const k = hostOf(u);
        const o = extHosts.get(k) || extHosts.set(k, { h: k, n: 0, ex: [] }).get(k);
        o.n++;
        if (o.ex.length < 3 && !o.ex.includes(u)) {
          o.ex.push(u);
        }
      }
    }
    u = u.replace(/\{\?\}/g, '{x}');
    const abs = /^(https?:)?\/\/[^/{]*/.exec(u)?.[0] || '';
    const p = (abs + u.slice(abs.length).replace(/^\{[^}]*\}(?=\/)/, ''))
      .split(/[?#]/)[0]
      .replace(/\{[^}]*\}/g, (z) => (z === '{?}' ? '{x}' : z))
      .replace(/(.)\/$/, '$1');
    if (!p || p === '/' || STATIC.test(p) || !/[a-z0-9]/i.test(p.replace(/\{[^}]*\}/g, ''))) {
      return;
    }
    const id = `a:EXT ${h.m || 'ANY'} ${p}`;
    const n = node({
      id,
      k: 'api',
      n: `${h.m || 'ANY'} ${p}`,
      m: h.m || 'ANY',
      p,
      f: null,
      l: 1,
      e: 1,
      d: abs ? '外部のサービスの API。' : 'サーバー側の処理が、読み込んだソースにありません。',
      a: [],
      xt: 1,
    });
    const k = h.h + '\n' + id + '\n' + h.l;
    if (fx.seenH.has(k)) {
      return;
    }
    fx.seenH.add(k);
    edges.push({ s: h.h, t: n.id, k: 'http', l: h.l, c: c ? 1 : 0, ...(h.rq?.length ? { rq: h.rq } : {}) });
  };
  // URL と API の対応
  const wild = (s) => /[{*]/.test(s);
  const rx = new Map();
  const segRe = (s) => {
    if (!rx.has(s)) {
      rx.set(
        s,
        new RegExp(
          '^' +
            s
              .split(/\{[^}]*\}/)
              .map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
              .join('.*') +
            '$',
        ),
      );
    }
    return rx.get(s);
  };
  /** 「解析の設定」の URL の先頭の置き換え。 */
  const swap = (u) =>
    cfg.prefix
      .map((p) =>
        !p.from ? p.to + u : u === p.from || u.startsWith(p.from + '/') ? p.to + u.slice(p.from.length) || '/' : null,
      )
      .filter(Boolean);
  const match = (url, m) => {
    let r = match0(url, m);
    for (const u of swap(url)) {
      const q = match0(u, m);
      if (q.length && (!r.length || q.sc > r.sc)) {
        r = q;
      }
    }
    return r;
  };
  const match0 = (url, m) => {
    const us = url.split('/').slice(1);
    let best = [];
    let bs = -1;
    for (const e of eps) {
      if (m && e.m !== 'ANY' && e.m !== m && !(m === 'HEAD' && e.m === 'GET')) {
        continue;
      }
      const es = e.segs;
      const tail = es[es.length - 1] === '**';
      if (tail ? us.length < es.length - 1 : us.length !== es.length) {
        continue;
      }
      let sc = 0;
      let ok = true;
      let loose = false;
      let word = false;
      for (let q = 0; q < es.length && ok; q++) {
        if (es[q] === '**') {
          break;
        }
        const ew = wild(es[q]);
        const uw = wild(us[q]);
        if (!ew && !uw) {
          if (es[q] === us[q]) {
            sc += 3;
          } else {
            ok = false;
          }
        } else if (ew && uw) {
          sc += 2;
        } else if (ew) {
          const lit = es[q].replace(/\{[^}]*\}/g, '');
          if (lit && lit !== '*' && !segRe(es[q]).test(us[q])) {
            ok = false;
          } else {
            sc += 1 + Math.min(0.9, lit.length * 0.02);
            word ||= !lit && /^[a-z][a-z_-]+$/i.test(us[q]);
          }
        } else {
          if (segRe(us[q]).test(es[q])) {
            loose = true;
          } else {
            ok = false;
          }
        }
      }
      // 固定の部分と可変の部分が互い違いになる組み合わせ（/users/{id} と /{org}/terms）は、別の API を表す
      if (!ok || (loose && word)) {
        continue;
      }
      if (sc > bs) {
        bs = sc;
        best = [[e, loose]];
      } else if (sc === bs) {
        best.push([e, loose]);
      }
    }
    best.sc = bs;
    return best;
  };
  Object.assign(fx, { hasEps, extApi, external, match });
}

/** パラメーターで処理を分ける API の絞り込みと、画面を表示する API の処理を準備する。 */
function prepareEntry(fx) {
  const { issue, W, nIdx, edges, addApi, eps, C, mNode, ctx, SE, conf, match, external } = fx;

  /** パラメーターで処理を分ける API を絞り込む。 */
  const byQuery = (r, qs) => {
    if (!r.some(([e]) => e.q || e.th)) {
      return r;
    }
    const kv = new Map(
      (qs || '')
        .split('&')
        .filter(Boolean)
        .map((z) => {
          const i = z.indexOf('=');
          return i < 0 ? [z, ''] : [z.slice(0, i), z.slice(i + 1)];
        }),
    );
    const mk = [...kv.keys()].find((k) => k.startsWith('method:'));
    if (mk) {
      const same = r.filter(([e]) => e.meth?.n === mk.slice(7));
      if (same.length) {
        return same;
      }
      const e = r[0][0];
      const c = e.meth && C.get(e.meth.o);
      const m = c?.methods.find((z) => z.n === mk.slice(7) && z.code);
      if (m && mNode.has(m.id)) {
        const id = addApi('ANY', e.p, m, { th: 1, args: [], q: [mk, ''] });
        return [[eps.find((z) => z.an.id === id), false]];
      }
    }
    const w = r.filter(([e]) => e.q);
    if (!w.length) {
      return r;
    }
    const hit = w.filter(([e]) => (e.q[0] ? kv.get(e.q[0]) === e.q[1] : kv.has(e.q[1])));
    if (hit.length) {
      return hit;
    }
    const df = r.filter(([e]) => !e.q || e.dflt);
    const k0 = w[0][0].q[0];
    if (k0 && kv.has(k0) && /\{/.test(kv.get(k0))) {
      return w.map(([e]) => [e, true]);
    }
    return df.length ? df : w.map(([e]) => [e, true]);
  };
  // JSP などに直接書いた URL の先頭にあるコンテキストパス
  const roots = W?.roots || new Set();
  const urlEps = (u0, m, h = { m }) => {
    if (external(u0)) {
      return [];
    }
    let [u, qs] = noHost(u0).split('#')[0].split('?');
    u = u
      .replace(/^\{[^}]*\}(?=\/)/, '')
      .replace(/;.*$/, '')
      .replace(/(.)\/$/, '$1');
    const bang = /!(\w+)(\.\w+)?$/.exec(u);
    if (bang) {
      u = u.replace(/!\w+/, '');
      qs = `method:${bang[1]}=&${qs || ''}`;
    }
    let r = match(u, m);
    if (!r.length && ctx && u.startsWith(ctx + '/')) {
      r = match(u.slice(ctx.length), m);
    }
    const top = !r.length && roots.size && /^\/[^/]+(?=\/)/.exec(u)?.[0];
    if (top && roots.has(top)) {
      u = u.slice(top.length);
      r = match(u, m);
    }
    if (!r.length && /\.(action|do|html?)$/.test(u)) {
      r = match(u.replace(/\.\w+$/, ''), m);
    }
    if (!r.length && !/\.\w+$/.test(u)) {
      for (const e of [SE.conf.ext2, SE.conf.ext1]) {
        if (e && !r.length) {
          r = match(u + e, m);
        }
      }
    }
    r = r.filter(([e]) => !/^\/\*{1,2}$/.test(e.p || '') || /\/\*$/.test(u));
    return r.length ? byQuery(byCondition(r, u0, h), qs) : [];
  };
  contextRoots({ W, eps, roots }, urlEps);
  // 画面を表示する API
  const viewEps = new Map();
  const lost = new Set();
  const pageNav = (s, to, l, o = {}) => {
    if (!W && !eps.length) {
      return;
    }
    to = (to || '').trim();
    let m = /^(redirect|forward):(.*)$/.exec(to);
    let red = m?.[1] === 'redirect';
    if (m) {
      to = m[2];
    }
    to = to.replace(/^\{x\}(?=\/)/, '');
    if (!to || /^https?:/.test(to)) {
      return;
    }
    if (!m && W) {
      const td = conf.tiles.get(to);
      const ps = td
        ? (() => {
            const o2 = [];
            for (let t = td, g = 0; t && g < 6; t = conf.tiles.get(t.ex), g++) {
              o2.push(...t.l);
            }
            return o2;
          })()
        : null;
      const cand = ps || [
        to,
        ...conf.prefix.flatMap((a) => (conf.suffix.length ? conf.suffix : ['']).map((b) => a + to + b)),
        `/templates/${to}.html`,
        `/WEB-INF/templates/${to}.html`,
        ...(/\./.test(to) ? [] : [`/WEB-INF/jsp/${to}.jsp`, `/WEB-INF/views/${to}.jsp`, `/${to}.jsp`, `/${to}.html`]),
      ];
      const hit = new Set();
      for (const c of cand) {
        if (!/\{x\}/.test(c)) {
          const p = W.findPage(c.startsWith('classpath:') ? c.slice(10) : c);
          if (p) {
            hit.add(p);
            if (!ps) {
              break;
            }
          }
        }
      }
      if (!hit.size && /\{x\}/.test(to) === false) {
        const t2 =
          to.split('/').length > 1 || conf.prefix.length || o.view
            ? [...W.P.keys()].filter((p) => p.replace(/\.\w+$/, '').endsWith('/' + to.replace(/^\//, '')))
            : [];
        if (t2.length === 1) {
          hit.add(t2[0]);
        }
      }
      if (hit.size) {
        for (const p of hit) {
          const k = s + '\n' + p;
          if (!viewEps.has(p)) {
            viewEps.set(p, new Set());
          }
          viewEps.get(p).add(s);
          if (!seenV.has(k)) {
            seenV.add(k);
            edges.push({ s, t: 'f:' + p, k: 'nav', l });
          }
        }
        return;
      }
    }
    let r = urlEps(to.startsWith('/') ? to : '/' + to, red ? 'GET' : null);
    if (!r.length && !to.startsWith('/')) {
      // リクエストの URL からの相対パス
      for (const e of eps) {
        if (!r.length && e.p && (e.an.id === s || (e.mid && mNode.get(e.mid)?.id === s))) {
          r = urlEps(e.p.replace(/[^/]*$/, '') + to, red ? 'GET' : null);
        }
      }
    }
    for (const [e] of r.slice(0, 3)) {
      if (e.an.id !== s) {
        edges.push({ s, t: e.an.id, k: 'nav', l });
      }
    }
    if (!r.length && !o.opt && /\.(jsp|html?|xhtml)$/.test(to) && !/\{/.test(to)) {
      // 設定ファイルの共通の移動先は、使用する処理の数にかかわらず1件にまとめる
      const k = `${to}\n${o.f}\n${l}`;
      if (!o.f || !lost.has(k)) {
        lost.add(k);
        issue('noapi', `画面のファイルが見つかりません: ${to}`, { id: s, f: o.f || nIdx.get(s)?.f, l });
      }
    }
  };
  const seenV = new Set();
  for (const v of SE.navs) {
    pageNav(v.s, v.to, v.l, v);
  }
  const epsOfPage = (p, g = 0, seen = new Set()) => {
    if (seen.has(p) || g > 4) {
      return [];
    }
    seen.add(p);
    const o = [];
    for (const s of viewEps.get(p) || []) {
      for (const e of eps) {
        if (e.an.id === s || (e.mid && mNode.get(e.mid)?.id === s)) {
          o.push(e);
        }
      }
    }
    if (!o.length && W) {
      for (const e of W.edges) {
        if (e.k === 'child' && e.t === 'f:' + p) {
          o.push(...epsOfPage(e.s.slice(2), g + 1, seen));
        }
      }
    }
    return o;
  };
  Object.assign(fx, { byQuery, urlEps, seenV, epsOfPage });
}

/**
 * コンテキストパスを求める。URL の先頭の階層を除くと API・画面に一致し、
 * その階層で始まる API・画面がない場合に、コンテキストパスとみなす。
 */
function contextRoots({ W, eps, roots }, urlEps) {
  if (!W) {
    return;
  }
  const top = (u) => /^\/([\w.-]+)(?=\/)/.exec(u || '')?.[0];
  const own = new Set([...eps.map((e) => top(e.p)), ...[...W.P.keys()].map((p) => top(W.root(p)))]);
  for (const x of [...W.http, ...W.navs]) {
    for (const u of x.u) {
      const t = top(u);
      if (!t || own.has(t) || roots.has(t)) {
        continue;
      }
      const v = u.slice(t.length);
      if (urlEps(v, null).length || W.findPage(v.replace(/[?#].*$/, ''))) {
        roots.add(t);
      }
    }
  }
}

/** 静的なリンクと、location による移動を対応付ける。 */
function linkPages(fx) {
  const { W, GW, edges, urlEps, external, seenV, epsOfPage } = fx;

  /** 画面からの相対パスと、action を省略したフォームの送信先。 */
  const absU = (u, from, m) => {
    if (/^\{[^}]*\}([?#].*)?$/.test(u)) {
      return [];
    }
    if (/^\{[^}@]*\}\/./.test(u)) {
      u = u.replace(/^\{[^}]*\}/, '');
    }
    if (u.startsWith('self:')) {
      const l = [...new Set(epsOfPage(from).map((e) => e.p + u.slice(5)))];
      const k = l.filter((z) => urlEps(z, m).length);
      return k.length ? k : [];
    }
    if (/^([a-z]+:|\/)/.test(u)) {
      return [u];
    }
    const o = [];
    if (from && W) {
      const bs = [W.root(from).replace(/[^/]*$/, ''), ...epsOfPage(from).map((e) => e.p.replace(/[^/]*$/, '')), '/'];
      for (const b of bs) {
        const q = [];
        for (const x of (b + u).split('/')) {
          if (x === '..') {
            q.pop();
          } else if (x !== '.') {
            q.push(x);
          }
        }
        const a = q.join('/').replace(/\/+/g, '/');
        if (urlEps(a, m).length || W.findPage(a)) {
          return [a];
        }
        if (!o.length) {
          o.push(a);
        }
      }
    }
    return o.length ? o : ['/' + u];
  };
  const seenH = new Set();
  fx.seenH = seenH;
  const navAt = new Map();
  // 静的なリンクと、location による移動
  for (const v of [...(W?.navs || []), ...(GW?.navs || [])]) {
    for (const u0 of v.u) {
      for (const u of absU(u0, v.from, null)) {
        if (external(u)) {
          continue;
        }
        const r = urlEps(u, 'GET');
        if (r.length) {
          for (const [e, g] of r) {
            const k = v.h + '\n' + e.an.id + '\n' + v.l;
            if (seenH.has(k)) {
              continue;
            }
            seenH.add(k);
            const qs = u.split('?')[1];
            edges.push({
              s: v.h,
              t: e.an.id,
              k: 'http',
              l: v.l,
              c: r.length > 1 || g ? 1 : 0,
              ...(qs
                ? {
                    rq: qs
                      .split('&')
                      .map((z) => z.split('='))
                      .map(([k2, x]) => [
                        'query',
                        k2,
                        [/\{|^$/.test(x || '') ? { k: 'other', t: k2 } : { k: 'const', t: `「${x}」` }],
                      ]),
                  }
                : {}),
            });
          }
        } else {
          const p = W?.findPage(u, v.from);
          if (p && 'f:' + p !== v.h) {
            const k = v.h + '\n' + p;
            if (!seenV.has(k)) {
              seenV.add(k);
              navAt.set(k, []);
              edges.push({ s: v.h, t: 'f:' + p, k: 'nav', l: v.l, at: navAt.get(k) });
            }
            if (navAt.has(k) && !navAt.get(k).some(([l]) => l === v.l)) {
              navAt.get(k).push([v.l]);
            }
          }
        }
      }
    }
  }
  fx.absU = absU;
}

/** 画面のリクエストを API に対応付ける。 */
function linkRequests(fx) {
  const {
    cx,
    issue,
    W,
    nIdx,
    edges,
    eps,
    ctx,
    stat,
    F,
    hasEps,
    extApi,
    external,
    seenH,
    match,
    byQuery,
    urlEps,
    absU,
  } = fx;

  const late = [];
  const okG = new Set();
  for (const h of F.http) {
    const n = nIdx.get(h.h);
    if (h.web || h.gwt) {
      const us = [...new Set(h.u.flatMap((u) => absU(u, h.from, h.m)))];
      if (!us.length) {
        if (h.u.some((u) => u.startsWith('self:') || /^\{[^}]*\}/.test(u)) && h.form) {
          continue;
        }
        issue('url', `リクエスト先の URL を特定できません: ${h.txt}`, { id: h.h, f: n?.f, l: h.l });
        continue;
      }
      for (const u of us) {
        if (external(u)) {
          extApi(h, u, us.length > 1);
          continue;
        }
        let r = urlEps(u, h.m, h);
        let g = 0;
        if (!r.length && h.m) {
          r = urlEps(u, null, h);
          if (!h.form || r.every(([e]) => e.m !== 'ANY')) {
            g = 1;
          }
        }
        if (!r.length) {
          const q = u.split('?')[0].replace(/^\{[^}]*\}/, '');
          const l =
            q.split('/').length > 1 && !/^\/?(\{[^}]*\})?$/.test(q)
              ? eps.filter(
                  (e) =>
                    (!h.m || e.m === h.m || e.m === 'ANY') &&
                    e.p.replace(/\{[^}]*\}/g, '{}').endsWith(q.replace(/\{[^}]*\}/g, '{}')) &&
                    q.length > 3,
                )
              : [];
          if (l.length) {
            r = byQuery(
              l.map((e) => [e, true]),
              u.split('?')[1],
            );
          }
        }
        if (!r.length) {
          if (W?.findPage(u, h.from)) {
            const p = W.findPage(u, h.from);
            edges.push({ s: h.h, t: 'f:' + p, k: 'nav', l: h.l });
            continue;
          }
          if ((!hasEps && (h.txt || !h.form)) || /^https?:/.test(u)) {
            extApi(h, u, us.length > 1);
            continue;
          }
          const kk = 'x' + h.h + u + h.l;
          if (
            !seenH.has(kk) &&
            eps.length &&
            !/\.(html?|css|png|json|js|txt|xml)(\?|$)|^https?:/.test(u) &&
            u !== '/'
          ) {
            seenH.add(kk);
            issue('noapi', `対応する API が見つかりません: ${h.m || ''} ${u}`, { id: h.h, f: n?.f, l: h.l });
          }
          continue;
        }
        for (const [e, gg] of r) {
          const k = h.h + '\n' + e.an.id + '\n' + h.l;
          if (seenH.has(k)) {
            continue;
          }
          seenH.add(k);
          stat.api++;
          edges.push({
            s: h.h,
            t: e.an.id,
            k: 'http',
            l: h.l,
            c: r.length > 1 || gg || g || us.length > 1 ? 1 : 0,
            ...(h.rq?.length ? { rq: h.rq } : {}),
          });
        }
      }
      continue;
    }
    if (!h.u.length) {
      issue('url', `リクエスト先の URL を特定できません: ${h.txt}`, { id: h.h, f: n?.f, l: h.l });
      continue;
    }
    for (let u of h.u) {
      u = u.replace(/\{\?\}/g, '{x}');
      const raw = u;
      if (external(u)) {
        if (h.open) {
          continue;
        }
        if (h.sure || /^(https?:)?\/\/[^/]+\/[^/?#]+\/[^/?#]/.test(u)) {
          extApi(h, raw, h.u.length > 1);
        }
        continue;
      }
      u = noHost(u)
        .split(/[?#]/)[0]
        .replace(/^\{[^}]*\}(?=\/)/, '')
        .replace(/(.)\/$/, '$1');
      if (!u.startsWith('/')) {
        continue;
      }
      // 1 階層の URL は、通信の処理と判定できる場合と、同じ URL の API がある場合だけを対象にする
      const short = /^\/[^/]*$/.test(u);
      if (short && !h.sure && !eps.some((e) => e.p === u)) {
        continue;
      }
      if (u === '/' && hasEps && !eps.some((e) => e.p === u)) {
        continue;
      }
      if (hasEps && /^\/(\{[^}]*\})+$/.test(u) && !match(u, h.m).some(([, loose]) => !loose)) {
        issue('url', `リクエスト先の URL を特定できません: ${h.txt}`, { id: h.h, f: n?.f, l: h.l });
        continue;
      }
      let r = match(u, h.m);
      let c = 0;
      if (!r.length && ctx && u.startsWith(ctx + '/')) {
        r = match(u.slice(ctx.length), h.m);
      }
      if (!r.length) {
        const q = eps.filter(
          (e) =>
            (!h.m || e.m === h.m) &&
            u.split('/').length > 2 &&
            e.p.replace(/\{[^}]*\}/g, '{}').endsWith(u.replace(/\{[^}]*\}/g, '{}')),
        );
        if (q.length) {
          r = q.map((e) => [e, true]);
        }
      }
      if (!r.length && h.open) {
        continue;
      }
      if (short && !r.length && STATIC.test(u)) {
        continue;
      }
      if (!r.length && !hasEps) {
        extApi(h, raw, h.u.length > 1);
        continue;
      }
      if (!r.length) {
        const kk = 'x' + h.h + u + h.l;
        if (!seenH.has(kk) && eps.length) {
          seenH.add(kk);
          late.push([
            h.gp,
            `対応する API が見つかりません: ${h.m || ''} ${u}`,
            {
              id: h.h,
              f: n?.f,
              l: h.l,
              ...(h.m && eps.some((e) => e.p.replace(/\{[^}]*\}/g, '{}') === u.replace(/\{[^}]*\}/g, '{}'))
                ? { mm: 1 }
                : {}),
            },
          ]);
        }
        continue;
      }
      r = byCondition(r, raw, h);
      if (h.gp) {
        okG.add(h.gp);
      }
      if (r.length > 1 || r[0][1]) {
        c = 1;
      }
      for (const [e] of r) {
        const k = h.h + '\n' + e.an.id + '\n' + h.l;
        if (seenH.has(k)) {
          continue;
        }
        seenH.add(k);
        stat.api++;
        if (c) {
          stat.apiG++;
        }
        edges.push({ s: h.h, t: e.an.id, k: 'http', l: h.l, c, ...(h.rq?.length ? { rq: h.rq } : {}) });
      }
    }
  }
  for (const [g, m, o] of late) {
    if (!g || !okG.has(g)) {
      issue('noapi', m, o);
    }
  }
  cx.lits = F.lits || [];
  cx.apiL = eps.map((e) => ({ p: e.p, id: e.an.id }));
  cx.reqU = F.http.flatMap((h) => h.u);
}

/** 画面の移動を登録する。 */
function linkNavigation(fx) {
  const { W, nIdx, edges, nodes, F } = fx;

  // 画面の移動。at は、移動する箇所ごとの [行, クエリー]。cm は、API の共通処理からの移動（ログイン画面など）
  const find = routeFinder(F.nodes);
  const sn = new Map();
  for (const v of F.navs) {
    const b = find(v.u);
    if (b && !v.h.startsWith(b.id)) {
      const k = v.h + '\n' + b.id;
      if (!sn.has(k)) {
        const e = { s: v.h, t: b.id, k: 'nav', l: v.l, at: [], ...(v.cm ? { cm: 1 } : {}) };
        sn.set(k, e);
        edges.push(e);
      }
      const { at } = sn.get(k);
      const x = [v.el || v.l, ...(v.q ? [v.q] : [])];
      if (!at.some((y) => y.join() === x.join())) {
        at.push(x);
      }
    }
  }
  if (W) {
    const live = () => {
      const o = new Set();
      const i = new Set();
      for (const e of edges) {
        if (!nIdx.get(e.t)?.del && !nIdx.get(e.s)?.del) {
          o.add(e.s);
          i.add(e.t);
        }
      }
      return [o, i];
    };
    let [o] = live();
    for (const n of W.nodes) {
      if (n.k === 'event' && !o.has(n.id)) {
        n.del = 1;
      }
    }
    let i;
    [o, i] = live();
    for (const n of W.nodes) {
      if (
        (n.k === 'comp' || (n.k === 'page' && /\/(docs?|javadoc|apidocs|site|reports?)\//.test(n.f))) &&
        !o.has(n.id) &&
        !i.has(n.id)
      ) {
        n.del = 1;
      }
    }
  }
  {
    const hasOut = new Set(edges.map((e) => e.s));
    for (const n of nodes) {
      if (n.k === 'module' && !hasOut.has(n.id) && !n.srv) {
        n.del = 1;
      }
    }
  }
}
