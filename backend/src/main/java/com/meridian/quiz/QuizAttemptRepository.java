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

    /** Lượt còn "đang làm" nhưng đã quá hạn nộp trước mốc {@code before}. */
    @Query("select a.id from QuizAttempt a where a.status = com.meridian.quiz.AttemptStatus.IN_PROGRESS"
            + " and a.deadlineAt is not null and a.deadlineAt < :before")
    List<Long> findExpiredInProgressIds(@Param("before") Instant before);
}
