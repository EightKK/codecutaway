package example.order;

import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 受注の API。 */
@RestController
@RequestMapping("/api/orders")
public class OrderController {

    private final OrderService service;

    public OrderController(OrderService service) {
        this.service = service;
    }

    /** 受注を検索する。 */
    @GetMapping
    public List<OrderRow> search(@RequestParam(required = false) String status) {
        return service.search(status);
    }

    /** 受注を登録する。 */
    @PostMapping
    public void register(@RequestBody OrderRequest request) {
        service.register(request);
    }

    /** 受注を出荷する。 */
    @PostMapping("/{orderId}/ship")
    public void ship(@PathVariable long orderId) {
        service.ship(orderId);
    }

    /** 受注を取り消す。 */
    @PostMapping("/{orderId}/cancel")
    public void cancel(@PathVariable long orderId) {
        service.cancel(orderId);
    }
}
