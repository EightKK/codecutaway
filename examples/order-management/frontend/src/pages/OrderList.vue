<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { cancelOrder, searchOrders, shipOrder, type OrderRow } from '@/api/orders';

const rows = ref<OrderRow[]>([]);
const status = ref('');

async function load() {
  rows.value = await searchOrders(status.value || undefined);
}

async function ship(row: OrderRow) {
  await shipOrder(row.orderId);
  await load();
}

async function cancel(row: OrderRow) {
  await cancelOrder(row.orderId);
  await load();
}

onMounted(load);
</script>

<template>
  <h1>受注一覧</h1>
  <label>状態 <input v-model="status" /></label>
  <button @click="load">検索</button>
  <table>
    <tr v-for="row in rows" :key="row.orderId">
      <td>{{ row.orderId }}</td>
      <td>{{ row.customerName }}</td>
      <td>{{ row.productName }}</td>
      <td>{{ row.quantity }}</td>
      <td>{{ row.status }}</td>
      <td>
        <button @click="ship(row)">出荷</button>
        <button @click="cancel(row)">取消</button>
      </td>
    </tr>
  </table>
  <router-link to="/orders/new">受注を登録</router-link>
</template>
