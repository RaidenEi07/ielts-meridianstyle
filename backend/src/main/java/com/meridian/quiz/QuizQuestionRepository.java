package com.meridian.quiz;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface QuizQuestionRepository extends JpaRepository<QuizQuestion, Long> {

    /**
     * Câu của 1 đề theo thứ tự — BỎ QUA câu đã bị xóa (mềm) khỏi ngân hàng: trước đây 1 câu như vậy làm hỏng cả đề
     * (trang làm bài, chấm, sổ điểm, xuất file đều 404 khi đọc câu đó). Giờ đã chặn xóa câu đang dùng, đây là lớp
     * dự phòng cho dữ liệu cũ.
     */
    @Query("select qq from QuizQuestion qq where qq.quizId = :quizId and exists"
            + " (select 1 from Question q where q.id = qq.questionId and q.deletedAt is null)"
            + " order by qq.sortOrder asc, qq.id asc")
    List<QuizQuestion> findByQuizIdOrderBySortOrderAscIdAsc(@Param("quizId") Long quizId);

    boolean existsByQuizIdAndQuestionId(Long quizId, Long questionId);

    Optional<QuizQuestion> findByQuizIdAndQuestionId(Long quizId, Long questionId);

    long countByQuizId(Long quizId);

    List<QuizQuestion> findByPageId(Long pageId);
}
