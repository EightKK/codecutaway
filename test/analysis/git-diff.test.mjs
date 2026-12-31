// Git の差分の読み取りと、変更箇所と要素の対応付け。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { applyDiff, decodeDiff, parseDiff } from '../../src/ui/git-diff.js';
import { mapDiff } from '../../src/ui/git-map.js';
import { index, setG } from '../../src/ui/model.js';
import { withoutSource } from '../../src/ui/strip.js';
import { ROOT, analyzeFiles, analyzeFolder } from '../analyze.mjs';
import { gitDiff } from '../git.mjs';
import { analyzeJava, skip } from '../java.mjs';

const parse = (...a) => parseDiff(decodeDiff(gitDiff(...a)));

describe('Git の差分の読み取り', () => {
  const before = { 'a.ts': 'one\ntwo\nthree\n', 'b c.ts': 'x\n', '日本.sql': 'select 1;\n', 'old.ts': 'a\nb\nc\nd\n' };
  const after = { 'a.ts': 'one\n--- two\nthree\nfour\n', 'b c.ts': null, '日本.sql': 'select 2;\n', 'new.ts': 'n\n' };

  for (const [name, args] of [
    ['既定の形式', []],
    ['接頭辞なし', ['--no-prefix']],
    ['前後の行なし', ['-U0']],
    ['色付き', ['--color=always']],
  ]) {
    it(`パスと変更前後の内容を求める（${name}）`, () => {
      const l = parse(before, after, ...args);
      assert.deepEqual(
        l.map((f) => [f.from, f.to]),
        [
          ['a.ts', 'a.ts'],
          ['b c.ts', null],
          [null, 'new.ts'],
          ['日本.sql', '日本.sql'],
        ],
      );
      const d = applyDiff(l[0], after['a.ts']);
      assert.equal(d.old, before['a.ts']);
      assert.deepEqual(d.blocks, [
        { a: [2, 3], b: [2, 3] },
        { a: [4, 4], b: [4, 5] },
      ]);
    });
  }

  it('名前の変更を読み取る', () => {
    const [f] = parse({ 'a b.ts': 'a\nb\nc\nd\ne\n' }, { 'a b.ts': null, 'src/c d.ts': 'a\nb\nc\nd\nf\n' }, '-M');
    assert.deepEqual([f.from, f.to, f.renamed, f.hunks.length], ['a b.ts', 'src/c d.ts', true, 1]);
  });

  it('改行コードと BOM の違いを無視する', () => {
    const [f] = parse({ 'a.ts': '\ufeffone\r\ntwo\r\n' }, { 'a.ts': '\ufeffone\r\n2\r\n' });
    assert.ok(applyDiff(f, 'one\n2\n'));
  });

  it('差分とソースが一致しない場合は、対応付けない', () => {
    const [f] = parse({ 'a.ts': 'one\ntwo\n' }, { 'a.ts': 'one\n2\n' });
    assert.equal(applyDiff(f, 'zero\none\n2\n'), null);
    assert.equal(applyDiff(f, 'one\n'), null);
  });

  it('途中で切れた差分を区別する', () => {
    const t = decodeDiff(gitDiff({ 'a.ts': 'one\ntwo\n' }, { 'a.ts': 'one\n2\nthree\n' }));
    assert.equal(parseDiff(t)[0].broken, false);
    assert.equal(parseDiff(t.split('\n').slice(0, -3).join('\n'))[0].broken, true);
  });

  it('ファイルごとに文字コードが異なる差分と、UTF-16 の差分を読み取る', () => {
    const sjis = Buffer.from([0x93, 0xfa, 0x96, 0x7b, 0x0a]);
    const bytes = gitDiff({}, { 'a.sql': sjis, 'b.sql': '日本\n' }, '--text');
    const text = (b) => parseDiff(decodeDiff(b)).map((f) => f.hunks[0].lines[0][1]);
    assert.deepEqual(text(bytes), ['日本', '日本']);
    const utf16 = Buffer.from('\ufeff' + gitDiff({}, { 'b.sql': '日本\n' }).toString(), 'utf16le');
    assert.deepEqual(text(utf16), ['日本']);
  });

  it('差分ではない文字列からは、何も読み取らない', () => {
    assert.deepEqual(parseDiff('こんにちは\n--- a\nb'), []);
  });
});

