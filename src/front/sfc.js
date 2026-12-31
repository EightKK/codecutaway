// Vue の単一ファイルコンポーネントを、型検査できる TypeScript に変換する。
import ts from 'typescript';
import { parse as vparse } from '@vue/compiler-dom';

export const findSeg = (s, p) => {
  let a = 0;
  let b = s.length - 1;
  while (a <= b) {
    const m = (a + b) >> 1;
    if (p < s[m].gs) {
      b = m - 1;
    } else if (p > s[m].ge) {
      a = m + 1;
    } else {
      return s[m];
    }
  }
  return null;
};
export const lineAt = (t, p) => {
  let l = 1;
  for (let i = t.indexOf('\n'); i >= 0 && i < p; i = t.indexOf('\n', i + 1)) {
    l++;
  }
  return l;
};

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
// Web Worker には document がないため、文字参照の変換を自前で行う
const decodeEntities = (t) =>
  t.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (z, e) =>
    e[0] === '#'
      ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1))
      : (ENT[e] ?? z),
  );
/**
 * オプション形式の部品（export default { data, methods, … }）。
 * 文字の位置を変えずに、型を推論する関数 __o で包み、テンプレートで使える名前の一覧を求める。
 */
function options(code) {
  const f = ts.createSourceFile('x.ts', code, ts.ScriptTarget.ESNext, true);
  const x = f.statements.find((s) => ts.isExportAssignment(s) && !s.isExportEquals);
  if (!x) {
    return null;
  }
  let o = x.expression;
  let call = null;
  while (ts.isAsExpression(o) || ts.isParenthesizedExpression(o)) {
    o = o.expression;
  }
  if (
    ts.isCallExpression(o) &&
    /^(defineComponent|defineNuxtComponent|Vue\.extend|Vue\.component|\(Vue.*\)\.extend)$/.test(o.expression.getText())
  ) {
    call = o;
    o = o.arguments[o.arguments.length - 1];
  }
  if (!o || !ts.isObjectLiteralExpression(o)) {
    return null;
  }
  const at = x.getStart();
  if (code.slice(at, at + 14) !== 'export default') {
    return null;
  }
  const names = new Set();
  const maps = {};
  const add = (k) => {
    if (
      k &&
      /^[A-Za-z_$][\w$]*$/.test(k) &&
      !/^(this|new|class|function|default|import|export|delete|in|for|if|switch|case|return|var|let|const|enum|true|false|null)$/.test(
        k,
      )
    ) {
      names.add(k);
    }
  };
  const nm = (p) => (p.name && (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name)) ? p.name.text : null);
  const get = (k) => o.properties.find((p) => nm(p) === k);
  const val = (p) => (p && ts.isPropertyAssignment(p) ? p.initializer : p);
  const lits = (fn) => {
    const out = [];
    if (!fn) {
      return out;
    }
    let b = fn.body;
    while (b && ts.isParenthesizedExpression(b)) {
      b = b.expression;
    }
    if (b && ts.isObjectLiteralExpression(b)) {
      return [b];
    }
    const w = (n) => {
      if (n !== fn && ts.isFunctionLike(n)) {
        return;
      }
      if (ts.isReturnStatement(n) && n.expression) {
        let e = n.expression;
        while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) {
          e = e.expression;
        }
        if (ts.isObjectLiteralExpression(e)) {
          out.push(e);
        }
      }
      ts.forEachChild(n, w);
    };
    if (b) {
      w(b);
    }
    return out;
  };
  const keys = (l, fn) => {
    for (const p of l.properties) {
      if (!ts.isSpreadAssignment(p)) {
        add(nm(p));
        continue;
      }
      const e = p.expression;
      if (
        ts.isCallExpression(e) &&
        /^map(Actions|Mutations|Getters|State|WritableState|Stores)$/.test(e.expression.getText())
      ) {
        const ns = e.arguments.length > 1 && ts.isStringLiteralLike(e.arguments[0]) ? e.arguments[0].text + '/' : '';
        const a = e.arguments[e.arguments.length - 1];
        const kd = /Actions/.test(e.expression.getText()) ? 'a' : /Mutations/.test(e.expression.getText()) ? 'm' : null;
        const put = (k, v) => {
          add(k);
          if (kd && v) {
            maps[k] = [kd, ns + v];
          }
        };
        if (a && ts.isArrayLiteralExpression(a)) {
          for (const z of a.elements) {
            if (ts.isStringLiteralLike(z)) {
              put(z.text.split('/').pop(), z.text);
            }
          }
        } else if (a && ts.isObjectLiteralExpression(a)) {
          for (const z of a.properties) {
            put(nm(z), ts.isPropertyAssignment(z) && ts.isStringLiteralLike(z.initializer) ? z.initializer.text : null);
          }
        }
        continue;
      }
      const id =
        ts.isCallExpression(e) && e.arguments[0] && ts.isIdentifier(e.arguments[0]) ? e.arguments[0].text : null;
      if (id && fn) {
        const w = (n) => {
          if (
            ts.isVariableDeclaration(n) &&
            n.name.getText() === id &&
            n.initializer &&
            ts.isCallExpression(n.initializer) &&
            n.initializer.arguments[0]
          ) {
            let z = n.initializer.arguments[0];
            while (ts.isAsExpression(z)) {
              z = z.expression;
            }
            if (ts.isObjectLiteralExpression(z)) {
              keys(z);
            }
          }
          ts.forEachChild(n, w);
        };
        w(fn);
      }
    }
  };
  for (const k of ['setup', 'data', 'asyncData']) {
    const fn = val(get(k));
    if (fn && ts.isObjectLiteralExpression(fn)) {
      keys(fn);
    } else {
      for (const l of lits(fn)) {
        keys(l, fn);
      }
    }
  }
  for (const k of ['methods', 'computed', 'props', 'inject']) {
    const v = val(get(k));
    if (v && ts.isObjectLiteralExpression(v)) {
      keys(v);
    } else if (v && ts.isArrayLiteralExpression(v)) {
      for (const z of v.elements) {
        if (ts.isStringLiteralLike(z)) {
          add(z.text);
        }
      }
    }
  }
  // 「export default」と「const __c=__o(」は同じ長さ
  let c = code.slice(0, at) + 'const __c=__o(' + code.slice(at + 14);
  if (call) {
    const a = call.expression.getStart();
    const b = call.expression.getEnd();
    c = c.slice(0, a) + c.slice(a, b).replace(/[^\n]/g, ' ') + c.slice(b);
  }
  const e = x.expression.getEnd();
  c = c.slice(0, e) + ')' + c.slice(e + 1);
  return { code: c, at: o.getStart(), names: [...names], maps };
}

