// tsconfig.json・jsconfig.json の paths と baseUrl で定義した、パスの別名。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { want } from '../../src/common/filter.js';
import { tsPaths } from '../../src/front/tsconfig.js';
import { analyzeFiles } from '../analyze.mjs';

/** 設定ファイルの内容から、読み込みの候補を求める。 */
const find = (configs, spec, from = 'web/src/a.ts') =>
  tsPaths(Object.entries(configs).map(([path, c]) => ({ path, text: typeof c === 'string' ? c : JSON.stringify(c) })))(
    spec,
    from,
  );
const paths = (p, more) => ({ compilerOptions: { paths: p, ...more } });

describe('tsconfig.json のパスの別名', () => {
  it('設定ファイルのフォルダを基準にする', () => {
    const c = { 'web/tsconfig.json': paths({ '@/*': ['./app/*'] }) };
    assert.deepEqual(find(c, '@/lib/api'), ['web/app/lib/api']);
    assert.deepEqual(find(c, 'vue'), []);
    assert.deepEqual(find(c, '@/lib/api', 'other/a.ts'), []);
  });

  it('baseUrl を基準にし、別名がない読み込みにも使用する', () => {
    const c = { 'web/tsconfig.json': paths({ '@/*': ['lib/*'] }, { baseUrl: './src' }) };
    assert.deepEqual(find(c, '@/api'), ['web/src/lib/api', 'web/src/@/api']);
    assert.deepEqual(find(c, 'lib/api'), ['web/src/lib/api']);
  });

  it('コメントと末尾のカンマを含む設定を読み取る', () => {
    const c = { 'web/tsconfig.json': '{ // 設定\n "compilerOptions": { "paths": { "@/*": ["./app/*"], }, }, }' };
    assert.deepEqual(find(c, '@/api'), ['web/app/api']);
  });

  it('extends の設定は、定義したファイルのフォルダを基準にする', () => {
    const c = {
      'tsconfig.base.json': paths({ '@shared/*': ['./shared/src/*'] }),
      'web/tsconfig.json': { extends: '../tsconfig.base' },
    };
    assert.deepEqual(find(c, '@shared/api')[0], 'shared/src/api');
  });

  it('extends が循環する設定と、内容が不正な設定で停止しない', () => {
    const c = {
      'web/tsconfig.json': { extends: './tsconfig.a.json' },
      'web/tsconfig.a.json': { extends: './tsconfig.json', compilerOptions: { paths: { '@/*': ['./app/*'], x: 1 } } },
      'web/tsconfig.b.json': '{{{',
      'web/tsconfig.c.json': 'null',
    };
    assert.equal(find(c, '@/api')[0], 'web/app/api');
  });

  it('参照先の tsconfig.app.json と、jsconfig.json の設定を使用する', () => {
    const app = {
      'web/tsconfig.json': { files: [], references: [{ path: './tsconfig.app.json' }] },
      'web/tsconfig.app.json': paths({ '@/*': ['./app/*'] }),
    };
    assert.deepEqual(find(app, '@/api'), ['web/app/api']);
    assert.deepEqual(find({ 'web/jsconfig.json': paths({ '@/*': ['./app/*'] }) }, '@/api'), ['web/app/api']);
  });

  it('完全に一致する指定と、長い指定を優先する', () => {
    const c = { 'web/tsconfig.json': paths({ '@/*': ['./app/*'], '@/lib/*': ['./a/*', './b/*'], '@/x': ['./x.ts'] }) };
    assert.deepEqual(find(c, '@/lib/api'), ['web/a/api', 'web/b/api']);
    assert.deepEqual(find(c, '@/x'), ['web/x.ts']);
  });

  it('設定ファイルを読み込む', () => {
    for (const p of ['tsconfig.json', 'web/tsconfig.app.json', 'web/jsconfig.json']) {
      assert.equal(Boolean(want.file(p)), true, p);
    }
    assert.equal(want.dir('.nuxt', '.nuxt'), false);
  });

  const vite = (alias) => ({ path: 'vite.config.ts', text: `export default { resolve: { alias: { ${alias} } } }` });
  const app = (config) => [
    { path: 'package.json', text: '{"dependencies":{"vue":"3"}}' },
    {
      path: 'src/App.vue',
      text: '<script setup>\nimport { load } from \'@/api\'\n</script>\n<template><a @click="load">検索</a></template>',
    },
    { path: 'src/api.ts', text: "export const load = () => fetch('/api/default')" },
    { path: 'app/api.ts', text: "export const load = () => fetch('/api/lots')" },
    ...config,
  ];
  const calls = async (config) =>
    (await analyzeFiles(app(config))).edges.filter((e) => /@click/.test(e.s)).map((e) => e.t);

  it('別名を使用した読み込みから、呼び出し先をたどる', async () => {
    const tsconfig = { path: 'tsconfig.json', text: JSON.stringify(paths({ '@/*': ['./app/*'] })) };
    assert.deepEqual(await calls([tsconfig, vite('')]), ['f:app/api.ts#load']);
    assert.deepEqual(await calls([vite('')]), ['f:src/api.ts#load']);
  });

  it('Vite の設定ファイルで定義した別名を優先する', async () => {
    const tsconfig = { path: 'tsconfig.json', text: JSON.stringify(paths({ '@/*': ['./app/*'] })) };
    assert.deepEqual(await calls([tsconfig, vite("'@': '/src'")]), ['f:src/api.ts#load']);
  });

  it('テストコードの読み込みにも使用する', async () => {
    const result = await analyzeFiles([
      vite(''),
      { path: 'tsconfig.json', text: JSON.stringify(paths({ '#lib/*': ['./src/lib/*'] })) },
      { path: 'src/App.vue', text: '<template><p>一覧</p></template>' },
      { path: 'src/lib/price.ts', text: 'export function total(x: number) {\n  return x * 2\n}' },
      {
        path: 'src/lib/price.spec.ts',
        text: "import { total } from '#lib/price'\ntest('合計', () => {\n  expect(total(1)).toBe(2)\n})",
      },
    ]);
    assert.deepEqual(
      result.tests.list.map((t) => t.to.map(([id]) => id)),
      [['f:src/lib/price.ts#total']],
    );
  });
});
