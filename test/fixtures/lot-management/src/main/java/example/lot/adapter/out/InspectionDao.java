package example.lot.adapter.out;

import static example.lot.jooq.tables.Inspection.INSPECTION;

import org.jooq.DSLContext;
import org.springframework.stereotype.Repository;

/** jOOQ による検査実績の操作。 */
@Repository
public class InspectionDao {

    private final DSLContext dsl;

    public InspectionDao(DSLContext dsl) {
        this.dsl = dsl;
    }

    /** 検査実績を登録する。 */
    public void insert(long inspectionId, String lotNo, String result) {
        dsl.insertInto(INSPECTION)
                .set(INSPECTION.INSPECTION_ID, inspectionId)
                .set(INSPECTION.LOT_NO, lotNo)
                .set(INSPECTION.RESULT, result)
                .execute();
    }

    /** ロットの検査実績を削除する。 */
    public void deleteByLot(String lotNo) {
        dsl.deleteFrom(INSPECTION).where(INSPECTION.LOT_NO.eq(lotNo)).execute();
    }
}
