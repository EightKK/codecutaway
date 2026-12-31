<script setup lang="ts">
import { reactive } from 'vue';
import { useRouter } from 'vue-router';
import { registerOrder } from '@/api/orders';

const router = useRouter();
const form = reactive({ customerName: '', productCode: '', quantity: 1 });

async function register() {
  await registerOrder({ ...form });
  router.push('/orders');
}
</script>

<template>
  <h1>受注登録</h1>
  <form @submit.prevent="register">
    <label>得意先名 <input v-model="form.customerName" /></label>
    <label>品目コード <input v-model="form.productCode" /></label>
    <label>受注数 <input v-model.number="form.quantity" type="number" /></label>
    <button type="submit">登録</button>
  </form>
</template>
