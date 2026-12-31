// Vite・Vue CLI の設定ファイルで定義した、パスの別名。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { aliases } from '../../src/front/alias.js';
import { analyzeFiles } from '../analyze.mjs';

const read = (text, base = 'web') => Object.fromEntries(aliases({ path: `${base}/vite.config.ts`, text }, base));

describe('パスの別名', () => {
  const cases = {
    'fileURLToPath と URL': `export default { resolve: { alias: { '@lib': fileURLToPath(new URL('./src/libs', import.meta.url)) } } }`,
    'URL の pathname': `export default { resolve: { alias: { '@lib': new URL('./src/libs', import.meta.url).pathname } } }`,
    'path.resolve': `export default defineConfig(() => ({ resolve: { alias: { '@lib': path.resolve(__dirname, 'src/libs') } } }))`,
    'process.cwd()': `export default { resolve: { alias: { '@lib/': path.join(process.cwd(), 'src', 'libs') } } }`,
    配列: `export default { resolve: { alias: [{ find: '@lib', replacement: resolve(__dirname, './src/libs') }] } }`,
    正規表現の配列: `export default { resolve: { alias: [{ find: /^@lib\\//, replacement: \`\${__dirname}/src/libs/\` }] } }`,
    変数と関数: `const root = path.resolve(__dirname, 'src')
      const r = (p: string) => path.join(root, p)
      const alias = { '@lib': r('libs') }
      export default { resolve: { alias } }`,
    '設定ファイルのフォルダを基準にした「/」': `export default { resolve: { alias: { '@lib': '/src/libs' } } }`,
    'Vue CLI の chainWebpack': `module.exports = { chainWebpack: (config) => {
      config.resolve.alias.set('@x', path.resolve(__dirname, 'x')).set('@lib', path.resolve(__dirname, 'src/libs')) } }`,
  };
  for (const [name, text] of Object.entries(cases)) {
    it(name, () => assert.equal(read(text)['@lib/'], 'web/src/libs'));
  }

  it('上位のフォルダを指定できる', () => {
    assert.deepEqual(read(`export default { resolve: { alias: { '@shared': resolve(__dirname, '../shared') } } }`), {
      '@shared/': 'shared',
    });
  });

  it('パッケージの置き換えと、特定できない値は対象にしない', () => {
    assert.deepEqual(
      read(`export default { resolve: { alias: { vue: 'vue/dist/vue.esm-bundler.js', '@x': process.env.X } } }`),
      {},
    );
  });

  it('別名を使用した読み込みから、呼び出し先をたどる', async () => {
    const result = await analyzeFiles([
      { path: 'vite.config.ts', text: cases['path.resolve'] },
      { path: 'src/libs/api.ts', text: "export const load = () => fetch('/api/lots')" },
      { path: 'src/libs/index.ts', text: "export const reset = () => fetch('/api/reset')" },
      {
        path: 'src/App.vue',
        text: `<script setup lang="ts">
import { load } from '@lib/api'
import { reset } from '@lib'
</script>
<template><button @click="load">検索</button><a @click="reset">初期化</a></template>`,
      },
    ]);
    const calls = result.edges.filter((e) => /@click/.test(e.s)).map((e) => e.t);
    assert.deepEqual(calls.sort(), ['f:src/libs/api.ts#load', 'f:src/libs/index.ts#reset']);
  });
});
