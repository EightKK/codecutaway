// ソースコードを含めずに保存する解析結果の内容。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { withoutSource } from '../../src/ui/strip.js';
import { analyzeFiles, mapOf } from '../analyze.mjs';

describe('ソースコードを含めない解析結果', async () => {
  const result = await analyzeFiles([
    {
      path: 'app.py',
      text: `import psycopg
from fastapi import FastAPI

app = FastAPI()

@app.post("/lots/{lot_no}/finish")
def finish(lot_no: str, table: str):
    """社内だけで使用する説明。"""
    db = psycopg.connect("")
    db.execute("update lot set status = %s where lot_no = %s", ("DONE", lot_no))
    db.execute("select secret_column from " + table + " where lot_no = %s", (lot_no,))
`,
    },
    {
      path: 'schema.sql',
      text: "CREATE TABLE lot (lot_no varchar(20) PRIMARY KEY, status varchar(10)); COMMENT ON TABLE lot IS 'ロット';",
    },
  ]);
  const original = structuredClone(result);
  const saved = withoutSource(result);
  const text = JSON.stringify(saved);

  it('ソースコード、SQL、コメントを除く', () => {
    assert.match(JSON.stringify(result), /社内だけで使用する説明/);
    assert.match(JSON.stringify({ ...result, files: {} }), /update lot set/);
    assert.deepEqual(saved.files, {});
    assert.doesNotMatch(text, /社内だけで使用する説明|update lot set|secret_column/i);
  });

  it('テーブルの操作、値、論理名は残す', () => {
    const api = 'POST /lots/{lot_no}/finish';
    assert.deepEqual(mapOf(saved).operations(api), mapOf(result).operations(api));
    assert.deepEqual(mapOf(saved).updates(api), mapOf(result).updates(api));
    assert.equal(saved.nodes.find((n) => n.id === 't:lot').d, 'ロット');
  });

  it('元の解析結果を変更しない', () => assert.deepEqual(result, original));
});
