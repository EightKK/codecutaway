// 画面と Java からのリクエストと、API の対応付け。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeWith } from '../analyze.mjs';
import { analyzeJava, skip } from '../java.mjs';

const API = `from fastapi import FastAPI
app = FastAPI()

@app.get("/api/orders")
def orders():
    return []
`;
const screen = (code) => ({
  'package.json': '{"dependencies":{"vue":"3","axios":"1"}}',
  'src/P.vue': `<script setup>
import axios from 'axios'
function load() { ${code} }
</script>
<template><button @click="load">表示</button></template>
`,
});
const files = (o) => Object.entries(o).map(([path, text]) => ({ path, text }));
const calls = (r) => r.edges.filter((e) => e.k === 'http').map((e) => `${e.t}${e.c ? ' 推定' : ''}`);
const messages = (r) => r.issues.map((x) => x.m);
const request = (code, api = API, conf) => analyzeWith(files({ ...screen(code), 'main.py': api }), { conf });

describe('外部の URL', () => {
  const url = "fetch('https://api.example.com/api/orders')";

  it('絶対 URL は、パスが一致しても外部の API として扱い、診断に表示する', async () => {
    const r = await request(url);
    assert.deepEqual(calls(r), ['a:EXT GET https://api.example.com/api/orders']);
    assert.deepEqual(
      r.diag.c.flatMap((c) => c.hosts || []).map((x) => x.h),
      ['api.example.com'],
    );
  });

  it('自社のホストと localhost は、読み込んだ API に対応付ける', async () => {
    for (const host of ['api.example.com', '*.example.com', 'https://API.example.com/']) {
      assert.deepEqual(calls(await request(url, API, { hosts: [host] })), ['a:GET /api/orders'], host);
    }
    assert.deepEqual(calls(await request("fetch('http://localhost:8000/api/orders')")), ['a:GET /api/orders']);
  });

  it('名前が localhost で始まる別のホストは、外部として扱う', async () => {
    assert.deepEqual(calls(await request("fetch('https://localhost.example.com/api/orders')")), [
      'a:EXT GET https://localhost.example.com/api/orders',
    ]);
  });
});

describe('1 階層の URL', () => {
  it('パスパラメーターだけの API に対応付ける', async () => {
    const api = 'from fastapi import FastAPI\napp = FastAPI()\n\n@app.get("/{id}")\ndef one(id: str):\n    return id\n';
    assert.deepEqual(calls(await request("fetch('/abc')", api)), ['a:GET /{id}']);
  });

  it('対応する API がない場合は「要確認」に表示し、静的なファイルは除く', async () => {
    assert.deepEqual(messages(await request("fetch('/missing')")), ['対応する API が見つかりません: GET /missing']);
    assert.deepEqual(messages(await request("fetch('/config.json')")), []);
  });
});

describe('リクエストではない呼び出し', () => {
  const api = `from fastapi import FastAPI
app = FastAPI()

@app.get("/{org}/terms")
def terms(org: str):
    return []

@app.get("/{org}/users/{id}")
def user(org: str, id: int):
    return {}

@app.get("/status")
def status():
    return {}
`;

  it('名前が get などで始まるだけの関数は、リクエストとみなさない', async () => {
    const r = await analyzeWith(
      files({
        'main.py': api,
        'src/path.js': "export function getNormalPath(p) { return p.replace('//', '/') }\n",
        'src/menu.js': `import { getNormalPath } from './path'
export function menu(r) { return [getNormalPath('/status'), getNormalPath(r.base + '/' + r.path)] }
`,
      }),
    );
    assert.deepEqual(calls(r), []);
    assert.deepEqual(messages(r), []);
  });

  it('名前に api を含む変数のメソッドに渡した、URL ではない値を除く', async () => {
    assert.deepEqual(calls(await request("tableApi.getColumn('status')", api)), []);
    assert.deepEqual(calls(await request("client.getStatus('/status')", api)), ['a:GET /status']);
  });

  it('固定の部分と可変の部分が互い違いになる API を区別する', async () => {
    // /users/{id} は、/{org}/terms ではなく、接頭辞が異なる API の候補になる
    assert.deepEqual(calls(await request('const id = prompt(); axios.get(`/users/${id}`)', api)), [
      'a:GET /{org}/users/{id} 推定',
    ]);
    assert.deepEqual(calls(await request("axios.get('/a/users/1')", api)), ['a:GET /{org}/users/{id}']);
  });
});

