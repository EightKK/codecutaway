// スキーマが異なる、同じ名前のテーブルの区別。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeFiles } from '../analyze.mjs';
import { analyzeJava, skip } from '../java.mjs';

const DDL = 'CREATE TABLE s1.lot (id int, a int); CREATE TABLE s2.lot (id int, b int); CREATE TABLE item (id int);';
const analyze = (files) => analyzeFiles(Object.entries(files).map(([path, text]) => ({ path, text })));
const tables = (r) => r.nodes.filter((n) => n.k === 'table').map((n) => `${n.id} ${n.cols.map((c) => c.n).join(',')}`);
const operations = (r) => [...new Set(r.edges.filter((e) => e.k === 'db').map((e) => `${e.op} ${e.t}`))].sort();
const messages = (r) => r.issues.map((x) => x.m);

describe('同じ名前のテーブル', () => {
  it('スキーマごとに区別し、論理名とインデックスを対応するテーブルに設定する', async () => {
    const r = await analyze({
      'a.sql': `${DDL} COMMENT ON TABLE s1.lot IS 'ロット'; CREATE INDEX ix ON s2.lot (b);`,
    });
    assert.deepEqual(tables(r).sort(), ['t:item id', 't:s1.lot id,a', 't:s2.lot id,b']);
    const by = new Map(r.nodes.map((n) => [n.id, n]));
    assert.equal(by.get('t:s1.lot').d, 'ロット');
    assert.deepEqual(
      by.get('t:s2.lot').idx.map((x) => x.n),
      ['ix'],
    );
    assert.deepEqual(by.get('t:s1.lot').idx, []);
  });

  it('同じ名前のテーブルがない場合は、スキーマを付けない', async () => {
    const r = await analyze({ 'a.sql': 'CREATE TABLE s1.lot (id int); CREATE TABLE public.item (id int);' });
    assert.deepEqual(tables(r).sort(), ['t:item id', 't:lot id']);
  });

  it('search_path で指定したスキーマのテーブルとして扱う', async () => {
    const r = await analyze({ 'a.sql': `${DDL} SET search_path TO s2; ALTER TABLE lot ADD c int;` });
    assert.ok(tables(r).includes('t:s2.lot id,b,c'), tables(r).join('\n'));
  });

  it('SQL のスキーマからテーブルを特定し、特定できない場合は「要確認」に表示する', async () => {
    const r = await analyze({
      'a.sql': DDL,
      'main.py': `import psycopg2
from fastapi import FastAPI
app = FastAPI()

@app.post("/lots")
def update():
    cur = psycopg2.connect("").cursor()
    cur.execute("update s1.lot set a = 1")
    cur.execute("delete from s2.lot")
    cur.execute("select id from lot")
`,
    });
    assert.deepEqual(operations(r), ['D t:s2.lot', 'U t:s1.lot']);
    assert.equal(messages(r).length, 1);
    assert.match(messages(r)[0], /lot/);
  });

  it('SQLAlchemy のモデルのスキーマからテーブルを特定する', async () => {
    const r = await analyze({
      'a.sql': DDL,
      'models.py': `from sqlalchemy import Column, Integer
from sqlalchemy.orm import declarative_base, Session
Base = declarative_base()

class First(Base):
    __tablename__ = "lot"
    __table_args__ = {"schema": "s1"}
    id = Column(Integer, primary_key=True)

class Second(Base):
    __tablename__ = "lot"
    __table_args__ = {"schema": "s2"}
    id = Column(Integer, primary_key=True)

def run(db: Session):
    db.query(First).first()
    db.query(Second).delete()
`,
    });
    assert.deepEqual(operations(r), ['D t:s2.lot', 'R t:s1.lot']);
  });

  it('JPA のエンティティと、Java の SQL のスキーマからテーブルを特定する', { skip }, async () => {
    const entity = (name, schema) =>
      `package demo;
import jakarta.persistence.*;
@Entity @Table(name = "lot", schema = "${schema}")
public class ${name} { @Id Integer id; }
`;
    const repository = (name, type) =>
      `package demo;
public interface ${name} extends org.springframework.data.jpa.repository.JpaRepository<${type}, Integer> {}
`;
    const r = await analyzeJava(
      {
        'demo/First.java': entity('First', 's1'),
        'demo/Second.java': entity('Second', 's2'),
        'demo/FirstRepository.java': repository('FirstRepository', 'First'),
        'demo/SecondRepository.java': repository('SecondRepository', 'Second'),
        'demo/LotService.java': `package demo;
public class LotService {
  FirstRepository first; SecondRepository second; org.springframework.jdbc.core.JdbcTemplate jdbc;
  void read() { first.findAll(); }
  void delete() { second.deleteAll(); }
  void insert() { jdbc.update("insert into s1.lot (id) values (1)"); }
}
`,
      },
      { 'a.sql': DDL },
    );
    assert.deepEqual(operations(r), ['C t:s1.lot', 'D t:s2.lot', 'R t:s1.lot']);
  });
});
