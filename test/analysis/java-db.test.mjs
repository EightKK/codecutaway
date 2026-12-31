// JPA・jOOQ・JSP・jQuery のサンプル（test/fixtures/lot-management）の解析。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { ROOT, analyzeFolder, mapOf } from '../analyze.mjs';

const DIR = 'test/fixtures/lot-management';
const compiled = fs.existsSync(path.join(ROOT, DIR, 'target/classes'));
if (!compiled && process.env.CI) {
  throw new Error('サンプルがコンパイルされていません。npm run example を実行してください。');
}

describe(
  'JPA・jOOQ・JSP のサンプル',
  { skip: compiled ? false : '先に npm run example を実行してください。' },
  async () => {
    const map = compiled ? mapOf(await analyzeFolder(DIR)) : null;

    it('すべてのソースを解析する', () => {
      assert.deepEqual(map.result.issues, []);
      assert.deepEqual(map.names('table').sort(), ['inspection', 'lot']);
      const dao = map.result.nodes.find((n) => n.n === 'InspectionDao.insert');
      assert.match(dao.f, /adapter\/out\/InspectionDao\.java$/);
      assert.equal(dao.d, '検査実績を登録する。');
    });

    it('Spring Data のメソッド名から、テーブルの操作を求める', () => {
      assert.deepEqual(map.operations('GET /api/lots'), ['R lot']);
    });

    it('JPA の変更検知による更新と、jOOQ の登録を求める', () => {
      const api = 'POST /api/lots/{lotNo}/inspect';
      assert.deepEqual(map.operations(api), ['C inspection', 'R lot', 'U lot']);
      const values = Object.fromEntries(map.updates(api).map((u) => [u.column, u]));
      assert.equal(values['lot.status'].operation, 'U');
      assert.equal(values['lot.status'].value, '「INSPECTED」');
      assert.deepEqual(values['lot.status'].where, ['lot.lot_no = リクエストのlotNo']);
      assert.equal(values['inspection.result'].operation, 'C');
      assert.equal(values['inspection.result'].value, 'リクエストのresult');
    });

    it('JPQL の更新から、値と条件を求める', () => {
      const [update] = map.updates('POST /api/lots/{lotNo}/consume');
      assert.equal(update.column, 'lot.quantity');
      assert.equal(update.value, '(lot.quantity - リクエストのquantity)');
      assert.deepEqual(update.where, ['lot.lot_no = リクエストのlotNo', 'lot.quantity ≧ リクエストのquantity']);
    });

    it('jOOQ の削除を求める', () => {
      assert.deepEqual(map.operations('DELETE /api/lots/{lotNo}/inspections'), ['D inspection']);
    });

    it('JSP のボタンと jQuery の処理から、API の呼び出しを求める', () => {
      assert.deepEqual(map.names('page'), ['ロット一覧']);
      assert.deepEqual(map.callers('GET /api/lots'), ['ロット一覧 クリック「検索」']);
      assert.deepEqual(map.callers('POST /api/lots/{lotNo}/inspect'), ['ロット一覧 クリック「検査結果を登録」']);
      assert.deepEqual(map.callers('DELETE /api/lots/{lotNo}/inspections'), ['ロット一覧 クリック「検査実績を削除」']);
      assert.deepEqual(map.callers('POST /api/lots/{lotNo}/consume'), []);
    });
  },
);
