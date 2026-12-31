// Vue など（vue-i18n）の文言の読み取り。JSON・YAML・TypeScript のファイル、createI18n の指定、<i18n> ブロックを読み取る。
import ts from 'typescript';
import { langOf, rank } from '../common/messages.js';

const DIR = /(^|\/)(i18n|locales?|lang|messages)\//;
const LANG_KEY = /^[a-z]{2}(?:[_-][A-Za-z]{2,4})*$/;
const CREATE = /\b(createI18n|VueI18n|defineI18nConfig|createVueI18n)\b/;
const isObj = (v) => !!v && typeof v === 'object';

/** YAML の読み取り。文言のファイルで使用する、階層とスカラー値だけを扱う。 */
export function parseYaml(text) {
  const root = {};
  const st = [{ d: -1, o: root }];
  const lines = text.split(/\r?\n/);
  const scalar = (s) => {
    s = s.trim();
    const q = /^"((?:[^"\\]|\\.)*)"|^'((?:[^']|'')*)'/.exec(s);
    if (q) {
      return q[1] !== undefined
        ? q[1].replace(/\\(?:u([\da-f]{4})|(.))/gi, (z, h, c) =>
            h ? String.fromCharCode(parseInt(h, 16)) : c === 'n' ? '\n' : c === 't' ? '\t' : c,
          )
        : q[2].replace(/''/g, "'");
    }
    return s.replace(/\s+#.*$/, '');
  };
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)("(?:[^"\\]|\\.)*"|'[^']*'|[^\s#'"-][^:#]*|-?[\w.]+)\s*:(?:\s+(.*))?$/.exec(lines[i]);
    if (!m) {
      continue;
    }
    const d = m[1].length;
    while (st.at(-1).d >= d) {
      st.pop();
    }
    const k = scalar(m[2]);
    const v = (m[3] || '').trim();
    const block = /^([|>])[+-]?\d*\s*(?:#.*)?$/.exec(v);
    if (block) {
      const l = [];
      while (i + 1 < lines.length && (!lines[i + 1].trim() || /^\s*/.exec(lines[i + 1])[0].length > d)) {
        l.push(lines[++i].trim());
      }
      st.at(-1).o[k] = l.join(block[1] === '|' ? '\n' : ' ').trim();
    } else if (!v || /^[#&]/.test(v)) {
      st.push({ d, o: (st.at(-1).o[k] = {}) });
    } else {
      st.at(-1).o[k] = scalar(v);
    }
  }
  return root;
}

/** 画面の文言を集める。戻り値の all は全体の文言、local は部品ごとの文言、errors は解析できないファイル。 */
export function readLocales(files) {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const errors = [];
  const trees = new Map();
  const treeOf = (p) => {
    if (!trees.has(p)) {
      trees.set(p, ts.createSourceFile(p, byPath.get(p).text, ts.ScriptTarget.ESNext, true));
    }
    return trees.get(p);
  };
  const parse = (text, kind) => (/^ya?ml$/.test(kind) ? parseYaml(text) : JSON.parse(text));
  const data = new Map();
  /** ファイルの内容。JSON と YAML は値、TypeScript は export default の値。 */
  const read = (p, d = 0) => {
    if (!data.has(p)) {
      data.set(p, undefined);
      const kind = p.split('.').pop();
      try {
        data.set(p, /^(json|ya?ml)$/.test(kind) ? parse(byPath.get(p).text, kind) : exported(p, 'default', d));
      } catch {
        errors.push(p);
      }
    }
    return data.get(p);
  };

  /** import で指定したファイル。 */
  const target = (from, spec) => {
    const ext = ['', '.ts', '.js', '.mjs', '.json', '/index.ts', '/index.js'];
    if (/^\./.test(spec)) {
      const l = from.split('/').slice(0, -1);
      for (const s of spec.split('/')) {
        if (s === '..') {
          l.pop();
        } else if (s !== '.') {
          l.push(s);
        }
      }
      return ext.map((e) => l.join('/') + e).find((p) => byPath.has(p));
    }
    const rest = /^[@~]{1,2}\/(.+)$/.exec(spec)?.[1];
    if (!rest) {
      return undefined;
    }
    // 別名の場合は、共通する上位のフォルダーが最も深いファイルとする
    const near = (p) => p.split('/').findIndex((s, i) => s !== from.split('/')[i]);
    return ext
      .flatMap((e) => [...byPath.keys()].filter((p) => p === rest + e || p.endsWith('/' + rest + e)))
      .sort((a, b) => near(b) - near(a))[0];
  };
  /** ファイルが公開する値。 */
  const exported = (p, name, d) => {
    if (!/\.(ts|mts|js|mjs)$/.test(p)) {
      return name === 'default' ? read(p, d) : undefined;
    }
    const f = treeOf(p);
    for (const s of f.statements) {
      if (name === 'default' && ts.isExportAssignment(s)) {
        return value(s.expression, p, d + 1);
      }
      if (ts.isExportDeclaration(s) && s.exportClause && ts.isNamedExports(s.exportClause)) {
        const e = s.exportClause.elements.find((x) => x.name.text === name);
        const from = e && (e.propertyName || e.name).text;
        if (e) {
          const t = s.moduleSpecifier && target(p, s.moduleSpecifier.text);
          return s.moduleSpecifier ? t && exported(t, from, d + 1) : local(from, p, d + 1);
        }
      }
    }
    return name === 'default' ? undefined : local(name, p, d + 1);
  };
  /** ファイルの中の変数、または import した値。 */
  const local = (name, p, d) => {
    if (d > 20) {
      return undefined;
    }
    for (const s of treeOf(p).statements) {
      if (ts.isVariableStatement(s)) {
        const v = s.declarationList.declarations.find((x) => ts.isIdentifier(x.name) && x.name.text === name);
        if (v?.initializer) {
          return value(v.initializer, p, d + 1);
        }
      }
      if (ts.isImportDeclaration(s) && s.importClause) {
        const c = s.importClause;
        const b = c.namedBindings;
        const e = b && ts.isNamedImports(b) && b.elements.find((x) => x.name.text === name);
        const all = b && ts.isNamespaceImport(b) && b.name.text === name;
        if (c.name?.text !== name && !e && !all) {
          continue;
        }
        const t = target(p, s.moduleSpecifier.text);
        if (!t) {
          return undefined;
        }
        return exported(t, e ? (e.propertyName || e.name).text : 'default', d + 1);
      }
    }
    return undefined;
  };
  /** 式の値。オブジェクトと文字列だけを扱う。 */
  const value = (e, p, d) => {
    if (d > 20) {
      return undefined;
    }
    if (ts.isAsExpression(e) || ts.isParenthesizedExpression(e) || ts.isSatisfiesExpression?.(e)) {
      return value(e.expression, p, d);
    }
    if (ts.isStringLiteralLike(e)) {
      return e.text;
    }
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const [a, b] = [value(e.left, p, d + 1), value(e.right, p, d + 1)];
      return typeof a === 'string' && typeof b === 'string' ? a + b : undefined;
    }
    if (ts.isIdentifier(e)) {
      return local(e.text, p, d + 1);
    }
    if (ts.isPropertyAccessExpression(e)) {
      const o = value(e.expression, p, d + 1);
      return isObj(o) ? o[e.name.text] : undefined;
    }
    // defineI18nLocale(() => ({ … })) など、オブジェクトを引数で渡す関数
    if (ts.isCallExpression(e) && /^define\w*$/.test(e.expression.getText()) && e.arguments.length) {
      return value(e.arguments.at(-1), p, d + 1);
    }
    if (ts.isArrowFunction(e)) {
      const r = ts.isBlock(e.body) ? e.body.statements.find(ts.isReturnStatement)?.expression : e.body;
      return r && value(r, p, d + 1);
    }
    if (!ts.isObjectLiteralExpression(e)) {
      return undefined;
    }
    const o = {};
    for (const x of e.properties) {
      if (ts.isSpreadAssignment(x)) {
        Object.assign(o, value(x.expression, p, d + 1));
      } else if (ts.isShorthandPropertyAssignment(x)) {
        o[x.name.text] = local(x.name.text, p, d + 1);
      } else if (ts.isPropertyAssignment(x)) {
        const k = ts.isComputedPropertyName(x.name) ? value(x.name.expression, p, d + 1) : x.name.text;
        if (typeof k === 'string') {
          o[k] = value(x.initializer, p, d + 1);
        }
      }
    }
    return o;
  };

  const flat = (o, p, to) => {
    for (const [k, v] of Object.entries(o)) {
      if (isObj(v)) {
        flat(v, p + k + '.', to);
      } else if (typeof v === 'string' && !to.has(p + k)) {
        to.set(p + k, v);
      }
    }
  };
  /** 言語ごとの文言に分ける。先頭の階層がすべて言語の場合は、その言語の文言とする。 */
  const split = (o, lang, at) => {
    const k = Object.keys(o);
    return !lang && k.length && k.every((x) => LANG_KEY.test(x) && isObj(o[x])) && k.some((x) => langOf(`/${x}/`))
      ? k.map((x) => ({ lang: x.slice(0, 2), o: o[x], at }))
      : [{ lang, o, at }];
  };
  const merge = (l) => {
    const m = new Map();
    // 同じ言語では、createI18n で指定した文言を優先する
    for (const x of l.sort((a, b) => rank(b.lang) - rank(a.lang) || a.at - b.at)) {
      flat(x.o, x.p || '', m);
    }
    return m;
  };

  const all = [];
  for (const f of files) {
    if (f.text === undefined || !/\.(ts|mts|js|mjs)$/.test(f.path) || !CREATE.test(f.text)) {
      continue;
    }
    const visit = (n) => {
      if (ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n) ? n.name.getText() === 'messages' : false) {
        const o = ts.isPropertyAssignment(n) ? value(n.initializer, f.path, 0) : local('messages', f.path, 0);
        if (isObj(o)) {
          all.push(...split(o, '', 0));
        }
        return;
      }
      ts.forEachChild(n, visit);
    };
    visit(treeOf(f.path));
  }
  for (const f of files) {
    if (f.text === undefined || !DIR.test(f.path) || !/\.(json|ya?ml|ts|mts|js|mjs)$/.test(f.path)) {
      continue;
    }
    const lang = langOf(f.path);
    const script = /\.(ts|mts|js|mjs)$/.test(f.path);
    const o = script && (CREATE.test(f.text) || !/\bexport\s+default\b/.test(f.text)) ? null : read(f.path);
    if (!isObj(o)) {
      continue;
    }
    all.push(...split(o, lang, 1));
    // ja/common.json の文言を、common.… のキーで参照する場合
    const n = f.path
      .split('/')
      .pop()
      .replace(/\.\w+$/, '');
    if (lang && !langOf(`/${n}/`) && n !== 'index') {
      all.push({ lang, o, at: 2, p: n + '.' });
    }
  }

  const own = new Map();
  for (const f of files) {
    if (!/\.vue$/.test(f.path) || !/<i18n\b/.test(f.text || '')) {
      continue;
    }
    const l = [];
    for (const [, a, body] of f.text.matchAll(/<i18n\b([^>]*)>([\s\S]*?)<\/i18n\s*>/g)) {
      const at = (k) => new RegExp(`\\b${k}\\s*=\\s*["']([^"']*)`).exec(a)?.[1];
      const src = at('src') && target(f.path, at('src'));
      try {
        const o = src ? read(src) : parse(body, at('lang') || (/^\s*\{/.test(body) ? 'json' : 'yaml'));
        if (isObj(o)) {
          const c = split(o, (at('locale') || '').slice(0, 2), 0);
          (/\bglobal\b/.test(a) ? all : l).push(...c);
        }
      } catch {
        errors.push(f.path);
      }
    }
    if (l.length) {
      own.set(f.path, merge(l));
    }
  }
  return { all: merge(all), local: own, errors };
}
