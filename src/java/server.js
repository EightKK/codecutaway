// サーバー側の入口。web.xml・Servlet・Struts 1・Struts 2・Spring の XML・Stripes・JAX-RS・GWT-RPC・RequestFactory。
import { kids, ln, text, walk } from '../common/xml.js';
import { parseDesc } from './classfile.js';

const S = (o) => (o || '').split('/').pop().replace(/\$/g, '.');
const an = (a) => a.t.split('/').pop().replace(/\$/g, '.');
const L1 = (x) => (x == null ? [] : [].concat(x));
const cls = (n) => (n || '').trim().replace(/\./g, '/');
const join = (...p) => ('/' + p.filter(Boolean).join('/')).replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
const HTTP = { doGet: 'GET', doPost: 'POST', doPut: 'PUT', doDelete: 'DELETE', doPatch: 'PATCH', service: 'ANY' };
const SRV = /^(javax|jakarta)\/servlet\//;

export function serverEntries({ di, classes, J, orm, files, mNode, addApi, node, edges, issue, hostNode }) {
  const cx = { di, classes, J, orm, files, mNode, addApi, node, edges, issue, hostNode };
  defineLookup(cx);
  collectServlets(cx);
  collectXmlBeans(cx);
  collectXmlControllers(cx);
  collectStruts1(cx);
  collectStruts2(cx);
  collectStruts2Annotations(cx);
  collectJaxRs(cx);
  collectRpc(cx);
  return collectForwards(cx);
}

/** クラスとメソッドの検索を用意する。 */
function defineLookup(cx) {
  const { di, J, orm, mNode } = cx;

  const C = J.classes;
  const { xmls } = orm;
  const conf = {
    ext1: '.do',
    pre1: '',
    ext2: '.action',
    prefix: [],
    suffix: [],
    tiles: new Map(),
    decor: [],
    ctl: new Set(),
  };
  const navs = [];
  const fwd1 = new Map();
  const pointcuts = new Map();
  const isSub = (n, re, g = 0) => {
    if (!n || g > 20) {
      return false;
    }
    if (re.test(n)) {
      return true;
    }
    const c = C.get(n);
    return c ? isSub(c.sup, re, g + 1) || c.itf.some((i) => isSub(i, re, g + 1)) : false;
  };
  const find = (n) =>
    (C.has(cls(n)) ? C.get(cls(n)) : null) ||
    (di?.byName.has(n) && C.get(di.byName.get(n))) ||
    [...C.values()].find((c) => c.name.replace(/\$/g, '/') === cls(n)) ||
    null;
  /** 継承したものも含めて、メソッドを探す。 */
  const meth = (c, f) => {
    for (let k = c, g = 0; k && g < 10; k = C.get(k.sup), g++) {
      const l = k.methods.filter((m) => m.code && !m.mt && !(m.acc & 0x1040) && mNode.has(m.id) && f(m));
      if (l.length) {
        return l;
      }
    }
    return [];
  };
  const allM = (c) => {
    const o = [];
    const seen = new Set();
    for (let k = c, g = 0; k && g < 10; k = C.get(k.sup), g++) {
      for (const m of k.methods) {
        if (!m.mt && !(m.acc & 0x1048) && !seen.has(m.n + m.d)) {
          seen.add(m.n + m.d);
          o.push(m);
        }
      }
    }
    return o;
  };
  const mark = (c, ly = 'controller') => {
    for (const m of c.methods) {
      const n = mNode.get(m.id);
      if (n) {
        n.ly = ly;
      }
    }
    conf.ctl.add(c.name);
  };
  const roots = (n) => xmls.filter((x) => ln(x.root) === n);
  Object.assign(cx, { C, conf, navs, fwd1, pointcuts, isSub, find, meth, allM, mark, roots });
}

/** web.xml と @WebServlet の対応を集める。 */
function collectServlets(cx) {
  const { classes, mNode, addApi, conf, isSub, find, meth, mark, roots } = cx;

  // ---- web.xml と @WebServlet
  const servlets = [];
  const structs = [];
  const cfgOf = (x) => {
    const r = {};
    for (const p of kids(x, 'init-param')) {
      r[text(kids(p, 'param-name')[0] || { c: [] }).trim()] = text(kids(p, 'param-value')[0] || { c: [] }).trim();
    }
    return r;
  };
  for (const { f, root } of roots('web-app')) {
    const T = (x, n) => text(kids(x, n)[0] || { c: [] }).trim();
    const map = new Map();
    for (const m of kids(root, 'servlet-mapping')) {
      for (const u of kids(m, 'url-pattern')) {
        (map.get(T(m, 'servlet-name')) || map.set(T(m, 'servlet-name'), []).get(T(m, 'servlet-name'))).push(
          text(u).trim(),
        );
      }
    }
    for (const s of kids(root, 'servlet')) {
      servlets.push({
        c: T(s, 'servlet-class'),
        ps: map.get(T(s, 'servlet-name')) || [],
        init: cfgOf(s),
        jsp: T(s, 'jsp-file'),
        f: f.path,
        l: s.l,
      });
    }
    for (const s of kids(root, 'filter')) {
      const c = find(T(s, 'filter-class'));
      if (c) {
        for (const m of c.methods) {
          if (m.n === 'doFilter' && mNode.has(m.id)) {
            mNode.get(m.id).en = 'フィルター';
          }
        }
      }
      if (/struts2|StrutsPrepare/i.test(T(s, 'filter-class'))) {
        conf.s2 = 1;
      }
    }
    for (const s of kids(root, 'listener')) {
      const c = find(T(s, 'listener-class'));
      if (c) {
        for (const m of c.methods) {
          if (/^(contextInitialized|contextDestroyed|sessionCreated|sessionDestroyed)$/.test(m.n) && mNode.has(m.id)) {
            mNode.get(m.id).en = '起動時';
          }
        }
      }
    }
  }
  for (const c of classes) {
    for (const a of c.anns) {
      if (/servlet\/annotation\/WebServlet$/.test(a.t)) {
        servlets.push({ c: c.name, ps: L1(a.a.value ?? a.a.urlPatterns), init: {} });
      }
      if (/servlet\/annotation\/WebFilter$/.test(a.t)) {
        for (const m of c.methods) {
          if (m.n === 'doFilter' && mNode.has(m.id)) {
            mNode.get(m.id).en = 'フィルター';
          }
        }
      }
      if (/servlet\/annotation\/WebListener$/.test(a.t)) {
        for (const m of c.methods) {
          if (/^contextInitialized$/.test(m.n) && mNode.has(m.id)) {
            mNode.get(m.id).en = '起動時';
          }
        }
      }
    }
  }
  const urlOf = (p) => (p.startsWith('*.') ? '/{path}' + p.slice(1) : p.replace(/\/\*$/, '/**'));
  for (const s of servlets) {
    if (/ActionServlet$/.test(s.c)) {
      structs.push(s);
      for (const p of s.ps) {
        if (p.startsWith('*.')) {
          conf.ext1 = p.slice(1);
        } else if (/\/\*$/.test(p)) {
          conf.pre1 = p.slice(0, -2);
          conf.ext1 = '';
        }
      }
      continue;
    }
    if (/DispatcherServlet$/.test(s.c)) {
      for (const p of s.ps) {
        if (p.startsWith('*.')) {
          conf.extS = p.slice(1);
        } else if (/^\/.+\/\*$/.test(p)) {
          conf.preS = p.slice(0, -2);
        }
      }
      continue;
    }
    const c = find(s.c);
    if (!c || isSub(c.name, /gwt\/user\/server\/rpc\/|RemoteServiceServlet$/)) {
      if (c) {
        for (const p of s.ps) {
          c.rpcUrl = p;
        }
      }
      continue;
    }
    for (const m of meth(c, (m) => HTTP[m.n] && /Http/.test(m.d))) {
      for (const p of s.ps) {
        addApi(HTTP[m.n], urlOf(p), m, { args: ['http', 'http'] });
      }
    }
    mark(c);
  }
  cx.structs = structs;
}

