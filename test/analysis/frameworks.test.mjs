// Django・Flask・Drizzle・Prisma。小さなファイルを、その場で作成して解析する。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeFiles, mapOf } from '../analyze.mjs';

const analyze = async (files) =>
  mapOf(await analyzeFiles(Object.entries(files).map(([path, text]) => ({ path, text }))));

/** テーブルごとの、関数が操作するカラム。「C status」の形で返す。 */
const columns = (map, table) =>
  [
    ...new Set(
      map.result.nodes.flatMap((n) =>
        (n.cs || [])
          .filter(([id]) => id === `t:${table}`)
          .flatMap(([, l]) => l.flatMap(([column, op]) => [...op].map((o) => `${o} ${column}`))),
      ),
    ),
  ].sort();

describe('Django', async () => {
  const map = await analyze({
    'shop/models.py': `from django.db import models

class Lot(models.Model):
    lot_no = models.CharField(max_length=20)
    status = models.CharField(max_length=10)

    class Meta:
        db_table = "lot"
`,
    'shop/views.py': `from django.http import JsonResponse
from .models import Lot

def create(request):
    Lot.objects.create(lot_no=request.POST["lot_no"], status="RECEIVED")
    return JsonResponse({})

def finish(request, pk):
    lot = Lot.objects.get(pk=pk)
    lot.status = "DONE"
    lot.save()
    return JsonResponse({})

def remove(request, pk):
    Lot.objects.filter(pk=pk).delete()
    return JsonResponse({})
`,
    'shop/urls.py': `from django.urls import path
from . import views

urlpatterns = [
    path("lots/", views.create),
    path("lots/<int:pk>/finish/", views.finish),
    path("lots/<int:pk>/remove/", views.remove),
]
`,
  });

  it('URL の定義から、モデルの操作をたどる', () => {
    assert.deepEqual(map.operations('ANY /lots'), ['C lot']);
    assert.deepEqual(map.operations('ANY /lots/{pk}/finish'), ['R lot', 'U lot']);
    assert.deepEqual(map.operations('ANY /lots/{pk}/remove'), ['D lot']);
  });

  it('登録・更新する値と条件を求める', () => {
    const created = Object.fromEntries(map.updates('ANY /lots').map((u) => [u.column, u.value]));
    assert.deepEqual(created, { 'lot.lot_no': 'リクエストのlot_no', 'lot.status': '「RECEIVED」' });
    const [updated] = map.updates('ANY /lots/{pk}/finish');
    assert.equal(updated.value, '「DONE」');
    assert.deepEqual(updated.where, ['lot.id = リクエストのpk']);
  });
});

describe('Flask', async () => {
  const map = await analyze({
    'app.py': `import sqlite3
from flask import Flask, jsonify, request

app = Flask(__name__)

@app.route("/lots", methods=["POST"])
def create():
    data = request.get_json()
    db = sqlite3.connect("lot.db")
    db.execute("insert into lot (lot_no, status) values (?, ?)", (data["lot_no"], "RECEIVED"))
    db.commit()
    return jsonify({})

@app.get("/lots/<lot_no>")
def detail(lot_no):
    db = sqlite3.connect("lot.db")
    return jsonify(db.execute("select status from lot where lot_no = ?", (lot_no,)).fetchone())
`,
    'schema.sql': 'CREATE TABLE lot (lot_no varchar(20) PRIMARY KEY, status varchar(10));',
  });

  it('ルーティングと、SQL によるテーブルの操作を求める', () => {
    assert.deepEqual(map.operations('POST /lots'), ['C lot']);
    assert.deepEqual(map.operations('GET /lots/{lot_no}'), ['R lot']);
  });

  it('SQL の引数から、登録する値を求める', () => {
    const created = Object.fromEntries(map.updates('POST /lots').map((u) => [u.column, u.value]));
    assert.deepEqual(created, { 'lot.lot_no': 'リクエストのlot_no', 'lot.status': '「RECEIVED」' });
  });
});

describe('Nuxt と Drizzle', async () => {
  const map = await analyze({
    'nuxt.config.ts': 'export default defineNuxtConfig({})',
    'server/db/schema.ts': `import { pgTable, serial, text } from 'drizzle-orm/pg-core'
export const lots = pgTable('lot', { id: serial('id').primaryKey(), status: text('status') })`,
    'server/utils/db.ts': `import { drizzle } from 'drizzle-orm/node-postgres'
export const db = drizzle('')`,
    'server/api/lots/index.get.ts': `import { lots } from '../../db/schema'
import { db } from '../../utils/db'
export default defineEventHandler(() => db.select().from(lots))`,
    'server/api/lots/[id].put.ts': `import { eq } from 'drizzle-orm'
import { lots } from '../../db/schema'
import { db } from '../../utils/db'
export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, 'id'))
  await db.update(lots).set({ status: 'DONE' }).where(eq(lots.id, id))
})`,
    'pages/index.vue': `<script setup lang="ts">
const finish = (id: number) => $fetch(\`/api/lots/\${id}\`, { method: 'PUT' })
</script>
<template><button @click="finish(1)">完了</button></template>`,
  });

  it('画面のボタンから、テーブルの操作までたどる', () => {
    assert.deepEqual(map.callers('PUT /api/lots/{id}'), ['index.vue クリック「完了」']);
    assert.deepEqual(map.operations('PUT /api/lots/{id}'), ['U lot']);
    assert.deepEqual(map.operations('GET /api/lots'), ['R lot']);
  });

  it('更新するカラムを求める', () => assert.ok(columns(map, 'lot').includes('U status')));
});

describe('Nuxt と Prisma', async () => {
  const map = await analyze({
    'nuxt.config.ts': 'export default defineNuxtConfig({})',
    'prisma/schema.prisma': `model Lot {
  id     Int    @id
  lotNo  String @map("lot_no")
  status String
  @@map("lot")
}`,
    'server/api/lots.post.ts': `import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()
export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  return prisma.lot.create({ data: { lotNo: body.lotNo, status: 'RECEIVED' } })
})`,
    'server/api/lots/[id].delete.ts': `import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()
export default defineEventHandler((event) => prisma.lot.delete({ where: { id: Number(getRouterParam(event, 'id')) } }))`,
    'pages/index.vue': `<script setup lang="ts">
const lotNo = ref('')
const save = () => $fetch('/api/lots', { method: 'POST', body: { lotNo: lotNo.value } })
</script>
<template><input v-model="lotNo" /><button @click="save">登録</button></template>`,
  });

  it('画面のボタンから、テーブルの操作までたどる', () => {
    assert.deepEqual(map.callers('POST /api/lots'), ['index.vue クリック「登録」']);
    assert.deepEqual(map.operations('POST /api/lots'), ['C lot']);
    assert.deepEqual(map.operations('DELETE /api/lots/{id}'), ['D lot']);
  });

  it('スキーマの @map で指定したカラムに対応付ける', () => {
    assert.ok(columns(map, 'lot').includes('C lot_no'));
    assert.ok(columns(map, 'lot').includes('C status'));
  });
});
