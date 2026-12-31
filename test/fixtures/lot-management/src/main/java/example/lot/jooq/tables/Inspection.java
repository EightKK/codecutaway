package example.lot.jooq.tables;

import org.jooq.Name;
import org.jooq.Record;
import org.jooq.TableField;
import org.jooq.impl.DSL;
import org.jooq.impl.SQLDataType;
import org.jooq.impl.TableImpl;

/** jOOQ が生成するクラスと同じ形のテーブルの定義。 */
public class Inspection extends TableImpl<Record> {

    public static final Inspection INSPECTION = new Inspection();

    public final TableField<Record, Long> INSPECTION_ID =
            createField(DSL.name("inspection_id"), SQLDataType.BIGINT.nullable(false), this, "");
    public final TableField<Record, String> LOT_NO =
            createField(DSL.name("lot_no"), SQLDataType.VARCHAR(20).nullable(false), this, "");
    public final TableField<Record, String> RESULT =
            createField(DSL.name("result"), SQLDataType.VARCHAR(10).nullable(false), this, "");

    public Inspection() {
        this(DSL.name("inspection"));
    }

    private Inspection(Name alias) {
        super(alias, null);
    }
}
