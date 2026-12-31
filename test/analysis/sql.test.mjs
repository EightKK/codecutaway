// DDL の解析。小さなファイルを、その場で作成して解析する。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeFiles, mapOf } from '../analyze.mjs';
import { analyzeJava, skip } from '../java.mjs';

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

  it('SQL*Plus と psql のコマンドの直後にある定義を読み取る', async () => {
    const commands = [
      'REM 部品; のテーブル',
      "rem the item's table",
      'PROMPT Creating table ...',
      'SET DEFINE OFF',
      'WHENEVER SQLERROR EXIT FAILURE',
      'SPOOL install.log',
      '@@common.sql',
      '\\connect sample',
    ];
    for (const command of commands) {
      const tables = await tablesOf(
        `${command}\nCREATE TABLE item (id int);\n\n${command}\nCREATE TABLE lot (id int);\n`,
      );
      assert.deepEqual([...tables.keys()].sort(), ['item', 'lot'], command);
      assert.equal(tables.get('lot').l, 5, command);
    }
  });

  it('SQL の SET の次にある定義を読み取る', async () => {
    const tables = await tablesOf(
      'SET @OLD_MODE=@@SQL_MODE,\n SQL_MODE="";\nSET NAMES utf8;\nset search_path = public;\nCREATE TABLE lot (id int);',
    );
    assert.deepEqual([...tables.keys()], ['lot']);
  });
});

describe('マイグレーション', () => {
  /** 1つの引数を1つのファイルとして、順に適用する。 */
  const migrate = async (...texts) => {
    const r = await analyzeFiles(texts.map((text, i) => ({ path: `db/V${i + 1}__change.sql`, text })));
    return new Map(r.nodes.filter((n) => n.k === 'table' || n.k === 'view').map((n) => [n.n, n]));
  };
  const columns = (t) => t.cols.map((c) => `${c.n} ${c.ty}${c.nn ? ' NOT NULL' : ''}`);

  it('テーブルとインデックスだけを変更するファイルを反映する', async () => {
    assert.deepEqual([...(await migrate('CREATE TABLE lot (a int);', 'DROP TABLE lot;')).keys()], []);
    const lot = (await migrate('CREATE TABLE lot (a int);', 'CREATE INDEX ix ON lot (a);')).get('lot');
    assert.deepEqual(lot.idx, [{ n: 'ix', u: 0, cols: ['a'] }]);
  });

  it('取り消し用のファイルを反映しない', async () => {
    const r = await analyzeFiles([
      { path: 'db/001_lot.up.sql', text: 'CREATE TABLE lot (a int);' },
      { path: 'db/001_lot.down.sql', text: 'DROP TABLE lot;' },
      { path: 'db/002_item.sql', text: '-- +goose Up\nCREATE TABLE item (a int);\n-- +goose Down\nDROP TABLE item;\n' },
    ]);
    assert.deepEqual(r.nodes.map((n) => n.n).sort(), ['item', 'lot']);
  });

  it('カラムの型と NOT NULL の変更を反映する', async () => {
    const pg = await migrate(
      'CREATE TABLE lot (a int);',
      'ALTER TABLE lot ALTER COLUMN a TYPE bigint, ALTER COLUMN a SET NOT NULL, ALTER COLUMN a SET DEFAULT 1;',
    );
    assert.deepEqual(columns(pg.get('lot')), ['a int8 NOT NULL']);
    assert.equal(pg.get('lot').cols[0].df, '1');
    const my = await migrate(
      'CREATE TABLE `lot` (`a` int) ENGINE=InnoDB;',
      'ALTER TABLE `lot` MODIFY COLUMN `a` bigint NOT NULL;',
    );
    assert.deepEqual(columns(my.get('lot')), ['a int8 NOT NULL']);
    const ms = await migrate(
      'CREATE TABLE [dbo].[Lot] ([Id] int NULL)\nGO\n',
      'ALTER TABLE [dbo].[Lot] ALTER COLUMN [Id] bigint NOT NULL\nGO\n',
    );
    assert.deepEqual(columns(ms.get('lot')), ['id bigint NOT NULL']);
  });

  it('IF NOT EXISTS の対象が存在する場合は、変更しない', async () => {
    const lot = (
      await migrate(
        'CREATE TABLE lot (a int);',
        'CREATE TABLE IF NOT EXISTS lot (b int); ALTER TABLE lot ADD COLUMN IF NOT EXISTS a text;',
      )
    ).get('lot');
    assert.deepEqual(columns(lot), ['a int4']);
  });

  it('カラム名とテーブル名の変更を、インデックスと外部キーに反映する', async () => {
    const t = await migrate(
      'CREATE TABLE lot (a int PRIMARY KEY); CREATE TABLE item (lot_a int REFERENCES lot (a)); CREATE INDEX ix ON lot (a);',
      'ALTER TABLE lot RENAME COLUMN a TO b; ALTER TABLE lot RENAME TO batch;',
    );
    assert.deepEqual(t.get('batch').idx, [{ n: 'ix', u: 0, cols: ['b'] }]);
    assert.deepEqual(
      t.get('item').fks.map((x) => [x.cols, x.t, x.r]),
      [[['lot_a'], 'batch', ['b']]],
    );
  });

  it('外部キーの追加と、制約・インデックスの削除を反映する', async () => {
    const t = await migrate(
      'CREATE TABLE lot (a int PRIMARY KEY); CREATE TABLE item (x int); CREATE INDEX ix ON item (x);',
      'ALTER TABLE item ADD COLUMN a int CONSTRAINT fk_a REFERENCES lot (a), ADD COLUMN b int REFERENCES lot (a);',
      'ALTER TABLE item DROP CONSTRAINT fk_a; DROP INDEX ix;',
    );
    assert.deepEqual(
      t.get('item').fks.map((x) => x.cols),
      [['b']],
    );
    assert.deepEqual(t.get('item').idx, []);
  });

  it('既定値、UNIQUE、CHECK 制約を取り出す', async () => {
    const lot = (await migrate('CREATE TABLE lot (a int DEFAULT 1 UNIQUE CHECK (a > 0));')).get('lot');
    assert.equal(lot.cols[0].df, '1');
    assert.deepEqual(
      lot.idx.map((x) => [x.u, x.cols]),
      [[1, ['a']]],
    );
    assert.equal(lot.ck.length, 1);
  });

  it('コメントや文字列の内容から、SQL Server と判定しない', async () => {
    for (const x of ["COMMENT ON TABLE lot IS 'clustered';", "-- clustered\nCOMMENT ON TABLE lot IS 'clustered';"]) {
      assert.equal((await migrate(`CREATE TABLE lot (a int);\n${x}`)).get('lot').d, 'clustered');
    }
  });

  it('別のファイルにある SQL Server のビューを読み取る', async () => {
    for (const x of ['CREATE VIEW', 'CREATE OR ALTER VIEW', 'ALTER VIEW']) {
      const t = await migrate(
        'CREATE TABLE [dbo].[Lot] ([Id] int)\nGO\n',
        `${x} [dbo].[ActiveLot] AS SELECT [Id] FROM [dbo].[Lot];\nGO\n`,
      );
      assert.deepEqual(columns(t.get('activelot')), ['id int'], x);
    }
  });
});

