// フォルダを Node.js で解析する。ブラウザーの Web Worker（src/worker.js）と同じ処理を使う。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pg from 'libpg-query';
import { Language, Parser } from 'web-tree-sitter';
import { libText } from '../scripts/ts-lib.mjs';
import { want } from '../src/common/filter.js';
import { run } from '../src/link/index.js';
import { callersOf } from '../src/ui/callers.js';
import { Values } from '../src/value/index.js';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));

// Node.js 用の @vue/compiler-core は、ブラウザー用のオプションについて警告を表示する。解析には影響しない。
const warn = console.warn;
console.warn = (...args) => (/decodeEntities option/.test(args[0]) ? undefined : warn(...args));

await Parser.init();
await pg.loadModule();

/** tree-sitter の構文解析の処理を作成する。 */
async function parserOf(name) {
  const parser = new Parser();
  parser.setLanguage(await Language.load(path.join(ROOT, `node_modules/${name}/${name}.wasm`)));
  return parser;
}

const lib = {
  sqlParse: pg.parseSync,
  javaParser: await parserOf('tree-sitter-java'),
  pyParser: await parserOf('tree-sitter-python'),
  tsLib: libText(),
};

/** 解析の対象になるファイルを読み込む。 */
function readFolder(dir, base = '') {
  return fs.readdirSync(path.join(dir, base), { withFileTypes: true }).flatMap((entry) => {
    const file = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      return want.dir(entry.name, file) ? readFolder(dir, file) : [];
    }
    if (!want.file(file)) {
      return [];
    }
    const bytes = fs.readFileSync(path.join(dir, file));
    return /\.(class|jar|war|ear)$/.test(file)
      ? [{ path: file, bytes: new Uint8Array(bytes) }]
      : [{ path: file, text: bytes.toString().replace(/\r\n?/g, '\n') }];
  });
}

/** ファイルの一覧を解析する。files は [{ path, text }] または [{ path, bytes }]。 */
export const analyzeFiles = (files) => analyzeWith(files, {});

/** 「解析の設定」などを指定して、ファイルの一覧を解析する。 */
export const analyzeWith = (files, options) => run(files, lib, () => {}, { seen: {}, ...options });

/** フォルダを解析する。 */
export const analyzeFolder = (dir) => analyzeFiles(readFolder(path.join(ROOT, dir)));

/** 解析結果を調べるための処理。 */
export function mapOf(result) {
  const nodes = new Map(result.nodes.map((n) => [n.id, n]));
  const next = new Map();
  const previous = new Map();
  for (const e of result.edges) {
    next.set(e.s, [...(next.get(e.s) || []), e]);
    previous.set(e.t, [...(previous.get(e.t) || []), e]);
  }
  const values = result.val ? new Values(result.val) : null;
  const apiId = (name) => `a:${name}`;

  return {
    result,
    nodes,

    /** 種類が kind の要素の名称。 */
    names: (kind) => result.nodes.filter((n) => n.k === kind).map((n) => n.n),

    /** API から呼び出しをたどって到達する、テーブルの操作。「R 受注」の形で返す。 */
    operations(api) {
      const seen = new Set([apiId(api)]);
      const found = new Set();
      for (const id of seen) {
        for (const e of next.get(id) || []) {
          const to = nodes.get(e.t);
          if (to?.k === 'table') {
            [...(e.op || '')].forEach((op) => found.add(`${op} ${to.n}`));
          } else {
            seen.add(e.t);
          }
        }
      }
      return [...found].sort();
    },

    /** API が登録・更新するカラムと値。 */
    updates: (api) =>
      values.api(apiId(api)).map((u) => ({
        column: `${u.t}.${u.q}`,
        operation: u.op,
        value: u.txt,
        when: (u.cs || []).map((c) => values.cond(c)),
        where: (u.w || []).map((c) => values.cond(c)),
      })),

    /** API を呼び出す画面の操作。「OrderList.vue 出荷」の形で返す。 */
    callers: (api) =>
      callersOf({ N: nodes, inn: previous }, apiId(api)).map((c) => `${nodes.get(c.pages[0])?.n} ${c.t}`),

    /** テストが呼び出す要素。 */
    tests: () => result.tests.list.map((t) => ({ name: t.d || t.n, framework: t.fw, to: t.to.map(([id]) => id) })),
  };
}
