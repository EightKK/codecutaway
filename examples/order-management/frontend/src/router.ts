import { createRouter, createWebHistory } from 'vue-router';
import OrderForm from './pages/OrderForm.vue';
import OrderList from './pages/OrderList.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/orders', component: OrderList },
    { path: '/orders/new', component: OrderForm },
  ],
});
