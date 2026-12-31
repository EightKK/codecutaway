package example.order;

import java.math.BigDecimal;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 受注の登録・出荷・取消。 */
@Service
public class OrderService {

    private final OrderMapper orders;
    private final StockRepository stocks;

    public OrderService(OrderMapper orders, StockRepository stocks) {
        this.orders = orders;
        this.stocks = stocks;
    }

    /** 受注を検索する。 */
    @Transactional(readOnly = true)
    public List<OrderRow> search(String status) {
        return orders.search(status);
    }

    /** 単価と受注数から金額を計算し、受注を登録する。 */
    @Transactional
    public void register(OrderRequest request) {
        BigDecimal amount = amountOf(request);
        orders.insert(request.customerName(), request.productCode(), request.quantity(), amount,
                OrderStatus.RECEIVED);
    }

    /** 在庫を減らし、受注を出荷済みにする。 */
    @Transactional
    public void ship(long orderId) {
        String productCode = orders.findProductCode(orderId);
        int quantity = orders.findQuantity(orderId);
        if (stocks.decrease(productCode, quantity) == 0) {
            throw new IllegalStateException("在庫が不足しています。");
        }
        orders.updateShipped(orderId, OrderStatus.SHIPPED);
    }

    /** 受注済みの受注を取り消す。 */
    @Transactional
    public void cancel(long orderId) {
        orders.updateStatus(orderId, OrderStatus.RECEIVED, OrderStatus.CANCELLED);
    }

    private BigDecimal amountOf(OrderRequest request) {
        BigDecimal unitPrice = orders.findUnitPrice(request.productCode());
        return unitPrice.multiply(BigDecimal.valueOf(request.quantity()));
    }
}
