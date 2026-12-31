package example.lot;

import java.util.List;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseBody;

@Controller
public class LotController {

    private final LotService service;

    public LotController(LotService service) {
        this.service = service;
    }

    /** ロット一覧の画面を表示する。 */
    @GetMapping("/lots")
    public String page() {
        return "lots";
    }

    @GetMapping("/api/lots")
    @ResponseBody
    public List<Lot> search(@RequestParam String status) {
        return service.search(status);
    }

    @PostMapping("/api/lots/{lotNo}/inspect")
    @ResponseBody
    public void inspect(@PathVariable String lotNo, @RequestParam long inspectionId, @RequestParam String result) {
        service.inspect(lotNo, inspectionId, result);
    }

    @PostMapping("/api/lots/{lotNo}/consume")
    @ResponseBody
    public void consume(@PathVariable String lotNo, @RequestParam int quantity) {
        service.consume(lotNo, quantity);
    }

    @DeleteMapping("/api/lots/{lotNo}/inspections")
    @ResponseBody
    public void clear(@PathVariable String lotNo) {
        service.clear(lotNo);
    }
}
