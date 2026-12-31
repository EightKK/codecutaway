// モジュールを使わない JavaScript の、関数と式の値の取得。
import ts from 'typescript';
import { flowTs } from '../common/flow.js';
import { base } from './html.js';

/** JavaScript の関数を登録し、名前から探せるようにする。 */
export function indexFunctions(cx) {
  const { errors, idx, add, P, mods, child } = cx;

  const parents = new Map();
  for (const [a, s] of child) {
    for (const b of s) {
      (parents.get(b) || parents.set(b, new Set()).get(b)).add(a);
    }
  }
  const family = (p) => {
    const o = new Set([p]);
    const w = [p];
    while (w.length && o.size < 60) {
      const x = w.pop();
      for (const y of [...(child.get(x) || []), ...(parents.get(x) || [])]) {
        if (!o.has(y)) {
          o.add(y);
          w.push(y);
        }
      }
    }
    return [...o].map((x) => P.get(x)).filter(Boolean);
  };
  const fns = new Map();
  const fnByNode = new Map();
  const globals = new Map();
  const SK = ts.SyntaxKind;
  const fl = [];
  const reg = (n, x) => (fns.get(n) || fns.set(n, []).get(n)).push(x);
  const strip = (n) => {
    while (n && (ts.isParenthesizedExpression(n) || ts.isNonNullExpression?.(n))) {
      n = n.expression;
    }
    return n;
  };
  const isFn = (n) =>
    n &&
    (ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n));
  const dotted = (n) =>
    ts.isIdentifier(n)
      ? n.text
      : n.kind === SK.ThisKeyword
        ? 'this'
        : ts.isPropertyAccessExpression(n)
          ? dotted(n.expression) + '.' + n.name.text
          : '?';
  for (const m of mods) {
    try {
      m.sf = ts.createSourceFile(m.p + '.js', m.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    } catch (e) {
      errors.push({ f: m.p, m: String(e.message || e) });
      continue;
    }
    const pos = (n) => m.sf.getLineAndCharacterOfPosition(n.getStart(m.sf)).line + 1;
    const end = (n) => m.sf.getLineAndCharacterOfPosition(n.end).line + 1;
    m.pos = pos;
    if (m.ext) {
      add({ id: m.own, k: 'module', n: base(m.p), f: m.p, l: 1, e: m.text.split('\n').length, d: '', w: 1 });
    }
    const def = (nm, fn, at) => {
      const short = nm.replace(/^(this|self|that|vm|\$scope|window|\$ctrl)\./, '').replace(/\.prototype\./, '.');
      const id = `f:${m.p}#${short}:${pos(at)}`;
      const c = ts.getLeadingCommentRanges(m.text, at.getFullStart()) || [];
      const d = c.map((r) => m.text.slice(r.pos, r.end)).pop() || '';
      add({
        id,
        k: 'func',
        n: short,
        f: m.p,
        l: pos(at),
        e: end(fn),
        d: d
          .replace(/^\/\*+|\*+\/$|^\s*\*\s?|^\s*\/\/\s?/gm, '')
          .replace(/@\w+[^\n]*/g, '')
          .trim(),
        sig: `${short}(${(fn.parameters || []).map((p) => p.name.getText(m.sf)).join(', ')})`,
      });
      const x = { id, fn, m, n: short };
      fl.push([id, fn, pos, end]);
      reg(short, x);
      if (short.includes('.')) {
        reg('.' + short.split('.').pop(), x);
      }
      fnByNode.set(fn, x);
    };
    const w = (n, pre) => {
      if (ts.isFunctionDeclaration(n) && n.name) {
        def(n.name.text, n, n);
      } else if (ts.isVariableDeclaration(n) && n.initializer && ts.isIdentifier(n.name)) {
        const i = strip(n.initializer);
        if (isFn(i)) {
          def(n.name.text, i, n);
        } else {
          if (n.parent.parent.parent === m.sf) {
            globals.set(n.name.text, i);
          }
          if (ts.isObjectLiteralExpression(i)) {
            obj(i, n.name.text);
            return;
          }
        }
      } else if (ts.isBinaryExpression(n) && n.operatorToken.kind === SK.EqualsToken) {
        const i = strip(n.right);
        if (ts.isPropertyAccessExpression(n.left) || ts.isIdentifier(n.left)) {
          const d = dotted(n.left);
          if (isFn(i) && !/^on[a-z]+$|\.on[a-z]+$/.test(d)) {
            def(d, i, n);
          } else if (ts.isObjectLiteralExpression(i)) {
            obj(i, d.replace(/\.prototype$/, ''));
            return;
          } else if (n.parent.parent === m.sf) {
            globals.set(d, i);
          }
        }
      }
      ts.forEachChild(n, (c) => w(c, pre));
    };
    const obj = (o, nm) => {
      for (const p of o.properties) {
        const k = p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : null;
        if (!k) {
          continue;
        }
        if (ts.isMethodDeclaration(p)) {
          def(nm + '.' + k, p, p);
          w(p.body);
        } else if (ts.isPropertyAssignment(p)) {
          const i = strip(p.initializer);
          if (isFn(i)) {
            def(nm + '.' + k, i, p);
            w(i.body);
          } else if (ts.isObjectLiteralExpression(i)) {
            obj(i, nm + '.' + k);
          } else {
            globals.set(nm + '.' + k, i);
            w(p.initializer);
          }
        }
      }
    };
    w(m.sf);
  }
  for (const [id, fn, pos, end] of fl) {
    const r = flowTs(ts, fn, pos, end, (z) => fnByNode.has(z));
    const x = idx.get(id);
    if (x && r.cx) {
      x.cx = r.cx;
      if (r.bl.length) {
        x.bl = r.bl;
      }
    }
  }
  const callsTo = new Map();
  const resolve = (n, m) => {
    const d = dotted(n).replace(/^(this|self|that|_this|me|vm|\$scope|window|\$ctrl)\./, '');
    if (d.includes('?') && !/\.\w+$/.test(d)) {
      return [];
    }
    const last = d.split('.').pop();
    let l =
      fns.get(d) ||
      (d.includes('.') || /^(this|self|that|_this|me|vm|\$scope)\./.test(dotted(n)) ? fns.get('.' + last) : null) ||
      [];
    if (
      d.includes('.') &&
      !fns.has(d) &&
      /^(\$|jQuery|console|JSON|Math|Object|Array|document|location|String|Number|Date)\b|^(push|length|val|text|html|show|hide|each|get|set|add|remove|find|on|off|trigger|append|attr|css|data|click|submit|focus|init)$/.test(
        d.split('.')[0] === last ? last : d.split('.')[0],
      )
    ) {
      return [];
    }
    if (l.length > 1) {
      const same = l.filter((x) => x.m.p === m.p);
      if (same.length) {
        return same.slice(0, 1);
      }
      const pg = m.page ? m.page.js : (m.pages || []).flatMap((p) => p.js);
      const q = l.filter((x) => pg.includes(x.m));
      if (q.length) {
        return q.slice(0, 1);
      }
      return d.includes('.') && !fns.has(d) ? [] : l.slice(0, 1);
    }
    if (
      l.length === 1 &&
      l[0].m !== m &&
      l[0].m.page &&
      l[0].m.page !== m.page &&
      !(m.pages || []).includes(l[0].m.page) &&
      !family(l[0].m.p).some((p) => p === m.page)
    ) {
      return [];
    }
    return l;
  };
  Object.assign(cx, { family, fns, fnByNode, globals, SK, strip, isFn, dotted, callsTo, resolve });
}

