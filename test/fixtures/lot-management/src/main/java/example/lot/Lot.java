package example.lot;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** ロットのエンティティ。 */
@Entity
@Table(name = "lot")
public class Lot {

    @Id
    @Column(name = "lot_no")
    private String lotNo;

    @Column(name = "item_code")
    private String itemCode;

    @Column(name = "status")
    private String status;

    @Column(name = "quantity")
    private int quantity;

    public String getLotNo() {
        return lotNo;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public int getQuantity() {
        return quantity;
    }
}
