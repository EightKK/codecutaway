// Vue と TypeScript の解析。型検査の仕組みで呼び出し先をたどり、URL は定数を展開して求める。
import ts from 'typescript';
import { aliases } from './alias.js';
import { SHIM, VUEX, VUE_SHIM, dir, norm, pascal } from './common.js';
import { linkOptions, registerEvents } from './events.js';
import { finishFront, linkCallbacks, linkNavigation } from './finish.js';
import { defineInputs, defineOrigins, definePaths, defineRequestFields } from './inputs.js';
import { defineCalls, defineHttp, defineRequestHelpers, expandRequests, linkCalls } from './requests.js';
import { buildScreens, recordRequests } from './screen/index.js';
import { findSeg, genVue, lineAt } from './sfc.js';
import { tsPaths } from './tsconfig.js';
import { defineEvaluator, defineReturns, defineSymbols, indexFunctions } from './symbols.js';

export function analyzeFront({
  files,
  configs = [],
  prisma = [],
  defineTables,
  libText,
  i18n,
  i18nLocal = new Map(),
  conf = {},
  onProgress = () => {},
}) {
  const cx = { files, configs, prisma, defineTables, libText, i18n, i18nLocal, conf, onProgress };
  loadSources(cx);
  findProjects(cx);
  buildAutoImports(cx);
  createProgram(cx);
  indexFunctions(cx);
  defineSymbols(cx);
  defineEvaluator(cx);
  defineReturns(cx);
  registerEvents(cx);
  linkOptions(cx);
  defineRequestHelpers(cx);
  defineCalls(cx);
  defineHttp(cx);
  linkCalls(cx);
  expandRequests(cx);
  defineInputs(cx);
  defineOrigins(cx);
  definePaths(cx);
  defineRequestFields(cx);
  recordRequests(cx);
  linkCallbacks(cx);
  linkNavigation(cx);
  return { ...finishFront(cx), screens: buildScreens(cx) };
}

/** ソースを読み込み、Vue の部品を TypeScript の仮のファイルに変換する。 */
function loadSources(cx) {
  const { files } = cx;

  const src = new Map();
  const segs = new Map();
  const sfc = new Map();
  const errors = [];
  const all = new Set(files.map((f) => f.path));
  for (const f of files) {
    if (f.path.endsWith('.vue')) {
      try {
        const g = genVue(f.text, f.path);
        src.set(f.path + '.ts', g.code);
        segs.set(f.path + '.ts', g.segs);
        sfc.set(f.path + '.ts', g);
      } catch (e) {
        errors.push({ f: f.path, m: String(e.message || e) });
      }
    } else {
      src.set(f.path, f.text);
    }
  }
  Object.assign(cx, { src, segs, sfc, errors, all });
}

