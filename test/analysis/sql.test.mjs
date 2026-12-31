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