const read = (dir) =>
  Object.fromEntries(
    fs
      .readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && !/[\\/]target([\\/]|$)/.test(e.parentPath))
      .map((e) => path.join(e.parentPath, e.name))
      .map((f) => [path.relative(path.join(ROOT, dir), f).replace(/\\/g, '/'), fs.readFileSync(f, 'utf8')]),
  );

/** 現在のソースを変更後とみなし、変更前の内容を指定して、差分を対応付ける。old は、パスごとの [現在の文字列, 変更前の文字列]。 */
const mapper =
  (r, now) =>
  (old, o = {}) => {
    setG(index(r));
    const before = { ...now };
    const gone = {};
    for (const [p, l] of Object.entries(old)) {
      if (now[p] === undefined) {
        gone[p] = null;
      }
      before[p] = typeof l === 'string' || l === null ? l : l.reduce((t, [a, b]) => replace(t, a, b), now[p]);
    }
    const pre = (x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [(o.prefix || '') + k, v]));
    return mapDiff(decodeDiff(gitDiff(pre(before), pre({ ...now, ...gone }), ...(o.args || []))));
  };
const replace = (t, a, b) => {
  assert.equal(t.split(a).length, 2, `「${a}」が 1 箇所にない`);
  return t.replace(a, () => b);
};
const BACK = 'backend/src/main/java/example/order/';
const WEB = 'frontend/src/';
const short = (id) => id.replace(/^j:example\/order\//, '').replace(/\(.*/, '');

describe('Git の差分と要素の対応付け（Java・Vue・MyBatis）', async () => {
  const dir = 'examples/order-management';
  const map = mapper(await analyzeFolder(dir), read(dir));
  const ids = (old, o) => {
    const r = map(old, o);
    return [r.targets.map(short), r.rows.map((x) => x.m)];
  };

  it('変更した行を含むメソッドを対象にする', () => {
    const r = map({ [`${BACK}OrderService.java`]: [['findUnitPrice(', 'unitPrice(']] });
    assert.deepEqual(r.targets.map(short), ['OrderService.amountOf']);
    assert.deepEqual(r.rows, []);
  });

  it('アノテーションの変更と削除は、メソッドを対象にする', () => {
    const f = `${BACK}OrderController.java`;
    assert.deepEqual(ids({ [f]: [['@PostMapping("/{orderId}/ship")', '@PostMapping("/{orderId}/send")']] }), [
      ['OrderController.ship'],
      [],
    ]);
    const g = `${BACK}OrderService.java`;
    const now = read(dir)[g];
    const at = now.lastIndexOf('    @Transactional');
    assert.ok(at > 0);
    const old = `${now.slice(0, at)}    @Deprecated\n${now.slice(at)}`;
    assert.deepEqual(ids({ [g]: old }), [['OrderService.cancel'], []]);
  });

  it('メソッドの外の変更は、クラスを対象にし、参照しているクラスを示す', () => {
    const r = map({ [`${BACK}OrderStatus.java`]: [['String RECEIVED', 'String ACCEPTED']] });
    assert.deepEqual(r.targets, ['c:example.order.OrderStatus']);
    assert.deepEqual(
      r.rows.map((x) => x.users.map((u) => u.id)),
      [['c:example.order.OrderService']],
    );
    const row = map({ [`${BACK}OrderRequest.java`]: [['int quantity', 'long quantity']] });
    assert.deepEqual(row.targets, ['c:example.order.OrderRequest']);
  });

  it('コメント・空白・import だけの変更は、対象にしない', () => {
    const f = `${BACK}OrderService.java`;
    const now = read(dir)[f];
    const r = map({
      [f]: now
        .replace(/^import .*;$/m, (x) => `${x}\nimport java.util.UUID;`)
        .replace(/\/\*\*[^/]*\*\//, '/** 以前の説明。 */')
        .replace(/ {8}(\S)/, '            $1'),
    });
    assert.deepEqual([r.targets, r.rows, r.skip.same], [[], [], 1]);
  });

  it('import の参照先の変更は、クラスを対象にする', () => {
    const f = `${BACK}OrderController.java`;
    const [line] = /^import java\.util\.List;$/m.exec(read(dir)[f]);
    assert.deepEqual(ids({ [f]: [[line, 'import java.awt.List;']] }), [['c:example.order.OrderController'], []]);
  });

  it('メソッドの削除を、確認が必要な変更として示す', () => {
    const f = `${BACK}OrderService.java`;
    const now = read(dir)[f];
    const i = now.lastIndexOf('}');
    const r = map({
      [f]: `${now.slice(0, i)}\n    public int count(String x) {\n        return x.length();\n    }\n}\n`,
    });
    assert.deepEqual(r.targets, []);
    assert.deepEqual(
      r.rows.map((x) => x.t),
      ['public int count(String x) {'],
    );
  });

  it('画面の操作・テンプレート・関数を区別する', () => {
    const f = `${WEB}pages/OrderList.vue`;
    const now = read(dir)[f].split('\n');
    const edit = (n) => ({ [f]: now.map((x, i) => (i === n - 1 ? `${x} x` : x)).join('\n') });
    assert.deepEqual(ids(edit(37))[0], [`f:${f}@click:37:1`]);
    assert.deepEqual(ids(edit(13))[0], [`f:${f}#ship`]);
    assert.deepEqual(ids(edit(26))[0], [`f:${f}`]);
  });

  it('MyBatis の SQL を対象にする', () => {
    const f = 'backend/src/main/resources/mapper/OrderMapper.xml';
    assert.deepEqual(ids({ [f]: [[', shipped_at = now()', '']] }), [
      ['j:sql:example.order.OrderMapper.updateShipped'],
      [],
    ]);
  });

  it('DDL の変更は、カラムまたはテーブルを対象にする', () => {
    const f = 'db/schema.sql';
    const now = read(dir)[f];
    const line = (re) => re.exec(now)[0];
    const col = line(/^ *shipped_at .*$/m);
    assert.deepEqual(ids({ [f]: [[col, col.replace('timestamptz', 'date')]] }), [['k:sales_order.shipped_at'], []]);
    // 必須のカラムは、追加した場合だけテーブルを対象にする
    const amount = line(/^ *amount .*$/m);
    assert.deepEqual(ids({ [f]: [[amount, amount.replace('14,2', '12,2')]] })[0], ['k:sales_order.amount']);
    assert.deepEqual(ids({ [f]: [[`${amount}\n`, '']] })[0], ['t:sales_order']);
  });

  it('解析したフォルダの上と下の、どちらを基準にしたパスも対応付ける', () => {
    const old = { [`${BACK}OrderService.java`]: [['findUnitPrice(', 'unitPrice(']] };
    assert.deepEqual(ids(old, { prefix: 'apps/order/' }), [['OrderService.amountOf'], []]);
  });

  it('設定・文書・テスト・削除したファイルを区別する', () => {
    const r = map({
      'backend/src/main/resources/application.yml': 'spring: {}\n',
      'backend/src/test/java/example/order/OrderControllerTest.java': 'class A {}\n',
      'README.md': 'x\n',
      [`${BACK}Gone.java`]: 'class Gone {}\n',
    });
    assert.deepEqual(r.targets, []);
    assert.deepEqual(r.rows.map((x) => x.f).sort(), [
      `${BACK}Gone.java`,
      'backend/src/main/resources/application.yml',
      // README.md は現在のソースにないため、削除した文書として扱う
    ]);
    assert.deepEqual(r.skip, { test: 1, other: 1, same: 0 });
  });

  it('差分とソースの状態が異なる場合は、対象にせずに理由を示す', () => {
    const f = `${BACK}OrderService.java`;
    const now = read(dir)[f];
    setG(index(G0));
    const diff = decodeDiff(gitDiff({ [f]: now }, { [f]: now.replace('findUnitPrice', 'other') }));
    const r = mapDiff(diff);
    assert.deepEqual(r.targets, []);
    assert.match(r.rows[0].m, /一致しません/);
  });
  const G0 = await analyzeFolder(dir);
});

describe('Git の差分と要素の対応付け（SQL・Python・MyBatis の共通の SQL）', async () => {
  const run = async (now, old) => {
    const r = await analyzeFiles(Object.entries(now).map(([p, text]) => ({ path: p, text })));
    return mapper(r, now)(old);
  };
  const base = { 'db/V1__init.sql': 'CREATE TABLE lot (\n  id int PRIMARY KEY,\n  qty int,\n  note text\n);\n' };
  const migrate = async (sql) => {
    const r = await run({ ...base, 'db/V2__alter.sql': sql }, { 'db/V2__alter.sql': null });
    return [r.targets, r.rows.map((x) => x.m)];
  };

  it('マイグレーションの ALTER TABLE から、カラムを特定する', async () => {
    assert.deepEqual(await migrate('ALTER TABLE lot ADD COLUMN memo text;\n'), [['k:lot.memo'], []]);
    assert.deepEqual(await migrate('ALTER TABLE public.lot ALTER COLUMN qty TYPE bigint, ADD x int;\n'), [
      ['k:lot.qty', 'k:lot.x'],
      [],
    ]);
  });

  it('必須のカラムの追加・削除・名前の変更・制約は、テーブルを対象にする', async () => {
    for (const sql of [
      'ALTER TABLE lot ADD COLUMN memo text NOT NULL;\n',
      'ALTER TABLE lot DROP COLUMN note;\n',
      'ALTER TABLE lot RENAME COLUMN note TO memo;\n',
      'ALTER TABLE lot ADD CONSTRAINT c CHECK (qty > 0);\n',
      'CREATE UNIQUE INDEX i ON lot (qty);\n',
    ]) {
      assert.deepEqual(await migrate(sql), [['t:lot'], []], sql);
    }
  });

  it('コメント・論理名は対象にせず、データの登録とないテーブルは理由を示す', async () => {
    assert.deepEqual(await migrate("-- lot\nCOMMENT ON TABLE lot IS '出荷; ロット';\n"), [[], []]);
    const [t, m] = await migrate('INSERT INTO lot VALUES (1);\nDROP TABLE IF EXISTS old_lot;\n');
    assert.deepEqual(t, []);
    assert.match(m.join('\n'), /データの登録・更新・削除です。[\s\S]*「old_lot」/);
  });

  const py = {
    'app/models.py':
      'from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\n\nclass Base(DeclarativeBase):\n    pass\n\nclass Lot(Base):\n    __tablename__ = "lot"\n    id: Mapped[int] = mapped_column(primary_key=True)\n    qty: Mapped[int]\n',
    'app/main.py':
      'from fastapi import FastAPI\nfrom app.service import total\n\napp = FastAPI()\nRATE = 2\n\n@app.get(\n    "/lots",\n)\ndef lots():\n    if RATE:\n        x = 1\n        return total(x)\n',
    'app/service.py': 'def total(x):\n    # 合計\n    return x * 2\n',
  };

  it('Python のデコレーター・モデル・インデントの変更を対応付ける', async () => {
    const f = async (old) => (await run(py, old)).targets.map((id) => id.replace(/\(.*/, ''));
    assert.deepEqual(await f({ 'app/main.py': [['"/lots"', '"/lot"']] }), ['j:main.lots']);
    assert.deepEqual(await f({ 'app/main.py': [['        return', '    return']] }), ['j:main.lots']);
    assert.deepEqual(await f({ 'app/main.py': [['RATE = 2', 'RATE = 3']] }), ['c:app.main']);
    assert.deepEqual(await f({ 'app/models.py': [['qty: Mapped[int]', 'qty: Mapped[str]']] }), ['k:lot.qty']);
    assert.deepEqual(await f({ 'app/service.py': [['# 合計', '# 小計']] }), []);
  });

  it('要素がないファイルは、参照しているファイルを示す', async () => {
    const now = {
      'vite.config.ts': 'export default {}\n',
      'src/rate.ts': 'export const RATE = 2\n',
      'src/api.ts': "import { RATE } from './rate'\nexport function load() {\n  return fetch(`/api/lots/${RATE}`)\n}\n",
      'src/App.vue':
        '<script setup>\nimport { load } from \'./api\'\n</script>\n<template>\n  <a @click="load">検索</a>\n</template>\n',
    };
    const r = await run(now, { 'src/rate.ts': 'export const RATE = 1\n' });
    assert.deepEqual(r.targets, []);
    assert.deepEqual(
      r.rows.map((x) => [x.l, x.t, x.users.map((u) => [u.id, u.known])]),
      [[1, 'export const RATE = 2', [['f:src/api.ts', true]]]],
    );
  });

  it('MyBatis の共通の SQL の変更は、使用している SQL を対象にする', { skip }, async () => {
    const xml = (sql) => `<?xml version="1.0"?>
<!DOCTYPE mapper PUBLIC "-//mybatis.org//DTD Mapper 3.0//EN" "https://mybatis.org/dtd/mybatis-3-mapper.dtd">
<mapper namespace="example.LotMapper">
  <sql id="columns">
    ${sql}
  </sql>
  <sql id="body">
    <include refid="columns" />
  </sql>
  <select id="search" resultType="map">
    SELECT <include refid="body" /> FROM lot
  </select>
  <select id="count" resultType="int">
    SELECT count(*) FROM lot
  </select>
</mapper>
`;
    const now = { ...base, 'mapper/LotMapper.xml': xml('id, qty') };
    const result = await analyzeJava(
      {
        'example/LotMapper.java':
          'package example;\npublic interface LotMapper { java.util.List<Object> search(); int count(); }\n',
      },
      now,
    );
    const r = mapper(result, now)({ 'mapper/LotMapper.xml': xml('id') });
    assert.deepEqual([r.targets, r.rows], [['j:sql:example.LotMapper.search'], []]);
  });

  it('ファイルの移動による import の変更は、対象にしない', async () => {
    const now = { ...py, 'app/core/service.py': py['app/service.py'] };
    delete now['app/service.py'];
    now['app/main.py'] = now['app/main.py'].replace('app.service', 'app.core.service');
    const r = await run(now, {
      'app/service.py': py['app/service.py'],
      'app/core/service.py': null,
      'app/main.py': py['app/main.py'],
    });
    assert.deepEqual([r.targets, r.rows, r.skip.same], [[], [], 2]);
  });
});

describe('Git の差分と要素の対応付け（解析の範囲）', () => {
  const files = { 'db/schema.sql': 'CREATE TABLE lot (\n  id int,\n  qty int\n);\n' };
  const diff = () =>
    decodeDiff(
      gitDiff(
        {
          'server/db/schema.sql': files['db/schema.sql'].replace('qty int', 'qty text'),
          'server/db/x.sql': 'select 1;\n',
        },
        { 'server/db/schema.sql': files['db/schema.sql'], 'server/db/x.sql': 'select 1;\n' },
      ),
    );
  const analyze = (l) => analyzeFiles(Object.entries(l).map(([p, text]) => ({ path: p, text })));

  it('リポジトリの下のフォルダを解析した場合', async () => {
    setG(index(await analyze(files)));
    assert.deepEqual(mapDiff(diff()).targets, ['k:lot.qty']);
  });

  it('リポジトリの上のフォルダを解析した場合', async () => {
    setG(index(await analyze({ 'repo/server/db/schema.sql': files['db/schema.sql'] })));
    assert.deepEqual(mapDiff(diff()).targets, ['k:lot.qty']);
  });

  it('ソースコードを含めずに保存した解析結果では、行の番号で対応付ける', async () => {
    const r = withoutSource(await analyze(files));
    assert.deepEqual(r.files, {});
    setG(index(r));
    const m = mapDiff(diff());
    assert.deepEqual([m.targets, m.checked], [['k:lot.qty'], false]);
  });
});