/** プロジェクトごとの設定（パスの別名、自動インポートの対象）を求める。 */
function findProjects(cx) {
  const { files, configs, src, all } = cx;

  // プロジェクトの設定（パスの別名、自動インポート）
  const nuxt = [...all].filter((p) => /(^|\/)nuxt\.config\.(ts|js|mjs)$/.test(p)).map(dir);
  const roots = []; // {base, map:[[別名, 実際の場所]], guess：設定がない場合に使用する別名}
  const paths = tsPaths(configs);
  for (const r of nuxt) {
    const a = [...all].some((p) => p.startsWith((r ? r + '/' : '') + 'app/')) ? norm(r + '/app') : r;
    roots.push({ base: r, app: a, map: [['~~/', r], ['@@/', r], ['~/', a], ['@/', a], ...nuxtAlias(r)] });
  }
  function nuxtAlias(r) {
    const f = files.find((x) => dir(x.path) === r && /nuxt\.config\./.test(x.path));
    const o = [];
    for (const m of f?.text.matchAll(/['"]?([~@#][\w-]*)['"]?\s*:\s*fileURLToPath\(new URL\(['"]([^'"]+)['"]/g) || []) {
      o.push([m[1] + '/', norm(r + '/' + m[2])]);
    }
    return o;
  }
  for (const f of files) {
    if (/(^|\/)(vite|vue)\.config\.(ts|js|mjs)$/.test(f.path)) {
      const r = dir(f.path);
      roots.push({
        base: r,
        app: norm(r + '/src'),
        map: aliases(f, r),
        guess: [
          ['@/', norm(r + '/src')],
          ['~/', norm(r + '/src')],
        ],
      });
    }
  }
  if (!roots.length) {
    roots.push({
      base: '',
      app: 'src',
      map: [],
      guess: [
        ['@/', 'src'],
        ['~/', 'src'],
      ],
    });
  }
  roots.sort((a, b) => b.base.length - a.base.length);
  const rootOf = (p) => roots.find((r) => !r.base || p.startsWith(r.base + '/')) || roots[0];
  const probe = (b) => {
    for (const x of ['', '.ts', '.vue.ts', '.js', '.mts', '.mjs', '/index.ts', '/index.js', '/index.vue.ts']) {
      if (src.has(b + x)) {
        return b + x;
      }
    }
    if (/\.js$/.test(b) && src.has(b.slice(0, -3) + '.ts')) {
      return b.slice(0, -3) + '.ts';
    }
    if (b.endsWith('.vue') && src.has(b + '.ts')) {
      return b + '.ts';
    }
    return null;
  };
  const resolve = (spec, from) => {
    if (spec.startsWith('.')) {
      return probe(norm(dir(from) + '/' + spec));
    }
    const { map, guess = [] } = rootOf(from);
    const to = (l) =>
      l.filter(([a]) => `${spec}/` === a || spec.startsWith(a)).map(([a, d]) => norm(d + '/' + spec.slice(a.length)));
    for (const p of [...to(map), ...paths(spec, from), ...to(guess)]) {
      const r = probe(p);
      if (r) {
        return r;
      }
    }
    return null;
  };
  Object.assign(cx, { nuxt, roots, rootOf, probe, resolve });
}

/** Nuxt の自動インポートの宣言を作る。 */
function buildAutoImports(cx) {
  const { files, libText, src, nuxt, roots } = cx;

  // 自動インポート
  const auto = new Map();
  const autoDef = new Set();
  const autoComp = new Map();
  let autoText = 'export {};\ndeclare global {\n';
  // nuxt.config の imports.dirs で追加したフォルダー
  const extraDirs = (r) => {
    const t = files.find((x) => dir(x.path) === r.base && /nuxt\.config\./.test(x.path))?.text || '';
    const m = /\bimports\s*:\s*\{[^{}]*?\bdirs\s*:\s*\[([^\]]*)\]/.exec(t);
    return [...(m?.[1].matchAll(/['"`]([^'"`]+)['"`]/g) || [])]
      .map((z) => z[1].replace(/^(\.\/|[~@]\/)/, ''))
      .map(
        (g) =>
          new RegExp(
            '^' +
              g
                .replace(/\/$/, '')
                .replace(/[.+^$()|[\]\\]/g, '\\$&')
                .replace(/\{([^}]*)\}/g, (z, a) => '(' + a.replace(/,/g, '|') + ')')
                .replace(/\/\*\*(\/\*)?$/, '(/.+)?')
                .replace(/\*\*/g, '.+')
                .replace(/(?<!\.)\*(?!\))/g, '[^/]*') +
              '/[^/]+\\.(ts|js|mjs)$',
          ),
      );
  };
  const dirsOf = new Map(roots.map((r) => [r, extraDirs(r)]));
  for (const r of roots.filter((x) => nuxt.includes(x.base))) {
    for (const p of src.keys()) {
      if (!p.startsWith(r.app ? r.app + '/' : '')) {
        continue;
      }
      const q = p.slice(r.app ? r.app.length + 1 : 0);
      if (
        /^(composables|utils|stores)\/([^/]+|[^/]+\/index)\.(ts|js|mjs)$/.test(q) ||
        dirsOf.get(r).some((x) => x.test(q))
      ) {
        for (const m of src
          .get(p)
          .matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class|enum)\s+([\w$]+)/gm)) {
          if (!auto.has(m[1])) {
            auto.set(m[1], p);
            autoText += `const ${m[1]}: typeof import(${JSON.stringify('/' + p.replace(/\.(ts|js|mjs)$/, ''))}).${m[1]};\n`;
          }
        }
      }
      if (
        /^(composables|utils)\/([^/]+|[^/]+\/index)\.(ts|js|mjs)$/.test(q) &&
        /^export\s+default\b/m.test(src.get(p))
      ) {
        const nm = q
          .replace(/^\w+\//, '')
          .replace(/(\/index)?\.\w+$/, '')
          .replace(/[-_.](\w)/g, (z, c) => c.toUpperCase());
        if (!auto.has(nm)) {
          auto.set(nm, p);
          autoDef.add(nm);
          autoText += `const ${nm}: typeof import(${JSON.stringify('/' + p.replace(/\.(ts|js|mjs)$/, ''))}).default;\n`;
        }
      }
      const c = /^(?:app\/)?components\/(.+)\.vue\.ts$/.exec(q);
      if (c) {
        const parts = c[1].split('/');
        const nm = parts.pop();
        const pre = parts.flatMap((x) => pascal(x).match(/[A-Z][a-z0-9]*|[a-z0-9]+/g) || []);
        const words = pascal(nm === 'index' ? '' : nm).match(/[A-Z][a-z0-9]*|\d+/g) || [];
        let name = '';
        for (let i = 0; i <= pre.length; i++) {
          if (pre.slice(i).join('') === words.slice(0, pre.length - i).join('')) {
            name = pre.slice(0, i).join('') + words.join('');
            break;
          }
        }
        autoComp.set(name, p);
        autoComp.set('Lazy' + name, p);
      }
    }
  }
  // nuxt.config の components に pathPrefix: false がある場合は、フォルダー名を付けない名前で使う。
  for (const r of roots.filter((x) => nuxt.includes(x.base))) {
    const cf = [...src].find(
      ([p]) => /(^|\/)nuxt\.config\.\w+$/.test(p) && p.replace(/\/?nuxt\.config\.\w+$/, '') === r.base,
    );
    if (!cf || !/\bpathPrefix\s*:\s*false\b/.test(cf[1])) {
      continue;
    }
    for (const p of src.keys()) {
      if (r.app && !p.startsWith(r.app + '/')) {
        continue;
      }
      const c = /^(?:app\/)?components\/(?:.+\/)?([^/]+)\.vue\.ts$/.exec(p.slice(r.app ? r.app.length + 1 : 0));
      if (c) {
        for (const k of [pascal(c[1]), 'Lazy' + pascal(c[1])]) {
          if (!autoComp.has(k)) {
            autoComp.set(k, p);
          }
        }
      }
    }
  }
  // Nitro の server/utils
  for (const r of roots.filter((x) => nuxt.includes(x.base))) {
    for (const p of src.keys()) {
      const q = p.slice(r.base ? r.base.length + 1 : 0);
      if (
        (!r.base || p.startsWith(r.base + '/')) &&
        /^(layers\/[^/]+\/)?(server|shared)\/(utils|types)\/.+\.(ts|js|mjs)$/.test(q) &&
        !/\.d\.ts$/.test(q)
      ) {
        for (const m of src
          .get(p)
          .matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class|enum)\s+([\w$]+)/gm)) {
          if (!auto.has(m[1])) {
            auto.set(m[1], p);
            autoText += `const ${m[1]}: typeof import(${JSON.stringify('/' + p.replace(/\.(ts|js|mjs)$/, ''))}).${m[1]};\n`;
          }
        }
      }
    }
  }
  autoText += '}\n';
  src.set('__auto.d.ts', autoText);
  src.set('__vue.d.ts', VUE_SHIM);
  src.set('__vuex.d.ts', VUEX);
  src.set('__shim.d.ts', SHIM);
  src.set('__lib.d.ts', libText);

  const cache = new Map();
  Object.assign(cx, { auto, autoDef, autoComp, cache });
}

/** TypeScript のプログラムを作り、位置と名前を求める処理を用意する。 */
function createProgram(cx) {
  const { src, segs, sfc, probe, resolve, cache } = cx;

  const host = {
    getSourceFile: (f, o) => {
      f = f.replace(/^\//, '');
      if (!src.has(f)) {
        return undefined;
      }
      let s = cache.get(f);
      if (!s) {
        cache.set(
          f,
          (s = ts.createSourceFile(
            f,
            src.get(f),
            o,
            true,
            /\.(js|mjs)$/.test(f) ? ts.ScriptKind.JS : ts.ScriptKind.TS,
          )),
        );
      }
      return s;
    },
    getDefaultLibFileName: () => '__lib.d.ts',
    writeFile() {},
    getCurrentDirectory: () => '',
    getCanonicalFileName: (f) => f,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (f) => src.has(f.replace(/^\//, '')),
    readFile: (f) => src.get(f.replace(/^\//, '')),
    resolveModuleNameLiterals: (ls, from) =>
      ls.map((l) => {
        const s = l.text;
        const r = s.startsWith('/') ? probe(s.slice(1)) : resolve(s, from.replace(/^\//, ''));
        return {
          resolvedModule: r
            ? {
                resolvedFileName: r,
                extension: /\.d\.ts$/.test(r) ? '.d.ts' : /\.(js|mjs)$/.test(r) ? '.js' : '.ts',
                isExternalLibraryImport: false,
              }
            : undefined,
        };
      }),
  };
  const prog = ts.createProgram({
    rootNames: [...src.keys()],
    options: {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      allowJs: true,
      checkJs: false,
      skipLibCheck: true,
      strict: true,
      types: [],
      noEmit: true,
    },
    host,
  });
  const ck = prog.getTypeChecker();

  const nodes = [];
  const edges = [];
  const http = [];
  const navs = [];
  const emits = [];
  const evNodes = [];
  const fnId = new Map();
  const idNode = new Map();
  const hostCache = new Map();
  const vpath = (f) => f.replace(/\.vue\.ts$/, '.vue');
  const pos = (n) => {
    const f = n.getSourceFile();
    const s = segs.get(f.fileName);
    let p = n.getStart(f);
    if (s) {
      const q = findSeg(s, p);
      if (q) {
        p = q.src + (p - q.gs);
      } else if (p >= s.tplStart) {
        return 1;
      } else {
        return lineAt(sfc.get(f.fileName).orig, p);
      }
      return lineAt(sfc.get(f.fileName).orig, p);
    }
    return f.getLineAndCharacterOfPosition(p).line + 1;
  };
  const endLine = (n) => {
    const f = n.getSourceFile();
    const g = sfc.get(f.fileName);
    if (g && n.getEnd() < g.segs.tplStart) {
      return lineAt(g.orig, n.getEnd());
    }
    return f.getLineAndCharacterOfPosition(n.getEnd()).line + 1;
  };
  const isPage = (p) => /(^|\/)(pages|views|screens)\//.test(p) && p.endsWith('.vue');
  const files2 = prog.getSourceFiles().filter((f) => !f.fileName.startsWith('__') && !/\.d\.ts$/.test(f.fileName));
  Object.assign(cx, {
    prog,
    ck,
    nodes,
    edges,
    http,
    navs,
    emits,
    evNodes,
    fnId,
    idNode,
    hostCache,
    vpath,
    pos,
    endLine,
    isPage,
    files2,
  });
}
