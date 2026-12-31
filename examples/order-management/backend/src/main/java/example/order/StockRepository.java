package example.order;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** 在庫の SQL。 */
@Repository
public class StockRepository {

    private final JdbcTemplate jdbc;

    public StockRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** 在庫が足りる場合だけ、在庫数を減らす。更新した行数を返す。 */
    public int decrease(String productCode, int quantity) {
        return jdbc.update("""
                UPDATE stock
                   SET quantity = quantity - ?
                 WHERE product_code = ?
                   AND quantity >= ?
                """, quantity, productCode, quantity);
    }
}