describe('SQL Server の DDL', async () => {
  const text = `USE [shop]
GO
IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'[dbo].[Item]'))
BEGIN
CREATE TABLE [dbo].[Item](
	[ItemCode] [nvarchar](20) NOT NULL,
	[Name] [nvarchar](max) NULL, -- 名称, 補足 (参考)
	[単価(円)] [decimal](12, 2) NOT NULL CONSTRAINT [DF_Item] DEFAULT ((0)),
	[Total] AS ([単価(円)]*(2)) PERSISTED,
 CONSTRAINT [PK_Item] PRIMARY KEY CLUSTERED ([ItemCode] ASC) WITH (PAD_INDEX = OFF) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
END
GO
CREATE TABLE dbo.Lot (
	LotId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
	ItemCode nvarchar(20) NOT NULL
)
CREATE TABLE #work (a int)
GO
ALTER TABLE [dbo].[Lot] WITH CHECK ADD CONSTRAINT [FK_Lot_Item] FOREIGN KEY([ItemCode])
REFERENCES [dbo].[Item] ([ItemCode])
ALTER TABLE [dbo].[Lot] ADD [Status] [char](1) NOT NULL, [Memo] [nvarchar](100) NULL
ALTER TABLE [dbo].[Lot] ADD CONSTRAINT [DF_Lot] DEFAULT ('A') FOR [Status]
ALTER TABLE [dbo].[Lot] DROP COLUMN [Memo]
GO
CREATE UNIQUE NONCLUSTERED INDEX [IX_Lot] ON [dbo].[Lot] ([ItemCode] ASC, [Status] DESC) INCLUDE ([LotId])
GO
CREATE VIEW [dbo].[ActiveLot] AS SELECT TOP (10) l.[LotId], ISNULL(i.[Name], '') AS [Name] FROM [dbo].[Lot] l JOIN [dbo].[Item] i ON i.[ItemCode] = l.[ItemCode]
GO
CREATE PROCEDURE [dbo].[Finish] AS
CREATE TABLE inside_procedure (a int)
GO
EXEC sys.sp_addextendedproperty @name=N'MS_Description', @value=N'品目', @level0type=N'SCHEMA', @level0name=N'dbo', @level1type=N'TABLE', @level1name=N'Item'
GO
EXEC sp_addextendedproperty 'MS_Description', N'名称, 表示用', 'SCHEMA', 'dbo', 'TABLE', 'Item', 'COLUMN', 'Name'
GO
`;
  const tables = await tablesOf(text);
  const columns = (name) => tables.get(name).cols.map((c) => `${c.n} ${c.ty}`);

  it('角括弧、GO、拡張プロパティを含む定義を読み取る', () => {
    assert.deepEqual([...tables.keys()].sort(), ['activelot', 'item', 'lot']);
    assert.deepEqual(columns('item'), [
      'itemcode nvarchar(20)',
      'name nvarchar(max)',
      '単価(円) decimal(12,2)',
      'total 計算列',
    ]);
    assert.equal(tables.get('item').d, '品目');
    assert.equal(tables.get('item').cols[1].c, '名称, 表示用');
    assert.equal(tables.get('item').cols[0].pk, 1);
  });

  it('ALTER TABLE とインデックスを反映する', () => {
    assert.deepEqual(columns('lot'), ['lotid bigint', 'itemcode nvarchar(20)', 'status char(1)']);
    assert.deepEqual(tables.get('lot').fks, [{ cols: ['itemcode'], t: 'item', r: ['itemcode'], n: 'fk_lot_item' }]);
    assert.deepEqual(tables.get('lot').idx, [{ n: 'ix_lot', u: 1, cols: ['itemcode', 'status'] }]);
  });

  it('TOP と ISNULL を使用したビューの、参照元のカラムを求める', () => {
    const view = tables.get('activelot');
    assert.deepEqual(columns('activelot'), ['lotid bigint', 'name nvarchar(max)']);
    assert.deepEqual(view.cols[0].src, ['lot.lotid']);
  });

  it('定義の行を求める', () => {
    const lines = text.split('\n');
    assert.match(lines[tables.get('item').l - 1], /CREATE TABLE \[dbo\]\.\[Item\]/);
    assert.match(lines[tables.get('item').e - 1], /TEXTIMAGE_ON/);
    assert.match(lines[tables.get('activelot').l - 1], /CREATE VIEW/);
  });

  it('対応していないビューは、「要確認」に表示する', async () => {
    const result = await analyzeFiles([
      {
        path: 'a.sql',
        text: 'CREATE TABLE [a] ([b] int)\nGO\nCREATE VIEW [v] AS SELECT a.[b] FROM [a] CROSS APPLY dbo.f(a.[b]) x\nGO\n',
      },
    ]);
    assert.deepEqual(
      result.issues.map((x) => [x.k, x.l]),
      [['parse', 3]],
    );
  });
});

