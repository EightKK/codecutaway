package example.lot.adapter.out;

import example.lot.Lot;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** JPA によるロットの操作。 */
public interface LotRepository extends JpaRepository<Lot, String> {

    List<Lot> findByStatus(String status);

    @Modifying
    @Query("update Lot l set l.quantity = l.quantity - :used where l.lotNo = :lotNo and l.quantity >= :used")
    int consume(@Param("lotNo") String lotNo, @Param("used") int used);
}
