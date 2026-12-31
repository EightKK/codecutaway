// 画面イメージに使用する情報（要素の木、項目の登録先、表示する値の取得元）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { ROOT, analyzeFiles, analyzeFolder } from '../analyze.mjs';
import { Values } from '../../src/value/index.js';

const files = (o) => Object.entries(o).map(([p, text]) => ({ path: p, text }));
const VUE = { 'package.json': '{"dependencies":{"vue":"3","axios":"1"}}' };

/** 要素の木を、1行ずつの文字列にする。値は ＜取得元の項目＞ で表す。 */
function outline(sc) {
  const out = [];
  const val = (v) =>
    v?.x ? v.x.map(val).join('') : v?.o ? v.o.map((i) => `＜${sc.o[i].p.join('.') || sc.o[i].t}＞`).join('') : `${v}`;
  const walk = (l, d) => {
    for (const n of l || []) {
      if (typeof n === 'string' || !n.n) {
        out.push(' '.repeat(d) + (typeof n === 'string' ? n.trim() : val(n)));
        continue;
      }
      const w = (n.w || []).map(([g, i]) => ` [${sc.w[g].c[i]}${sc.w[g].d === i ? '' : '：非表示'}]`).join('');
      const v = n.a?.modelValue ?? n.a?.value;
      const shown = v === undefined || v === '' || v === null ? '' : ` =${val(v)}`;
      out.push(`${' '.repeat(d)}${n.n}${n.i ? ` 「${n.i.t}」` : ''}${shown}${w}`);
      walk(n.k, d + 1);
      Object.values(n.sl || {}).forEach((s) => walk(s, d + 1));
    }
  };
  walk(sc.k, 0);
  return out.filter((x) => x.trim());
}
const screen = (r, end) => Object.entries(r.screens.list).find(([k]) => k.endsWith(end))[1];