export function genVue(text, path) {
  const ast = vparse(text, { parseMode: 'sfc', decodeEntities, onError() {} });
  const scripts = [];
  const tpls = [];
  for (const c of ast.children) {
    if (c.type === 1) {
      if (c.tag === 'script' && c.children.length) {
        scripts.push(c);
      }
      if (c.tag === 'template') {
        tpls.push(c);
      }
    }
  }
  let code = text.replace(/[^\n]/g, ' ');
  let script = '';
  for (const s of scripts) {
    const a = s.children[0].loc.start.offset;
    const b = s.children[s.children.length - 1].loc.end.offset;
    code = code.slice(0, a) + text.slice(a, b) + code.slice(b);
    script += text.slice(a, b);
  }
  const opt = scripts.length && !scripts.some((s) => s.props.some((p) => p.name === 'setup')) ? options(code) : null;
  if (opt) {
    code = opt.code;
  }
  const late = [];
  let root = null;
  const out = [];
  const segs = [];
  let len = code.length + 1;
  const g = {
    events: [],
    models: [],
    binds: [],
    tags: [],
    tos: [],
    refs: {},
    btns: [],
    title: null,
    orig: text,
    script,
  };
  const put = (s) => {
    out.push(s);
    len += s.length;
  };
  const expr = (e, open = '(', close = ');\n') => {
    put(open);
    const gs = len;
    e.gs = gs;
    put(e.content);
    segs.push({ gs, ge: len, src: e.loc.start.offset });
    put(close);
    return gs;
  };
  put('\n;async function __tpl(this: any) {\n');
  segs.tplStart = len - 1;
  if (opt) {
    g.opt = opt;
    put(`const { ${opt.names.join(', ')} } = __c.__i;\n`);
  }
  const t = tpls[0];
  if (t && !t.props.some((p) => p.name === 'lang' && p.value?.content !== 'html')) {
    const a = t.innerLoc ? t.innerLoc.start.offset : (t.children[0]?.loc.start.offset ?? t.loc.start.offset);
    const b = t.innerLoc ? t.innerLoc.end.offset : (t.children.at(-1)?.loc.end.offset ?? a);
    const r = vparse(text.slice(0, a).replace(/[^\n]/g, ' ') + text.slice(a, b), {
      parseMode: 'html',
      decodeEntities,
      isNativeTag: () => true,
      isVoidTag: (x) => /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/.test(x),
      onError() {},
      comments: false,
    });
    root = r;
    r.children.forEach((c) => walk(c));
    late.forEach((f) => f());
  }
  put('}\n');
  if (opt) {
    put('export default __c;\n');
  } else if (!/export\s+default/.test(script)) {
    put('export default {} as any;\n');
  }
  g.code = code + '\n' + out.join('');
  g.segs = segs;
  g.root = root;
  g.styles = ast.children
    .filter((c) => c.type === 1 && c.tag === 'style' && c.children.length)
    .map((c) => ({
      text: c.children.map((x) => x.content ?? '').join(''),
      scoped: c.props.some((x) => x.name === 'scoped'),
      lang: c.props.find((x) => x.name === 'lang')?.value?.content || 'css',
    }));
  return g;
  function byForm(id) {
    let b = null;
    const go = (x) => {
      for (const c of x.children || []) {
        if (b) {
          return;
        }
        if (c.type !== 1) {
          continue;
        }
        if (c.props.some((p) => p.type === 6 && p.name === 'form' && p.value?.content === id)) {
          b = c;
        } else {
          go(c);
        }
      }
    };
    go(root);
    return b;
  }
  function textParts(n, acc = [], d = 0) {
    for (const c of n.children || []) {
      if (c.type === 2) {
        const s = c.content.trim();
        if (s) {
          acc.push({ text: s });
        }
      } else if (c.type === 5) {
        acc.push({ exp: c.content });
      } else if (c.type === 1 && d < 4) {
        textParts(c, acc, d + 1);
      }
    }
    return acc;
  }
  /** フォームの送信ボタンの文言。フォームの外にあるボタン（form 属性で指定）も探す。 */
  function submitOf(n) {
    const l = [];
    const id = n.props.find((p) => p.type === 6 && p.name === 'id')?.value?.content;
    const go = (x) => {
      for (const c of x.children || []) {
        if (c.type === 1) {
          if (/^(button|input)$|btn$|button$/i.test(c.tag)) {
            l.push(c);
          }
          go(c);
        }
      }
    };
    go(n);
    const at = (c, k) => c.props.find((p) => p.type === 6 && p.name === k)?.value?.content;
    const b =
      l.find((c) => at(c, 'type') === 'submit') ||
      (l.length === 1 && l[0].tag !== 'input' ? l[0] : null) ||
      (id ? byForm(id) : null);
    if (!b) {
      return null;
    }
    const t = textParts(b)
      .map((x) => (x.text ? x : { gs: x.exp.gs }))
      .filter((x) => x.text || x.gs);
    const s = at(b, 'label') || at(b, 'text') || at(b, 'value');
    return t.length ? t.slice(0, 3) : s ? [{ text: s }] : null;
  }
  function walk(n, anc = []) {
    if (n.type === 5) {
      n.content.gs = expr(n.content);
      return;
    }
    if (n.type !== 1) {
      return;
    }
    const line = n.loc.start.line;
    g.tags.push({ tag: n.tag, line });
    const D = n.props.filter((p) => p.type === 7);
    const A = n.props.filter((p) => p.type === 6);
    const f = D.find((p) => p.name === 'for');
    const sl = D.find((p) => p.name === 'slot');
    let close = 0;
    if (sl?.exp) {
      put('{ const ');
      expr(sl.exp, '', ': any = null as any;\n');
      close++;
    }
    if (f?.exp) {
      const r = f.forParseResult;
      if (r?.source) {
        put('for (const ');
        if (r.value) {
          expr(r.value, '', '');
        } else {
          put('__v');
        }
        expr(r.source, ' of __iter(', ')) {\n');
        if (r.key) {
          expr(r.key, 'const ', ': any = null as any;\n');
        }
        if (r.index) {
          expr(r.index, 'const ', ': any = null as any;\n');
        }
        close++;
      }
    }
    const ttl =
      !/modal|dialog|drawer|tooltip|button|btn|icon|popover|slideover|image|img/i.test(n.tag) && /[A-Z-]/.test(n.tag);
    if (/^h[12]$/.test(n.tag) && !g.h1) {
      const p = textParts(n);
      if (p.some((x) => x.text)) {
        g.h1 = p
          .filter((x) => x.text)
          .map((x) => x.text)
          .join(' ')
          .slice(0, 60);
      }
    }
    {
      const q = A.find((a) => a.name === 'ref')?.value?.content;
      if (q) {
        g.refs[q] = n.tag;
      }
    }
    if (/^button$|btn$/i.test(n.tag)) {
      late.push(() => {
        const t = textParts(n)
          .map((x) => (x.text ? x : { gs: x.exp.gs }))
          .filter((x) => x.text || x.gs);
        g.btns.push(t.slice(0, 3));
      });
    }
    const evs = [];
    const els = D.some((p) => /^else/.test(p.name)) ? 'title2' : 'title';
    for (const a of A) {
      if (a.name === 'to' && a.value?.content.startsWith('/')) {
        g.tos.push({ text: a.value.content, line });
      }
      if (a.name === 'title' && !g[els] && a.value && ttl) {
        g[els] = { text: a.value.content };
      }
    }
    const lbl = [];
    const binds = {};
    let el = lbl;
    for (const a of A) {
      if (/^(label|aria-label|title|text)$/.test(a.name) && a.value?.content) {
        lbl.push({ text: a.value.content });
      }
    }
    for (const p of D) {
      if (p === f || p === sl || !p.exp?.content?.trim()) {
        continue;
      }
      if (p.name === 'on') {
        evs.push(p);
        continue;
      }
      const gs = expr(p.exp);
      const an = p.arg?.content;
      if (p.name === 'model' || (p.name === 'bind' && /^(model-value|modelValue)$/.test(an || ''))) {
        g.models.push({
          gs,
          label: lbl,
          anc,
          tag: n.tag,
          line: p.loc.start.line,
          arg: p.name === 'model' ? an || 'modelValue' : 'modelValue',
        });
      }
      if (p.name === 'bind' && an) {
        g.binds.push({ gs, tag: n.tag, arg: an });
        binds[an] = gs;
      }
      if (p.name === 'bind' && an === 'to') {
        g.tos.push({ gs, line: p.loc.start.line, el: line });
      }
      if (p.name === 'bind' && an === 'title' && !g[els] && ttl) {
        g[els] = { gs };
      }
      if (p.name === 'bind' && /^(label|aria-label|title|text)$/.test(an || '')) {
        lbl.push({ gs });
      }
    }
    {
      const ph = A.find((a) => a.name === 'placeholder')?.value?.content;
      if (!lbl.length && !anc.length && ph) {
        lbl.push({ text: ph });
      }
      const dp = binds.placeholder;
      if (!lbl.length && !anc.length && dp) {
        lbl.push({ gs: dp });
      }
      el = lbl.length ? lbl : ph ? [{ text: ph }] : dp ? [{ gs: dp }] : [];
    }
    // <label>項目名 <input></label> のように囲んだ入力欄は、囲んだ文言を項目名とする
    const wrap = n.tag === 'label' ? textParts(n, [], 4).map((x) => (x.text ? x : { gs: x.exp.gs })) : [];
    (n.children || []).forEach((c) => walk(c, lbl.length ? lbl : wrap.length ? wrap : anc));
    for (const p of evs) {
      const c = p.exp.content.trim();
      const mods = (p.modifiers || []).map((x) => (typeof x === 'string' ? x : x.content));
      const i = g.events.length;
      (n.events ||= []).push(i);
      const parts = textParts(n)
        .map((x) => (x.text ? x : { gs: x.exp.gs }))
        .filter((x) => x.text || x.gs);
      g.events.push({
        name:
          (p.arg?.content || 'on') +
          mods
            .filter((x) => !/^(prevent|stop|self|once|capture|passive)$/.test(x))
            .map((x) => '.' + x)
            .join(''),
        tag: n.tag,
        line: p.loc.start.line,
        end: p.loc.end.line,
        label: (/^(click|dblclick|press|tap)/.test(p.arg?.content || '') && parts.length && parts.length < 8
          ? parts
          : el
        ).slice(0, 3),
      });
      if (p.arg?.content === 'submit' && !el.length) {
        const e = g.events[i];
        late.push(() => {
          e.label = submitOf(n) || [];
        });
      }
      put(`__ev(${i}, async function (this: any, $event: any) {\n`);
      if (/^(async\s*)?(\([^]*?\)|[\w$]+)\s*(:[^=]+)?=>|^(async\s+)?function\b/.test(c)) {
        expr(p.exp, '(', ');\n');
      } else if (/^[\w$.[\]'?]+$/.test(c)) {
        expr(p.exp, '(', ');\n');
      } else {
        expr(p.exp, '', '\n');
      }
      put('});\n');
    }
    while (close--) {
      put('}\n');
    }
  }
}
