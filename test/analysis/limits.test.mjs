// 処理の量の上限。結果は使用する PC の速度に依存せず、上限に達した場合は通知する。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeFiles, analyzeFolder, mapOf } from '../analyze.mjs';
import { analyzeJava, skip } from '../java.mjs';

/** 呼び出すたびに1分進む時計を使用して処理を実行する。 */
async function withSlowClock(run) {
  const now = Date.now;
  let time = now();
  Date.now = () => (time += 60_000);
  try {
    return await run();
  } finally {
    Date.now = now;
  }
}

/** 同じ処理を2回ずつ呼び出す関数を depth 段つなげた、更新を含む API。 */
const nested = (depth) => `
from fastapi import FastAPI, Depends
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column
class Base(DeclarativeBase):
    pass
class Lot(Base):
    __tablename__ = "lot"
    lot_no: Mapped[str] = mapped_column(primary_key=True)
    status: Mapped[str]
app = FastAPI()
def step${depth}(lot: Lot):
    lot.status = "DONE"
${Array.from({ length: depth }, (_, i) => depth - 1 - i)
  .map((i) => `def step${i}(lot: Lot):\n    step${i + 1}(lot)\n    step${i + 1}(lot)`)
  .join('\n')}
@app.post("/lots/{lot_no}/finish")
def finish(lot_no: str, session: Session = Depends()):
    step0(session.get(Lot, lot_no))
    session.commit()
`;

describe('処理の量の上限', () => {
  it('解析に時間がかかっても、同じ結果になる', async () => {
    const normal = await analyzeFolder('examples/stock-api');
    const slow = await withSlowClock(() => analyzeFolder('examples/stock-api'));
    assert.deepEqual(slow.edges, normal.edges);
    assert.deepEqual(slow.val, normal.val);
    assert.ok(Object.keys(normal.val.rx).length > 0);
  });

  it('上限に達した場合は、対象の API を通知する', async () => {
    const result = await analyzeFiles([{ path: 'app.py', text: nested(13) }]);
    const limits = result.issues.filter((i) => i.k === 'limit');
    assert.deepEqual(
      limits.map((i) => i.id),
      ['a:POST /lots/{lot_no}/finish'],
    );
    assert.ok(result.diag.c.some((c) => c.t === '一部だけを解析した処理があります'));
  });

  it('上限に達しない場合は、通知しない', async () => {
    const result = await analyzeFiles([{ path: 'app.py', text: nested(3) }]);
    assert.deepEqual(
      result.issues.filter((i) => i.k === 'limit'),
      [],
    );
  });
});

describe('入れ子の深さの上限', { skip }, () => {
  it('一覧に追加する値をたどる呼び出しが長く続いても、テーブルの操作を求める', async () => {
    const depth = 1500;
    const step = (i) => `static List<String> m${i}(String p) {
  List<String> l = new ArrayList<>(); l.add(${i < depth - 1 ? `m${i + 1}(p).get(0) + "a"` : 'p'}); return l; }`;
    const r = await analyzeJava(
      {
        'app/Lots.java': `package app; import java.util.*; import org.springframework.web.bind.annotation.*;
@RestController public class Lots { org.springframework.jdbc.core.JdbcTemplate jdbc;
  @PostMapping("/lots") public void save(String s) { jdbc.update("update lot set status = ? where id = 1", m0(s).get(0)); }
  ${Array.from({ length: depth }, (_, i) => step(i)).join('\n')} }`,
      },
      { 'schema.sql': 'create table lot(id int, status varchar(9));' },
    );
    const map = mapOf(r);
    assert.deepEqual(map.operations('POST /lots'), ['U lot']);
    assert.deepEqual(
      map.updates('POST /lots').map((u) => [u.column, u.operation]),
      [['lot.status', 'U']],
    );
  });
});