describe('Vue の画面', () => {
  it('部品とスロットを展開し、条件・繰り返し・応答の項目を求める', async () => {
    const r = await analyzeFiles(
      files({
        ...VUE,
        'src/Panel.vue': `<script setup>
defineProps({ title: String })
</script>
<template><section class="panel"><h2>{{ title }}</h2><slot /></section></template>
<style scoped>.panel { padding: 8px }</style>
`,
        'src/pages/Items.vue': `<script setup>
import { ref, onMounted } from 'vue'
import axios from 'axios'
import Panel from '../Panel.vue'
const rows = ref([])
const failed = ref(false)
onMounted(async () => { rows.value = (await axios.get('/api/items')).data })
</script>
<template>
  <Panel title="品目一覧">
    <p v-if="failed">取得できません。</p>
    <ul v-else><li v-for="r in rows" :key="r.id">{{ r.itemName }}</li></ul>
  </Panel>
</template>
`,
      }),
    );
    assert.deepEqual(outline(screen(r, 'Items.vue')), [
      'section',
      ' h2',
      '  品目一覧',
      ' p [failed：非表示]',
      '  取得できません。',
      ' ul [それ以外]',
      '  li',
      '   ＜data.itemName＞',
    ]);
    const css = r.screens.styles.flatMap((s) => s.l.map((x) => [r.screens.files[s.i], x.scoped, x.text.trim()]));
    assert.deepEqual(css, [['src/Panel.vue', true, '.panel { padding: 8px }']]);
  });

  it('入力欄を包む部品では、画面で指定した v-model の位置と項目名を使用する', async () => {
    const r = await analyzeFiles(
      files({
        ...VUE,
        'src/Field.vue': `<script setup>
const model = defineModel()
defineProps({ label: String })
</script>
<template><label>{{ label }} <input v-model="model" maxlength="20"></label></template>
`,
        'src/pages/Edit.vue': `<script setup>
import { reactive } from 'vue'
import axios from 'axios'
import Field from '../Field.vue'
const form = reactive({ itemName: '' })
const save = () => axios.post('/api/items', form)
</script>
<template><Field v-model="form.itemName" label="品目名" /><button @click="save">保存</button></template>
`,
        'main.py':
          'from fastapi import FastAPI\napp = FastAPI()\n\n@app.post("/api/items")\ndef add(body: dict):\n    return body\n',
      }),
    );
    const sc = screen(r, 'Edit.vue');
    const input = sc.k.flatMap((n) => n.k || []).find((n) => n.n === 'input');
    assert.equal(input.i.t, '品目名');
    assert.equal(input.i.m[0], 'src/pages/Edit.vue:8');
    const [request] = r.edges.filter((e) => e.k === 'http');
    assert.deepEqual(
      request.rq.map(([s, p, src]) => [s, p, src.map((x) => `${x.k} ${x.t} ${x.f}:${x.l}`)]),
      [['body', 'itemName', ['input 品目名 src/pages/Edit.vue:8']]],
    );
  });

  it('実行時に決まる条件では、入力欄のある分岐を最初に表示する', async () => {
    const r = await analyzeFiles(
      files({
        ...VUE,
        'src/pages/Edit.vue': `<script setup>
import { ref } from 'vue'
import axios from 'axios'
const item = ref(null)
const name = ref('')
const loading = ref(false)
axios.get('/api/item').then((r) => { item.value = r.data })
</script>
<template><p v-if="loading">読み込み中</p><div v-else>
<p v-if="item.closed">編集できません。</p><form v-else><label>品目名 <input v-model="name"></label></form></div></template>
`,
      }),
    );
    assert.deepEqual(outline(screen(r, 'Edit.vue')), [
      'p [loading：非表示]',
      ' 読み込み中',
      'div [それ以外]',
      ' p [item.closed：非表示]',
      '  編集できません。',
      ' form [それ以外]',
      '  label',
      '   品目名',
      '   input 「品目名」',
    ]);
  });

  it('項目の値を表示する分岐は、入力欄のある分岐に変えない', async () => {
    const r = await analyzeFiles(
      files({
        ...VUE,
        'src/pages/View.vue': `<script setup>
import { ref } from 'vue'
import axios from 'axios'
const item = ref(null)
const name = ref('')
axios.get('/api/item').then((r) => { item.value = r.data })
</script>
<template><p v-if="item.fixed">{{ item.itemName }}</p><label v-else>品目名 <input v-model="name"></label></template>
`,
      }),
    );
    const l = outline(screen(r, 'View.vue'));
    assert.match(l[0], /^p \[item\.fixed\]$/);
    assert.ok(
      l.some((x) => /^label \[それ以外：?/.test(x)),
      l.join('\n'),
    );
  });

  it('引数の名前が fetch の関数の呼び出しを、API の呼び出しとして扱わない', async () => {
    const r = await analyzeFiles(
      files({
        ...VUE,
        'src/usePager.js': `import { ref } from 'vue'
export function usePager(fetch) {
  const items = ref([])
  async function load(page) { items.value = (await fetch(page + 1, 50)).data }
  return { items, load }
}
`,
        'src/pages/Pager.vue': `<script setup>
import axios from 'axios'
import { usePager } from '../usePager'
const { items, load } = usePager((page, size) => axios.get('/api/items', { params: { page, size } }))
load(0)
</script>
<template><p v-for="x in items">{{ x.itemName }}</p></template>
`,
      }),
    );
    const sc = screen(r, 'Pager.vue');
    assert.deepEqual(
      sc.o.map((o) => `${o.m} ${o.u} ${o.p.join('.')}`),
      ['GET /api/items data.itemName'],
    );
  });
});

describe('HTML・JSP・Thymeleaf の画面', () => {
  const VIEWS = 'src/main/webapp/WEB-INF/views';
  const TEMPLATES = 'src/main/resources/templates';

  it('JSP の読み込み・条件・繰り返しを展開する', async () => {
    const r = await analyzeFiles(
      files({
        [`${VIEWS}/header.jsp`]: '<div id="header">部品管理</div>',
        'src/main/webapp/css/app.css': '/* 色 */ #header { color: navy }',
        [`${VIEWS}/parts.jsp`]: `<html><head><title>部品</title><link rel="stylesheet" href="\${ctx}/css/app.css"></head><body>
<%@ include file="header.jsp" %>
<c:if test="\${not empty errorMessage}"><p>\${errorMessage}</p></c:if>
<form action="/parts" method="post"><table><tr><th>部品番号</th><td><input name="partNo"></td><th>部品名</th><td><input name="partName"></td></tr></table>
<input type="hidden" name="token" value="\${token}"></form>
<c:choose><c:when test="\${empty parts}"><p>ありません。</p></c:when>
<c:otherwise><c:forEach var="p" items="\${parts}"><b><c:out value="\${p.partNo}"/></b></c:forEach></c:otherwise></c:choose>
</body></html>
`,
      }),
    );
    const sc = screen(r, 'parts.jsp');
    assert.deepEqual(outline(sc), [
      'div',
      ' 部品管理',
      'p [not empty errorMessage：非表示]',
      ' ＜errorMessage＞',
      'form',
      ' table',
      '  tr',
      '   th',
      '    部品番号',
      '   td',
      '    input 「部品番号」',
      '   th',
      '    部品名',
      '   td',
      '    input 「部品名」',
      'p [empty parts：非表示]',
      ' ありません。',
      'b [それ以外]',
      ' ＜parts.partNo＞',
    ]);
    assert.deepEqual(sc.css, ['src/main/webapp/css/app.css']);
    assert.equal(r.screens.css[0].t.trim(), '#header { color: navy }');
  });

  it('スクリプトの中で読み込むファイルがあっても、スクリプトを解析する', async () => {
    const r = await analyzeFiles(
      files({
        [`${VIEWS}/a.jsp`]: `<html><body><button id="go">表示</button><script>
<%@ include file="common.js" %>
$('#go').click(function () { $.get('/api/parts') })
</script></body></html>`,
      }),
    );
    assert.deepEqual(r.errors || [], []);
    const button = screen(r, 'a.jsp').k.find((n) => n.n === 'button');
    assert.equal(button.v.length, 1);
    assert.equal(r.edges.filter((e) => e.k === 'http' && e.s === button.v[0]).length, 1);
  });

  it('Thymeleaf のレイアウトと部分の読み込みを展開する', async () => {
    const r = await analyzeFiles(
      files({
        [`${TEMPLATES}/layout.html`]:
          '<html><body><nav th:replace="~{parts :: menu}"></nav><main layout:fragment="content">仮</main></body></html>',
        [`${TEMPLATES}/parts.html`]: '<html><body><ul th:fragment="menu"><li>受注</li></ul><p>対象外</p></body></html>',
        [`${TEMPLATES}/edit.html`]: `<html layout:decorate="~{layout}"><body><main layout:fragment="content">
<form th:object="\${part}"><label for="partName">部品名</label><input id="partName" th:field="*{partName}">
<b th:text="|番号 \${part.partNo}|">x</b></form></main></body></html>`,
      }),
    );
    assert.deepEqual(outline(screen(r, 'edit.html')), [
      'ul',
      ' li',
      '  受注',
      'main',
      ' form',
      '  label',
      '   部品名',
      '  input 「部品名」 =＜part.partName＞',
      '  b',
      '   番号',
      '   ＜part.partNo＞',
    ]);
  });
});

describe('API の応答の取得元', () => {
  const dir = 'examples/order-management';
  const compiled = fs.existsSync(path.join(ROOT, dir, 'backend/target/test-classes'));
  it(
    '応答の項目から、参照するカラムを求める',
    { skip: compiled ? false : '先に npm run example を実行してください。' },
    async () => {
      const r = await analyzeFolder(dir);
      const values = new Values(r.val);
      const columns = (p) => {
        const e = values.response('a:GET /api/orders', [p]);
        return e && values.srcs(e).map((x) => x.col);
      };
      assert.deepEqual(columns('customerName'), ['order_list.customer_name']);
      assert.deepEqual(columns('productName'), ['order_list.product_name']);
    },
  );
});
