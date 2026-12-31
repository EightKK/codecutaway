// HTML の画面の、イベント・リクエスト・画面の移動の対応付け。
import ts from 'typescript';
import { EV, base } from './html.js';
import { webScreens } from './web-screen.js';

/** イベントの登録先と、呼び出しの一覧を用意する。 */
export function defineEvents(cx) {
  const { idx, add, E, T, label, mods, fnByNode, SK, strip, isFn, resolve, selEl, formOf } = cx;

  // ---------- 呼び出しとイベント
  let en = 0;
  const evNode = (p, ev0, l, lb, tag, e = l) => {
    const id = `f:${p}@${ev0}:${l}:${en++}`;
    add({
      id,
      k: 'event',
      n: `${EV[ev0] || ev0 + ' イベント'}${lb ? `「${lb}」` : ''}`,
      f: p,
      l,
      e,
      d: '',
      tag: tag || '',
      ev: ev0,
    });
    return id;
  };
  const elLabel = (q, x) => {
    const n = x.n.toLowerCase();
    const a = x.a;
    const fd = q.fields.find((z) => z.x === x);
    return (
      fd
        ? fd.lb
        : label(a.value && !/^(s|stripes|html):(checkbox|radio)/.test(n) ? a.value : '', q) ||
          (a.key && T(a.key, q, x)) ||
          label(q.textIn(x), q) ||
          label(a.title || a.alt || a['aria-label'] || '', q) ||
          T(a.name, q) ||
          (() => {
            const im = q.els
              .slice(x.i + 1, x.end)
              .find((y) => y.n && /^(img|html:img|s:property|c:out|bean:write)$/i.test(y.n));
            return im
              ? im.a.alt ||
                  (im.a.value || im.a.property || '').replace(/[${}#%]/g, '') ||
                  base(im.a.src || '').replace(/\{[^}]*\}/g, '')
              : q.textIn(x).replace(/[{}]/g, '');
          })() ||
          a.id ||
          a.name ||
          ''
    ).slice(0, 40);
  };
  const hostOf = (n, m) => {
    for (let p = n.parent; p; p = p.parent) {
      const f = fnByNode.get(p);
      if (f) {
        return f.id;
      }
      const e = evFn.get(p);
      if (e) {
        return e;
      }
    }
    return m.own;
  };
  const evFn = new Map();
  const isH = (n) => n && (isFn(strip(n)) || ts.isIdentifier(strip(n)) || ts.isPropertyAccessExpression(strip(n)));
  const bindEv = (m, sel, type, h, at, n) => {
    const l = m.pos(at);
    const tys = String(type)
      .split(/\s+/)
      .map((t) => t.split('.')[0])
      .filter(Boolean);
    for (const t of tys.slice(0, 3)) {
      const hits = sel === 'document' || !sel ? [] : selEl(sel, m).slice(0, 3);
      const f = /^form/.test(sel || '') || t === 'submit' ? formOf(sel || '', m) : null;
      const lb = hits.length ? elLabel(hits[0].p, hits[0].x) : sel && sel !== 'document' && sel !== 'this' ? sel : '';
      const id = evNode(m.p, t, l, lb, hits[0]?.x.n || '');
      hits.forEach((q) => (q.x.ev ||= []).push(id));
      const owners = new Set([
        ...(hits.length ? hits.map((q) => q.p.id) : []),
        ...(m.page ? [m.page.id] : hits.length ? [] : (m.pages || []).map((q) => q.id)),
      ]);
      if (!owners.size) {
        owners.add(m.own);
      }
      for (const o of owners) {
        E(o, id, 'has', l);
      }
      const fn = strip(h);
      if (isFn(fn)) {
        if (!evFn.has(fn)) {
          evFn.set(fn, id);
        }
        const e = idx.get(id);
        e.e = m.sf.getLineAndCharacterOfPosition(fn.end).line + 1;
      } else {
        for (const q of resolve(fn, m)) {
          E(id, q.id, 'call', l);
        }
      }
      void f;
    }
    void n;
  };
  const calls = [];
  for (const m of mods) {
    if (!m.sf) {
      continue;
    }
    const w = (n) => {
      if (ts.isCallExpression(n)) {
        calls.push([n, m]);
      } else if (ts.isNewExpression(n)) {
        calls.push([n, m]);
      } else if (ts.isBinaryExpression(n) && n.operatorToken.kind === SK.EqualsToken) {
        calls.push([n, m]);
      }
      ts.forEachChild(n, w);
    };
    w(m.sf);
  }
  Object.assign(cx, { evNode, elLabel, hostOf, isH, bindEv, calls });
}

/** イベントの登録と関数の呼び出しをつなぐ。 */
export function linkEvents(cx) {
  const { errors, strip, isFn, callsTo, resolve, jqSel, isH, bindEv, calls } = cx;

  // イベントの登録
  for (const [n, m] of calls) {
    try {
      if (ts.isBinaryExpression(n)) {
        if (ts.isPropertyAccessExpression(n.left) && /^on[a-z]+$/.test(n.left.name.text) && isH(n.right)) {
          const b = n.left.expression;
          if (/xhr|req|http|reader|img|image|socket/i.test(b.getText())) {
            continue;
          }
          bindEv(
            m,
            /^(window|document)$/.test(b.getText()) ? 'document' : jqSel(b),
            n.left.name.text.slice(2),
            n.right,
            n,
          );
        }
        continue;
      }
      if (!ts.isCallExpression(n)) {
        continue;
      }
      const c = n.expression;
      const a = n.arguments;
      if (/^(\$|jQuery|\$j|jq)$/.test(c.getText()) && a[0] && isFn(strip(a[0]))) {
        bindEv(m, 'document', 'ready', a[0], n);
        continue;
      }
      if (!ts.isPropertyAccessExpression(c)) {
        continue;
      }
      const nm = c.name.text;
      const sel = () => jqSel(c.expression);
      if (nm === 'ready' && isH(a[0])) {
        bindEv(m, 'document', 'ready', a[0], n);
      } else if (nm === 'addEventListener' && isH(a[1])) {
        bindEv(m, sel(), a[0]?.text === 'DOMContentLoaded' ? 'ready' : a[0]?.text || '?', a[1], n);
      } else if (/^(on|bind|live|one|delegate|observe)$/.test(nm) && a.length >= 2) {
        const s = sel();
        if (s === null) {
          continue;
        }
        const f = a.find((x) => isFn(strip(x))) || (isH(a[a.length - 1]) ? a[a.length - 1] : null);
        const strs0 = a.filter((x) => ts.isStringLiteralLike(strip(x))).map((x) => strip(x).text);
        if (!f || !strs0.length) {
          continue;
        }
        const [t, sub] = nm === 'delegate' ? [strs0[1], strs0[0]] : strs0;
        bindEv(m, sub || s, t || '?', f, n);
      } else if (
        /^(click|submit|change|keyup|keydown|keypress|blur|focus|dblclick|input)$/.test(nm) &&
        a.length &&
        isH(a[a.length - 1]) &&
        sel() !== null
      ) {
        bindEv(m, sel(), nm, a[a.length - 1], n);
      }
    } catch (e) {
      errors.push({ f: m.p, m: String(e.message || e), l: m.pos(n) });
    }
  }
  // 関数の呼び出し
  for (const [n, m] of calls) {
    if (ts.isCallExpression(n) && (ts.isIdentifier(n.expression) || ts.isPropertyAccessExpression(n.expression))) {
      for (const q of resolve(n.expression, m)) {
        (callsTo.get(q.id) || callsTo.set(q.id, []).get(q.id)).push(n);
      }
    }
  }
}

/** Ajax・画面の移動・フォームの送信を、リクエストとして登録する。 */
export function linkRequests(cx) {
  const {
    http,
    navs,
    errors,
    E,
    strip,
    isFn,
    resolve,
    enc,
    ev,
    objOf,
    prop,
    jqSel,
    formOf,
    formRq,
    setVals,
    queryRq,
    dataRq,
    hostOf,
    calls,
  } = cx;

  for (const [n, m] of calls) {
    try {
      const h = hostOf(n, m);
      const l = m.pos(n);
      const req = (u, md, rq, txt) => {
        const us = [...new Set(u)].filter((x) => x);
        http.push({
          h,
          l,
          u: us.filter((x) => !/^\{[^}]*\}$/.test(x)),
          m: md,
          txt: (txt || '').slice(0, 80),
          rq: [...rq, ...us.slice(0, 1).flatMap(queryRq)],
          from: m.p,
        });
      };
      if (ts.isBinaryExpression(n)) {
        const t = n.left.getText();
        if (/(^|\.)location(\.href)?$/.test(t)) {
          navs.push({ h, l, u: ev(n.right), from: m.p });
        } else if (/\.action$/.test(t)) {
          const f = formOf(
            jqSel(n.left.expression) || (/^(form|frm|f|theForm)$/i.test(n.left.expression.getText()) ? 'form#0' : ''),
            m,
          );
          req(ev(n.right), f?.m || null, f ? formRq(f) : [], t);
          if (f) {
            f.jsAct = 1;
          }
        }
        continue;
      }
      if (ts.isNewExpression(n)) {
        if (/Ajax\.(Request|Updater)$/.test(n.expression.getText())) {
          const i = /Updater/.test(n.expression.getText()) ? 1 : 0;
          const o = objOf(n.arguments[i + 1]);
          req(
            ev(n.arguments[i]),
            (ev(prop(o, 'method') || null)[0] || 'post').replace('{x}', 'post').toUpperCase(),
            dataRq(prop(o, 'parameters'), m),
            n.getText(),
          );
        }
        continue;
      }
      const c = n.expression;
      const a = n.arguments;
      const t = c.getText();
      for (const x of a) {
        const q = strip(x);
        if (ts.isIdentifier(q) || ts.isPropertyAccessExpression(q)) {
          for (const r of resolve(q, m)) {
            if (h !== r.id) {
              E(h, r.id, 'call', l);
            }
          }
        }
      }
      if (/^(\$|jQuery|\$j|jq)\.ajax$/.test(t)) {
        const o = objOf(a[a.length > 1 ? 1 : 0]) || objOf(a[0]);
        const ue = a.length > 1 ? a[0] : prop(o, 'url');
        const mt = prop(o, 'type', 'method');
        const md = mt ? ev(mt)[0].toUpperCase() : 'GET';
        const json = /json/i.test(prop(o, 'contentType')?.getText() || '');
        if (ue || o) {
          req(
            ue ? ev(ue) : [],
            /\{/.test(md) ? null : md,
            dataRq(prop(o, 'data'), m, json ? 'body' : 'query'),
            t + '(' + (ue?.getText() || ''),
          );
        }
        continue;
      }
      let q =
        /^(\$|jQuery|\$j|jq|\$http|axios|Ext\.Ajax|superagent|request)\.(get|post|put|delete|patch|getJSON|getScript|request)$/.exec(
          t,
        );
      if (q && a[0]) {
        if (q[2] === 'request') {
          const o = objOf(a[0]);
          req(
            ev(prop(o, 'url') || a[0]),
            (ev(prop(o, 'method') || null)[0] || 'GET')
              .replace('{x}', prop(o, 'params') ? 'POST' : 'GET')
              .toUpperCase(),
            dataRq(prop(o, 'params', 'data', 'jsonData'), m),
            t,
          );
          continue;
        }
        const js1 = /http|axios/.test(q[1]);
        const dt =
          js1 && /^(get|delete)$/.test(q[2]) ? prop(objOf(a[1]), 'params') : a[1] && !isFn(strip(a[1])) ? a[1] : null;
        req(
          ev(a[0]),
          /^get/.test(q[2]) ? 'GET' : q[2].toUpperCase(),
          dt ? dataRq(dt, m, js1 && !/^(get|delete)$/.test(q[2]) ? 'body' : 'query') : [],
          n.getText(),
        );
        continue;
      }
      if (/^(\$http|axios)$/.test(t) && a[0]) {
        const o = objOf(a[0]);
        if (o) {
          req(
            ev(prop(o, 'url')),
            (ev(prop(o, 'method') || null)[0] || 'GET').replace('{x}', 'GET').toUpperCase(),
            dataRq(prop(o, 'data', 'params'), m, prop(o, 'data') ? 'body' : 'query'),
            t,
          );
        }
        continue;
      }
      if (/^(window\.)?fetch$/.test(t) && a[0]) {
        const o = objOf(a[1]);
        req(
          ev(a[0]),
          o && prop(o, 'method') ? ev(prop(o, 'method'))[0].toUpperCase() : 'GET',
          dataRq(prop(o, 'body'), m, 'body'),
          n.getText(),
        );
        continue;
      }
      if (ts.isPropertyAccessExpression(c)) {
        const nm = c.name.text;
        if (
          nm === 'open' &&
          a.length >= 2 &&
          ts.isStringLiteralLike(strip(a[0])) &&
          /^(get|post|put|delete|patch)$/i.test(strip(a[0]).text)
        ) {
          const s = (() => {
            let r = null;
            const f = enc(n) || n.getSourceFile();
            const w = (x) => {
              if (
                ts.isCallExpression(x) &&
                ts.isPropertyAccessExpression(x.expression) &&
                x.expression.name.text === 'send' &&
                x.expression.expression.getText() === c.expression.getText()
              ) {
                r = x.arguments[0];
              }
              ts.forEachChild(x, w);
            };
            w(f);
            return r;
          })();
          req(ev(a[1]), strip(a[0]).text.toUpperCase(), s ? dataRq(s, m) : [], n.getText());
          continue;
        }
        if (nm === 'load' && jqSel(c.expression) !== null && a[0] && !isFn(strip(a[0]))) {
          req(
            ev(a[0]).map((x) => x.split(' ')[0]),
            a[1] && !isFn(strip(a[1])) ? 'POST' : 'GET',
            a[1] ? dataRq(a[1], m) : [],
            n.getText(),
          );
          continue;
        }
        if (/^(window\.)?open$/.test(t) && a[0]) {
          navs.push({ h, l, u: ev(a[0]), from: m.p });
          continue;
        }
        if (/location\.(replace|assign)$/.test(t) && a[0]) {
          navs.push({ h, l, u: ev(a[0]), from: m.p });
          continue;
        }
        if (nm === 'submit' && !a.length) {
          const s = jqSel(c.expression);
          const f = formOf(s || (/^(this\.)?(form|frm|f|theForm)$/i.test(c.expression.getText()) ? 'form#0' : ''), m);
          if (f) {
            f.js = 1;
            let act = null;
            let x = c.expression;
            while (x && ts.isCallExpression(x) && ts.isPropertyAccessExpression(x.expression)) {
              if (x.expression.name.text === 'attr' && x.arguments[0]?.text === 'action' && x.arguments[1]) {
                act = ev(x.arguments[1]);
              }
              x = x.expression.expression;
            }
            const jact = f.jsAct && !act;
            const ov = setVals(n, m);
            const hq = f.fs
              .filter((z) => z.ty === 'hidden' && z.n && !ov.some((y) => y[1] === z.n) && z.v && !/\{/.test(z.v))
              .map((z) => `${z.n}=${z.v}`)
              .concat(ov.filter((z) => z[3] !== undefined).map((z) => `${z[1]}=${z[3]}`));
            const addQ = (u) => (hq.length ? u + (u.includes('?') ? '&' : '?') + hq.join('&') : u);
            if (!jact) {
              http.push({
                h,
                l,
                u: (act || [f.u || 'self:']).map(addQ),
                m: f.m,
                txt: t,
                rq: formRq(
                  f,
                  ov.map((z) => z.slice(0, 3)),
                ),
                from: act ? m.p : f.src,
                form: 1,
              });
            }
          }
          continue;
        }
        if (nm === 'attr' && a[0]?.text === 'action' && a[1]) {
          const f = formOf(jqSel(c.expression) || '', m);
          if (f) {
            http.push({ h, l, u: ev(a[1]), m: f.m, txt: t, rq: formRq(f), from: m.p });
            f.jsAct = 1;
          }
        }
      }
      if (ts.isIdentifier(c) || ts.isPropertyAccessExpression(c)) {
        for (const r of resolve(c, m)) {
          if (r.id !== h) {
            E(h, r.id, 'call', l);
          }
        }
      }
    } catch (e) {
      errors.push({ f: m.p, m: String(e.message || e), l: m.pos(n) });
    }
  }
}

/** HTML に直接書いたイベント・フォーム・リンクを登録する。 */
export function linkMarkup(cx) {
  const {
    conf,
    http,
    navs,
    idx,
    E,
    s1url,
    s2url,
    bean,
    P,
    thUrl,
    callsTo,
    resolve,
    ev,
    jqSel,
    formOf,
    formRq,
    evNode,
    elLabel,
  } = cx;

  // ---------- HTML のイベント・フォーム・リンク
  for (const q of P.values()) {
    cx.now = q;
    for (const x of q.els) {
      if (!x.n) {
        continue;
      }
      const n = x.n.toLowerCase();
      const a = x.a;
      const p = q.f.path;
      const inline = (ev0, code) => {
        const id = evNode(p, ev0, x.l, elLabel(q, x), x.n, x.l);
        (x.ev ||= []).push(id);
        E(q.id, id, 'has', x.l);
        let sf;
        try {
          sf = ts.createSourceFile(
            'i.js',
            code.replace(/^\s*javascript:/i, ''),
            ts.ScriptTarget.Latest,
            true,
            ts.ScriptKind.JS,
          );
        } catch {
          return id;
        }
        const m = { p, page: q, own: id, sf };
        const w = (z) => {
          if (ts.isCallExpression(z)) {
            const t = z.expression.getText();
            for (const r of resolve(z.expression, m)) {
              E(id, r.id, 'call', x.l);
              (callsTo.get(r.id) || callsTo.set(r.id, []).get(r.id)).push(z);
            }
            if (/\.submit$/.test(t)) {
              let f = formOf(jqSel(z.expression.expression) || '', m);
              if (!f && /^(this\.)?form$|this\.form/.test(z.expression.expression.getText())) {
                for (let u = x; u; u = u.up) {
                  const g = q.forms.find((y) => y.x === u);
                  if (g) {
                    f = g;
                    break;
                  }
                }
              }
              if (f) {
                http.push({ h: id, l: x.l, u: [f.u || 'self:'], m: f.m, txt: t, rq: formRq(f), from: p, form: 1 });
              }
            }
            if (/^(window\.)?open$|location\.(replace|assign)$/.test(t) && z.arguments[0]) {
              navs.push({ h: id, l: x.l, u: ev(z.arguments[0]), from: p });
            }
          } else if (ts.isBinaryExpression(z) && /(^|\.)location(\.href)?$/.test(z.left.getText())) {
            navs.push({ h: id, l: x.l, u: ev(z.right), from: p });
          }
          ts.forEachChild(z, w);
        };
        w(sf);
        return id;
      };
      for (const k in a) {
        const e = /^(?:on|th:on|data-ng-|ng-|v-on:|@)([a-z]+)/.exec(k);
        if (
          e &&
          a[k] &&
          (EV[e[1]] || /^on/.test(k)) &&
          !/^(ng|data-ng)-(model|if|show|repeat|class|bind|app|controller|init|options|src|href|disabled|hide)/.test(k)
        ) {
          inline(e[1], a[k]);
        }
      }
      const isF = q.forms.find((f) => f.x === x);
      if (isF) {
        const btn = [];
        for (const y of q.els.slice(x.i, x.end)) {
          if (
            y.n &&
            ((/^(input)$/i.test(y.n) && /^(submit|image)$/i.test(y.a.type || '')) ||
              (/^button$/i.test(y.n) && !/^(button|reset)$/i.test(y.a.type || 'submit')) ||
              /^(html:submit|html:image|s:submit|stripes:submit|form:button|stripes:image)$/.test(y.n))
          ) {
            btn.push(y);
          }
        }
        for (const y of btn) {
          let u = isF.u;
          let over = [];
          const t = y.n.toLowerCase();
          if (t === 's:submit') {
            if (y.a.action) {
              u = s2url(y.a.action, x.a.namespace);
            }
            if (y.a.method) {
              u = u + (u.includes('?') ? '&' : '?') + 'method:' + y.a.method + '=';
            }
          } else if (y.a.formaction || y.a['th:formaction']) {
            u = y.a['th:formaction'] ? thUrl(y.a['th:formaction']) : y.a.formaction;
          }
          const bn = y.a.property || y.a.name;
          if (bn) {
            const v = y.a.value ?? (t.startsWith('html') ? q.textIn(y) : '');
            over.push(['query', bn, [{ k: 'const', t: `「${v || q.textIn(y)}」` }]]);
            u += (u.includes('?') ? '&' : '?') + bn + '=' + (v || '1');
          }
          const hid = isF.fs
            .filter((z) => z.ty === 'hidden' && z.n && z.v && !/\{/.test(z.v))
            .map((z) => `${z.n}=${z.v}`);
          if (hid.length) {
            u += (u.includes('?') ? '&' : '?') + hid.join('&');
          }
          const id = evNode(p, 'click', y.l, elLabel(q, y), y.n);
          (y.ev ||= []).push(id);
          E(q.id, id, 'has', y.l);
          http.push({
            h: id,
            l: y.l,
            u: [u && !u.startsWith('?') ? u : 'self:' + u],
            m: y.a.formmethod?.toUpperCase() || isF.m,
            txt: u,
            rq: formRq(isF, over),
            from: p,
            form: 1,
          });
        }
        if (!btn.length && !isF.js && !isF.jsAct && isF.u) {
          const id = evNode(p, 'submit', x.l, '', x.n);
          E(q.id, id, 'has', x.l);
          http.push({ h: id, l: x.l, u: [isF.u || 'self:'], m: isF.m, txt: isF.u, rq: formRq(isF), from: p, form: 1 });
        }
      }
      if (/^(a|area|html:link|s:a|stripes:link|link:to)$/.test(n)) {
        let u = a['th:href'] ? thUrl(a['th:href']) : a.href;
        if (n === 'html:link') {
          u = a.action ? s1url(a.action) : (a.page ?? a.href ?? (a.forward ? conf.fwd?.get(a.forward) : null));
        } else if (n === 's:a' && a.action) {
          u = s2url(a.action, a.namespace);
        } else if (n === 'stripes:link' && a.beanclass) {
          u = bean(a.beanclass) || '';
          if (a.event) {
            u += '?' + a.event + '=';
          }
        }
        if (!u) {
          continue;
        }
        if (/^\s*javascript:/i.test(u)) {
          if (u.replace(/^\s*javascript:/i, '').replace(/void\(0\)|;|\s/g, '')) {
            inline('click', u);
          }
          continue;
        }
        if (/^(#|mailto:|https?:|tel:)/.test(u)) {
          continue;
        }
        if (n === 'html:link' && a.paramId) {
          u += (u.includes('?') ? '&' : '?') + a.paramId + '={x}';
        }
        const id = evNode(p, 'click', x.l, elLabel(q, x), x.n);
        (x.ev ||= []).push(id);
        idx.get(id).lnk = 1;
        E(q.id, id, 'has', x.l);
        navs.push({ h: id, l: x.l, u: [u], from: p, a: 1 });
      }
    }
  }
}

/** 参照されない URL を除き、結果をまとめる。 */
export function finishWeb(cx) {
  const { eventsOnly, nodes, edges, http, navs, errors, idx, E, root, findPage, P, mods, fns } = cx;

  for (const m of mods) {
    if (m.ext) {
      for (const q of m.pages || []) {
        E(q.id, m.own, 'ref', 1);
      }
      for (const x of fns.values()) {
        for (const f of x) {
          if (f.m === m) {
            E(m.own, f.id, 'has', idx.get(f.id).l);
          }
        }
      }
    } else {
      for (const x of fns.values()) {
        for (const f of x) {
          if (f.m === m) {
            void f;
          }
        }
      }
    }
  }
  // 複数の値がある変数を含む URL は、値ごとの URL にする
  const each = (u, alts, d = 0) => {
    const m = /\{@(\w+)\}/.exec(u);
    const l = m && d < 4 && alts?.get(m[1]);
    return l
      ? l.flatMap((v) =>
          each(
            u.replace(m[0], () => v),
            alts,
            d + 1,
          ),
        )
      : [u];
  };
  for (const x of http) {
    if (x.u.some((u) => u?.includes('{@'))) {
      x.u = x.u.flatMap((u) => each(u, P.get(x.from)?.h.alts)).slice(0, 40);
    }
  }
  return {
    nodes,
    edges,
    http,
    navs,
    errors,
    findPage,
    root,
    roots: cx.roots,
    P,
    idx,
    screens: eventsOnly ? null : webScreens(cx),
  };
}