/** 文字列の候補を求める処理（URL・セレクターの評価）を用意する。 */
export function defineEvaluator(cx) {
  const { mods, family, fnByNode, globals, SK, strip, isFn, dotted, callsTo, resolve } = cx;

  // ---------- 値の評価
  const enc = (n) => {
    for (let p = n.parent; p; p = p.parent) {
      if (isFn(p)) {
        return p;
      }
    }
    return null;
  };
  const look = (n) => {
    for (let s = n.parent; s; s = s.parent) {
      if (isFn(s) || ts.isSourceFile(s) || ts.isBlock(s)) {
        if (isFn(s)) {
          const i = s.parameters.findIndex((p) => ts.isIdentifier(p.name) && p.name.text === n.text);
          if (i >= 0) {
            return { fn: s, i };
          }
        }
        const l = [];
        const w = (x) => {
          if (x !== s && isFn(x)) {
            return;
          }
          if (ts.isVariableDeclaration(x) && ts.isIdentifier(x.name) && x.name.text === n.text) {
            l.push(x.initializer || null);
          }
          if (
            ts.isBinaryExpression(x) &&
            /^(=|\+=)$/.test(x.operatorToken.getText()) &&
            ts.isIdentifier(x.left) &&
            x.left.text === n.text
          ) {
            l.push(x.operatorToken.kind === SK.EqualsToken ? x.right : { add: x.right });
          }
          ts.forEachChild(x, w);
        };
        if (ts.isSourceFile(s) || ts.isBlock(s)) {
          ts.forEachChild(s, w);
        }
        if (l.some((x) => x && !x.add) || l.length > 1) {
          return { l: l.filter(Boolean) };
        }
      }
    }
    const g = globals.get(n.text);
    return g ? { l: [g] } : null;
  };
  /** 文字列の候補。分からない部分は {名前} にする。 */
  const ev = (n, d = 0, env) => {
    n = strip(n);
    if (!n || d > 9) {
      return ['{x}'];
    }
    if (ts.isStringLiteralLike(n)) {
      return [n.text];
    }
    if (ts.isNumericLiteral(n)) {
      return [n.text];
    }
    const cap = (l) => [...new Set(l)].slice(0, 8);
    if (ts.isTemplateExpression(n)) {
      let o = [n.head.text];
      for (const s of n.templateSpans) {
        const v = ev(s.expression, d + 1, env);
        o = cap(o.flatMap((a) => v.map((b) => a + b + s.literal.text)));
      }
      return o;
    }
    if (ts.isBinaryExpression(n)) {
      if (n.operatorToken.kind === SK.PlusToken) {
        const a = ev(n.left, d + 1, env);
        const b = ev(n.right, d + 1, env);
        return cap(a.flatMap((x) => b.map((y) => x + y)));
      }
      if (/^(\|\||\?\?)$/.test(n.operatorToken.getText())) {
        return cap([...ev(n.left, d + 1, env), ...ev(n.right, d + 1, env)]);
      }
    }
    if (ts.isConditionalExpression(n)) {
      return cap([...ev(n.whenTrue, d + 1, env), ...ev(n.whenFalse, d + 1, env)]);
    }
    if (ts.isIdentifier(n)) {
      if (env?.has(n.text)) {
        return env.get(n.text);
      }
      const r = look(n);
      if (r?.fn) {
        const f = fnByNode.get(r.fn);
        const cs = (f && callsTo.get(f.id)) || [];
        const o = cs
          .slice(0, 8)
          .filter((c) => c.arguments[r.i])
          .flatMap((c) => ev(c.arguments[r.i], d + 1));
        return o.length ? cap(o) : [`{${n.text}}`];
      }
      if (r?.l) {
        let o = [];
        for (const x of r.l) {
          if (x.add) {
            const v = ev(x.add, d + 1, env);
            o = o.length ? cap(o.flatMap((a) => v.map((b) => a + b))) : v;
          } else {
            o.push(...ev(x, d + 1, env));
          }
        }
        return cap(o);
      }
      return [/(ctx|context|root|base(url|path)?)/i.test(n.text) ? '' : `{${n.text}}`];
    }
    if (ts.isPropertyAccessExpression(n)) {
      const s = dotted(n).replace(/^(this|self|window)\./, '');
      const g = globals.get(s) || [...globals].find(([k]) => k.endsWith('.' + s))?.[1];
      if (g) {
        return ev(g, d + 1);
      }
      if (/contextPath|ctx$|baseUrl$/i.test(s)) {
        return [''];
      }
      return [`{${n.name.text}}`];
    }
    if (ts.isCallExpression(n)) {
      const c = n.expression;
      if (
        ts.isPropertyAccessExpression(c) &&
        /^(trim|toString|toLowerCase|replace)$/.test(c.name.text) &&
        !/^\$/.test(c.expression.getText())
      ) {
        return ev(c.expression, d + 1, env);
      }
      if (/^(encodeURI(Component)?|String|escape)$/.test(c.getText())) {
        return n.arguments[0] ? ev(n.arguments[0], d + 1, env).map((x) => (/^\{/.test(x) ? x : x)) : ['{x}'];
      }
      const m = mods.find((z) => z.sf === n.getSourceFile());
      const f = m && (ts.isIdentifier(c) || ts.isPropertyAccessExpression(c)) ? resolve(c, m)[0] : null;
      if (f?.fn.body) {
        const e2 = new Map();
        f.fn.parameters.forEach((p, i) => {
          if (ts.isIdentifier(p.name)) {
            e2.set(p.name.text, n.arguments[i] ? ev(n.arguments[i], d + 1, env) : ['']);
          }
        });
        const o = [];
        const w = (x) => {
          if (isFn(x)) {
            return;
          }
          if (ts.isReturnStatement(x) && x.expression) {
            o.push(...ev(x.expression, d + 2, e2));
          }
          ts.forEachChild(x, w);
        };
        if (ts.isBlock(f.fn.body)) {
          w(f.fn.body);
        } else {
          o.push(...ev(f.fn.body, d + 2, e2));
        }
        if (o.length) {
          return cap(o);
        }
      }
    }
    return ['{x}'];
  };
  const objOf = (n, d = 0) => {
    n = strip(n);
    if (!n || d > 5) {
      return null;
    }
    if (ts.isObjectLiteralExpression(n)) {
      return n;
    }
    if (ts.isIdentifier(n)) {
      const r = look(n);
      if (r?.fn) {
        const f = fnByNode.get(r.fn);
        const c = f && (callsTo.get(f.id) || []).map((z) => z.arguments[r.i]).find(Boolean);
        return c ? objOf(c, d + 1) : null;
      }
      return r?.l
        ? r.l
            .filter((x) => !x.add)
            .map((x) => objOf(x, d + 1))
            .find(Boolean) || null
        : null;
    }
    if (
      ts.isCallExpression(n) &&
      /^(JSON\.stringify|\$\.param|jQuery\.param|\$\.extend|Object\.assign)$/.test(n.expression.getText())
    ) {
      return n.arguments.map((a) => objOf(a, d + 1)).find((x) => x?.properties.length) || null;
    }
    return null;
  };
  const prop = (o, ...ks) => {
    for (const k of ks) {
      for (const p of o?.properties || []) {
        if (p.name && (p.name.text ?? p.name.getText()) === k) {
          return ts.isPropertyAssignment(p) ? p.initializer : ts.isShorthandPropertyAssignment(p) ? p.name : p;
        }
      }
    }
    return null;
  };
  const scopePages = (m) =>
    (m.page
      ? family(m.p)
      : (m.pages || []).flatMap((q) => family(q.f.path)).filter((x, i, a) => a.indexOf(x) === i)
    ).slice(0, 40);
  const selEl = (s, m) => {
    const o = [];
    const q =
      /^(?:[\w-]*)?(?:#([\w:.-]+)|\.([\w-]+)|\[name=['"]?([\w.\-[\]]+)['"]?\]|:input\[name=['"]?([\w.]+)['"]?\])$/.exec(
        (s || '')
          .trim()
          .split(/\s*,\s*/)[0]
          .split(/\s+/)
          .pop()
          .replace(/:(checked|selected|visible|input)$/, ''),
      );
    if (!q) {
      return o;
    }
    for (const p of scopePages(m)) {
      for (const x of p.els) {
        if (
          x.n &&
          ((q[1] && (x.a.id === q[1] || x.a.styleId === q[1])) ||
            (q[2] && (x.a.class || x.a.styleClass || x.a.cssClass || '').split(/\s+/).includes(q[2])) ||
            ((q[3] || q[4]) && x.a.name === (q[3] || q[4])))
        ) {
          o.push({ p, x });
        }
      }
    }
    return o;
  };
  Object.assign(cx, { enc, look, ev, objOf, prop, scopePages, selEl });
}
