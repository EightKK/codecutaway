// 同梱するライブラリーの著作権表示とライセンスの本文を集める。
import fs from 'node:fs';

const ROOT = new URL('../', import.meta.url);

/** npm のパッケージに本文が含まれない、WebAssembly に組み込まれたライブラリー。 */
const EMBEDDED = [
  ['libpg_query', 'BSD-3-Clause', 'libpg-query に含まれる', 'libpg_query.txt'],
  ['PostgreSQL', 'PostgreSQL', 'libpg_query に含まれる', 'postgresql.txt'],
  ['protobuf-c', 'BSD-2-Clause', 'libpg_query に含まれる', 'protobuf-c.txt'],
  ['xxHash', 'BSD-2-Clause', 'libpg_query に含まれる', 'xxhash.txt'],
  ['ICU', 'Unicode', 'web-tree-sitter に含まれる（文字コードの処理）', 'unicode.txt'],
  ['Emscripten', 'MIT / NCSA', 'WebAssembly の実行に使用する', 'emscripten.txt'],
];

const read = (path) => fs.readFileSync(new URL(path, ROOT), 'utf8').replace(/\r\n?/g, '\n').trim();

/** パッケージのフォルダにある、ライセンスと著作権表示のファイル。 */
function textsOf(name) {
  const dir = `node_modules/${name}/`;
  const files = fs
    .readdirSync(new URL(dir, ROOT))
    .filter((f) => /^(licen[cs]e|copying|notice|thirdpartynotice)/i.test(f));
  if (!files.length) {
    throw new Error(`ライセンスのファイルがありません：${name}`);
  }
  return files.sort().map((f) => read(dir + f));
}

/** 同梱するパッケージの一覧。[名前, バージョン, ライセンス] */
export function packagesOf(names) {
  return [...new Set(names)].sort().map((name) => {
    const { version, license } = JSON.parse(read(`node_modules/${name}/package.json`));
    return [name, version, license];
  });
}

/** 著作権表示とライセンスの本文。 */
export function noticesText(names) {
  const rule = '='.repeat(78);
  const part = (title, texts) => [rule, title, rule, '', ...texts.flatMap((t) => [t, ''])].join('\n');
  return [
    'CodeCutaway に同梱するライブラリーの著作権表示とライセンス',
    '',
    'CodeCutaway の本体は MIT ライセンスです（LICENSE）。',
    '配布する HTML ファイルには、次のライブラリーが含まれます。',
    '',
    ...packagesOf(names).map(([name, version, license]) => part(`${name} ${version} (${license})`, textsOf(name))),
    ...EMBEDDED.map(([name, license, note, file]) =>
      part(`${name} (${license}) - ${note}`, [read(`scripts/licenses/${file}`)]),
    ),
  ].join('\n');
}
