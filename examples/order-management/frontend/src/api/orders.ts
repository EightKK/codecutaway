import axios from 'axios';

const http = axios.create({ baseURL: '/api' });

export interface OrderRow {
  orderId: number;
  customerName: string;
  productName: string;
  quantity: number;
  amount: number;
  status: string;
}

export interface OrderRequest {
  customerName: string;
  productCode: string;
  quantity: number;
}

/** 受注を検索する。 */
export async function searchOrders(status?: string): Promise<OrderRow[]> {
  const { data } = await http.get<OrderRow[]>('/orders', { params: { status } });
  return data;
}

/** 受注を登録する。 */
export async function registerOrder(request: OrderRequest): Promise<void> {
  await http.post('/orders', request);
}

/** 受注を出荷する。 */
export async function shipOrder(orderId: number): Promise<void> {
  await http.post(`/orders/${orderId}/ship`);
}

/** 受注を取り消す。 */
export async function cancelOrder(orderId: number): Promise<void> {
  await http.post(`/orders/${orderId}/cancel`);
}
