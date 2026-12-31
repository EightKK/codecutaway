// jar・war・ear の展開と、読み込み済みのソースと重複するファイルの除外。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { expand } from '../../src/common/archive.js';
import { analyzeWith } from '../analyze.mjs';

const bytes = (x) => (typeof x === 'string' ? new TextEncoder().encode(x) : x);
const bufferOf = (x) => {
  const b = bytes(x);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
/** ZIP 形式のデータを作成する。files は、名前と内容の組。 */
function zip(files) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const n = bytes(name);
    const data = deflateRawSync(bytes(content));
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0);
    l.writeUInt16LE(8, 8);
    l.writeUInt32LE(data.length, 18);
    l.writeUInt32LE(bytes(content).length, 22);
    l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(8, 10);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(bytes(content).length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(offset, 42);
    local.push(l, n, data);
    central.push(c, n);
    offset += l.length + n.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...local, dir, end]));
}
const files = (o) => Object.entries(o).map(([path, x]) => ({ path, buf: bufferOf(x) }));
const paths = (r) => r.added.map((x) => x.path).sort();

const page = (name) => `<html><body>${name}</body></html>`;
const war = (name) =>
  zip({
    'index.jsp': page(name),
    [`${name}.jsp`]: page(name + ' 一覧'),
    'js/common.js': 'function common() {}',
    'WEB-INF/classes/schema.sql': `CREATE TABLE ${name} (id int);`,
  });
const all = (name) =>
  [
    `${name}.war/schema.sql`,
    `${name}.war/webapp/${name}.jsp`,
    `${name}.war/webapp/index.jsp`,
    `${name}.war/webapp/js/common.js`,
  ].sort();

describe('アーカイブの展開', () => {
  it('ソースをビルドした war の場合は、ソースと同じパスのファイルを除く', async () => {
    const r = await expand(
      files({
        'src/main/webapp/index.jsp': page('変更後'),
        'src/main/webapp/lot.jsp': page('lot 一覧'),
        'src/main/webapp/js/common.js': 'function common() {}',
        'src/main/resources/schema.sql': 'CREATE TABLE lot (id int);',
        'target/lot.war': war('lot'),
      }),
    );
    assert.deepEqual(paths(r), []);
  });

  it('別のアプリの war の場合は、JSP のソースがあっても、すべてのファイルを読み込む', async () => {
    const r = await expand(
      files({
        'src/main/webapp/index.jsp': page('lot'),
        'src/main/webapp/js/common.js': 'function common() {}',
        'item.war': war('item'),
      }),
    );
    assert.deepEqual(paths(r), all('item'));
  });

  it('複数の war は、順序に関係なく、すべてのファイルを読み込む', async () => {
    const a = { 'item.war': war('item'), 'lot.war': war('lot') };
    const expected = [...all('item'), ...all('lot')].sort();
    assert.deepEqual(paths(await expand(files(a))), expected);
    assert.deepEqual(paths(await expand(files(a).reverse())), expected);
    const ear = { 'app.ear': zip(a) };
    assert.deepEqual(
      paths(await expand(files(ear))),
      expected.map((x) => 'app.ear/' + x),
    );
  });

  it('同じ内容の war は、1つだけを読み込む', async () => {
    assert.deepEqual(paths(await expand(files({ 'a/lot.war': war('lot'), 'b/lot.war': war('lot') }))), [
      'a/lot.war/schema.sql',
      'a/lot.war/webapp/index.jsp',
      'a/lot.war/webapp/js/common.js',
      'a/lot.war/webapp/lot.jsp',
    ]);
  });

  it('展開後のサイズまたは件数が上限を超える場合は、展開を中止して通知する', async () => {
    const big = zip({ 'a.sql': 'CREATE TABLE lot (id int);', 'b.sql': ' '.repeat(1_000_000) });
    assert.ok(big.length < 2_000);
    const list = files({ 'big.jar': big });
    const size = await expand(list, { limit: { bytes: 10_000, files: 100 } });
    assert.deepEqual(paths(size), ['big.jar/a.sql']);
    assert.match(size.bad[0].m, /展開を中止しました（1 件のファイルだけを解析）.*サイズ/);
    assert.equal(size.bad[0].f, 'big.jar');
    const count = await expand(list, { limit: { bytes: 10_000_000, files: 1 } });
    assert.match(count.bad[0].m, /件数/);
    assert.deepEqual((await expand(list)).bad, []);
  });

  it('展開できないアーカイブを、「要確認」と診断に表示する', async () => {
    const { bad } = await expand(files({ 'a.jar': 'zip ではない' }));
    const r = await analyzeWith([{ path: 'a.sql', text: 'CREATE TABLE lot (id int);' }], { bad });
    assert.match(r.issues[0].m, /アーカイブを展開できません/);
    assert.ok(r.diag.c.some((c) => c.rows?.some((x) => x.f === 'a.jar')));
  });
});
