package example.lot;

import example.lot.adapter.out.InspectionDao;
import example.lot.adapter.out.LotRepository;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class LotService {

    private final LotRepository lots;
    private final InspectionDao inspections;

    public LotService(LotRepository lots, InspectionDao inspections) {
        this.lots = lots;
        this.inspections = inspections;
    }

    public List<Lot> search(String status) {
        return lots.findByStatus(status);
    }

    /** 検査結果を登録し、ロットの状態を変更する。 */
    @Transactional
    public void inspect(String lotNo, long inspectionId, String result) {
        inspections.insert(inspectionId, lotNo, result);
        Lot lot = lots.findById(lotNo).orElseThrow();
        // 保存の処理を呼び出さず、変更検知で更新する
        lot.setStatus("INSPECTED");
    }

    @Transactional
    public void consume(String lotNo, int quantity) {
        lots.consume(lotNo, quantity);
    }

    @Transactional
    public void clear(String lotNo) {
        inspections.deleteByLot(lotNo);
    }
}
