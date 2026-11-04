package com.meridian.quiz;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface QuizAttemptRepository extends JpaRepository<QuizAttempt, Long> {

    List<QuizAttempt> findByQuizIdAndUserIdOrderByAttemptNumberDesc(Long quizId, UUID userId);

    List<QuizAttempt> findByQuizIdOrderByStartedAtDesc(Long quizId);

    List<QuizAttempt> findByUserIdOrderByStartedAtDesc(UUID userId);

    long countByQuizIdAndUserId(Long quizId, UUID userId);

    List<QuizAttempt> findByQuizIdIn(List<Long> quizIds);

    /**
     * Lượt còn "đang làm" nhưng đã quá hạn nộp trước mốc {@code before}. Bỏ qua lượt thuộc đề / buổi / khóa đã
     * xóa: chấm chúng phải đọc khóa đã xóa (EntityNotFoundException) — trên server thật có 2 lượt như vậy, làm
     * tác vụ định kỳ ghi cảnh báo lặp lại mỗi 5 phút.
     */
    @Query("select a.id from QuizAttempt a join a.quiz q join q.section s join s.course c"
            + " where a.status = com.meridian.quiz.AttemptStatus.IN_PROGRESS"
            + " and a.deadlineAt is not null and a.deadlineAt < :before"
            + " and q.deletedAt is null and s.deletedAt is null and c.deletedAt is null")
    List<Long> findExpiredInProgressIds(@Param("before") Instant before);
}
