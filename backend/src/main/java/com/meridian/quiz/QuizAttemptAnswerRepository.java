package com.meridian.quiz;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface QuizAttemptAnswerRepository extends JpaRepository<QuizAttemptAnswer, Long> {

    List<QuizAttemptAnswer> findByAttemptId(Long attemptId);

    boolean existsByQuizQuestionId(Long quizQuestionId);

    List<QuizAttemptAnswer> findByAttemptIdIn(List<Long> attemptIds);

    /** Các lượt làm (trong danh sách) còn câu Tự luận đã viết nhưng chưa được chấm điểm. */
    @Query(value = """
            select distinct a.attempt_id from quiz_attempt_answers a
            join quiz_questions qq on qq.id = a.quiz_question_id
            join questions q on q.id = qq.question_id
            where q.type = 'ESSAY' and a.awarded_mark is null and a.attempt_id in (:ids)
            """, nativeQuery = true)
    List<Long> findAttemptIdsWithUngradedEssay(@Param("ids") Collection<Long> ids);

    Optional<QuizAttemptAnswer> findByAttemptIdAndQuizQuestionId(
            Long attemptId, Long quizQuestionId);
}
