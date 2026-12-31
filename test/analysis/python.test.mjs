// FastAPI・SQLAlchemy のサンプル（examples/stock-api）の解析。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeFolder, mapOf } from '../analyze.mjs';

describe('Python のサンプル', async () => {
  const map = mapOf(await analyzeFolder('examples/stock-api'));

  it('API とモデルのテーブルを取り出す', () => {
    assert.deepEqual(map.names('api').sort(), ['GET /stocks', 'POST /stocks/{product_code}/receive']);
    assert.deepEqual(map.names('table'), ['stock']);
  });

  it('セッションへの追加を登録、属性への代入を更新と判定する', () => {
    assert.deepEqual(map.operations('POST /stocks/{product_code}/receive'), ['C stock', 'R stock', 'U stock']);
  });

  it('条件によって変わる登録と更新を区別する', () => {
    const updates = map.updates('POST /stocks/{product_code}/receive');
    const created = updates.find((u) => u.operation === 'C' && u.column === 'stock.status');
    const updated = updates.find((u) => u.operation === 'U');
    assert.equal(created.value, '「AVAILABLE」');
    assert.deepEqual(created.when, ['stock の検索結果 がない']);
    assert.equal(updated.value, '(stock.quantity + リクエストのquantity)');
    assert.deepEqual(updated.when, ['stock の検索結果 がある']);
  });

  it('pytest のテストを、呼び出す API に対応付ける', () => {
    assert.deepEqual(map.tests(), [
      { name: 'test_receive_stock', framework: 'pytest', to: ['a:POST /stocks/{product_code}/receive'] },
    ]);
  });
});
