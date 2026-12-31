// HTML のフォームと入力欄の対応付け。
import ts from 'typescript';

/** jQuery のセレクターとフォームを、画面の要素に対応付ける。 */
export function defineFormLookup(cx) {
  const { mods, fnByNode, SK, strip, callsTo, look, scopePages, selEl } = cx;

  const jqSel = (n) => {
    n = strip(n);
    if (!n) {
      return null;
    }
    if (ts.isCallExpression(n)) {
      const c = n.expression.getText();
      if (/^(\$|jQuery|\$j|jq)$/.test(c)) {
        const a = strip(n.arguments[0]);
        return !a
          ? ''
          : ts.isStringLiteralLike(a)
            ? a.text + (n.arguments[1] && ts.isStringLiteralLike(n.arguments[1]) ? '' : '')
            : /^(document|window)$/.test(a.getText())
              ? 'document'
              : 'this';
      }
      if (/^document\.(getElementById)$/.test(c)) {
        return '#' + (n.arguments[0]?.text || '?');
      }
      if (/^document\.querySelector(All)?$/.test(c)) {
        return n.arguments[0]?.text || '?';
      }
      if (/^document\.getElementsByName$/.test(c)) {
        return `[name=${n.arguments[0]?.text}]`;
      }
      if (ts.isPropertyAccessExpression(n.expression)) {
        const r = jqSel(n.expression.expression);
        if (
          r !== null &&
          /^(find|children|closest|siblings|parent|filter|eq|first|last|next|prev|parents)$/.test(
            n.expression.name.text,
          )
        ) {
          return n.arguments[0] && ts.isStringLiteralLike(n.arguments[0]) ? n.arguments[0].text : r;
        }
        return r;
      }
    }
    if (ts.isIdentifier(n)) {
      const r = look(n);
      const x = r?.l?.find((z) => !z.add);
      return x && x !== n && ts.isCallExpression(strip(x))
        ? jqSel(x)
        : /^(document|window)$/.test(n.text)
          ? 'document'
          : null;
    }
    if (ts.isPropertyAccessExpression(n) && /^document\.(\w+)$/.test(n.getText())) {
      const nm = n.name.text;
      return /^(body|documentElement)$/.test(nm) ? 'document' : `form:${nm}`;
    }
    if (ts.isElementAccessExpression(n)) {
      if (/^document\.forms$/.test(n.expression.getText())) {
        const a = n.argumentExpression;
        return ts.isStringLiteralLike(a) ? `form:${a.text}` : `form#${a.getText()}`;
      }
      return jqSel(n.expression);
    }
    return null;
  };
  const formOf = (s, m) => {
    for (const p of scopePages(m)) {
      if (/^form:/.test(s)) {
        const f = p.forms.find((x) => x.nm === s.slice(5) || x.id === s.slice(5));
        if (f) {
          return f;
        }
      } else if (/^form#/.test(s)) {
        const f = p.forms[+s.slice(5) || 0];
        if (f && p === m.page) {
          return f;
        }
      } else if (/^#/.test(s)) {
        const f = p.forms.find((x) => x.id === s.slice(1));
        if (f) {
          return f;
        }
      } else if (s === 'form' && p.forms.length === 1) {
        return p.forms[0];
      }
    }
    if (/^form#/.test(s)) {
      for (const p of scopePages(m)) {
        if (p.forms[0]) {
          return p.forms[0];
        }
      }
    }
    const e = selEl(s, m)[0];
    if (e) {
      for (let u = e.x; u; u = u.up) {
        const f = e.p.forms.find((q) => q.x === u);
        if (f) {
          return f;
        }
      }
    }
    return null;
  };
  /** 値がどの項目から来たか。 */
  const org = (n, m, d = 0) => {
    n = strip(n);
    if (!n || d > 6) {
      return [];
    }
    if (ts.isStringLiteralLike(n) || ts.isNumericLiteral(n)) {
      return [{ k: 'const', t: ts.isStringLiteralLike(n) ? `「${n.text}」` : n.text }];
    }
    if (n.kind === SK.TrueKeyword || n.kind === SK.FalseKeyword || n.kind === SK.NullKeyword) {
      return [{ k: 'const', t: n.getText() }];
    }
    if (ts.isCallExpression(n)) {
      const t = n.expression;
      if (ts.isPropertyAccessExpression(t)) {
        if (
          /^(val|prop|text|is|datepicker|serialize)$/.test(t.name.text) &&
          !(t.name.text === 'val' && n.arguments.length)
        ) {
          const s = jqSel(t.expression);
          const h = s && selEl(s, m)[0];
          if (h) {
            return [fieldSrc(h)];
          }
          if (s && s !== 'this') {
            return [{ k: 'input', t: s.replace(/^[#.]/, '') }];
          }
        }
        if (/^(trim|toString|replace|toUpperCase|toLowerCase|toFixed)$/.test(t.name.text)) {
          return org(t.expression, m, d + 1);
        }
        if (t.name.text === 'attr' || t.name.text === 'data') {
          const h = selEl(jqSel(t.expression), m)[0];
          if (h && /value/.test(n.arguments[0]?.text || '')) {
            return [fieldSrc(h)];
          }
        }
      }
      if (/^(\$\.trim|parseInt|parseFloat|Number|String|encodeURIComponent|encodeURI|escape)$/.test(t.getText())) {
        return org(n.arguments[0], m, d + 1);
      }
      if (/^(Date\.now)$/.test(t.getText())) {
        return [{ k: 'now', t: '' }];
      }
    }
    if (ts.isPropertyAccessExpression(n)) {
      if (n.name.text === 'value' || n.name.text === 'checked') {
        const s = jqSel(n.expression);
        const h = s && selEl(s, m)[0];
        if (h) {
          return [fieldSrc(h)];
        }
        if (s?.startsWith('form:')) {
          const nm = s.slice(5);
          for (const p of scopePages(m)) {
            const f = p.fields.find((x) => x.n === nm);
            if (f) {
              return [{ k: 'input', t: f.lb, f: p.f.path, l: f.l }];
            }
          }
        }
        const q =
          /(?:forms?(?:\[\w+\]|\.\w+)|document\.\w+|form|frm|f)\.(?:elements\[?['"]?)?([\w]+)['"]?\]?\.value$/.exec(
            n.getText(),
          );
        if (q) {
          for (const p of scopePages(m)) {
            const f = p.fields.find((x) => x.n === q[1]);
            if (f) {
              return [{ k: 'input', t: f.lb, f: p.f.path, l: f.l }];
            }
          }
        }
      }
    }
    if (ts.isIdentifier(n)) {
      const r = look(n);
      if (r?.fn) {
        const f = fnByNode.get(r.fn);
        const c = (f && callsTo.get(f.id)) || [];
        const o = c
          .slice(0, 5)
          .filter((z) => z.arguments[r.i])
          .flatMap((z) => org(z.arguments[r.i], mods.find((q) => q.sf === z.getSourceFile()) || m, d + 1));
        if (o.length) {
          return uniq(o);
        }
      } else if (r?.l) {
        const o = r.l.filter((x) => !x.add).flatMap((x) => org(x, m, d + 1));
        if (o.length) {
          return uniq(o);
        }
      }
    }
    if (ts.isConditionalExpression(n)) {
      return uniq([...org(n.whenTrue, m, d + 1), ...org(n.whenFalse, m, d + 1)]);
    }
    if (ts.isBinaryExpression(n) && /^(\|\||\?\?)$/.test(n.operatorToken.getText())) {
      return uniq([...org(n.left, m, d + 1), ...org(n.right, m, d + 1)]);
    }
    if (ts.isNewExpression(n) && /^Date$/.test(n.expression.getText()) && !n.arguments?.length) {
      return [{ k: 'now', t: '' }];
    }
    return [{ k: 'other', t: n.getText().replace(/\s+/g, ' ').slice(0, 80) }];
  };
  const uniq = (l) => [...new Map(l.map((x) => [x.k + '|' + x.t, x])).values()];
  const fieldSrc = ({ p, x }) => {
    const f = p.fields.find((q) => q.x === x);
    return { k: 'input', t: f?.lb || x.a.id || x.a.name, f: p.f.path, l: x.l };
  };
  const formRq = (f, over = []) => {
    const o = [];
    const m = new Map();
    for (const q of f.fs) {
      if (!q.n) {
        continue;
      }
      const c =
        q.ty === 'hidden' && q.v !== undefined && !/\{/.test(q.v)
          ? { k: 'const', t: `「${q.v}」` }
          : {
              k: q.ty === 'hidden' ? 'other' : 'input',
              t: q.ty === 'hidden' ? `隠し項目 ${q.n}` : q.lb,
              f: q.f || f.src,
              l: q.l,
            };
      (m.get(q.n) || m.set(q.n, []).get(q.n)).push(c);
    }
    for (const [n, l] of m) {
      o.push(['query', n.replace(/\[\{?[^\]]*\}?\]/g, '').replace(/^\{|\}$/g, ''), uniq(l)]);
    }
    for (const x of over) {
      const i = o.findIndex((y) => y[1] === x[1]);
      if (i >= 0) {
        o[i] = x;
      } else {
        o.push(x);
      }
    }
    return o;
  };
  Object.assign(cx, { jqSel, formOf, org, formRq });
}

/** リクエストの項目が、どの入力から来るかを求める処理を用意する。 */
export function defineRequestFields(cx) {
  const { SK, strip, enc, look, ev, objOf, selEl, jqSel, formOf, org, formRq } = cx;

  /** 送信の前に、フォームの項目に設定する値。 */
  const setVals = (n, m) => {
    const o = [];
    const f = enc(n) || n.getSourceFile();
    const w = (x) => {
      if (
        ts.isBinaryExpression(x) &&
        x.operatorToken.kind === SK.EqualsToken &&
        ts.isPropertyAccessExpression(x.left) &&
        x.left.name.text === 'value'
      ) {
        const e = x.left.expression;
        let nm = null;
        if (ts.isPropertyAccessExpression(e)) {
          nm = e.name.text;
        } else if (ts.isElementAccessExpression(e) && ts.isStringLiteralLike(e.argumentExpression)) {
          nm = e.argumentExpression.text;
        } else {
          const s = jqSel(e);
          const h = s && selEl(s, m)[0];
          nm = h?.x.a.name || h?.x.a.property;
        }
        if (nm) {
          const v = ev(x.right);
          o.push(['query', nm, org(x.right, m), v.length === 1 ? v[0] : '{x}']);
        }
      }
      if (
        ts.isCallExpression(x) &&
        ts.isPropertyAccessExpression(x.expression) &&
        x.expression.name.text === 'val' &&
        x.arguments.length === 1
      ) {
        const h = selEl(jqSel(x.expression.expression) || '', m)[0];
        const nm = h?.x.a.name || h?.x.a.property;
        if (nm) {
          const v = ev(x.arguments[0]);
          o.push(['query', nm, org(x.arguments[0], m), v.length === 1 ? v[0] : '{x}']);
        }
      }
      ts.forEachChild(x, w);
    };
    w(f);
    return o;
  };
  const queryRq = (u) => {
    const q = u.split('?')[1];
    return q
      ? q
          .split('&')
          .map((z) => z.split('='))
          .filter((z) => z[0])
          .map(([k, v]) => [
            'query',
            k,
            [/\{/.test(v || '') || v === undefined ? { k: 'other', t: k } : { k: 'const', t: `「${v}」` }],
          ])
      : [];
  };
  const dataRq = (n, m, src) => {
    if (!n) {
      return [];
    }
    const s = strip(n);
    const js0 = ts.isCallExpression(s) && /JSON\.stringify/.test(s.expression.getText());
    const ty = js0 || src === 'body' ? 'body' : 'query';
    if (
      ts.isCallExpression(s) &&
      ts.isPropertyAccessExpression(s.expression) &&
      /^serialize(Array|Object)?$/.test(s.expression.name.text)
    ) {
      const f = formOf(jqSel(s.expression.expression) || '', m);
      return f ? formRq(f) : [];
    }
    if (ts.isNewExpression(s) && /FormData$/.test(s.expression.getText())) {
      const f = s.arguments?.[0] && formOf(jqSel(s.arguments[0]) || '', m);
      return f ? formRq(f) : [];
    }
    if (ts.isIdentifier(s)) {
      const r = look(s);
      const i = r?.l?.find((x) => !x.add);
      if (i && ts.isCallExpression(strip(i)) && /serialize|stringify/.test(i.getText())) {
        return dataRq(i, m, src);
      }
      if (i && ts.isNewExpression(strip(i))) {
        const o = dataRq(i, m, src);
        const f = enc(s) || s.getSourceFile();
        const w = (x) => {
          if (
            ts.isCallExpression(x) &&
            ts.isPropertyAccessExpression(x.expression) &&
            x.expression.name.text === 'append' &&
            x.expression.expression.getText() === s.text &&
            x.arguments[1]
          ) {
            o.push(['query', x.arguments[0].text || '?', org(x.arguments[1], m)]);
          }
          ts.forEachChild(x, w);
        };
        w(f);
        return o;
      }
    }
    const o = objOf(s);
    const out = [];
    const go = (ob, pre) => {
      for (const p of ob.properties) {
        const k = p.name?.text ?? p.name?.getText();
        if (!k) {
          continue;
        }
        const v = ts.isPropertyAssignment(p)
          ? strip(p.initializer)
          : ts.isShorthandPropertyAssignment(p)
            ? p.name
            : null;
        if (!v) {
          continue;
        }
        if (ts.isObjectLiteralExpression(v)) {
          go(v, pre + k + '.');
        } else {
          out.push([ty, pre + k, org(v, m)]);
        }
      }
    };
    if (o) {
      go(o, '');
    }
    if (ts.isIdentifier(s)) {
      const f = enc(s) || s.getSourceFile();
      const w = (x) => {
        if (
          ts.isBinaryExpression(x) &&
          x.operatorToken.kind === SK.EqualsToken &&
          ts.isPropertyAccessExpression(x.left) &&
          x.left.expression.getText() === s.text
        ) {
          out.push([ty, x.left.name.text, org(x.right, m)]);
        }
        ts.forEachChild(x, w);
      };
      w(f);
    } else if (!o) {
      for (const u of ev(s)) {
        if (/=/.test(u)) {
          out.push(...queryRq('?' + u));
        }
      }
    }
    return out;
  };
  Object.assign(cx, { setVals, queryRq, dataRq });
}
