// クラス・ファイルの依存関係の解析と、図の配置の計算。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Force } from '../../src/ui/force.js';
import { components, layered } from '../../src/ui/layers.js';
import { analyzeFiles, analyzeFolder } from '../analyze.mjs';
import { analyzeJava, skip } from '../java.mjs';

const list = (r) => r.deps.e.map(([s, t, k]) => `${r.deps.u[s][0]} ${k} ${r.deps.u[t][0]}`).sort();

describe('依存関係の解析', () => {
  it('TypeScript・Vue の import と、型だけの import を区別する', async () => {
    const r = await analyzeFiles(
      Object.entries({
        'vite.config.ts': "export default { resolve: { alias: { '@': '/src' } } }",
        'src/a.ts': "import { b } from './b'\nimport type { C } from '@/c'\nexport const a = b as C\n",
        'src/b.ts': "import x from 'lodash'\nexport const b = x\n",
        'src/c.ts': "export interface C { id: number }\nexport * from './b'\n",
        'src/P.vue': "<script setup>\nimport { a } from './a'\n</script>\n<template><p>{{ a }}</p></template>",
      }).map(([path, text]) => ({ path, text })),
    );
    assert.deepEqual(list(r), [
      'f:src/P.vue m f:src/a.ts',
      'f:src/a.ts m f:src/b.ts',
      'f:src/a.ts t f:src/c.ts',
      'f:src/c.ts m f:src/b.ts',
    ]);
  });

  it('export の対象がすべて型の場合は、型だけの import として扱う', async () => {
    const kinds = async (line) => {
      const r = await analyzeFiles([
        { path: 'src/a.ts', text: line },
        { path: 'src/b.ts', text: 'export interface T { x: number }\nexport const v = 1\n' },
      ]);
      return r.deps.e.map((e) => e[2]).join();
    };
    assert.equal(await kinds("export { type T } from './b'"), 't');
    assert.equal(await kinds("export type { T } from './b'"), 't');
    assert.equal(await kinds("export { type T, v } from './b'"), 'm');
    assert.equal(await kinds("export * from './b'"), 'm');
  });

  it('Python の相対 import と絶対 import を解決する', async () => {
    const l = list(await analyzeFolder('examples/stock-api'));
    assert.ok(l.includes('f:app/service.py m f:app/models.py'), l.join('\n'));
  });

  it('Java の型の参照と、画面の import を解析する', async () => {
    const l = list(await analyzeFolder('examples/order-management'));
    assert.ok(
      l.some((x) => /OrderController r c:.*OrderService$/.test(x)),
      l.join('\n'),
    );
    assert.ok(l.some((x) => /router\.ts m f:.*OrderForm\.vue$/.test(x)));
    assert.ok(!l.some((x) => x.split(' ')[0] === x.split(' ')[2]));
  });
});

describe('Java の型の参照', { skip }, () => {
  it('文字列の定数を除き、総称型・注釈・ローカル変数の型を求める', async () => {
    const type = (name, body = '') => [`demo/${name}.java`, `package demo;\npublic class ${name} { ${body} }\n`];
    const l = list(
      await analyzeJava(
        Object.fromEntries([
          type('Text', 'String m() { return "Ldemo/Item;"; }'),
          type('Generic', 'java.util.List<Item> l;'),
          type('Local', 'Object m() { java.util.List<Item> l = null; return l; }'),
          type('Marked', '@Mark(Item.class) int x; @Mark(kind = Kind.A) void m() {}'),
          type('TypeUse', 'java.util.List<@Use String> l;'),
          type(
            'LocalUse',
            'void m(java.io.InputStream i) throws Exception { try (java.io.@Use InputStream x = i) { x.read(); } }',
          ),
          type('Array', 'Object m() { return new Item[1]; }'),
          type('Item'),
          ['demo/Rec.java', 'package demo;\npublic record Rec(java.util.List<Item> l) {}\n'],
          ['demo/Kind.java', 'package demo;\npublic enum Kind { A }\n'],
          [
            'demo/Mark.java',
            'package demo;\npublic @interface Mark { Class<?> value() default Item.class; Kind kind() default Kind.A; }\n',
          ],
          [
            'demo/Use.java',
            'package demo;\nimport java.lang.annotation.*;\n@Target(ElementType.TYPE_USE) public @interface Use {}\n',
          ],
        ]),
      ),
    );
    assert.deepEqual(l, [
      'c:demo.Array r c:demo.Item',
      'c:demo.Generic r c:demo.Item',
      'c:demo.Local r c:demo.Item',
      'c:demo.LocalUse r c:demo.Use',
      'c:demo.Mark r c:demo.Item',
      'c:demo.Mark r c:demo.Kind',
      'c:demo.Marked r c:demo.Item',
      'c:demo.Marked r c:demo.Kind',
      'c:demo.Marked r c:demo.Mark',
      'c:demo.Rec r c:demo.Item',
      'c:demo.TypeUse r c:demo.Use',
    ]);
  });
});

describe('図の配置の計算', () => {
  it('循環する要素を、1つの成分にまとめる', () => {
    const c = components(6, [
      [0, 1],
      [1, 2],
      [2, 1],
      [2, 3],
      [4, 4],
    ]);
    assert.equal(c[1], c[2]);
    assert.equal(new Set(c).size, 5);
  });

  it('深い接続でも、スタックがあふれない', () => {
    const n = 50_000;
    const c = components(
      n,
      Array.from({ length: n }, (_, i) => [i, (i + 1) % n]),
    );
    assert.equal(new Set(c).size, 1);
  });

  it('依存の向きに並べ、同じ列の要素が重ならない', () => {
    const edges = [
      [0, 1, 1],
      [0, 2, 1],
      [1, 3, 1],
      [2, 3, 1],
      [0, 3, 1],
      [3, 1, 1],
    ];
    const { x, y, paths } = layered(5, edges, { height: 40, gap: 10 });
    assert.ok(x[0] < x[1] && x[0] < x[2]);
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < i; j++) {
        assert.ok(x[i] !== x[j] || Math.abs(y[i] - y[j]) >= 49.9);
      }
    }
    edges.forEach(([s, t], i) => {
      assert.deepEqual(paths[i][0], [x[s], y[s]]);
      assert.deepEqual(paths[i].at(-1), [x[t], y[t]]);
    });
  });

  it('ネットワーク図の配置は、毎回同じ結果になる', () => {
    const edges = Array.from({ length: 199 }, (_, i) => [i + 1, Math.floor(i / 3)]);
    const run = () => {
      const f = new Force(
        200,
        edges,
        Array.from({ length: 200 }, (_, i) => i % 5),
      );
      while (!f.done) {
        f.tick();
      }
      return f;
    };
    const [a, b] = [run(), run()];
    assert.deepEqual(a.x, b.x);
    assert.ok([...a.x, ...a.y].every(Number.isFinite));
    const length = ([s, t]) => Math.hypot(a.x[s] - a.x[t], a.y[s] - a.y[t]);
    assert.ok(edges.reduce((v, e) => v + length(e), 0) / edges.length < 120);
  });
});
