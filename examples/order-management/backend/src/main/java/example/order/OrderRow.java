package example.order;

import java.math.BigDecimal;

/** 受注一覧の1行。 */
public record OrderRow(long orderId, String customerName, String productName, int quantity, BigDecimal amount,
        String status) {
}
