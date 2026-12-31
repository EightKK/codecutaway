// HTML・JSP・Thymeleaf・jQuery などの画面の解析。
import { base, isClassic, isLib, scanHtml } from './html.js';
import { bundleOf, messageOf, refText } from './web-messages.js';
import { MESSAGE, bound, guessField, jsfField, tagFields } from './web-tags.js';
import { defineEvaluator, indexFunctions } from './web-eval.js';
import { defineFormLookup, defineRequestFields } from './web-forms.js';
import { defineEvents, finishWeb, linkEvents, linkMarkup, linkRequests } from './web-link.js';

export function analyzeWeb({ files, conf, msg, eventsOnly, views = [], superOf }) {
  const cx = { files, conf, msg, eventsOnly, views, superOf };
  collectPages(cx);
  readTemplates(cx);
  linkScripts(cx);
  indexFunctions(cx);
  defineEvaluator(cx);
  defineFormLookup(cx);
  defineRequestFields(cx);
  defineEvents(cx);
  linkEvents(cx);
  linkRequests(cx);
  linkMarkup(cx);
  return finishWeb(cx);
}

/** HTML・JSP と JavaScript のファイルを集め、画面として登録する。 */
function collectPages(cx) {
  const { files, msg } = cx;

  const nodes = [];
  const edges = [];
  const http = [];
  const navs = [];
  const errors = [];
  const idx = new Map();
  const add = (n) => {
    if (!idx.has(n.id)) {
      idx.set(n.id, n);
      nodes.push(n);
    }
    return idx.get(n.id);
  };
  const E = (s, t, k, l) => edges.push({ s, t, k, l });
  const pages = files.filter((f) => /\.(jsp|jspx|jspf|tag|html?|xhtml|ftl)$/i.test(f.path) && !isLib(f));
  const js = files.filter((f) => isClassic(f) && !isLib(f) && f.text.length < 1.5e6);
  const all = [...pages.map((f) => f.path)];
  // 画面を表示する Action のクラスと、その継承元。Struts 2 の、クラスごとの文言を選択するために使用する
  let shown = null;
  const near = (p) => {
    if (!shown) {
      shown = new Map();
      for (const v of cx.views) {
        const c = /^j:([^.]+)\./.exec(v.s)?.[1];
        const to = c && /\.\w+$/.test(v.to || '') && findPage(v.to);
        if (to) {
          const l = shown.get(to) || [];
          for (let k = c; k && !/^java\//.test(k) && !l.includes(k); k = cx.superOf?.(k)) {
            l.push(k);
          }
          shown.set(to, l);
        }
      }
    }
    return shown.get(p);
  };
  /** 文言。q は画面（省略した場合は解析中の画面）、x はタグ、b は文言のファイルの名前。 */
  const T = (k, q = cx.now, x = null, b = '') =>
    k
      ? msg.get(k, () => (q ? { page: q.f.path, near: near(q.f.path), bundle: b || bundleOf(cx, q, x) } : {}))
      : undefined;
  const root = (p) => {
    const m =
      /^(.*?(?:src\/main\/webapp|WebContent|WebRoot|webapp|\/war|src\/main\/resources\/(?:templates|static|public|META-INF\/resources)))(\/.*)$/.exec(
        p,
      ) || /^((?:war|webapp|WebContent|web|public|static|docroot))(\/.*)$/.exec(p);
    return m ? m[2] : '/' + p;
  };
  const byRoute = new Map();
  for (const p of all) {
    if (!byRoute.has(root(p))) {
      byRoute.set(root(p), p);
    }
  }
  /** 転送先・インクルード先のパスから、ファイルを探す。 */
  const findPage = (u, from) => {
    if (!u) {
      return null;
    }
    u = u
      .replace(/[?#].*$/, '')
      .replace(/::.*$/, '')
      .replace(/^~\{\s*|\s*\}$/g, '')
      .replace(/^\s*|\s*$/g, '');
    if (!u || /^(https?:|mailto:|javascript:)/.test(u)) {
      return null;
    }
    const top = cx.roots?.size && /^\/[^/]+(?=\/)/.exec(u)?.[0];
    if (top && cx.roots.has(top)) {
      u = u.slice(top.length);
    }
    if (!u.startsWith('/') && from) {
      const d = root(from).replace(/[^/]*$/, '');
      const q = [];
      for (const s of (d + u).split('/')) {
        if (s === '..') {
          q.pop();
        } else if (s !== '.') {
          q.push(s);
        }
      }
      const r = byRoute.get(q.join('/').replace(/\/+/g, '/'));
      if (r) {
        return r;
      }
    }
    return (
      byRoute.get(u.startsWith('/') ? u : '/' + u) ||
      (u.length > 4 ? all.find((p) => p.endsWith(u.startsWith('/') ? u : '/' + u)) : null) ||
      null
    );
  };
  // コンテキストパスとみなす、URL の先頭の階層。API と対応付けるときに設定する
  const roots = new Set();
  Object.assign(cx, { nodes, edges, http, navs, errors, idx, add, E, pages, js, T, root, roots, findPage });
}

/** テンプレートの中の URL・フォーム・リンクの書き方を読み取る。 */
function readTemplates(cx) {
  const { conf, errors, add, pages, T, root } = cx;

  const s1url = (a) => {
    a = a.split('?');
    const x = a[0];
    const u = /\.\w+$/.test(x) ? x : (conf.pre1 || '') + (x.startsWith('/') ? x : '/' + x) + conf.ext1;
    return u + (a[1] ? '?' + a[1] : '');
  };
  const s2url = (a, ns) => {
    a = a.replace(/^%\{|\}$/g, '');
    const [x, q] = a.split('?');
    const [n, m] = x.split('!');
    return (
      ('/' + (ns || '').replace(/^\//, '') + '/' + n).replace(/\/+/g, '/') +
      (/\.\w+$/.test(n) ? '' : conf.ext2) +
      (m || q ? '?' + (m ? 'method:' + m + '=' : '') + (q || '') : '')
    );
  };
  const bean = (c) =>
    conf.stripes?.get(c) || [...(conf.stripes || [])].find(([k]) => k.endsWith('.' + c.split('.').pop()))?.[1];
  const label = (v, q = cx.now) =>
    (v || '')
      .replace(/\[\[[^\]]*\]\]|\[\([^)]*\)\]/g, '')
      .replace(/^#\{([\s\S]*)\}$/, (z, k) => refText(cx, q, k)?.t ?? k.replace(/\(.*\)$/s, ''))
      .replace(/^\{getText\((.*?)\)\}$/, (z, k) => T(k.replace(/['"]/g, '')) || k)
      .replace(/\{[^}]*\}/g, '')
      .replace(/[:：*※]\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  const P = new Map();
  const decor = new Set((conf.decor || []).map((d) => cx.findPage(d.u)).filter(Boolean));
  for (const f of pages) {
    let h;
    try {
      h = scanHtml(f.text, { s1url, s2url, bean, decor: decor.has(f.path) });
    } catch (e) {
      errors.push({ f: f.path, m: String(e.message || e) });
      continue;
    }
    const { els } = h;
    const now = { f, els };
    cx.now = now;
    // Thymeleaf の文言は、タグの中に書いた見本の文字列より優先する
    const thMsg = (y) => {
      const v = y.a?.['th:text'] ?? y.a?.['data-th-text'];
      return /^\s*#\{/.test(v || '') ? label(v.trim(), now) : '';
    };
    const textIn = (x) => {
      let o = thMsg(x);
      if (o) {
        return o;
      }
      for (let i = x.i + 1; i < x.end; i++) {
        const y = els[i];
        const t = y.n && thMsg(y);
        if (t) {
          o += ' ' + t;
          i = Math.max(i, y.end - 1);
        } else if (y.t) {
          o += ' ' + y.t;
        } else {
          const k = msgOf(y);
          if (k) {
            o += ' ' + k;
          }
        }
      }
      return o.trim();
    };
    const msgOf = (y) =>
      MESSAGE.test(y.n)
        ? messageOf(cx, now, y).t
        : /^(c:out|s:property|bean:write)$/.test(y.n)
          ? ''
          : y.a['th:text']
            ? label(y.a['th:text'], now)
            : '';
    const ti = els.find((x) => x.n && /^title$/i.test(x.n));
    const h1 = els.find((x) => x.n && /^h[12]$/i.test(x.n));
    const at0 = root(f.path);
    const tt = label((ti && textIn(ti)) || (h1 && textIn(h1)) || '');
    const id = 'f:' + f.path;
    const frag =
      /\.(jspf|tag)$/i.test(f.path) || !els.some((x) => x.n && /^(html|frameset|form|body|html:html)$/i.test(x.n));
    add({
      id,
      k: frag && !/\.html?$/.test(f.path) ? 'comp' : 'page',
      n: tt && tt.length < 60 && !frag ? tt : base(f.path),
      route: at0,
      f: f.path,
      l: 1,
      e: h.lines,
      d: '',
      w: 1,
    });
    // 項目
    const labels = new Map();
    for (const x of els) {
      if (x.n && /^(label|[hp]:outputlabel)$/i.test(x.n) && x.a.for) {
        labels.set(x.a.for, label(textIn(x) || x.a.value));
      }
    }
    const near = (x) => {
      for (let u = x.up; u; u = u.up) {
        if (/^label$/i.test(u.n)) {
          return label(textIn(u));
        }
      }
      let td = null;
      for (let u = x.up; u; u = u.up) {
        if (/^(td|dd|div|p|li)$/i.test(u.n)) {
          td = u;
          break;
        }
      }
      const cut = td && /^(td|dd)$/i.test(td.n) ? td.i : x.i;
      let s = '';
      for (let i = cut - 1, k = 0; i >= 0 && k < 14; i--, k++) {
        const y = els[i];
        if (y.n && /^(tr|form|table|html:form|s:form)$/i.test(y.n)) {
          break;
        }
        if (y.t && y.t.replace(/\{[^}]*\}/g, '').trim().length > 1) {
          s = y.t;
          break;
        }
        if (y.n) {
          const q = msgOf(y);
          if (q) {
            s = q;
            break;
          }
        }
      }
      if (s) {
        return label(s);
      }
      if (td && /^td$/i.test(td.n)) {
        const tr = td.up;
        const tb = (() => {
          for (let u = tr; u; u = u.up) {
            if (/^table$/i.test(u.n)) {
              return u;
            }
          }
          return null;
        })();
        if (tb) {
          const ci = els.filter((y) => y.n && /^(td|th)$/i.test(y.n) && y.up === tr).indexOf(td);
          const hr = els.find(
            (y) =>
              y.n &&
              /^tr$/i.test(y.n) &&
              y.i > tb.i &&
              y.i < tb.end &&
              els.some((z) => z.n && /^th$/i.test(z.n) && z.up === y),
          );
          const c = hr && els.filter((y) => y.n && /^(td|th)$/i.test(y.n) && y.up === hr)[ci];
          if (c) {
            return label(textIn(c));
          }
        }
      }
      return '';
    };
    const fields = [];
    for (const x of els) {
      if (!x.n) {
        continue;
      }
      const n = x.n.toLowerCase();
      const a = x.a;
      let nm = null;
      let ty = 'text';
      if (/^(input|select|textarea)$/.test(n)) {
        nm = a.name || (a['th:field'] ? a['th:field'].replace(/^[*$]?\{|\}$/g, '') : null) || a.id;
        ty = n === 'input' ? (a.type || 'text').toLowerCase() : n;
      } else if (/^html:(text|password|textarea|select|checkbox|radio|hidden|file|multibox)$/.test(n)) {
        nm = a.property;
        ty = n.slice(5);
      } else if (
        /^(s|form|sf|stripes|sx):(textfield|input|password|textarea|select|checkbox|checkboxes|checkboxlist|radio|radiobutton|radiobuttons|hidden|file|text|combobox|datetimepicker|doubleselect)$/.test(
          n,
        )
      ) {
        nm = a.path || a.name || (/^sx?:/.test(n) && a.key) || a.id;
        ty = n.split(':')[1];
      } else if (guessField(n, a) || jsfField(n, a)) {
        ({ n: nm, ty } = guessField(n, a) || jsfField(n, a));
      } else if (
        /:(input|field|text|select)\w*$/i.test(n) &&
        a.name &&
        !/^(c|fmt|x|sql|jsp|tiles|bean|logic):/.test(n)
      ) {
        nm = a.name;
      } else {
        continue;
      }
      if (/^_?\{status\.expression\}$/.test(nm || '')) {
        let u = x.up;
        while (u && !/^spring:bind$/i.test(u.n)) {
          u = u.up;
        }
        nm = u ? (nm[0] === '_' ? '_' : '') + bound(u).join('.') : nm;
      }
      if (/^(submit|button|image|reset)$/.test(ty) || (!nm && !a.id)) {
        continue;
      }
      const lb =
        label(a.label || a['aria-label']) ||
        (a.key && T(a.key, cx.now, x)) ||
        labels.get(a.id) ||
        label(a.title) ||
        labels.get(nm) ||
        (ty === 'hidden' ? '' : near(x)) ||
        label(a.placeholder ?? a['th:placeholder'] ?? a['data-th-placeholder']) ||
        nm ||
        a.id;
      fields.push({ x, n: nm, id: a.id || a.styleId, lb, ty, v: a.value, l: x.l });
    }
    // フォーム
    const forms = [];
    for (const x of els) {
      if (!x.n) {
        continue;
      }
      const n = x.n.toLowerCase();
      const a = x.a;
      if (!/^(form|html:form|s:form|form:form|sf:form|stripes:form)$/.test(n)) {
        continue;
      }
      let u = a.action;
      let m = (a.method || a['th:method'] || 'get').toUpperCase();
      if (n === 'html:form') {
        u = s1url(a.action || '');
        m = (a.method || 'post').toUpperCase();
      } else if (n === 's:form') {
        m = (a.method || 'post').toUpperCase();
        u = a.action
          ? /^\//.test(a.action) && !a.namespace
            ? a.action + (/\.\w+$/.test(a.action) ? '' : conf.ext2)
            : s2url(a.action, a.namespace)
          : '';
      } else if (n === 'stripes:form') {
        u = a.beanclass ? bean(a.beanclass) : a.action;
        m = (a.method || 'post').toUpperCase();
      } else if (/^(form|sf):form$/.test(n)) {
        u = a.action || a.servletRelativeAction || '';
        m = (a.method || 'post').toUpperCase();
      }
      if (a['th:action'] || a['data-th-action']) {
        u = thUrl(a['th:action'] || a['data-th-action']);
      }
      forms.push({
        x,
        u: u || '',
        m,
        id: a.id || a.styleId || a.name,
        nm: a.name,
        fs: fields.filter((q) => q.x.i > x.i && q.x.i < x.end),
        l: x.l,
        src: f.path,
      });
      const hm = forms[forms.length - 1].fs.find((q) => q.n === '_method');
      if (hm?.v) {
        forms[forms.length - 1].m = hm.v.toUpperCase();
      }
    }
    P.set(f.path, { f, h, id, fields, forms, els, textIn, msgOf, js: [], used: new Set() });
  }
  function thUrl(v) {
    const m = /^\s*@\{([\s\S]*)\}\s*$/.exec(v);
    let s = m ? m[1] : v;
    s = s.replace(/^~/, '');
    const q = /^([^(]*)\(([\s\S]*)\)\s*$/.exec(s);
    let u = (q ? q[1] : s).trim();
    if (/^\{?\s*'/.test(u) || /\+/.test(u)) {
      u = u.replace(/'\s*\+\s*[^']*(?:\+\s*'|$)|^[^'/]*\+\s*'/g, '{x}').replace(/'/g, '');
    }
    if (q) {
      for (const p of q[2].split(/,(?![^(]*\))/)) {
        const [k, z] = p.split('=');
        if (k && !u.includes(`{${k.trim()}}`)) {
          u +=
            (u.includes('?') ? '&' : '?') +
            k.trim() +
            '=' +
            (/^\s*'/.test(z || '') ? z.trim().replace(/'/g, '') : '{x}');
        }
      }
    }
    return u.replace(/__\{?[^_]*\}?__/g, '{x}').replace(/[$*]\{[^}]*\}/g, '{x}');
  }
  Object.assign(cx, { s1url, s2url, bean, label, P, thUrl });
}

/** 画面が使うスクリプトと、インクルードした画面を対応付ける。 */
function linkScripts(cx) {
  const { edges, E, js, findPage, P, thUrl } = cx;

  // ---------- JavaScript
  const mods = [];
  for (const f of js) {
    mods.push({ p: f.path, own: 'f:' + f.path, text: f.text, ext: 1 });
  }
  for (const q of P.values()) {
    for (const s of q.h.scripts) {
      if (s.c.trim()) {
        const m = { p: q.f.path, own: q.id, text: '\n'.repeat(s.l - 1) + s.c, page: q };
        mods.push(m);
        q.js.push(m);
      }
    }
    for (const x of q.els) {
      if (x.n && /^script$/i.test(x.n) && (x.a.src || x.a['th:src'])) {
        const u = (x.a['th:src'] ? thUrl(x.a['th:src']) : x.a.src).replace(/[?#].*$/, '').replace(/\{[^}]*\}/g, '');
        const b = u.replace(/^(\.\.?\/)+/, '').replace(/^\//, '');
        const m = mods.find((z) => z.ext && (z.p.endsWith('/' + b) || z.p === b));
        if (m) {
          q.js.push(m);
          (m.pages ||= []).push(q);
        }
      }
    }
  }
  // インクルードした画面のスクリプトと項目も、使えるようにする
  const child = new Map();
  const linkChild = (q, u, l) => {
    const t = findPage(u, q.f.path);
    if (t && t !== q.f.path) {
      (child.get(q.f.path) || child.set(q.f.path, new Set()).get(q.f.path)).add(t);
      E(q.id, 'f:' + t, 'child', l);
    }
  };
  for (const q of P.values()) {
    for (const i of q.h.inc) {
      linkChild(q, i.p, i.l);
    }
    for (const i of q.h.tags.macros) {
      linkChild(q, i.p, i.l);
    }
    for (const x of q.els) {
      if (x.n) {
        const a = x.a;
        if (/^jsp:include$/.test(x.n)) {
          linkChild(q, a.page, x.l);
        } else if (/^(iframe|frame|html:frame)$/i.test(x.n)) {
          linkChild(q, a.src || a.href || a.page, x.l);
        } else if (/^s:include$|^c:import$/.test(x.n)) {
          linkChild(q, a.value || a.url, x.l);
        } else if (/^(ui:include|ui:composition|ui:decorate)$/.test(x.n)) {
          linkChild(q, a.src || a.template, x.l);
        }
        for (const k of ['th:replace', 'th:insert', 'th:include', 'layout:decorate', 'layout:decorator']) {
          if (a[k]) {
            const u = a[k]
              .replace(/^~\{|\}$/g, '')
              .split('::')[0]
              .trim();
            if (u) {
              linkChild(q, /\.html?$/.test(u) ? u : u + '.html', x.l);
            }
          }
        }
      }
    }
  }
  // フォームの中でインクルードしたファイルの項目も、送信する項目に含める
  {
    const incl = (p, a, b, d = 0) => {
      const o = [];
      if (d > 4) {
        return o;
      }
      for (const e of edges) {
        if (e.k === 'child' && e.s === 'f:' + p && e.l >= a && e.l <= b) {
          const q = P.get(e.t.slice(2));
          if (q) {
            o.push(...q.fields.map((z) => ({ ...z, f: q.f.path })), ...incl(q.f.path, 0, 1e9, d + 1));
          }
        }
      }
      return o;
    };
    for (const q of P.values()) {
      for (const f of q.forms) {
        const tags = q.els.filter((x) => x.i > f.x.i && x.i < f.x.end && x.n?.includes(':'));
        f.fs = [...f.fs, ...incl(q.f.path, f.x.l, f.x.e), ...tags.flatMap((x) => tagFields(cx, q, x))];
      }
    }
  }
  Object.assign(cx, { mods, child });
}
