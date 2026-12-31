package example.order;

/** 受注の登録内容。 */
public record OrderRequest(String customerName, String productCode, int quantity) {
}
