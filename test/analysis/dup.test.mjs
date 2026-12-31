// 重複するコードと、重複する更新の検出。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clones } from '../../src/ui/clones.js';
import { index, setG } from '../../src/ui/model.js';
import { sameUpdates } from '../../src/ui/same-updates.js';
import { withoutSource } from '../../src/ui/strip.js';
import { analyzeFiles } from '../analyze.mjs';
import { analyzeJava, skip } from '../java.mjs';

/** 検出した候補。[種類, 要素の名前, 相違点] の一覧。 */
const found = (r) => {
  setG(index(r));
  return clones().map((g) => [g.kind, g.l.map((n) => n.n), g.diffs]);
};
const files = (o) => Object.entries(o).map(([path, text]) => ({ path, text }));
const ts = async (o) => found(await analyzeFiles(files(o)));
const py = ts;

const SUM = (name, list, sum, item, low = 0) => `export function ${name}(${list}: number[]) {
  // ${name} の説明
  let ${sum} = 0;
  for (const ${item} of ${list}) {
    if (${item} > ${low}) { ${sum} += ${item} * 2; }
  }
  return Math.round(${sum});
}
`;

describe('重複するコード', () => {
  it('コメントと空白だけが違う関数を、同じコードとして検出する', async () => {
    const b = SUM('b', 'l', 's', 'x').replace(/\n */g, '\n\t');
    assert.deepEqual(await ts({ 'src/a.ts': SUM('a', 'l', 's', 'x'), 'src/b.ts': b }), [['same', ['a', 'b'], []]]);
  });

  it('変数名の違いと、値の違いを区別する', async () => {
    const a = SUM('a', 'l', 's', 'x');
    assert.deepEqual(await ts({ 'src/a.ts': a, 'src/b.ts': SUM('b', 'values', 'total', 'v') }), [
      [
        'var',
        ['a', 'b'],
        [
          ['var', ['l', 'values']],
          ['var', ['s', 'total']],
          ['var', ['x', 'v']],
        ],
      ],
    ]);
    assert.deepEqual(await ts({ 'src/a.ts': a, 'src/b.ts': SUM('b', 'l', 's', 'x', 5) }), [
      ['val', ['a', 'b'], [['val', ['0', '5']]]],
    ]);
  });

  it('変数の使い方、プロパティ、演算子が違う関数は検出しない', async () => {
    const f = (name, body) =>
      `export function ${name}(a: any, b: any) {\n  const c = a.first + b.second;\n  const d = c * 2 + a.first;\n  return ${body};\n}\n`;
    const base = 'Math.max(a.first - b.second, c, d)';
    for (const other of [
      'Math.max(b.first - a.second, c, d)',
      'Math.max(a.first - b.third, c, d)',
      base.replace('-', '+'),
    ]) {
      assert.deepEqual(await ts({ 'src/a.ts': f('x', base), 'src/b.ts': f('y', other) }), [], other);
    }
    assert.equal((await ts({ 'src/a.ts': f('x', base), 'src/b.ts': f('y', base) })).length, 1);
  });

  it('同じ名前で別の関数を呼び出す場合は、呼び出し先が異なることを示す', async () => {
    const f = "import { load } from './load'\n" + SUM('run', 'l', 's', 'x').replace('Math.round(s)', 'load(s)');
    const r = await analyzeFiles(
      files({
        'src/a/run.ts': f,
        'src/a/load.ts': 'export const load = (n: number) => n\n',
        'src/b/run.ts': f,
        'src/b/load.ts': 'export const load = (n: number) => n + 1\n',
      }),
    );
    setG(index(r));
    const [g] = clones();
    assert.equal(g.kind, 'val');
    assert.deepEqual(g.diffs, []);
    assert.deepEqual(g.calls, [['f:src/a/load.ts#load'], ['f:src/b/load.ts#load']]);
  });

  it('短い関数は検出しない', async () => {
    const f = (n) => `export const ${n} = (a: number) => a + 1\n`;
    assert.deepEqual(await ts({ 'src/a.ts': f('a'), 'src/b.ts': f('b') }), []);
  });

  it('Python の説明の文字列を除き、インデントの違いを区別する', async () => {
    const f = (name, doc, last) => `def ${name}(rows, limit):
    ${doc}
    total = 0
    for row in rows:
        if row.price > limit:
            total += row.price * row.count
${last}
    return round(total, 2)
`;
    const app = (a, b) => ({ 'app/a.py': a, 'app/b.py': b });
    const last = '            total -= row.discount';
    const a = f('one', '"""一つ目。"""', last);
    assert.deepEqual(await py(app(a, f('two', '"""二つ目の説明。\n    複数行。\n    """', last))), [
      ['same', ['a.one', 'b.two'], []],
    ]);
    assert.deepEqual(await py(app(a, f('two', '"""一つ目。"""', last.slice(4)))), []);
  });

  it('MyBatis の SQL は、テーブルとカラムの名前が同じ場合だけ検出する', { skip }, async () => {
    const mapper = (n) => `package demo;\npublic interface ${n} { java.util.List<String> find(String s); }\n`;
    const xml = (n, table) => `<?xml version="1.0"?>
<!DOCTYPE mapper PUBLIC "-//mybatis.org//DTD Mapper 3.0//EN" "http://mybatis.org/dtd/mybatis-3-mapper.dtd">
<mapper namespace="demo.${n}">
  <select id="find" resultType="string">
    SELECT o.id, o.name, o.status FROM ${table} o
    WHERE o.status = #{s} AND o.closed = 0 ORDER BY o.id, o.name
  </select>
</mapper>`;
    const run = async (b) =>
      found(
        await analyzeJava(
          { 'demo/AMapper.java': mapper('AMapper'), 'demo/BMapper.java': mapper('BMapper') },
          {
            'src/main/resources/AMapper.xml': xml('AMapper', 'orders'),
            'src/main/resources/BMapper.xml': xml('BMapper', b),
            'db/schema.sql':
              'create table orders (id int, name text, status text, closed int);\ncreate table lots (id int, name text, status text, closed int);',
          },
        ),
      ).map((g) => g[1]);
    assert.deepEqual(await run('orders'), [['AMapper.find（SQL）', 'BMapper.find（SQL）']]);
    assert.deepEqual(await run('lots'), []);
  });

  it('Java のアノテーションと修飾子の違いを無視し、コンストラクタを除く', { skip }, async () => {
    const type = (name, mod, entity) => [
      `demo/${name}.java`,
      `package demo;
public class ${name} {
  private final String a; private final String b; private final String c; private final String d; private final String e;
  public ${name}(String a, String b, String c, String d, String e) { this.a = a; this.b = b; this.c = c; this.d = d; this.e = e; }
  ${mod} int count(java.util.List<${entity}> list) {
    int n = 0;
    for (${entity} x : list) { if (x.hashCode() > 0 && a != null) { n += x.toString().length(); } }
    return n;
  }
}
`,
    ];
    const run = async (...l) =>
      found(await analyzeJava(Object.fromEntries([...l, ['demo/Item.java', 'package demo;\npublic class Item {}\n']])));
    assert.deepEqual(await run(type('One', 'public', 'Item'), type('Two', '@Deprecated\n  protected', 'Item')), [
      ['same', ['One.count', 'Two.count'], []],
    ]);
    const [[kind, , diffs]] = await run(type('One', 'public', 'Item'), type('Two', 'public', 'String'));
    assert.deepEqual([kind, diffs], ['val', [['ref', ['Item', 'String']]]]);
  });

  it('外側の関数が重複している場合は、内側の関数を別の候補にしない', async () => {
    const f = (n) =>
      `export function ${n}(l: number[]) {\n${SUM('inner', 'l', 's', 'x').replace('export ', '')}\n  return inner(l) + inner(l);\n}\n`;
    assert.deepEqual(
      (await ts({ 'src/a.ts': f('a'), 'src/b.ts': f('b') })).map((g) => g[1]),
      [['a', 'b']],
    );
  });

  it('ソースコードを含まない解析結果では、候補を表示しない', async () => {
    const r = await analyzeFiles(files({ 'src/a.ts': SUM('a', 'l', 's', 'x'), 'src/b.ts': SUM('b', 'l', 's', 'x') }));
    assert.equal(found(r).length, 1);
    assert.deepEqual(found(withoutSource(r)), []);
  });
});

