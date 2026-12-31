// 読み込むファイルの範囲。ビルドの出力を除き、同じ名前のソースのフォルダは含める。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { want } from '../../src/common/filter.js';
import { analyzeFiles, mapOf } from '../analyze.mjs';

/** フォルダを上から順にたどり、ファイルまで読み込むか。 */
const reads = (path) => {
  const names = path.split('/');
  return (
    names.slice(0, -1).every((name, i) => want.dir(name, names.slice(0, i + 1).join('/'))) && Boolean(want.file(path))
  );
};

describe('読み込むファイルの範囲', () => {
  for (const path of [
    'src/main/java/com/example/adapter/out/persistence/OrderRepository.java',
    'backend/src/main/java/com/example/build/plan/Plan.java',
    'src/main/resources/mapper/out/OrderMapper.xml',
    'src/main/webapp/target/list.jsp',
    'src/com/example/target/Target.java',
    'app/adapter/out/repository.py',
    'app/build/steps/run.py',
    'frontend/src/views/build/List.vue',
    'frontend/src/views/target/detail/api.ts',
    'src/adapter/out/client/order-repository.js',
    'server/api/build/list.get.ts',
    'target/classes/com/example/Order.class',
    'target/classes/com/example/build/plan/Plan.class',
    'build/classes/java/main/com/example/adapter/out/OrderRepository.class',
    'out/production/app/com/example/Order.class',
  ]) {
    it(`読み込む: ${path}`, () => assert.equal(reads(path), true));
  }

  for (const path of [
    'target/generated-sources/annotations/com/example/OrderImpl.java',
    'src/backend/target/generated-sources/annotations/com/example/OrderImpl.java',
    'build/generated/sources/jooq/Tables.java',
    'target/classes/mapper/OrderMapper.xml',
    'target/classes/scripts/run.py',
    'build/resources/main/schema.sql',
    'target/app-1.0/WEB-INF/classes/com/example/Order.class',
    'target/app-1.0/index.jsp',
    'target/app-1.0.jar',
    'src/web/target/app-1.0/js/app.js',
    'target/checkout/src/main/java/com/example/Order.java',
    'build/lib/app/service.py',
    'build/index.html',
    'build/webpack.config.js',
    'server/build/index.js',
    'src/frontend/build/static/js/main.js',
    'src/frontend/build/index-B7x2kQ9a.js',
    'out/_next/static/chunks/main.js',
  ]) {
    it(`除く: ${path}`, () => assert.equal(reads(path), false));
  }

  it('jar の中では、ビルドの出力の判定をしない', () => {
    assert.equal(want.file('com/example/build/Plan.class', true), true);
    assert.equal(want.file('mapper/out/OrderMapper.xml', true), true);
  });

  it('adapter/out にある処理から、テーブルの操作をたどる', async () => {
    const files = [
      {
        path: 'app/main.py',
        text: 'from fastapi import FastAPI\nfrom app.adapter.out.repository import find\napp = FastAPI()\n@app.get("/lots")\ndef lots():\n    return find()\n',
      },
      {
        path: 'app/adapter/out/repository.py',
        text: 'import psycopg\ndef find():\n    return psycopg.connect("").execute("select lot_no from lot").fetchall()\n',
      },
      { path: 'schema.sql', text: 'CREATE TABLE lot (lot_no varchar(20) PRIMARY KEY);' },
    ];
    const map = mapOf(await analyzeFiles(files.filter((f) => reads(f.path))));
    assert.deepEqual(map.operations('GET /lots'), ['R lot']);
  });
});
