// 画面・解析処理・WebAssembly を、1つの HTML ファイルにまとめる。
//   node scripts/build.mjs          dist/codecutaway.html と THIRD-PARTY-NOTICES.txt を作成する
import fs from 'node:fs';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { noticesText, packagesOf } from './notices.mjs';
import { libText } from './ts-lib.mjs';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));

/** ブラウザーでは使用しない、Node.js の機能。同梱ライブラリーの中で参照されるが、実行されない。 */
const NODE_ONLY = [
  'module',
  'node:module',
  'node:fs',
  'node:path',
  'url',
  'node:url',
  'fs/promises',
  'node:fs/promises',
  'crypto',
  'node:crypto',
  'worker_threads',
  'node:worker_threads',
];

/** JavaScript から直接は参照されないが、WebAssembly として同梱するパッケージ。 */
const WASM_PACKAGES = ['web-tree-sitter', 'tree-sitter-java', 'tree-sitter-python', 'libpg-query'];

/** libpg-query が WebAssembly をファイルから読み込む処理を、HTML に埋め込んだデータの使用に置き換える。 */
const embeddedPgWasm = {
  name: 'embedded-pg-wasm',
  setup(build) {
    build.onResolve({ filter: /libpg-query\.js$/ }, (args) =>
      args.importer.endsWith('index.js') && !args.pluginData
        ? { path: `${args.resolveDir}/libpg-query.js`, namespace: 'pg-wasm' }
        : undefined,
    );
    build.onLoad({ filter: /.*/, namespace: 'pg-wasm' }, (args) => ({
      resolveDir: args.path.replace(/[\\/][^\\/]*$/, ''),
      contents: `
        import create from ${JSON.stringify(args.path)};
        export default (options = {}) => {
          if (!options.compiledWasm) {
            options.instantiateWasm = (imports, done) => {
              WebAssembly.instantiate(globalThis.__pgWasm, imports).then((result) => {
                options.compiledWasm = result.module;
                done(result.instance);
              });
              return {};
            };
          }
          return create(options);
        };`,
    }));
  },
};

const common = {
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  write: false,
  metafile: true,
  logLevel: 'warning',
};

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));

const worker = await esbuild.build({
  ...common,
  entryPoints: ['src/worker.js'],
  external: NODE_ONLY,
  plugins: [embeddedPgWasm],
  define: { 'process.env.NODE_ENV': '"production"', __VUE_PROD_DEVTOOLS__: 'false' },
  logOverride: { 'direct-eval': 'silent' },
  legalComments: 'eof',
});
const app = await esbuild.build({
  ...common,
  entryPoints: ['src/app.js'],
  loader: { '.css': 'text' },
  define: { __VERSION__: JSON.stringify(version) },
});
const css = await esbuild.transform(fs.readFileSync('src/ui/app.css', 'utf8'), { loader: 'css', minify: true });

const bundled = [worker, app]
  .flatMap((result) => Object.keys(result.metafile.inputs))
  .map((path) => /node_modules\/((?:@[^/]+\/)?[^/]+)\/(?!.*node_modules\/)/.exec(path)?.[1])
  .filter(Boolean);
const packages = [...bundled, ...WASM_PACKAGES];
const notices = noticesText(packages);

const wasm = (path) => fs.readFileSync(`node_modules/${path}`);
const assets = {
  'p-worker': worker.outputFiles[0].contents,
  'p-ts': wasm('web-tree-sitter/web-tree-sitter.wasm'),
  'p-java': wasm('tree-sitter-java/tree-sitter-java.wasm'),
  'p-py': wasm('tree-sitter-python/tree-sitter-python.wasm'),
  'p-pg': wasm('libpg-query/wasm/libpg-query.wasm'),
  'p-lib': Buffer.from(libText()),
  'p-notices': Buffer.from(`${fs.readFileSync('LICENSE', 'utf8').trim()}\n\n${notices}`),
};
const encode = (bytes) => zlib.gzipSync(bytes, { level: 9 }).toString('base64');
const script = app.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

// 外部との通信を、ブラウザーでも禁止する
const policy = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:",
  'worker-src blob:',
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const icon = fs
  .readFileSync('src/ui/favicon.svg', 'utf8')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/>\s+</g, '><');

const html = `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="CodeCutaway ${version}">
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${Buffer.from(icon).toString('base64')}">
<title>CodeCutaway</title>
<!--
CodeCutaway ${version}  Copyright (c) 2026 EightKK  MIT License
同梱ライブラリー: ${packagesOf(packages)
  .map(([name, v, license]) => `${name} ${v} (${license})`)
  .join(', ')}
著作権表示とライセンスの本文は、最初の画面の「ライセンス」に表示します。
-->
<style>${css.code}</style>
</head>
<body>
<div id="app"></div>
${Object.entries(assets)
  .map(([id, bytes]) => `<script type="text/plain" id="${id}">${encode(bytes)}</script>`)
  .join('\n')}
<script type="text/plain" id="p-data"></script>
<script>${script}</script>
</body>
</html>
`;

fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/codecutaway.html', html);
fs.writeFileSync('THIRD-PARTY-NOTICES.txt', `${notices.trim()}\n`);
console.log(`dist/codecutaway.html  ${(Buffer.byteLength(html) / 1e6).toFixed(1)} MB`);