/** Spring の XML の Bean と AOP を集める。 */
function collectXmlBeans(cx) {
  const { classes, mNode, C, conf, pointcuts, meth, roots } = cx;

  // ---- Spring の XML
  const beans = new Map();
  const byCls = (n) => beans.get(n) && C.get(beans.get(n).c);
  const pcx = [];
  for (const { f, root } of roots('beans')) {
    for (const x of walk(root)) {
      const n = ln(x);
      if (n === 'bean') {
        const b = {
          c: cls(x.a.class),
          id: x.a.id,
          names: (x.a.name || '').split(/[\s,;]+/).filter(Boolean),
          p: {},
          x,
          parent: x.a.parent,
          f: f.path,
        };
        for (const p of kids(x, 'property')) {
          b.p[p.a.name] = p;
        }
        for (const k in x.a) {
          if (k.startsWith('p:')) {
            b.p[k.slice(2)] = { a: { value: x.a[k] }, c: [] };
          }
        }
        for (const q of [b.id, ...b.names]) {
          if (q) {
            beans.set(q, b);
          }
        }
        if (!b.id && !b.names.length) {
          beans.set('#' + beans.size, b);
        }
      } else if (n === 'scheduled') {
        pcx.push(() => {
          const c = byCls(x.a.ref);
          if (c) {
            for (const m of meth(c, (m) => m.n === x.a.method)) {
              mNode.get(m.id).en = '定期処理';
              mNode
                .get(m.id)
                .a.push(
                  `${x.a.cron ? 'cron=' + x.a.cron : 'fixed=' + (x.a['fixed-delay'] || x.a['fixed-rate'] || '')}`,
                );
            }
          }
        });
      } else if (n === 'pointcut') {
        pointcuts.set(x.a.id, { expr: x.a.expression });
      } else if (n === 'aspect') {
        const ref = x.a.ref;
        for (const p of kids(x, 'pointcut')) {
          pointcuts.set(p.a.id, { expr: p.a.expression });
        }
        for (const p of kids(x)) {
          if (/^(around|before|after|after-returning|after-throwing)$/.test(ln(p))) {
            pcx.push(() => {
              const c = byCls(ref);
              if (c) {
                for (const m of meth(c, (m) => m.n === p.a.method)) {
                  conf.adv.push({
                    n: mNode.get(m.id),
                    pc: p.a.pointcut || pointcuts.get(p.a['pointcut-ref'])?.expr || '',
                    m,
                  });
                }
              }
            });
          }
        }
      }
    }
  }
  conf.adv = [];
  for (const c of classes) {
    for (const m of c.methods) {
      const a = m.anns.find((z) => /\/Pointcut$/.test(z.t));
      if (a) {
        const p = { expr: a.a.value, c, m };
        pointcuts.set(m.n, p);
        pointcuts.set(c.name.replace(/\//g, '.') + '.' + m.n, p);
        pointcuts.set(S(c.name) + '.' + m.n, p);
      }
    }
  }
  pcx.forEach((f) => f());
  conf.pointcuts = pointcuts;
  Object.assign(cx, { beans, byCls });
}

/** XML で指定した URL と、Controller を対応付ける。 */
function collectXmlControllers(cx) {
  const { di, classes, files, mNode, addApi, C, conf, navs, isSub, meth, mark, beans, byCls } = cx;

  const val = (p) =>
    p
      ? (p.a.value ??
        p.a.ref ??
        kids(p)
          .map((v) => (ln(v) === 'value' ? text(v).trim() : v.a.bean || v.a.local || ''))
          .find(Boolean) ??
        '')
      : '';
  const MVC = /^org\/springframework\/web\/servlet\/mvc\//;
  const urls = new Map();
  const addU = (b, u) => (urls.get(b) || urls.set(b, new Set()).get(b)).add(join(u));
  for (const b of beans.values()) {
    if (/ViewResolver$/.test(b.c)) {
      if (b.p.prefix || b.p.suffix) {
        conf.prefix.push(val(b.p.prefix));
        conf.suffix.push(val(b.p.suffix));
      }
    }
    if (/UrlHandlerMapping$/.test(b.c)) {
      for (const k of ['mappings', 'urlMap']) {
        if (b.p[k]) {
          for (const x of walk(b.p[k])) {
            if (ln(x) === 'prop') {
              addU(text(x).trim(), x.a.key);
            } else if (ln(x) === 'entry') {
              addU(x.a['value-ref'] || x.a.value || val(x) || '', x.a.key || '');
            }
          }
          for (const v of kids(b.p[k], 'value')) {
            for (const l of text(v).split('\n')) {
              const m = /^\s*(\S+?)\s*=\s*(\S+)/.exec(l);
              if (m) {
                addU(m[2], m[1]);
              }
            }
          }
        }
      }
    }
    for (const n of [b.id, ...b.names]) {
      if (n?.startsWith('/')) {
        addU(n, n);
      }
    }
    if (/MethodInvokingJobDetailFactoryBean$/.test(b.c)) {
      const c = byCls(val(b.p.targetObject));
      if (c) {
        for (const m of meth(c, (m) => m.n === val(b.p.targetMethod))) {
          mNode.get(m.id).en = '定期処理';
        }
      }
    }
  }
  for (const [k, v] of [
    ...files
      .filter((f) => /application[^/]*\.properties$/.test(f.path))
      .flatMap((f) =>
        [...f.text.matchAll(/^\s*spring\.mvc\.view\.(prefix|suffix)\s*=\s*(\S+)/gm)].map((m) => [m[1], m[2]]),
      ),
  ]) {
    conf[k].push(v);
  }
  for (const [n, us] of urls) {
    const b = beans.get(n);
    const c = b && (C.get(di?.pseudo.get(b.id || b.names[0])) || C.get(b.c));
    if (!c) {
      continue;
    }
    mark(c);
    const multi = isSub(c.name, /MultiActionController$/);
    const ms = meth(c, (m) =>
      multi
        ? /HttpServletRequest;.*HttpServletResponse;/.test(m.d) && m.acc & 1
        : /^(handleRequest|handleRequestInternal|onSubmit|doSubmitAction|processFormSubmission|formBackingObject|referenceData|showForm|handle)$/.test(
            m.n,
          ),
    );
    for (const u of us) {
      for (const m of ms) {
        addApi(
          multi
            ? 'ANY'
            : /^(onSubmit|doSubmitAction|processFormSubmission)$/.test(m.n)
              ? 'POST'
              : /^(formBackingObject|referenceData|showForm)$/.test(m.n)
                ? 'GET'
                : 'ANY',
          multi && /\*/.test(u) ? join(u.replace(/\/[^/]*$/, ''), m.n + (u.match(/\.\w+$/)?.[0] || '')) : u,
          m,
          { args: parseDesc(m.d).a.map((t) => (SRV.test(t.slice(1)) ? 'http' : 'form')) },
        );
      }
    }
    for (const k in b.p) {
      if (/view(name)?$/i.test(k)) {
        const v = val(b.p[k]);
        if (!v) {
          continue;
        }
        const suc = /success/i.test(k);
        for (const m of ms) {
          if (
            /^(onSubmit|doSubmitAction|processFormSubmission)$/.test(m.n) === suc ||
            !ms.some((z) => /^onSubmit|^doSubmit|^processForm/.test(z.n))
          ) {
            navs.push({ s: mNode.get(m.id).id, to: v, l: mNode.get(m.id).l, view: 1 });
          }
        }
      }
    }
  }
  void MVC;
  for (const c of classes) {
    if (
      isSub(c.sup, /^org\/quartz\/Job$|QuartzJobBean$/) ||
      c.itf.some((i) => /^org\/quartz\/(Stateful)?Job$/.test(i))
    ) {
      for (const m of meth(c, (m) => /^(execute|executeInternal)$/.test(m.n))) {
        mNode.get(m.id).en = '定期処理';
      }
    }
  }
}

/** Struts 1 の Action と Tiles を集める。 */
function collectStruts1(cx) {
  const { files, mNode, addApi, issue, C, conf, navs, fwd1, isSub, find, meth, mark, roots, structs, beans } = cx;

  // ---- Struts 1
  const FW = (x) =>
    Object.fromEntries(kids(x, 'forward').map((f) => [f.a.name, { p: f.a.path || f.a.page || '', l: f.l }]));
  for (const { f, root } of roots('struts-config')) {
    let mod = '';
    for (const s of structs) {
      for (const k in s.init) {
        if (/^config\/?/.test(k) && s.init[k].split(',').some((z) => f.path.endsWith(z.trim().replace(/^\//, '')))) {
          mod = k.replace(/^config\/?/, '');
        }
      }
    }
    const glob = FW(kids(root, 'global-forwards')[0] || { c: [] });
    // ワイルドカードの action は、当てはまるクラスごとに展開する
    const raw = kids(kids(root, 'action-mappings')[0] || { c: [] }, 'action');
    const inh = (x, g = 0) => {
      const b = x.a.extends && g < 5 && raw.find((y) => y.a.path === x.a.extends || y.a.actionId === x.a.extends);
      if (!b) {
        return x;
      }
      const q = inh(b, g + 1);
      const own = new Set(kids(x, 'forward').map((f) => f.a.name));
      return {
        ...x,
        a: { ...q.a, ...x.a },
        c: [...x.c, ...q.c.filter((c) => !(c.n && ln(c) === 'forward' && own.has(c.a.name)))],
      };
    };
    const based = new Set(raw.map((x) => x.a.extends).filter(Boolean));
    const acts = raw
      .filter((x) => !(based.has(x.a.path) && /\{\d\}/.test(x.a.type || '') && !/\*/.test(x.a.path)))
      .map((x) => inh(x))
      .flatMap((x) => {
        if (!/\*/.test(x.a.path || '')) {
          return [x];
        }
        const sub = (s, g) => (s || '').replace(/\{(\d)\}/g, (z, i) => g[i] ?? '{x}');
        const mk = (g) => ({
          ...x,
          gen: 1,
          a: Object.fromEntries(
            Object.entries(x.a).map(([k, v]) => [
              k,
              k === 'path'
                ? (() => {
                    let i = 1;
                    return v.replace(/\*\*?/g, () => g[i++] ?? '{x}');
                  })()
                : sub(v, g),
            ]),
          ),
          c: x.c.map((c) =>
            c.a ? { ...c, a: Object.fromEntries(Object.entries(c.a).map(([k, v]) => [k, sub(v, g)])) } : c,
          ),
        });
        const ty = x.a.type || '';
        if (/\{\d\}/.test(ty)) {
          const ix = [...ty.matchAll(/\{(\d)\}/g)].map((m) => +m[1]);
          const re = new RegExp(
            '^' +
              cls(ty)
                .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
                .replace(/\\\{\d\\\}/g, '(\\w+)') +
              '$',
          );
          const l = [...C.values()]
            .map((c) => re.exec(c.name))
            .filter(Boolean)
            .map((m) => {
              const g = [];
              ix.forEach((n, i) => {
                g[n] = m[i + 1];
              });
              return mk(g);
            });
          return l.length ? l : [mk([])];
        }
        const fw = x.a.forward || x.a.include;
        if (!ty && /\{\d\}/.test(fw || '')) {
          const ix = [...fw.matchAll(/\{(\d)\}/g)].map((m) => +m[1]);
          const re = new RegExp(
            '(?:webapp|WebContent|WebRoot|war|web|^)' +
              fw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{\d\\\}/g, '([\\w-]+)') +
              '$',
          );
          const l = files
            .map((f) => re.exec(f.path))
            .filter(Boolean)
            .map((m) => {
              const g = [];
              ix.forEach((n, i) => {
                g[n] = m[i + 1];
              });
              return mk(g);
            });
          if (l.length) {
            return l;
          }
        }
        return [mk([])];
      });
    for (const x of acts) {
      const p = join(conf.pre1, mod, x.a.path) + conf.ext1;
      let ty = x.a.type;
      if (/DelegatingActionProxy$/.test(ty || '') || (!ty && !x.a.forward && !x.a.include && beans.has(x.a.path))) {
        ty = beans.get(join(mod, x.a.path))?.c || beans.get(x.a.path)?.c;
      }
      const c = ty && find(ty);
      const fw = { ...glob, ...FW(x) };
      if (x.a.input) {
        fw['#input'] = { p: x.a.input, l: x.l };
      }
      if (!c) {
        const to = x.a.forward || x.a.include || (/ForwardAction$/.test(ty || '') ? x.a.parameter : null);
        const id = addApi('ANY', p, null, { f: f.path, l: x.l, gen: x.gen });
        if (to) {
          navs.push({ s: id, to: join(mod, to), l: x.l });
        }
        for (const k in FW(x)) {
          navs.push({ s: id, to: join(mod, fw[k].p), l: fw[k].l });
        }
        if (ty && !/^org\/apache\/struts/.test(cls(ty)) && !to) {
          issue('noclass', `Struts の Action が見つかりません: ${ty}`, { f: f.path, l: x.l });
        }
        continue;
      }
      mark(c);
      const prev = fwd1.get(c.name) || {};
      for (const k in fw) {
        (prev[k] ||= []).push(join(mod, fw[k].p));
      }
      fwd1.set(c.name, prev);
      const disp = isSub(c.name, /^org\/apache\/struts\/actions\/(\w*Dispatch\w*)$/);
      const sig = (m) => /Lorg\/apache\/struts\/action\/ActionMapping;/.test(m.d) && m.acc & 1;
      const par0 = x.a.parameter || '';
      const par = par0.split(',')[0].trim();
      let ms = meth(c, (m) => sig(m) && /^(execute|perform)$/.test(m.n));
      const A = { args: ['un', 'form', 'http', 'http'], form: x.a.name, gen: x.gen };
      if (disp) {
        const all = [];
        for (let k = c, g = 0; k && g < 6; k = C.get(k.sup), g++) {
          for (const m of k.methods) {
            if (
              m.code &&
              sig(m) &&
              mNode.has(m.id) &&
              !/^(execute|perform|unspecified|cancelled|dispatchMethod)$/.test(m.n) &&
              !all.some((z) => z.n === m.n)
            ) {
              all.push(m);
            }
          }
        }
        const map1 = isSub(c.name, /MappingDispatchAction$/);
        const fixd = !map1 && par0.includes(',') ? par0.split(',')[1].trim() : null;
        for (const m of all) {
          if (!map1 || m.n === par) {
            addApi('ANY', p, m, { ...A, q: map1 ? null : [par || 'method', m.n], dflt: fixd === m.n });
          }
        }
        if (all.length) {
          ms = ms.filter((m) => m.o === c.name);
        }
      }
      for (const m of ms) {
        addApi('ANY', p, m, A);
      }
    }
  }
  // ---- SiteMesh
  for (const { root } of [...roots('decorators'), ...roots('sitemesh')]) {
    const dir = (root.a.defaultdir || '').replace(/\/$/, '');
    for (const d of walk(root)) {
      if (ln(d) === 'decorator' && d.a.page) {
        const l = kids(d, 'pattern').map((p) => text(p).trim());
        conf.decor.push({ u: `${dir}/${d.a.page.replace(/^\//, '')}`, p: l });
      } else if (ln(d) === 'mapping' && d.a.decorator) {
        conf.decor.push({ u: d.a.decorator, p: [d.a.path || '/*'] });
      } else if (ln(d) === 'excludes') {
        conf.decor.unshift({ u: '', p: kids(d, 'pattern').map((p) => text(p).trim()) });
      }
    }
  }
  // ---- Tiles
  for (const { root } of roots('tiles-definitions')) {
    for (const d of walk(root)) {
      if (ln(d) === 'definition') {
        conf.tiles.set(d.a.name, {
          ex: d.a.extends,
          u: d.a.path || d.a.page || d.a.template || d.a.templateExpression,
          put: Object.fromEntries(
            kids(d)
              .filter((p) => /^put(-?attribute)?$/i.test(ln(p)) && p.a.name)
              .map((p) => [p.a.name, p.a.value || p.a.content || text(p).trim()]),
          ),
          l: [
            d.a.path,
            d.a.page,
            d.a.template,
            d.a.templateExpression,
            ...kids(d)
              .filter((p) => /^put/.test(ln(p)))
              .map((p) => p.a.value || text(p).trim()),
          ].filter((z) => z && /[./]/.test(z)),
        });
      }
    }
  }
}

/** Struts 2 の Action を集める。 */
function collectStruts2(cx) {
  const { files, mNode, addApi, issue, C, conf, navs, find, meth, allM, mark, roots, beans } = cx;

  // ---- Struts 2
  const S2 = roots('struts').concat(roots('xwork'));
  const s2 = (c, m, p, x = {}) => {
    mark(c);
    return addApi('ANY', p, m, { args: [], th: 1, ...x });
  };
  const actionM = (c, n) => meth(c, (m) => m.n === n && !parseDesc(m.d).a.length);
  for (const { root } of S2) {
    for (const k of kids(root, 'constant')) {
      if (k.a.name === 'struts.action.extension') {
        const e = (k.a.value || '').split(',')[0];
        conf.ext2 = e ? '.' + e : '';
      } else if (k.a.name === 'struts.ui.theme') {
        conf.theme = k.a.value;
      }
    }
  }
  for (const f of files) {
    if (/(^|\/)struts\.properties$/.test(f.path)) {
      const m = /^\s*struts\.action\.extension\s*=\s*([^\s,]*)/m.exec(f.text);
      if (m) {
        conf.ext2 = m[1] ? '.' + m[1] : '';
      }
      conf.theme ??= /^\s*struts\.ui\.theme\s*=\s*(\w+)/m.exec(f.text)?.[1];
    }
  }
  // 共通の結果を定義したファイル
  const at = new Map(
    S2.flatMap(({ f, root }) =>
      kids(root, 'package').flatMap((pk) =>
        kids(pk, 'global-results').flatMap((g) => kids(g, 'result').map((r) => [r, f.path])),
      ),
    ),
  );
  const packs = S2.flatMap(({ f, root }) => kids(root, 'package').map((pk) => ({ pk, d: f.path.split('/') })));
  /** 名前に対応するパッケージ。複数のアプリに同じ名前がある場合は、フォルダーが近いものを選ぶ。 */
  const packOf = (name, from) => {
    const near = ({ d }) => d.findIndex((x, i) => x !== from[i]) >>> 0;
    return packs.filter((p) => p.pk.a.name === name).sort((a, b) => near(b) - near(a))[0];
  };
  // 継承元のパッケージで定義した共通の結果も使用する。同じ名前の場合は、継承先を優先する
  const globals = (pk, from, seen = new Set()) => {
    if (!pk || seen.has(pk)) {
      return [];
    }
    seen.add(pk);
    const own = kids(pk, 'global-results').flatMap((g) => kids(g, 'result'));
    const up = (pk.a.extends || '').split(',').flatMap((n) => {
      const p = packOf(n.trim(), from);
      return p ? globals(p.pk, p.d, seen) : [];
    });
    const nm = (r) => r.a.name || 'success';
    return [...own, ...up.filter((r) => !own.some((o) => nm(o) === nm(r)))];
  };
  for (const { f, root } of S2) {
    for (const pk of kids(root, 'package')) {
      const ns = pk.a.namespace || '';
      const gr = globals(pk, f.path.split('/'));
      for (const x of kids(pk, 'action')) {
        const nm = x.a.name || '';
        const cn = (x.a.class || '').trim();
        const mn = (x.a.method || '').trim() || 'execute';
        const wild = /\*/.test(nm);
        const res = [...kids(x, 'result'), ...gr];
        const inst = [];
        const rep = (s, g) => s.replace(/\{(\d)\}/g, (z, i) => g[i - 1] ?? z);
        const bc = (n) => (beans.has(n) ? C.get(beans.get(n).c) : null) || find(n) || (cn ? null : null);
        if (!wild) {
          inst.push([nm, bc(cn), mn, []]);
        } else {
          const parts = nm.split('*');
          const cands = /\{/.test(cn)
            ? [...C.values()].filter((c) => {
                const re = new RegExp(
                  '^' +
                    cls(cn)
                      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
                      .replace(/\\\{\d\\\}/g, '(\\w+)') +
                    '$',
                );
                return re.test(c.name);
              })
            : [bc(cn)].filter(Boolean);
          for (const c of cands) {
            const g = [];
            const m0 = new RegExp(
              '^' +
                cls(cn)
                  .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
                  .replace(/\\\{(\d)\\\}/g, '(\\w+)') +
                '$',
            ).exec(c.name);
            [...cn.matchAll(/\{(\d)\}/g)].forEach((q, i) => {
              g[q[1] - 1] = m0?.[i + 1];
            });
            if (/\{(\d)\}/.test(mn)) {
              const mi = +/\{(\d)\}/.exec(mn)[1] - 1;
              const re = new RegExp('^' + mn.replace(/\{\d\}/, '(\\w+)') + '$');
              for (const m of allM(c)) {
                if (
                  m.acc & 1 &&
                  m.code &&
                  mNode.has(m.id) &&
                  /^\(\)(V|Ljava\/lang\/String;)$/.test(m.d) &&
                  re.test(m.n) &&
                  // 値の取得と、Struts が処理の前に呼び出すメソッドを除く
                  (!/^(get|is|toString)/.test(m.n) || m.d.endsWith('V')) &&
                  !(m.d.endsWith('V') && /^(validate|prepare)/.test(m.n))
                ) {
                  const h = g.slice();
                  h[mi] = re.exec(m.n)[1];
                  let i = 0;
                  inst.push([parts.reduce((a, p) => a + (h[i++] ?? '{x}') + p), c, m.n, h]);
                }
              }
            } else {
              let i = 0;
              inst.push([parts.reduce((a, p) => a + (g[i++] ?? '{x}') + p), c, mn, g]);
            }
          }
        }
        for (const [n, c, m1, g] of inst) {
          const p = join(ns, n) + conf.ext2;
          const src = [];
          if (c) {
            const ms = actionM(c, m1);
            for (const m of ms) {
              src.push(mNode.get(m.id).id);
              s2(c, m, p, wild && (m.spec || m.o !== c.name) ? { gen: 1 } : {});
            }
            if (!ms.length) {
              src.push(addApi('ANY', p, null, { f: f.path, l: x.l }));
            }
          } else {
            if (cn && !/^com\.opensymphony|^org\.apache/.test(cn) && !/\{/.test(cn)) {
              issue('noclass', `Struts の Action が見つかりません: ${cn}`, { f: f.path, l: x.l });
            }
            src.push(addApi('ANY', p, null, { f: f.path, l: x.l }));
          }
          for (const r of res) {
            const ty = r.a.type || 'dispatcher';
            const loc = rep(text(r).trim() || kids(r, 'param').map((q) => text(q).trim())[0] || '', g).replace(
              /[$%]\{[^}]*\}/g,
              '{x}',
            );
            const pa = Object.fromEntries(kids(r, 'param').map((q) => [q.a.name, text(q).trim()]));
            if (!loc || /json|stream|xslt|plaintext/i.test(ty)) {
              continue;
            }
            const to = /redirect-?action|chain/i.test(ty)
              ? join(pa.namespace ?? ns, rep(pa.actionName || loc, g).replace(/[!?].*$/, '')) + conf.ext2
              : loc.startsWith('/') || /tiles/.test(ty)
                ? loc
                : join(ns, loc);
            for (const s of src) {
              navs.push({ s, to, l: r.l, f: at.get(r) || f.path });
            }
          }
        }
      }
    }
  }
  Object.assign(cx, { S2, s2, actionM });
}

/** アノテーションで指定した Struts 2 の Action と、Stripes を集める。 */
function collectStruts2Annotations(cx) {
  const { classes, mNode, addApi, C, conf, navs, isSub, mark, S2, s2, actionM } = cx;

  const hy = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  for (const c of classes) {
    const ac = c.anns.concat(c.methods.flatMap((m) => m.anns));
    const conv = isSub(c.sup, /ActionSupport$/) || ac.some((a) => /struts2\/convention\/annotation\//.test(a.t));
    if (!conv) {
      continue;
    }
    if (!(conf.s2 || S2.length || ac.some((a) => /convention/.test(a.t)))) {
      continue;
    }
    const seg = c.name.split('/').slice(0, -1);
    const ki = Math.max(...['action', 'actions', 'struts', 'struts2'].map((w) => seg.lastIndexOf(w)));
    const ns =
      c.anns.find((a) => /annotation\/Namespace$/.test(a.t))?.a.value ??
      (ki >= 0 ? '/' + seg.slice(ki + 1).join('/') : null);
    const acts = (l) =>
      l.flatMap((a) => (/annotation\/Action$/.test(a.t) ? [a] : /annotation\/Actions$/.test(a.t) ? L1(a.a.value) : []));
    const RS = (l) =>
      l.flatMap((a) => (/annotation\/Result$/.test(a.t) ? [a] : /annotation\/Results$/.test(a.t) ? L1(a.a.value) : []));
    let any = 0;
    const go = (a, m) => {
      any = 1;
      const nm = a.a.value || '';
      const p = (nm.startsWith('/') ? nm : join(ns || '', nm)) + conf.ext2;
      s2(c, m, p);
      for (const r of [...L1(a.a.results), ...RS(c.anns), ...RS(m.anns)]) {
        const pa = L1(r.a?.params);
        const at = (k) => pa[pa.indexOf(k) + 1 || -1];
        const to = /redirect-?action|chain/i.test(r.a?.type || '')
          ? join(at('namespace') ?? ns ?? '', (at('actionName') || r.a.location || '').replace(/[!?].*$/, '')) +
            conf.ext2
          : r.a?.location;
        if (to && !/json|stream/i.test(r.a.type || '')) {
          navs.push({ s: mNode.get(m.id).id, to, l: mNode.get(m.id).l });
        }
      }
    };
    for (const m of c.methods) {
      for (const a of acts(m.anns)) {
        if (mNode.has(m.id)) {
          go(a, m);
        }
      }
    }
    for (const a of acts(c.anns)) {
      for (const m of actionM(c, 'execute')) {
        go(a, m);
      }
    }
    if (
      !any &&
      ki >= 0 &&
      /Action$/.test(c.name) &&
      ![...S2].some(({ root }) => [...walk(root)].some((x) => ln(x) === 'action' && cls(x.a.class) === c.name))
    ) {
      for (const m of actionM(c, 'execute')) {
        const n = hy(S(c.name).replace(/Action$/, ''));
        s2(c, m, join(ns, n) + conf.ext2);
        navs.push({ s: mNode.get(m.id).id, to: `/WEB-INF/content${join(ns, n)}.jsp`, l: mNode.get(m.id).l, opt: 1 });
      }
    }
  }

  // ---- Stripes
  for (const c of classes) {
    if (c.acc & 0x400 || !isSub(c.name, /stripes\/action\/ActionBean$/)) {
      continue;
    }
    mark(c);
    const ub = c.anns.find((a) => /UrlBinding$/.test(a.t))?.a.value;
    const s = c.name.split('/');
    const k = Math.max(...['web', 'www', 'stripes', 'action'].map((w) => s.slice(0, -1).lastIndexOf(w)));
    const p = ub
      ? ub.replace(/\/?\{.*$/, '')
      : join(...s.slice(k + 1, -1), s[s.length - 1].replace(/(ActionBean|Action|Bean)$/, '') + '.action');
    conf.stripes ||= new Map();
    conf.stripes.set(c.name.replace(/[/$]/g, '.'), p);
    for (let q = c, g = 0; q && g < 4; q = C.get(q.sup), g++) {
      for (const m of q.methods) {
        if (
          m.acc & 1 &&
          m.code &&
          mNode.has(m.id) &&
          /\)L[\w/]*\/(Forward|Redirect|Streaming)?Resolution;$/.test(m.d) &&
          !parseDesc(m.d).a.length
        ) {
          addApi('ANY', p, m, {
            args: [],
            th: 1,
            q: m.anns.some((a) => /DefaultHandler$/.test(a.t)) ? ['', m.n] : ['', m.n],
            dflt: m.anns.some((a) => /DefaultHandler$/.test(a.t)),
          });
        }
      }
    }
  }
}

/** JAX-RS のリソースを集める。 */
function collectJaxRs(cx) {
  const { classes, mNode, addApi, C, mark } = cx;

  // ---- JAX-RS
  let app = '';
  for (const c of classes) {
    const a = c.anns.find((x) => /\/ws\/rs\/ApplicationPath$/.test(x.t));
    if (a) {
      app = a.a.value;
    }
  }
  for (const c of classes) {
    const pa = c.anns.find((x) => /\/ws\/rs\/Path$/.test(x.t));
    if (!pa) {
      continue;
    }
    let hit = 0;
    const all = [c, ...c.itf.map((i) => C.get(i)).filter(Boolean)];
    for (const m of c.methods) {
      if (!mNode.has(m.id) || m.acc & 0x1000) {
        continue;
      }
      const as = all.flatMap((k) => k.methods.filter((z) => z.n === m.n && z.d === m.d).flatMap((z) => z.anns));
      const h = as.find((x) => /\/ws\/rs\/(GET|POST|PUT|DELETE|PATCH)$/.test(x.t));
      if (!h) {
        continue;
      }
      hit = 1;
      const mp = as.find((x) => /\/ws\/rs\/Path$/.test(x.t));
      const D = parseDesc(m.d).a;
      addApi(an(h), join(app, pa.a.value, mp?.a.value).replace(/\{\s*(\w+)\s*:[^}]*\}/g, '{$1}'), m, {
        argx: D.map((t, i) => {
          const l = m.pa?.[i] || [];
          const f = (n) => l.find((x) => new RegExp('/ws/rs/' + n + '$').test(x.t))?.a.value;
          return f('PathParam')
            ? ['path', f('PathParam')]
            : f('QueryParam') || f('FormParam')
              ? ['query', f('QueryParam') || f('FormParam')]
              : f('HeaderParam')
                ? ['header', f('HeaderParam')]
                : /\/ws\/rs\/core\//.test(t)
                  ? null
                  : ['body', ''];
        }),
      });
    }
    if (hit) {
      mark(c);
    }
  }
}

/** GWT-RPC と RequestFactory を集める。 */
function collectRpc(cx) {
  const { classes, J, mNode, node, edges, issue, hostNode, C, isSub, find, mark } = cx;

  // ---- GWT-RPC・RequestFactory
  const rpc = [];
  const RPC = /^com\/google\/gwt\/user\/client\/rpc\/RemoteService$/;
  const asyncM = new Map();
  const impls = (i) =>
    [...C.values()].filter((c) => !(c.acc & 0x200) && isSub(c.name, new RegExp('^' + i.replace(/\$/g, '\\$') + '$')));
  for (const c of classes) {
    if (c.acc & 0x200 && isSub(c.name, RPC) && !RPC.test(c.name)) {
      const im = impls(c.name);
      const rel =
        c.anns.find((a) => /RemoteServiceRelativePath$/.test(a.t))?.a.value ||
        im.map((x) => x.rpcUrl).find(Boolean) ||
        '';
      im.forEach((x) => mark(x));
      const A = C.get(c.name + 'Async');
      for (const m of c.methods) {
        if (!(m.acc & 0x400)) {
          continue;
        }
        const D = parseDesc(m.d).a;
        const tg = im
          .map((x) => {
            for (let k = x; k; k = C.get(k.sup)) {
              const t = k.methods.find(
                (z) => z.n === m.n && !(z.acc & 0x1040) && parseDesc(z.d).a.length === D.length && z.code,
              );
              if (t) {
                return t;
              }
            }
            return null;
          })
          .filter(Boolean);
        const n = mNode.get(m.id);
        const id =
          `a:RPC ${S(c.name)}.${m.n}` +
          (c.methods.filter((z) => z.n === m.n).length > 1 ? `(${D.map(S).join(', ').replace(/;/g, '')})` : '');
        node({
          id,
          k: 'api',
          n: id.slice(2),
          m: 'RPC',
          p: `${S(c.name)}.${m.n}`,
          f: n?.f || null,
          l: n?.l || 1,
          e: n?.e || 1,
          d: (n?.d || '').split('\n')[0],
          a: rel ? ['path=' + rel] : [],
        });
        for (const t of tg) {
          if (mNode.has(t.id)) {
            rpc.push([id, t]);
            edges.push({ s: id, t: mNode.get(t.id).id, k: 'call', l: mNode.get(t.id).l });
          }
        }
        if (n) {
          n.del = 1;
        }
        const am =
          A?.methods.find(
            (z) =>
              z.n === m.n &&
              parseDesc(z.d).a.length === D.length + 1 &&
              parseDesc(z.d).a.slice(0, -1).join() === D.join(),
          ) || A?.methods.find((z) => z.n === m.n && parseDesc(z.d).a.length === D.length + 1);
        if (am) {
          asyncM.set(am.id, { id, tg: tg.map((t) => t.id), drop: 1 });
          const q = mNode.get(am.id);
          if (q) {
            q.del = 1;
          }
        }
        if (!im.length) {
          issue('noapi', `GWT-RPC の実装クラスが見つかりません: ${S(c.name)}`, { id: n?.id, f: n?.f, l: n?.l });
        }
      }
    }
  }
  const RQ = /requestfactory\/shared\/RequestContext$/;
  for (const c of classes) {
    if (c.acc & 0x200 && c.itf.some((i) => isSub(i, RQ))) {
      const sa = c.anns.find((a) => /requestfactory\/shared\/(Service|ServiceName)$/.test(a.t));
      const im = sa && find(String(sa.a.value).replace(/^L|;$/g, ''));
      if (!im) {
        continue;
      }
      for (const m of c.methods) {
        if (!(m.acc & 0x400)) {
          continue;
        }
        const n = mNode.get(m.id);
        const D = parseDesc(m.d).a;
        const inst = /InstanceRequest;$/.test(m.d);
        const tg = im.methods.filter(
          (z) => z.n === m.n && z.code && !(z.acc & 0x1040) && parseDesc(z.d).a.length === D.length,
        );
        const id = `a:RF ${S(c.name)}.${m.n}`;
        node({
          id,
          k: 'api',
          n: id.slice(2),
          m: 'RF',
          p: `${S(c.name)}.${m.n}`,
          f: n?.f || null,
          l: n?.l || 1,
          e: n?.e || 1,
          d: '',
          a: [],
        });
        for (const t of tg) {
          if (mNode.has(t.id)) {
            rpc.push([id, t]);
            edges.push({ s: id, t: mNode.get(t.id).id, k: 'call', l: mNode.get(t.id).l });
          }
        }
        if (n) {
          n.del = 1;
        }
        asyncM.set(m.id, { id, tg: tg.map((t) => t.id), inst });
      }
    }
  }
  // 呼び出し元のメソッドから、実装クラスのメソッドへつなぐ
  if (asyncM.size) {
    for (const [id, inf] of J.infos) {
      for (const c of inf.calls) {
        const a = asyncM.get(c.id);
        if (a) {
          const n = hostNode(id);
          if (n) {
            edges.push({ s: n.id, t: a.id, k: 'http', l: c.l });
          }
        }
      }
      for (const s of inf.sites.slice()) {
        const a = s.ids.map((i) => asyncM.get(i)).find(Boolean);
        if (a?.tg.length) {
          inf.sites.push({ ids: a.tg, a: a.drop ? s.a.slice(0, -1) : s.a, r: null, l: s.l, c: s.c, rpc: a.id });
        }
      }
    }
  }
  Object.assign(cx, { rpc, asyncM });
}

/** 画面への転送を集め、結果をまとめる。 */
function collectForwards(cx) {
  const { J, hostNode, C, conf, navs, fwd1, isSub, beans, rpc, asyncM } = cx;

  // ---- 画面への転送
  const strs = (e, o = [], d = 0) => {
    if (!e || d > 8) {
      return o;
    }
    if (e.k === 'c') {
      if (typeof e.v === 'string') {
        o.push(e.v);
      }
    } else if (e.k === 's') {
      strs(J.statics.get(e.o + '.' + e.n), o, d + 1);
    } else if (e.k === 'alt') {
      e.a.forEach((x) => strs(x, o, d + 1));
    } else if (e.k === 'cat') {
      let i = 0;
      const p = [...e.r]
        .map((c) => {
          if (c !== '\u0001') {
            return c;
          }
          const q = strs(e.a[i++], [], d + 1);
          return q.length === 1 ? q[0] : '{x}';
        })
        .join('');
      o.push(p);
    } else if (
      e.k === 'new' &&
      /(ModelAndView|RedirectView|InternalResourceView|JstlView|(Forward|Redirect)Resolution|ActionForward|ActionRedirect)$/.test(
        e.o,
      )
    ) {
      strs(e.a?.[0], o, d + 1);
    } else if (e.k === 'x' && /ModelAndView|ActionForward/.test(e.o) && e.r) {
      strs(e.r, o, d + 1);
    }
    return o;
  };
  for (const [id, inf] of J.infos) {
    const n = hostNode(id);
    if (!n) {
      continue;
    }
    const c = C.get((J.mIndex.get(id) || {}).o);
    if (!c) {
      continue;
    }
    for (const x of inf.ext || []) {
      if (/ActionMapping$/.test(x.o) && x.n === 'findForward') {
        const fw =
          fwd1.get(c.name) ||
          [...fwd1.entries()]
            .filter(([k]) => isSub(k, new RegExp('^' + c.name.replace(/\$/g, '\\$') + '$')))
            .reduce((a, [, v]) => {
              for (const k in v) {
                (a[k] ||= []).push(...v[k]);
              }
              return a;
            }, {});
        for (const k of J.solve(x.a[0]).k) {
          if (k[0] === 'S') {
            const l = fw[k.slice(2)];
            if (l) {
              for (const to of new Set(l)) {
                navs.push({ s: n.id, to, l: x.l });
              }
            }
          }
        }
      } else if (/getRequestDispatcher|sendRedirect/.test(x.n)) {
        for (const k of [
          ...J.solve(x.a[0])
            .k.filter((z) => z[0] === 'S')
            .map((z) => z.slice(2)),
          ...strs(x.a[0]?.e),
        ]) {
          navs.push({ s: n.id, to: k, l: x.l });
        }
      }
    }
    const ctl =
      (c.anns.some((a) => /\/Controller$/.test(a.t)) && !c.anns.some((a) => /RestController|ResponseBody/.test(a.t))) ||
      conf.ctl.has(c.name) ||
      isSub(c.name, /^org\/springframework\/web\/servlet\/mvc\/Controller$|AbstractController$/);
    const M = J.mIndex.get(id);
    if (
      ctl &&
      M &&
      /\)L(java\/lang\/String|org\/springframework\/web\/servlet\/(ModelAndView|View)|[\w/]*Resolution|org\/apache\/struts\/action\/ActionForward);$/.test(
        M.d,
      ) &&
      !M.anns.some((a) => /ResponseBody$/.test(a.t))
    ) {
      for (const r of inf.rets) {
        for (const s of strs(r.e)) {
          navs.push({ s: n.id, to: s, l: n.l, view: !/Resolution;$|String;$/.test(M.d) || !conf.s2 ? 1 : 0 });
        }
      }
    }
  }
  return { conf, navs, asyncM, beans, rpc };
}

/**
 * AOP の対象の指定を、クラスとメソッドの判定に変換する。at は、指定を記述したクラス（c）とメソッド（m）。
 * 返り値の ann は、アノテーションで対象を限定していることを表す。
 */
export function pointcutMatch(expr, pcs, isSub, beansOf, at = {}, d = 0) {
  if (d > 6 || !expr) {
    return null;
  }
  const s = expr.trim();
  const strip = (z) => {
    while (z[0] === '(' && match(z, 0) === z.length - 1) {
      z = z.slice(1, -1).trim();
    }
    return z;
  };
  const match = (z, i) => {
    let k = 0;
    for (let j = i; j < z.length; j++) {
      if (z[j] === '(') {
        k++;
      } else if (z[j] === ')' && !--k) {
        return j;
      }
    }
    return -1;
  };
  const split = (z, op) => {
    const o = [];
    let k = 0;
    let b = 0;
    for (let i = 0; i < z.length; i++) {
      if (z[i] === '(') {
        k++;
      } else if (z[i] === ')') {
        k--;
      } else if (!k && z.startsWith(op, i)) {
        o.push(z.slice(b, i));
        b = i + op.length;
        i = b - 1;
      }
    }
    o.push(z.slice(b));
    return o;
  };
  const t = strip(
    s
      .replace(/\s+(and)\s+/g, ' && ')
      .replace(/\s+(or)\s+/g, ' || ')
      .replace(/(^|\s)not\s+/g, '$1!'),
  );
  const or = split(t, '||');
  if (or.length > 1) {
    const l = or.map((x) => pointcutMatch(x, pcs, isSub, beansOf, at, d + 1)).filter(Boolean);
    return l.length ? Object.assign((c, m) => l.some((f) => f(c, m)), { ann: l.every((f) => f.ann) }) : null;
  }
  const and = split(t, '&&');
  if (and.length > 1) {
    const l = and.map((x) => pointcutMatch(x, pcs, isSub, beansOf, at, d + 1)).filter(Boolean);
    return l.length ? Object.assign((c, m) => l.every((f) => f(c, m)), { ann: l.some((f) => f.ann) }) : null;
  }
  if (t[0] === '!') {
    const f = pointcutMatch(t.slice(1), pcs, isSub, beansOf, at, d + 1);
    return f && ((c, m) => !f(c, m));
  }
  const q = /^([\w.@]+)\s*\(([\s\S]*)\)$/.exec(t);
  if (!q) {
    return null;
  }
  const [, k, a] = q;
  const rx = (p) =>
    new RegExp(
      '^' +
        p
          .trim()
          .replace(/[$^()|[\]\\]/g, '\\$&')
          .replace(/\.\./g, '\u0001')
          .replace(/\./g, '[.]')
          .replace(/\*/g, '[^.]*')
          .replace(/\u0001/g, '[.](?:.*[.])?') +
        '$',
    );
  const cn = (c) => c.name.replace(/[/$]/g, '.');
  if (k === 'execution' || k === 'call') {
    const i = a.lastIndexOf('(');
    const h = a.slice(0, i).trim().split(/\s+/).pop();
    const ps = a.slice(i + 1, a.lastIndexOf(')')).trim();
    const j = h.lastIndexOf('.');
    const mn = rx(j >= 0 ? h.slice(j + 1) : h);
    const ty = j >= 0 ? h.slice(0, j) : null;
    const tr = ty && rx(ty.replace(/\.$/, '..*').replace(/\+$/, ''));
    const np = ps === '..' || /\.\./.test(ps) ? -1 : ps === '' ? 0 : ps.split(',').length;
    const pub = /^\s*public\b/.test(a);
    return (c, m) =>
      mn.test(m.n) &&
      (np < 0 || parseDesc(m.d).a.length === np) &&
      (!pub || m.acc & 1) &&
      (!tr || tr.test(cn(c)) || isSub(c, tr));
  }
  if (k === 'within' && a.trim()[0] === '@') {
    const t = a.trim().split(/\s+/)[0].slice(1).replace(/\./g, '/');
    return (c) => c.anns.some((x) => x.t === t || x.t.endsWith('/' + t));
  }
  if (k === 'within') {
    const r = rx(a);
    return (c) => r.test(cn(c));
  }
  if (k === 'target' || k === 'this') {
    return /^[a-z]\w*$/.test(a)
      ? null
      : (
          (r) => (c) =>
            r.test(cn(c)) || isSub(c, r)
        )(rx(a));
  }
  if (k === 'bean') {
    const r = rx(a);
    return (c) => beansOf(c).some((n) => r.test(n));
  }
  if (/^@(annotation|within|target)$/.test(k)) {
    const is = annotationMatch(a.trim(), at);
    return is && Object.assign((c, m) => (k === '@annotation' ? m : c).anns.some(is), { ann: true });
  }
  if (/^@/.test(k) || k === 'args') {
    return null;
  }
  // 同じ名前の指定が複数のクラスにあるため、記述したクラスの中を先に探す
  const own = at.c && !k.includes('.') && pcs.get(at.c.name.replace(/\//g, '.') + '.' + k);
  const ref = own || pcs.get(k) || pcs.get(k.split('.').slice(-2).join('.')) || pcs.get(k.split('.').pop());
  return ref ? pointcutMatch(ref.expr, pcs, isSub, beansOf, ref, d + 1) : null;
}

/** AOP の対象の指定に記述したアノテーションの判定。引数の名前の場合は、引数の型を使用する。 */
function annotationMatch(name, at) {
  if (/^[a-z]\w*$/.test(name)) {
    const i = at.m?.pn?.indexOf(name) ?? -1;
    const t = i >= 0 && parseDesc(at.m.d).a[i]?.slice(1, -1);
    return t ? (x) => x.t === t : null;
  }
  const t = name.replace(/\./g, '/');
  return (x) => x.t === t || x.t.replace(/\$/g, '/') === t || (!t.includes('/') && x.t.endsWith('/' + t));
}

/** Spring の bean と、フィールドに設定される実装クラス。 */
export function prepareBeans(classes, xmls) {
  const C = new Map(classes.map((c) => [c.name, c]));
  const byName = new Map();
  const refs = new Map();
  const multi = new Map();
  const pseudo = new Map();
  const put = (k, v) => (refs.get(k) || refs.set(k, new Set()).get(k)).add(v);
  const xb = [];
  for (const { root } of xmls) {
    if (ln(root) === 'beans') {
      for (const x of walk(root)) {
        if (ln(x) === 'bean') {
          const b = {
            c: cls(x.a.class),
            ns: [x.a.id, ...(x.a.name || '').split(/[\s,;]+/)].filter(Boolean),
            x,
            parent: x.a.parent,
          };
          xb.push(b);
          for (const n of b.ns) {
            if (b.c) {
              byName.set(n, b.c);
            }
          }
        }
      }
    }
  }
  const AN = /\/(Component|Service|Repository|Controller|RestController|Named|Mapper)$/;
  const dec = (n) => (/^[A-Z]{2}/.test(n) ? n : n[0].toLowerCase() + n.slice(1));
  const ann = new Map();
  for (const c of classes) {
    const a = c.anns.find((z) => AN.test(z.t));
    if (a) {
      const n = (typeof a.a.value === 'string' && a.a.value) || dec(S(c.name).split('.').pop());
      if (!byName.has(n)) {
        byName.set(n, c.name);
      }
      ann.set(c.name, n);
    }
  }
  const real = (n) => {
    const b = byName.get(n);
    return b && C.has(b) ? b : null;
  };
  const target = (n) => {
    const b = xb.find((z) => z.ns.includes(n));
    if (!b) {
      return real(n);
    }
    if (/ProxyFactoryBean$/.test(b.c || '')) {
      const p = kids(b.x, 'property').find((z) => /^target(Name|BeanName)?$/.test(z.a.name));
      const inner = p && [...walk(p)].find((z) => ln(z) === 'bean' && z.a.class);
      return inner ? cls(inner.a.class) : p ? target(refOf(p) || p.a.value) : null;
    }
    if (!b.c && b.parent) {
      const p = kids(b.x, 'property').find((z) => z.a.name === 'target');
      const inner = p && [...walk(p)].find((z) => ln(z) === 'bean' && z.a.class);
      return inner ? cls(inner.a.class) : p ? target(refOf(p)) : null;
    }
    return real(n);
  };
  const refOf = (p) =>
    p.a.ref ||
    kids(p, 'ref')
      .map((r) => r.a.bean || r.a.local)
      .find(Boolean) ||
    null;
  const cnt = new Map();
  for (const b of xb) {
    if (C.has(b.c)) {
      cnt.set(b.c, (cnt.get(b.c) || 0) + 1);
    }
  }
  for (const b of xb) {
    if (!C.has(b.c)) {
      continue;
    }
    const ps = [];
    for (const p of kids(b.x, 'property')) {
      const inner = kids(p, 'bean')[0];
      const t = inner?.a.class ? cls(inner.a.class) : refOf(p) ? target(refOf(p)) : null;
      if (t && C.has(t)) {
        ps.push([p.a.name, t]);
      }
    }
    let on = b.c;
    if (cnt.get(b.c) > 1 && b.ns.length && ps.length && pseudo.size < 400) {
      const c = C.get(b.c);
      const n = `${b.c}@${b.ns[0].replace(/^.*\//, '')}`;
      if (!C.has(n)) {
        const q = {
          ...c,
          name: n,
          sup: b.c,
          itf: [],
          methods: [],
          fields: [],
          sig: null,
          acc: c.acc & ~0x600,
          pseudo: 1,
        };
        classes.push(q);
        C.set(n, q);
        multi.set(b.c, 1);
        for (const z of b.ns) {
          pseudo.set(z, n);
        }
      }
      on = n;
    }
    for (const [f, t] of ps) {
      for (let k = C.get(on), g = 0; k && g < 10; k = C.get(k.sup), g++) {
        put(on + '.' + f, t);
        break;
      }
    }
  }
  // アノテーションによる指定と、フィールド名による選択
  const impl = new Map();
  for (const c of classes) {
    if (!(c.acc & 0x600) && !c.pseudo) {
      const go = (n, g) => {
        const k = C.get(n);
        if (!k || g > 10) {
          return;
        }
        for (const i of [k.sup, ...k.itf]) {
          if (C.has(i)) {
            (impl.get(i) || impl.set(i, new Set()).get(i)).add(c.name);
            go(i, g + 1);
          }
        }
      };
      go(c.name, 0);
    }
  }
  for (const c of classes) {
    for (const f of c.fields) {
      const t = f.d[0] === 'L' ? f.d.slice(1, -1) : '';
      if ((impl.get(t)?.size || 0) < 2) {
        continue;
      }
      const inj = f.anns.some((a) => /\/(Autowired|Resource|Inject)$/.test(a.t));
      const q = f.anns
        .map((a) => (/\/(Qualifier|Named)$/.test(a.t) ? a.a.value : /\/Resource$/.test(a.t) ? a.a.name : null))
        .find(Boolean);
      const n = q || (inj ? f.n : null);
      const r = n && real(n);
      if (r && impl.get(t).has(r)) {
        put(c.name + '.' + f.n, r);
      }
    }
  }
  return { refs, multi, pseudo, byName };
}