describe('条件で処理を分ける API', { skip }, () => {
  const analyze = (code) =>
    analyzeJava(
      {
        'demo/LotController.java': `package demo;
import org.springframework.web.bind.annotation.*;
@RestController
public class LotController {
  @GetMapping(value = "/api/lots", params = "mode=all") public String all() { return ""; }
  @GetMapping(value = "/api/lots", params = "mode=one") public String one() { return ""; }
  @GetMapping(value = "/api/lots", params = "!mode") public String none() { return ""; }
  @PostMapping(value = "/api/lots", consumes = "application/json") public String json() { return ""; }
  @PostMapping(value = "/api/lots", consumes = "text/csv") public String csv() { return ""; }
  @GetMapping(value = "/api/items", params = "active") public String items() { return ""; }
}
`,
      },
      screen(code),
    );

  it('処理ごとに API を分ける。処理が1つだけの場合は、条件を付けない', async () => {
    const r = await analyze('');
    assert.deepEqual(
      r.nodes
        .filter((n) => n.k === 'api')
        .map((n) => n.id)
        .sort(),
      [
        'a:GET /api/items',
        'a:GET /api/lots?!mode',
        'a:GET /api/lots?mode=all',
        'a:GET /api/lots?mode=one',
        'a:POST /api/lots [Content-Type=application/json]',
        'a:POST /api/lots [Content-Type=text/csv]',
      ],
    );
  });

  it('クエリの値が決まる場合は、該当する処理だけに対応付ける', async () => {
    assert.deepEqual(calls(await analyze("fetch('/api/lots?mode=one')")), ['a:GET /api/lots?mode=one']);
    assert.deepEqual(calls(await analyze("axios.get('/api/lots', { params: { mode: 'all' } })")), [
      'a:GET /api/lots?mode=all',
    ]);
    assert.deepEqual(calls(await analyze("fetch('/api/lots')")), ['a:GET /api/lots?!mode']);
  });

  it('クエリの値やヘッダーから特定できない場合は、すべての候補を推定として表示する', async () => {
    assert.deepEqual(calls(await analyze('const m = prompt(); fetch(`/api/lots?mode=${m}`)')).sort(), [
      'a:GET /api/lots?mode=all 推定',
      'a:GET /api/lots?mode=one 推定',
    ]);
    assert.deepEqual(calls(await analyze("axios.post('/api/lots', {})")).length, 2);
  });
});

describe('Java からのリクエスト', { skip }, () => {
  const analyze = (url) =>
    analyzeJava({
      'demo/LotController.java': `package demo;
import org.springframework.web.bind.annotation.*;
@RestController
public class LotController { @GetMapping("/api/lots") public String all() { return ""; } }
`,
      'demo/Client.java': `package demo;
public class Client {
  org.springframework.web.client.RestTemplate rest;
  String load() { return rest.getForObject("${url}", String.class); }
}
`,
    });

  it('サービス名の URL は読み込んだ API に、外部のホストの URL は外部の API に対応付ける', async () => {
    assert.deepEqual(calls(await analyze('http://lot-service/api/lots')), ['a:GET /api/lots']);
    assert.deepEqual(calls(await analyze('https://vendor.example.com/api/lots')), [
      'a:EXT GET https://vendor.example.com/api/lots',
    ]);
  });
});

describe('リクエストの本文', () => {
  it('JSON.stringify に渡した値を、項目ごとに分ける', async () => {
    const r = await analyzeWith(
      files({
        'package.json': '{"dependencies":{"vue":"3"}}',
        'src/P.vue': `<script setup>
import { reactive } from 'vue'
const form = reactive({ itemName: '' })
const save = () => fetch('/api/orders', { method: 'POST', body: JSON.stringify({ ...form, kind: 'A' }) })
</script>
<template><label>品目名 <input v-model="form.itemName"></label><button @click="save">登録</button></template>
`,
        'main.py': API.replace('app.get', 'app.post'),
      }),
      {},
    );
    const [request] = r.edges.filter((e) => e.k === 'http');
    assert.deepEqual(
      request.rq.map(([s, p, src]) => [s, p, src.map((x) => `${x.k} ${x.t}`)]),
      [
        ['body', 'itemName', ['input 品目名']],
        ['body', 'kind', ['const 「A」']],
      ],
    );
  });
});
