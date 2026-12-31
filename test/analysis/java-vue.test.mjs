// Vue・TypeScript・Spring・MyBatis・JdbcTemplate のサンプル（examples/order-management）の解析。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { ROOT, analyzeFolder, mapOf } from '../analyze.mjs';

const DIR = 'examples/order-management';
const compiled = fs.existsSync(path.join(ROOT, DIR, 'backend/target/test-classes'));
if (!compiled && process.env.CI) {
  throw new Error('サンプルがコンパイルされていません。npm run example を実行してください。');
}

describe(
  'Java と Vue のサンプル',
  { skip: compiled ? false : '先に npm run example を実行してください。' },
  async () => {
    const map = compiled ? mapOf(await analyzeFolder(DIR)) : null;

    it('API・画面・テーブル・ビューを取り出す', () => {
      assert.deepEqual(map.names('api').sort(), [
        'GET /api/orders',
        'POST /api/orders',
        'POST /api/orders/{orderId}/cancel',
        'POST /api/orders/{orderId}/ship',
      ]);
      assert.deepEqual(map.names('page').sort(), ['OrderForm.vue', 'OrderList.vue']);
      assert.deepEqual(map.names('table').sort(), ['product', 'sales_order', 'stock']);
      assert.deepEqual(map.names('view'), ['order_list']);
      assert.deepEqual(map.result.issues, []);
    });

    it('API を呼び出す画面のボタンと処理を求める', () => {
      assert.deepEqual(map.callers('POST /api/orders'), ['OrderForm.vue フォームの送信「登録」']);
      assert.ok(map.callers('POST /api/orders/{orderId}/ship').includes('OrderList.vue クリック「出荷」'));
      assert.ok(map.callers('GET /api/orders').includes('OrderList.vue クリック「検索」'));
      assert.ok(map.callers('GET /api/orders').includes('OrderList.vue 画面の表示時'));
    });

    it('API からテーブルの操作をたどる', () => {
      // 検索は、ビューの元になるテーブルまでたどる
      assert.deepEqual(map.operations('GET /api/orders'), ['R product', 'R sales_order']);
      assert.deepEqual(map.operations('POST /api/orders'), ['C sales_order', 'R product']);
      assert.deepEqual(map.operations('POST /api/orders/{orderId}/ship'), [
        'R sales_order',
        'U sales_order',
        'U stock',
      ]);
    });

    it('登録・更新するカラムと、設定する値を求める', () => {
      const inserted = Object.fromEntries(map.updates('POST /api/orders').map((u) => [u.column, u.value]));
      assert.equal(inserted['sales_order.customer_name'], 'リクエストのcustomerName');
      assert.equal(inserted['sales_order.amount'], '(product の検索結果 × リクエストのquantity)');
      assert.equal(inserted['sales_order.status'], '「RECEIVED」');
    });

    it('更新の対象の行の条件を求める', () => {
      const [stock, status, shippedAt] = map.updates('POST /api/orders/{orderId}/ship');
      assert.equal(stock.column, 'stock.quantity');
      assert.ok(stock.where.includes('stock.quantity ≧ sales_order の検索結果'));
      assert.equal(status.value, '「SHIPPED」');
      assert.ok(status.where.includes('sales_order.status = 「RECEIVED」'));
      assert.equal(shippedAt.value, '現在日時');
    });

    it('JUnit と Playwright のテストを、呼び出す処理に対応付ける', () => {
      const tests = Object.fromEntries(map.tests().map((t) => [t.framework, t]));
      assert.deepEqual(tests.JUnit.to, ['a:POST /api/orders/{orderId}/ship']);
      assert.ok(tests.Playwright.to.includes('f:frontend/src/pages/OrderForm.vue'));
    });
  },
);