describe('重複する更新', () => {
  const row = (m, q, txt, o = {}) => ({ m, l: 1, t: 'orders', q, op: 'U', txt, wt: [], ctx: [], by: 'a:' + m, ...o });
  const names = (l) => l.map((g) => g.l.map((p) => p.m));

  it('別のメソッドで、同じカラムに同じ値を設定する箇所を検出する', () => {
    const rows = [row('a', 'status', '「X」'), row('b', 'status', '「X」'), row('c', 'status', '「Y」')];
    assert.deepEqual(names(sameUpdates(rows)), [['a', 'b']]);
  });

  it('複数の API が同じメソッドを使用する場合は、1つの箇所とする', () => {
    assert.deepEqual(sameUpdates([row('a', 'status', '「X」'), row('a', 'status', '「X」', { by: 'a:2' })]), []);
  });

  it('テーブルと操作を区別し、登録日時などのカラムだけの一致を除く', () => {
    const x = row('a', 'status', '「X」');
    assert.deepEqual(sameUpdates([x, row('b', 'status', '「X」', { op: 'C' })]), []);
    assert.deepEqual(sameUpdates([x, row('b', 'status', '「X」', { t: 'lots' })]), []);
    assert.deepEqual(sameUpdates([row('a', 'updated_at', '現在日時'), row('b', 'updated_at', '現在日時')]), []);
  });

  it('一部の値が異なる場合も、多くのカラムが一致すれば検出する', () => {
    const three = (m, last) => [row(m, 'a', '1'), row(m, 'b', '2'), row(m, 'c', last)];
    const [g] = sameUpdates([...three('x', '3'), ...three('y', '4')]);
    assert.deepEqual([g.cols, g.values], [['a', 'b', 'c'], false]);
    assert.deepEqual(sameUpdates([row('x', 'a', '1'), row('x', 'b', '2'), row('y', 'a', '1'), row('y', 'b', '3')]), []);
  });

  it('対象の行と条件の違いを示す', () => {
    const where = (id, ...l) => ({ wt: [`orders.id = リクエストの${id}`, ...l] });
    const run = (a, b) => {
      const [g] = sameUpdates([row('a', 'status', '「X」', a), row('b', 'status', '「X」', b)]);
      return [g.where, g.when];
    };
    assert.deepEqual(run(where('orderId'), where('id')), [true, true]);
    assert.deepEqual(run(where('id'), where('id', 'orders.status = 「OPEN」')), [false, true]);
    assert.deepEqual(run(where('id'), { ...where('id'), ctx: ['条件'] }), [true, false]);
  });
});
