// DDL の解析。小さなファイルを、その場で作成して解析する。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeFiles } from '../analyze.mjs';

const tablesOf = async (text) => {
  const result = await analyzeFiles([{ path: 'schema.sql', text }]);
  return new Map(result.nodes.filter((n) => n.k === 'table' || n.k === 'view').map((n) => [n.n, n]));
};

describe('DDL の解析', () => {
  it('PostgreSQL のテーブルと、日本語の論理名を取り出す', async () => {
    const tables = await tablesOf(`
      CREATE TABLE lot (lot_no varchar(20) PRIMARY KEY, status varchar(10) NOT NULL);
      COMMENT ON TABLE lot IS 'ロット';
    `);
    assert.equal(tables.get('lot').d, 'ロット');
  });

  it('Oracle の DDL を読み取る', async () => {
    const tables = await tablesOf(`
      CREATE TABLE LOT (LOT_NO VARCHAR2(20) NOT NULL, QTY NUMBER(10) DEFAULT 0) TABLESPACE USERS;
      COMMENT ON TABLE LOT IS 'ロット';
    `);
    assert.equal(tables.get('lot').d, 'ロット');
  });

  it('MySQL の DDL を読み取る', async () => {
    const tables = await tablesOf(
      "CREATE TABLE `lot` (`id` bigint AUTO_INCREMENT PRIMARY KEY, `name` varchar(20) COMMENT '名称') ENGINE=InnoDB COMMENT='ロット';",
    );
    assert.equal(tables.get('lot').d, 'ロット');
  });
});
