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
import { gitDiff } from '../git.mjs';

const HTML = path.join(ROOT, 'dist/codecutaway.html');
/** 確認する画面。[タブ, 画面] */
const VIEWS = [
  ['構造', '構造図'],
  ['構造', '画面イメージ'],
  ['構造', 'シーケンス図'],
  ['構造', '影響調査'],
  ['構造', '依存関係図'],
  ['構造', 'ネットワーク図'],
  ['構造', '業務間の依存'],
  ['データ', 'CRUD表'],
  ['データ', '更新内容'],
  ['データ', '参照条件'],
  ['データ', 'トランザクション'],
  ['データ', '状態遷移'],
  ['品質', '指標'],
  ['品質', '共通化の候補'],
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

  /** エラーと外部への通信を記録するページを開く。 */
  const newPage = async (options) => {
    const p = await browser.newPage(options);
    p.on('pageerror', (e) => errors.push(String(e)));
    p.on('request', (r) => /^(https?|wss?):/.test(r.url()) && requests.push(r.url()));
    return p;
  };

  before(async () => {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || undefined,
      // ロケールが未設定の環境では、日本語のファイル名で保存できない
      env: { ...process.env, LC_ALL: 'C.UTF-8' },
    });
    page = await newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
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

  /** 解析結果の API と、カラムの操作。 */
  const contents = (p) =>
    p.evaluate(() => {
      const { r } = window.__codecutaway.G;
      return {
        nodes: r.nodes.length,
        edges: r.edges.length,
        apis: r.nodes.filter((n) => n.k === 'api').map((n) => n.id),
        operations: r.edges.filter((e) => e.k === 'db').map((e) => `${e.s} ${e.op} ${e.t}`),
      };
    });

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

  it('タブのアイコンを、外部と通信せずに表示する', async () => {
    const width = await page.evaluate(async () => {
      const image = new Image();
      image.src = document.querySelector('link[rel=icon]').href;
      await image.decode();
      return image.src.startsWith('data:') && image.naturalWidth;
    });
    assert.ok(width > 0);
  });

  it('テーブルのカラムの名前と型を、読める幅で表示する', async () => {
    const p = await openWith([
      [
        'repo',
        {
          'a.sql': `CREATE TABLE m_item (item_id bigint PRIMARY KEY);
CREATE TABLE m_item_link (item_link_id bigint PRIMARY KEY, common_item_id bigint NOT NULL REFERENCES m_item (item_id),
conversion_rate numeric(18,9) NOT NULL DEFAULT 1);
COMMENT ON COLUMN m_item_link.common_item_id IS 'グループ共通品目';`,
        },
      ],
    ]);
    await analyze(p);
    await p.evaluate(() => {
      location.hash = encodeURIComponent('t:m_item_link');
    });
    await p.waitForSelector('.detail table.cols');
    const { lines, list, table } = await p.evaluate(() => {
      const rows = [...document.querySelectorAll('.detail table.cols tr')].slice(1);
      const count = (td) => {
        const range = document.createRange();
        range.selectNodeContents(td);
        const l = [...range.getClientRects()].filter((r) => r.width);
        const height = Math.max(...l.map((r) => r.bottom)) - Math.min(...l.map((r) => r.top));
        return Math.round(height / Math.max(...l.map((r) => r.height)));
      };
      const box = document.querySelector('.detail table.cols');
      return {
        lines: rows.map((r) => [count(r.cells[0]), count(r.cells[3])]),
        list: box.parentElement.clientWidth,
        table: box.offsetWidth,
      };
    });
    assert.deepEqual(lines, [
      [1, 1],
      [1, 1],
      [1, 1],
    ]);
    assert.ok(table >= list, '表の幅が、詳細の幅より狭い');
    await p.close();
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
    const saved = await newPage();
    await saved.goto(pathToFileURL(file).href);
    await saved.waitForSelector('header h1', { timeout: 30_000 });
    assert.equal(await saved.title(), 'stock-api - CodeCutaway');
    const before = await contents(page);
    assert.ok(before.apis.length > 0 && before.operations.length > 0);
    assert.deepEqual(await contents(saved), before);
    const crud = () => document.querySelector('.shell > div:last-child').innerText;
    await open('データ', 'CRUD表');
    await saved.click('header .tabs >> text="データ"');
    await saved.click('.subbar .tabs >> text=/^CRUD表/');
    await saved.waitForTimeout(200);
    assert.equal(await saved.evaluate(crud), await page.evaluate(crud));
    await saved.close();
  });

  it('ソースコードを含めずに保存した HTML に、SQL とコメントが残らない', async () => {
    const p = await newPage({ acceptDownloads: true });
    await p.addInitScript(() => {
      window.showDirectoryPicker = undefined;
    });
    await p.goto(pathToFileURL(HTML).href);
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('text="フォルダを選択"')]);
    await chooser.setFiles(path.join(ROOT, 'test/fixtures/lot-management'));
    await p.click('text="解析を開始"');
    await p.waitForSelector('header h1', { timeout: 60_000 });
    await p.click('header >> text="解析結果を保存"');
    await p.uncheck('dialog input[type="checkbox"]');
    const [download] = await Promise.all([p.waitForEvent('download'), p.click('dialog >> text="保存"')]);
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'codecutaway-')), 'nosrc.html');
    await download.saveAs(file);

    const saved = await newPage();
    await saved.goto(pathToFileURL(file).href);
    await saved.waitForSelector('header h1', { timeout: 30_000 });
    const text = await saved.evaluate(() => JSON.stringify(window.__codecutaway.G.r));
    assert.doesNotMatch(text, /update Lot l set|検査実績を登録する/);
    assert.match(text, /検査実績/);
    for (const [tab, view] of VIEWS) {
      await saved.click(`header .tabs >> text="${tab}"`);
      if (view) {
        await saved.click(`.subbar .tabs >> text=/^${view}/`);
      }
      await saved.waitForTimeout(100);
      assert.ok((await saved.innerText('.shell > div:last-child')).trim(), `${tab} ${view || ''}`);
    }
    await saved.close();

    await p.click('header .tabs >> text="差分比較"');
    await p.setInputFiles('#basefile', file);
    await p.waitForSelector('text="差分はありません。"', { timeout: 30_000 });
    await p.close();
  });

  /** 仮のフォルダを選択できる画面を開く。folders は、選択する順に並べたフォルダの内容。 */
  const openWith = async (folders) => {
    const p = await newPage();
    await p.addInitScript((list) => {
      class Handle {
        constructor(name, content) {
          Object.defineProperty(this, 'content', { value: content });
          this.name = name;
          this.kind = typeof content === 'object' && content !== null ? 'directory' : 'file';
        }
        async getFile() {
          if (this.content === null) {
            throw new DOMException('読み取れません。', 'NotReadableError');
          }
          return new File([this.content], this.name);
        }
        async *entries() {
          for (const [name, content] of Object.entries(this.content)) {
            if (name === '!') {
              throw new DOMException('読み取れません。', 'NotAllowedError');
            }
            yield [name, new Handle(name, content)];
          }
        }
        async isSameEntry(other) {
          return other.content === this.content;
        }
      }
      let i = 0;
      window.showDirectoryPicker = async () => new Handle(...list[i++]);
    }, folders);
    await p.goto(pathToFileURL(HTML).href);
    return p;
  };
  const table = (name) => `CREATE TABLE ${name} (id int);`;

  it('読み取れないファイルとフォルダを除いて解析し、診断に表示する', async () => {
    const p = await openWith([
      ['repo', { 'a.sql': table('lot'), 'b.sql': null, sub: { '!': '' }, ok: { 'c.sql': table('item') } }],
    ]);
    await p.click('text="フォルダを選択"');
    await p.click('text="解析を開始"');
    await p.waitForSelector('header h1');
    assert.match(await p.innerText('.dgx'), /読み取れないファイルまたはフォルダがあります/);
    const result = await p.evaluate(() => {
      const r = window.__codecutaway.G.r;
      return { tables: r.nodes.map((n) => n.n).sort(), issues: r.issues.map((x) => x.m) };
    });
    assert.deepEqual(result.tables, ['item', 'lot']);
    assert.deepEqual(result.issues, ['ファイルを読み取れません: b.sql', 'フォルダを読み取れません: sub']);
    await p.close();
  });

  it('選択したフォルダを読み取れない場合は、エラーを表示して選択し直せる', async () => {
    const p = await openWith([
      ['repo', { '!': '' }],
      ['other', { 'a.sql': table('lot') }],
    ]);
    await p.click('text="フォルダを選択"');
    assert.match(await p.innerText('.drop .err'), /「repo」を読み取れません/);
    await p.click('text="フォルダを選択"');
    await p.waitForSelector('text="解析を開始"');
    await p.close();
  });

  it('同じ名前の別のフォルダは、番号を付けて両方を解析する', async () => {
    const p = await openWith([
      ['src', { 'a.sql': table('lot') }],
      ['src', { 'a.sql': table('item') }],
    ]);
    await p.click('text="フォルダを選択"');
    await p.click('text="フォルダを追加"');
    await p.waitForSelector('text="src、src (2)"');
    await p.click('text="解析を開始"');
    await p.waitForSelector('header h1');
    const files = await p.evaluate(() => window.__codecutaway.G.r.nodes.map((n) => `${n.n} ${n.f}`).sort());
    assert.deepEqual(files, ['item src (2)/a.sql', 'lot src/a.sql']);
    await p.close();
  });

  it('依存関係図とネットワーク図で、循環する依存とつながりを確認する', async () => {
    const files = { 'vite.config.js': 'export default {}' };
    for (let i = 0; i < 45; i++) {
      const to = i % 15 === 14 ? '' : `import { f${i + 1} } from '../d${(i + 1) % 3}/m${i + 1}'\n`;
      (files[`d${i % 3}`] ??= {})[`m${i}.js`] =
        `${to}export function f${i}() {\n  return ${to ? `f${i + 1}()` : i}\n}\n`;
    }
    files.d0['m0.js'] = `import { f2 } from '../d2/m2'\n${files.d0['m0.js']}`;
    files.d2['m2.js'] = `import { f0 } from '../d0/m0'\n${files.d2['m2.js']}`;
    const p = await openWith([['repo', files]]);
    await p.click('text="フォルダを選択"');
    await p.click('text="解析を開始"');
    await p.waitForSelector('header h1');
    await p.click('.subbar .tabs >> text="依存関係図"');
    const ids = () => p.$$eval('.nd', (l) => l.map((e) => e.dataset.id).sort());
    assert.deepEqual(await ids(), ['d:d0', 'd:d1', 'd:d2', 'f:vite.config.js']);
    assert.match(await p.innerText('.detail'), /循環する依存（1）/);
    await p.dblclick('.nd[data-id="d:d0"]');
    assert.equal((await ids()).length, 18);
    await p.click('.nd[data-id="d:d1"]');
    assert.match(await p.innerText('.detail'), /m0\.js → m1\.js/);
    await p.click('.nd.sel');
    await p.click('text="図に表示"');
    assert.deepEqual(await ids(), ['f:d0/m0.js', 'f:d1/m1.js', 'f:d2/m2.js']);
    assert.equal(await p.locator('.ed.cy').count(), 4);

    await p.click('.nd[data-id="f:d0/m0.js"]');
    await p.click('text="ネットワーク図で表示"');
    await p.waitForSelector('.nw canvas[data-done="1"]');
    const pane = await p.innerText('.detail');
    assert.match(pane, /m0\.js/);
    assert.match(pane, /依存先（2）/);
    assert.match(pane, /依存元（1）/);
    assert.match(await p.innerText('.bar'), /要素 45 件/);
    await p.click('text="つながりのない要素"');
    assert.match(await p.innerText('.bar'), /要素 46 件/);

    // import の情報がない以前の解析結果では、その旨を表示する
    await p.evaluate(() => {
      const { G } = window.__codecutaway;
      delete G.r.deps;
      delete G.dep;
    });
    await p.click('.subbar .tabs >> text="依存関係図"');
    await p.waitForTimeout(100);
    if (await p.locator('.nd.sel').count()) {
      await p.click('.nd.sel');
    }
    assert.match(await p.innerText('.detail'), /情報が含まれていません/);
    await p.close();
  });

  it('画面イメージで、入力欄を選択して送信先を表示し、条件によって変わる表示を切り替える', async () => {
    const p = await openWith([
      [
        'repo',
        {
          'package.json': '{"dependencies":{"vue":"3"}}',
          'main.py':
            'from fastapi import FastAPI\napp = FastAPI()\n\n@app.post("/api/items")\ndef add(body: dict):\n    return body\n',
          pages: {
            'Item.vue': `<script setup>
import { reactive, ref } from 'vue'
const form = reactive({ itemName: '' })
const failed = ref(false)
const save = () => fetch('/api/items', { method: 'POST', body: JSON.stringify(form) })
</script>
<template><main class="item"><h1>品目</h1><p v-if="failed">登録できません。</p>
<label>品目名 <input v-model="form.itemName" maxlength="20"></label><button @click="save">登録</button></main></template>
<style scoped>.item h1 { color: rgb(1, 2, 3) }</style>`,
          },
        },
      ],
    ]);
    await analyze(p);
    await p.click('.subbar .tabs >> text="画面イメージ"');
    await p.click('.side .list button');
    const frame = p.frameLocator('.scf');
    assert.equal(await frame.locator('h1').evaluate((e) => getComputedStyle(e).color), 'rgb(1, 2, 3)');
    await frame.locator('input').click();
    const pane = await p.innerText('.detail');
    assert.match(pane, /品目名/);
    assert.match(pane, /桁数の上限\s*20/);
    assert.match(pane, /POST \/items\s*本文の項目：itemName/);

    assert.equal(await frame.locator('p').count(), 0);
    await p.click('.detail summary >> text=/^条件によって変わる表示/');
    await p.check('.detail .scs input');
    assert.equal(await frame.locator('p').innerText(), '登録できません。');

    await p.click('.center .bar >> text=/^項目一覧/');
    assert.match(await p.innerText('.center table'), /入力\s*品目名\s*文字/);
    await p.close();
  });

  it('画面イメージで、側面のメニューと本文を横に並べ、ダイアログを閉じて表示する', async () => {
    const p = await openWith([
      [
        'repo',
        {
          'package.json': '{"dependencies":{"vue":"3","vuetify":"3"}}',
          pages: {
            'Lot.vue': `<script setup>
import { ref } from 'vue'
const drawer = ref(true)
const target = ref(null)
const show = async () => { target.value = await (await fetch('/api/lot')).json() }
</script>
<template><v-app><v-navigation-drawer v-model="drawer" width="200" color="#102F48"><v-list><v-list-item title="ロット一覧" /></v-list></v-navigation-drawer>
<v-app-bar><v-app-bar-nav-icon @click="drawer = !drawer" /><v-toolbar-title class="d-none d-md-block">生産管理システム</v-toolbar-title></v-app-bar>
<v-main><h1>ロット</h1><v-text-field label="ロット番号" variant="outlined" /></v-main>
<v-dialog :model-value="target !== null"><p class="ask">破棄しますか。</p></v-dialog></v-app></template>`,
          },
        },
      ],
    ]);
    await analyze(p);
    await p.click('.subbar .tabs >> text="画面イメージ"');
    await p.click('.side .list button');
    const frame = p.frameLocator('.scf');
    const box = (s) =>
      frame.locator(s).evaluate((e) => {
        const { x, y, width } = e.getBoundingClientRect();
        return { x, y, width };
      });
    const main = await box('h1');
    assert.equal((await box('.v-navigation-drawer')).width, 200);
    assert.ok(main.x >= 200 && main.y < 200, JSON.stringify(main));
    assert.equal(await frame.locator('.v-toolbar-title').isVisible(), true);
    assert.ok((await box('.v-app-bar-nav-icon, .v-app-bar .v-btn')).width > 0);
    assert.equal(await frame.locator('.ask').count(), 0);

    // 閉じているダイアログは、一覧から開く
    await p.click('.detail summary >> text=/^ダイアログ・メニュー/');
    await p.check('.detail .scs input');
    assert.equal(await frame.locator('.ask').innerText(), '破棄しますか。');
    await p.close();
  });

  it('画面イメージの左の一覧は、画面を選択してもスクロールの位置を保つ', async () => {
    const pages = Object.fromEntries(
      Array.from({ length: 80 }, (_, i) => [
        `p${100 + i}.jsp`,
        `<html><head><title>画面${100 + i}</title></head><body><h1>内容${100 + i}</h1><a href="p179.jsp">最後の画面へ</a></body></html>`,
      ]),
    );
    const p = await openWith([['repo', { src: { main: { webapp: pages } } }]]);
    await analyze(p);
    await p.click('.subbar .tabs >> text="画面イメージ"');
    const list = p.locator('.side .list');
    const top = () => p.locator('.side .list .on').evaluate((e) => Math.round(e.getBoundingClientRect().top));
    const inView = () =>
      list.evaluate((e) => {
        const [a, b] = [e, e.querySelector('.on')].map((x) => x.getBoundingClientRect());
        return b.top >= a.top && b.bottom <= a.bottom;
      });
    await list.evaluate((e) => (e.scrollTop = 900));
    // 表示範囲の中央付近の行を選択する
    const text = await list.evaluate((e) => {
      const r = e.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 3).closest('button').innerText;
    });
    const row = list.locator('button', { hasText: /p\d+\.jsp/.exec(text)[0] });
    const before = Math.round((await row.boundingBox()).y);
    await row.click();
    await p.frameLocator('.scf').locator('h1').waitFor();
    assert.equal(await top(), before);
    // 一覧の表示範囲の外にある画面へ移動した場合は、その画面が見える位置にスクロールする
    await p.frameLocator('.scf').locator('a').click();
    await p.click('.detail li:has-text("p179.jsp") button');
    await p.frameLocator('.scf').locator('h1', { hasText: '内容179' }).waitFor();
    assert.equal(await inView(), true);
    await p.close();
  });

  it('画面イメージで、タブを切り替え、リンクの移動先の画面とタブを表示する', async () => {
    const p = await openWith([
      [
        'repo',
        {
          'package.json': '{"dependencies":{"nuxt":"4","vuetify":"3"}}',
          'nuxt.config.ts': 'export default defineNuxtConfig({})\n',
          app: {
            pages: {
              'index.vue': `<script setup>
const LINKS = { order: { path: '/orders', query: { tab: 'done' } }, lot: { path: '/lots' } }
const rows = ref([])
const linkOf = (kind) => LINKS[kind]
onMounted(async () => { rows.value = await $fetch('/api/tasks') })
const add = async () => { await $fetch('/api/lots', { method: 'POST' }); await navigateTo('/lots') }
</script>
<template><main><h1>受信箱</h1><p v-for="r in rows" :key="r.id"><NuxtLink class="go" :to="linkOf(r.kind)">決裁する画面へ</NuxtLink></p>
<button @click="add">ロットの登録</button></main></template>`,
              'orders.vue': `<script setup>
/** 受注の一覧 */
const tab = ref('wait')
</script>
<template><main><h1>受注</h1><v-tabs v-model="tab"><v-tab value="wait">未処理</v-tab><v-tab value="done">処理済み</v-tab></v-tabs>
<p v-if="tab === 'wait'">未処理の内容</p><p v-else>処理済みの内容</p></main></template>`,
              'lots.vue': '<template><main><h1>ロット</h1></main></template>',
            },
          },
        },
      ],
    ]);
    await analyze(p);
    await p.click('.subbar .tabs >> text="画面イメージ"');
    const open = (url) => p.click(`.side .list button:has-text("${url}")`);
    const frame = p.frameLocator('.scf');
    const selected = () => frame.locator('.v-tab.v-tab--selected, .v-tab.on, .v-tab[aria-selected=true]').innerText();

    // タブを選択すると、中身が切り替わる
    await open('/orders');
    assert.equal(await frame.locator('p').innerText(), '未処理の内容');
    await frame.locator('.v-tab', { hasText: '処理済み' }).click();
    assert.equal(await frame.locator('p').innerText(), '処理済みの内容');
    assert.equal(await selected(), '処理済み');
    await p.click('.detail summary >> text=/^条件によって変わる表示/');
    await p.click('text="元の表示に戻す"');
    assert.equal(await frame.locator('p').innerText(), '未処理の内容');

    // 移動先が複数あるリンクは、すべての候補を表示する
    await p.locator('.side .list button').first().click();
    assert.match(await p.innerText('.detail'), /移動先の画面（2 件）/);
    await frame.locator('.go').click();
    const pane = await p.innerText('.detail');
    assert.match(pane, /リンク\s*決裁する画面へ/);
    assert.match(pane, /移動先の画面（2 件）/);
    assert.match(pane, /タブ：処理済み　\/orders/);
    assert.match(pane, /\/lots/);
    await frame.locator('button').click();
    assert.match(await p.innerText('.detail'), /移動先の画面\s*\S+\s*\/lots/);

    await p.click('.center .bar >> text=/^項目一覧/');
    assert.match(await p.innerText('.center table'), /リンク\s*決裁する画面へ[\s\S]*\/orders、タブ：処理済み/);
    await p.click('.center .bar >> text="画面イメージ"');

    // 移動先を選択すると、該当するタブを選択した状態で表示する
    await frame.locator('.go').click();
    await p.click('.detail li:has-text("/orders") button');
    await frame.locator('h1', { hasText: '受注' }).waitFor();
    assert.equal(await frame.locator('p').innerText(), '処理済みの内容');
    assert.equal(await selected(), '処理済み');
    await p.close();
  });

  it('画面イメージで、id で指定するタブ（Bootstrap）の中身を切り替え、JSP のリンクの移動先を表示する', async () => {
    const p = await openWith([
      [
        'repo',
        {
          'lot.jsp': `<html><body><h1>ロット</h1><ul class="nav nav-tabs">
<li class="active"><a data-toggle="tab" href="#base">基本</a></li><li><a data-toggle="tab" href="#log">履歴</a></li></ul>
<div class="tab-content"><div class="tab-pane active" id="base">基本の内容</div><div class="tab-pane" id="log">履歴の内容</div></div><p><a href="stock.jsp">在庫へ</a></p></body></html>`,
          'stock.jsp': '<html><body><h1>在庫</h1></body></html>',
        },
      ],
    ]);
    await analyze(p);
    await p.click('.subbar .tabs >> text="画面イメージ"');
    await p.click('.side .list button');
    const frame = p.frameLocator('.scf');
    const shown = () => frame.locator('.tab-pane:visible').allInnerTexts();
    assert.deepEqual(await shown(), ['基本の内容']);
    await frame.locator('a', { hasText: '履歴' }).click();
    assert.deepEqual(await shown(), ['履歴の内容']);
    await frame.locator('a', { hasText: '在庫へ' }).click();
    await p.click('.detail li:has-text("stock.jsp") button');
    await frame.locator('h1', { hasText: '在庫' }).waitFor();
    await p.close();
  });

  it('ネットワーク図を業務ごとに分け、共通部品を除き、業務間の依存を表示する', async () => {
    const files = { web: { src: { lib: {} } }, server: { src: {} } };
    files.web.src.lib['http.js'] = 'export function http() {\n  return 1\n}\n';
    for (const [a, b] of [
      ['order', 'stock'],
      ['stock', 'order'],
    ]) {
      files.web.src[a] = {};
      for (let i = 0; i < 10; i++) {
        const more = i < (a === 'order' ? 4 : 1);
        files.web.src[a][`${a}${i}.js`] =
          `import { http } from '../lib/http'\n${more ? `import { ${b}9 } from '../${b}/${b}9'\n` : ''}` +
          `export function ${a}${i}() {\n  return http()${more ? ` + ${b}9()` : ''}\n}\n`;
      }
      files.server.src[a] = { [`${a}Api.js`]: `export function ${a}Api() {\n  return 1\n}\n` };
    }
    const p = await openWith([['repo', files]]);
    await analyze(p);
    await p.click('.subbar .tabs >> text="ネットワーク図"');
    await p.waitForSelector('.nw canvas[data-done="1"]');
    assert.match(await p.innerText('.bar'), /要素 20 件　関係 5 件（共通部品 1 件を除く）/);
    const pane = await p.innerText('.detail');
    assert.match(pane, /業務・機能（2）/);
    assert.match(pane, /order → stock 4　stock → order 1/);
    assert.match(pane, /共通部品（1）/);

    // 共通部品を選択すると、図に加えて依存元を表示する
    await p.click('.detail >> text="http.js"');
    await p.waitForSelector('.nw canvas[data-done="1"]');
    assert.match(await p.innerText('.bar'), /要素 21 件/);
    assert.match(await p.innerText('.detail'), /依存元（20）/);
    await p.focus('.nw canvas');
    await p.keyboard.press('Escape');
    await p.selectOption('.bar select', 'none');
    assert.doesNotMatch(await p.innerText('.detail'), /業務・機能（/);
    await p.selectOption('.bar select', 'area');

    await p.click('text="業務間の依存を表示"');
    assert.deepEqual(await p.$$eval('.ax tbody th', (l) => l.map((e) => e.textContent)), ['order', 'stock']);
    assert.deepEqual(await p.$$eval('.ax td button', (l) => l.map((e) => e.ariaLabel)), [
      'order → stock 4 件',
      'stock → order 1 件（逆方向）',
    ]);
    await p.click('.ax td.back button');
    assert.match(await p.innerText('.detail'), /stock から order への依存（1）[\s\S]*stock0\.js → order9\.js/);
    const [download] = await Promise.all([p.waitForEvent('download'), p.click('text="CSV出力"')]);
    const csv = fs.readFileSync(await download.path(), 'utf8').split('\r\n');
    assert.equal(csv.length, 6);
    await p.click('.detail >> text="order9.js"');
    await p.waitForSelector('.nw canvas[data-done="1"]');
    assert.match(await p.innerText('.detail h2'), /order9\.js/);
    await p.close();
  });

  /** 選択したフォルダを解析し、結果を表示する。 */
  const analyze = async (p) => {
    await p.click('text="フォルダを選択"');
    await p.click('text="解析を開始"');
    await p.waitForSelector('header h1');
  };

  it('型の定義だけのソースは、依存関係図を表示し、ほかの画面も表示できる', async () => {
    const files = {
      'a.ts': "import type { B } from './b'\nexport interface A { b: B }\n",
      'b.ts': "import type { A } from './a'\nexport interface B { a: A }\n",
    };
    const p = await openWith([['repo', files]]);
    await analyze(p);
    assert.deepEqual(await p.$$eval('.nd', (l) => l.map((e) => e.dataset.id).sort()), ['f:a.ts', 'f:b.ts']);
    assert.match(await p.innerText('.detail'), /循環する依存（1）/);
    for (const [tab, view] of VIEWS) {
      await p.click(`header .tabs >> text="${tab}"`);
      if (view) {
        await p.click(`.subbar .tabs >> text=/^${view}/`);
      }
      await p.waitForTimeout(50);
      assert.doesNotMatch(await p.innerText('.shell > div:last-child'), /undefined|NaN|\[object/, view || tab);
    }
    await p.click('header >> text="解析結果を保存"');
    const [download] = await Promise.all([p.waitForEvent('download'), p.click('dialog >> text="保存"')]);
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'codecutaway-')), 'types.html');
    await download.saveAs(file);
    const saved = await newPage();
    await saved.goto(pathToFileURL(file).href);
    await saved.waitForSelector('.nd[data-id="f:a.ts"]');
    await saved.close();
    await p.close();
  });

  it('Git・SVN・CVS の差分から、影響を受ける画面と、確認が必要な変更を表示する', async () => {
    const files = {
      'vite.config.js': 'export default {}\n',
      'settings.yml': 'rate: 2\n',
      src: {
        'api.js': "export function load() {\n  return fetch('/api/lots')\n}\n",
        pages: {
          'Lot.vue':
            '<script setup>\nimport { load } from \'../api\'\n</script>\n<template>\n  <button @click="load">検索</button>\n</template>\n',
        },
      },
    };
    const diff = (name, now, old) => gitDiff({ [name]: now.replace(...old) }, { [name]: now }).toString();
    const p = await openWith([['repo', files]]);
    await analyze(p);
    await p.click('.subbar .tabs >> text=/^影響調査/');
    const side = () => p.innerText('.side');
    assert.doesNotMatch(await side(), /null|undefined/);

    const apply = async (text) => {
      await p.click('text="Git・SVN・CVS の差分から追加"');
      await p.setInputFiles('#difffile', { name: 'a.diff', mimeType: 'text/plain', buffer: Buffer.from(text) });
      await p.waitForFunction((n) => document.querySelector('.ptt').value.length === n, text.length);
      await p.click('dialog >> text="対象を追加"');
    };
    await p.click('text="Git・SVN・CVS の差分から追加"');
    assert.match(await p.innerText('.ptc'), /git diff /);
    await p.click('dialog >> text="SVN"');
    assert.match(await p.innerText('.ptc'), /svn diff /);
    await p.click('dialog >> text="戻る"');

    await apply('差分ではない文字列');
    await p.waitForSelector('dialog .err >> text=/差分を読み取れません/');
    await p.click('dialog >> text="戻る"');

    // 対応付けられない変更だけの場合も、内容を表示する
    await apply(diff('settings.yml', files['settings.yml'], ['2', '1']));
    await p.waitForSelector('.ptn');
    assert.match(await p.innerText('.center'), /確認が必要な変更（1）[\s\S]*settings\.yml:1[\s\S]*rate: 2/);

    await apply(
      diff('src/api.js', files.src['api.js'], ['lots', 'lot']) +
        diff('settings.yml', files['settings.yml'], ['2', '1']) +
        diff('README.md', '# 説明\n', ['説明', '概要']),
    );
    await p.waitForSelector('.ptn >> text=/ファイル 3 件/');
    assert.match(await side(), /調査の対象（1）[\s\S]*対象を 1 件追加しました。[\s\S]*画像など 1 件[\s\S]*load/);
    assert.match(await p.innerText('.iw'), /Lot[\s\S]*クリック「検索」/);
    await p.click('.ptn .lnk');
    assert.match(await p.innerText('.iw'), /settings\.yml:1[\s\S]*rate: 2/);
    const [download] = await Promise.all([p.waitForEvent('download'), p.click('text="CSV出力"')]);
    assert.match(fs.readFileSync(await download.path(), 'utf8'), /"settings\.yml","1","rate: 2"/);
    assert.match(await p.evaluate(() => window.__codecutaway.G.impMd()), /## 確認が必要な変更/);

    // SVN の差分も、同じ手順で追加する
    await p.click('.side >> text="すべて削除"');
    await apply(
      "Index: src/api.js\n===\n--- src/api.js\t(revision 1)\n+++ src/api.js\t(working copy)\n@@ -1,3 +1,3 @@\n export function load() {\n-  return fetch('/api/lot')\n+  return fetch('/api/lots')\n }\n",
    );
    await p.waitForSelector('.ptn >> text=/対象を 1 件追加しました/');

    await p.click('.side >> text="すべて削除"');
    assert.equal(await p.locator('.ptn').count(), 0);
    await p.close();
  });

  it('共通化の候補を表示し、候補と解析結果の全体を AI 向けに出力する', async () => {
    const total = (name, low) =>
      `def ${name}(rows):\n    total = 0\n    for row in rows:\n        if row.price > ${low}:\n            total += row.price * row.count\n    return round(total, 2)\n`;
    const p = await openWith([
      [
        'repo',
        {
          app: {
            'models.py':
              'from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column\nclass Base(DeclarativeBase):\n    pass\nclass Order(Base):\n    __tablename__ = "orders"\n    id: Mapped[int] = mapped_column(primary_key=True)\n    status: Mapped[str]\n    reason: Mapped[str]\n',
            'main.py':
              'from fastapi import FastAPI\nfrom sqlalchemy.orm import Session\nfrom app import order, batch\napp = FastAPI()\n@app.post("/orders/{order_id}/cancel")\ndef cancel(order_id: int, session: Session):\n    order.cancel(session, order_id)\n@app.post("/orders/{order_id}/expire")\ndef expire(order_id: int, session: Session):\n    batch.expire(session, order_id)\n',
            'order.py': `from sqlalchemy.orm import Session\nfrom app.models import Order\ndef cancel(session: Session, order_id: int):\n    order = session.get(Order, order_id)\n    if order.status == "RECEIVED":\n        order.status = "CANCELLED"\n        order.reason = "none"\n${total('order_total', 0)}`,
            'batch.py': `from sqlalchemy.orm import Session\nfrom app.models import Order\ndef expire(session: Session, order_id: int):\n    target = session.get(Order, order_id)\n    target.status = "CANCELLED"\n    target.reason = "none"\n${total('batch_total', 100)}`,
          },
        },
      ],
    ]);
    await analyze(p);
    await p.click('header .tabs >> text="品質"');
    await p.click('.subbar .tabs >> text="共通化の候補"');
    await p.click('.dup >> text="batch.batch_total ほか 1 件"');
    assert.match(await p.innerText('.dup tbody'), /値・呼び出し先が異なる\s+2\s+6\s+6/);
    assert.match(await p.innerText('.detail'), /相違点[\s\S]*値\s+100\s+0/);

    await p.click('.bar >> text="更新内容（1）"');
    await p.click('.dup >> text="orders の更新"');
    assert.deepEqual(
      await p.$$eval('.detail tr.df', (l) => l.map((e) => e.innerText.split('\t').map((x) => x.trim()))),
      [['条件', 'なし', 'orders.status = 「RECEIVED」']],
    );

    const output = async () => {
      await p.waitForFunction(() => /^[\d,]+ 文字/.test(document.querySelector('dialog [role="status"]').textContent));
      return p.inputValue('dialog textarea');
    };
    await p.click('.detail >> text="AI向けの出力"');
    const item = await output();
    assert.match(item, /^次の重複した処理を共通化する案[\s\S]*# 共通化の候補：orders の更新/);
    assert.match(item, /\| 2 \| order\.cancel \| app\/order\.py:6 \|.*「RECEIVED」/);
    assert.match(item, /```python\ndef expire[\s\S]*```python\ndef cancel/);
    await p.uncheck('dialog >> text="ソースコードを含める"');
    assert.doesNotMatch(await output(), /```/);
    await p.click('dialog >> text="閉じる"');

    await p.click('header >> text="AI向けの出力（全体）"');
    const all = await output();
    assert.match(all, /^次の解析結果をもとに、リファクタリング/);
    assert.match(all, /## 共通化の候補（2 件）[\s\S]*候補 1：orders の更新[\s\S]*候補 2：batch\.batch_total/);
    assert.doesNotMatch(all, /## テーブル定義|undefined|NaN|\[object/);
    // 依頼文に合わせて、出力する内容を変更する
    await p.selectOption('dialog select', 'doc');
    const doc = await output();
    assert.match(doc, /\| POST \/orders\/\{order_id\}\/cancel \|.*orders（RU）/);
    assert.match(doc, /## テーブル定義（1 件）/);
    assert.doesNotMatch(doc, /## 共通化の候補/);
    const [download] = await Promise.all([p.waitForEvent('download'), p.click('dialog >> text="保存"')]);
    assert.equal(download.suggestedFilename(), 'repo_解析結果.md');
    assert.equal(fs.readFileSync(await download.path(), 'utf8'), doc);

    // 上限を超える場合は、省略した件数を示す
    const short = await p.evaluate(() =>
      window.__codecutaway.aiAllText({ ask: '', p: { api: 1, tbl: 1, dup: 1 }, src: true, max: 1500 }, () => true),
    );
    assert.ok(short.text.length <= 1500 + 200, String(short.text.length));
    assert.ok(short.drop.length > 0);
    assert.match(short.text, /文字数の上限を超えるため、\d+ 件を省略しました。/);
    await p.close();
  });

  it('解析の対象がない場合は、読み取れなかった理由も表示する', async () => {
    const p = await openWith([['repo', { 'a.sql': 'CREATE TABLE (' }]]);
    await p.click('text="フォルダを選択"');
    await p.click('text="解析を開始"');
    await p.waitForSelector('text=/解析の対象になるコードが見つかりません/');
    assert.match(await p.innerText('.start .err'), /a\.sql.*SQL を解析できません/);
    await p.close();
  });

  it('自社のホストを設定して再解析すると、読み込んだ API に対応付ける', async () => {
    const files = {
      'package.json': '{"dependencies":{"vue":"3"}}',
      src: {
        'P.vue':
          '<script setup>\nfunction load() { fetch("https://api.example.com/api/orders") }\n</script>\n<template><button @click="load">表示</button></template>',
      },
      'main.py':
        'from fastapi import FastAPI\napp = FastAPI()\n\n@app.get("/api/orders")\ndef orders():\n    return []\n',
    };
    const p = await openWith([['repo', files]]);
    await analyze(p);
    const targets = () =>
      p.evaluate(() => window.__codecutaway.G.r.edges.filter((e) => e.k === 'http').map((e) => e.t));
    assert.deepEqual(await targets(), ['a:EXT GET https://api.example.com/api/orders']);
    await p.click('header .tabs >> text="概要"');
    await p.click('.subbar .tabs >> text="診断"');
    // 原因の題名が、説明に重ならない
    const [title, text] = await p.$eval('.dgc', (e) =>
      [e.querySelector('.dgh'), e.querySelector('p')].map((x) => x.getBoundingClientRect().toJSON()),
    );
    assert.ok(title.bottom <= text.top, `${title.bottom} > ${text.top}`);
    await p.click('[aria-label="api.example.com を設定に追加"]');
    assert.equal(await p.inputValue('[aria-label="自社のホスト"]'), 'api.example.com');
    assert.doesNotMatch(await p.innerText('dialog'), /null|undefined/);
    await p.click('dialog >> text="保存して再解析"');
    await p.waitForSelector('text="前回"');
    assert.deepEqual(await targets(), ['a:GET /api/orders']);
    await p.close();
  });

  it('再解析に失敗した後に別のフォルダを解析すると、前回の割合を表示しない', async () => {
    const p = await openWith([
      ['first', { 'a.sql': table('lot') }],
      ['second', { 'b.sql': table('item') }],
    ]);
    await analyze(p);
    const urls = await p.evaluate(() => {
      const list = (window.objectUrls = new Set());
      const { createObjectURL, revokeObjectURL } = URL;
      URL.createObjectURL = (x) => {
        const u = createObjectURL.call(URL, x);
        list.add(u);
        return u;
      };
      URL.revokeObjectURL = (u) => {
        list.delete(u);
        revokeObjectURL.call(URL, u);
      };
      window.OriginalWorker = window.Worker;
      window.Worker = class {
        constructor() {
          throw new Error('起動できません。');
        }
      };
      return list.size;
    });
    assert.equal(urls, 0);
    await p.evaluate(() => window.__codecutaway.confDialog());
    await p.click('dialog >> text="保存して再解析"');
    await p.waitForSelector('text=/解析に失敗しました/');
    assert.equal(await p.evaluate(() => window.objectUrls.size), 0);
    await p.evaluate(() => {
      window.Worker = window.OriginalWorker;
    });
    await p.click('text="選択を解除"');
    await analyze(p);
    assert.equal(await p.title(), 'second - CodeCutaway');
    assert.deepEqual(await p.evaluate(() => [window.__codecutaway.S.tab, window.__codecutaway.S.prevDiag]), [
      'map',
      null,
    ]);
    await p.close();
  });

  it('保存に失敗した場合は、エラーを表示して再試行できる', async () => {
    const p = await openWith([['repo', { 'a.sql': table('lot') }]]);
    await analyze(p);
    await p.evaluate(() => {
      const read = FileReader.prototype.readAsDataURL;
      FileReader.prototype.readAsDataURL = function () {
        FileReader.prototype.readAsDataURL = read;
        this.onerror();
      };
    });
    await p.click('header >> text="解析結果を保存"');
    await p.click('dialog >> text="保存"');
    await p.waitForSelector('dialog >> text=/解析結果を保存できません/');
    const [download] = await Promise.all([p.waitForEvent('download'), p.click('dialog >> text="保存"')]);
    assert.equal(download.suggestedFilename(), 'repo_CodeCutaway.html');
    await p.waitForSelector('dialog', { state: 'detached' });
    await p.close();
  });

  it('差分比較で、制約・既定値の変更と、以前の形式との違いを区別する', async () => {
    const p = await openWith([
      ['repo', { 'a.sql': 'CREATE TABLE lot (a int);' }],
      ['repo', { 'a.sql': 'CREATE TABLE lot (a int DEFAULT 1 UNIQUE CHECK (a > 0));' }],
    ]);
    await analyze(p);
    await p.evaluate(() => {
      window.first = window.__codecutaway.G;
      window.__codecutaway.setPicked([]);
      window.__codecutaway.start();
    });
    await analyze(p);
    const compare = () =>
      p.evaluate(async () => {
        const { compare, G } = window.__codecutaway;
        const { D } = await compare(window.first, G, async () => {});
        return D.tb.flatMap((x) => x.d.map((d) => d[0]));
      });
    assert.deepEqual(await compare(), ['カラム a', 'インデックス', 'CHECK 制約']);
    await p.evaluate(() => {
      window.first.r.v = 5;
    });
    assert.deepEqual(await compare(), []);
    await p.close();
  });

  it('URL の形式が正しくない場合も、解析結果を表示する', async () => {
    const p = await openWith([['repo', { 'a.sql': table('lot') }]]);
    await p.evaluate(() => {
      location.hash = '#%';
    });
    await p.click('text="フォルダを選択"');
    await p.click('text="解析を開始"');
    await p.waitForSelector('header h1');
    await p.evaluate(() => {
      location.hash = '#%E3%81';
    });
    await p.waitForTimeout(100);
    await p.close();
  });

  it('外部との通信を、ブラウザーで禁止する', async () => {
    const p = await openWith([]);
    const blocked = await p.evaluate(async () => {
      const l = [];
      addEventListener('securitypolicyviolation', (e) => l.push(e.effectiveDirective));
      await fetch('https://example.com/').catch(() => {});
      const image = new Image();
      image.src = 'https://example.com/a.png';
      await new Promise((r) => setTimeout(r, 200));
      return l;
    });
    assert.deepEqual(blocked.sort(), ['connect-src', 'img-src']);
    // 禁止した通信は、送信されない場合も記録される
    requests.splice(0, requests.length, ...requests.filter((x) => !x.startsWith('https://example.com/')));
    await p.close();
  });

  it('外部と通信せず、エラーが発生しない', () => {
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
  });
});