describe('SQL Server の構文を使用するプログラムの SQL', { skip }, () => {
  it('角括弧で囲んだ名前、TOP、NOLOCK を含む SQL から、テーブルの操作を求める', async () => {
    const r = await analyzeJava(
      {
        'app/Lots.java': `package app; import org.springframework.web.bind.annotation.*;
@RestController public class Lots { org.springframework.jdbc.core.JdbcTemplate jdbc;
  @PostMapping("/a") public void a(String s) { jdbc.update("update [dbo].[lot] set [status] = ? where id = 1", s); }
  @PostMapping("/b") public void b(int s) { jdbc.update("SELECT TOP 10 [l].[id] FROM [dbo].[lot] l WITH (NOLOCK) WHERE l.id = ?", s); }
  @PostMapping("/c") public void c(int s) { jdbc.update("select top (5) * from [Stock Item] order by id"); } }`,
      },
      { 'schema.sql': 'create table lot(id int, status varchar(9)); create table "stock item"(id int);' },
    );
    const map = mapOf(r);
    assert.deepEqual(
      r.issues.filter((i) => i.k === 'sql').map((i) => i.m),
      [],
    );
    assert.deepEqual(
      ['a', 'b', 'c'].map((x) => map.operations(`POST /${x}`)),
      [['U lot'], ['R lot'], ['R stock item']],
    );
    assert.deepEqual(
      map.updates('POST /a').map((u) => u.column),
      ['lot.status'],
    );
  });
});
