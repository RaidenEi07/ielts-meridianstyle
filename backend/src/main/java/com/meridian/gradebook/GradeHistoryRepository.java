package com.meridian.gradebook;

import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface GradeHistoryRepository extends JpaRepository<GradeHistory, Long> {

    List<GradeHistory> findByAttemptIdOrderByCreatedAtDesc(Long attemptId);

    /** Các lượt làm (trong danh sách) đã có giáo viên chấm/sửa điểm ít nhất 1 lần. */
    @Query("select distinct h.attemptId from GradeHistory h where h.attemptId in :ids")
    List<Long> findAttemptIdsWithHistory(@Param("ids") Collection<Long> ids);
}
