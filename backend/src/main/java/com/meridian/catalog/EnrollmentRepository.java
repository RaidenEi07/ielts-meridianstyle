package com.meridian.catalog;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface EnrollmentRepository extends JpaRepository<Enrollment, Long> {

    boolean existsByUserIdAndCourseId(UUID userId, Long courseId);

    Optional<Enrollment> findByUserIdAndCourseId(UUID userId, Long courseId);

    /**
     * Ghi danh của một học viên, BỎ QUA khóa đã xóa (xóa mềm). Course có @SQLRestriction nên đọc
     * e.getCourse() của khóa đã xóa sẽ ném EntityNotFoundException — trước đây làm hỏng "Khóa học của tôi",
     * gợi ý khóa học và trang chi tiết tài khoản ngay khi admin xóa một khóa còn học viên.
     */
    @Query("select e from Enrollment e join fetch e.course c"
            + " where e.user.id = :userId and c.deletedAt is null order by e.enrolledAt desc")
    List<Enrollment> findByUserIdOrderByEnrolledAtDesc(@Param("userId") UUID userId);

    long countByCourseId(Long courseId);

    List<Enrollment> findByCourseId(Long courseId);

    /** Số ghi danh của các khóa còn tồn tại. */
    @Query("select count(e) from Enrollment e join e.course c where c.deletedAt is null")
    long countInLiveCourses();

    /** Tổng học phí theo giá hiện tại của các khóa còn tồn tại (tính trong CSDL, không tải từng ghi danh). */
    @Query("select coalesce(sum(c.price), 0) from Enrollment e join e.course c where c.deletedAt is null")
    BigDecimal sumPriceOfLiveCourses();

    /** [ngày ghi danh, giá khóa] từ một mốc — để vẽ biểu đồ 6 tháng gần nhất. */
    @Query("select e.enrolledAt, c.price from Enrollment e join e.course c"
            + " where c.deletedAt is null and e.enrolledAt >= :since")
    List<Object[]> enrolledAtAndPriceSince(@Param("since") Instant since);
}
