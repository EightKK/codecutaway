package example.order;

import java.math.BigDecimal;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/** 受注の SQL。SQL は mapper/OrderMapper.xml にある。 */
@Mapper
public interface OrderMapper {

    List<OrderRow> search(@Param("status") String status);

    BigDecimal findUnitPrice(@Param("productCode") String productCode);

    String findProductCode(@Param("orderId") long orderId);

    int findQuantity(@Param("orderId") long orderId);

    int insert(@Param("customerName") String customerName, @Param("productCode") String productCode,
            @Param("quantity") int quantity, @Param("amount") BigDecimal amount, @Param("status") String status);

    int updateShipped(@Param("orderId") long orderId, @Param("status") String status);

    int updateStatus(@Param("orderId") long orderId, @Param("from") String from, @Param("to") String to);
}
