// 作成した HTML ファイル（dist/codecutaway.html）を、ブラウザーで操作して確認する。
//   Playwright 以外の場所にある Chromium を使う場合は、環境変数 CHROMIUM_PATH を指定する。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { ROOT } from '../analyze.mjs';

const HTML = path.join(ROOT, 'dist/codecutaway.html');
/** 確認する画面。[タブ, 画面] */
const VIEWS = [
  ['構造', '構造図'],
  ['構造', 'シーケンス図'],
  ['構造', '影響調査'],
  ['データ', 'CRUD表'],
  ['データ', '更新内容'],
  ['データ', '参照条件'],
  ['データ', 'トランザクション'],
  ['データ', '状態遷移'],
  ['品質', '指標'],
  ['品質', 'テスト'],
  ['品質', '要確認'],
  ['差分比較'],
  ['概要'],
  ['使い方'],
];

describe('ブラウザーでの操作', () => {
  let browser;
  let page;
  const errors = [];
  const requests = [];

  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
    page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('request', (r) => /^https?:/.test(r.url()) && requests.push(r.url()));
    // フォルダの選択画面は自動で操作できないため、ファイルの入力欄を使う方法に切り替える
    await page.addInitScript(() => {
      window.showDirectoryPicker = undefined;
    });
    await page.goto(pathToFileURL(HTML).href);
  });
  after(() => browser?.close());

  const open = async (tab, view) => {
    await page.click(`header .tabs >> text="${tab}"`);
    if (view) {
      await page.click(`.subbar .tabs >> text=/^${view}/`);
    }
    await page.waitForTimeout(200);
    return page.innerText('.shell > div:last-child');
  };

  it('ライセンスの本文を表示する', async () => {
    await page.click('text="ライセンスを表示"');
    const text = await page.innerText('dialog pre');
    assert.match(text, /Copyright \(c\) 2026 EightKK/);
    assert.match(text, /Apache License/);
    assert.match(text, /PostgreSQL Global Development Group/);
    await page.click('dialog >> text="閉じる"');
  });

  it('フォルダを選択して解析する', async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('text="フォルダを選択"')]);
    await chooser.setFiles(path.join(ROOT, 'examples/stock-api'));
    await page.click('text="解析を開始"');
    await page.waitForSelector('header h1', { timeout: 60_000 });
    assert.equal(await page.title(), 'stock-api - CodeCutaway');
  });

  it('すべての画面を表示する', async () => {
    await page.evaluate(() => {
      location.hash = encodeURIComponent('a:POST /stocks/{product_code}/receive');
    });
    for (const [tab, view] of VIEWS) {
      const text = await open(tab, view);
      assert.ok(text.trim().length > 5, `${view || tab} に内容がない`);
      assert.doesNotMatch(text, /undefined|NaN|\[object/, `${view || tab} に不正な値がある`);
    }
  });

  it('CRUD 表に、API ごとのテーブルの操作を表示する', async () => {
    const text = await open('データ', 'CRUD表');
    assert.match(text, /\/stocks\/\{product_code\}\/receive/);
    assert.match(text, /CRU/);
  });

  it('保存した HTML を開くと、同じ解析結果を表示する', async () => {
    await page.click('header >> text="解析結果を保存"');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('dialog >> text="保存"')]);
    assert.equal(download.suggestedFilename(), 'stock-api_CodeCutaway.html');
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'codecutaway-')), 'saved.html');
    await download.saveAs(file);
    const saved = await browser.newPage();
    await saved.goto(pathToFileURL(file).href);
    await saved.waitForSelector('header h1', { timeout: 30_000 });
    assert.equal(await saved.title(), 'stock-api - CodeCutaway');
    await saved.close();
  });

  it('外部と通信せず、エラーが発生しない', () => {
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
  });
});
