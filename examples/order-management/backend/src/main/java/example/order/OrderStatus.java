package example.order;

/** 受注の状態。 */
public final class OrderStatus {

    public static final String RECEIVED = "RECEIVED";
    public static final String SHIPPED = "SHIPPED";
    public static final String CANCELLED = "CANCELLED";

    private OrderStatus() {
    }
}
