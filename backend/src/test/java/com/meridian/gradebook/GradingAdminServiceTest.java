package com.meridian.gradebook;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.meridian.gradebook.dto.GradeAnswerRequest;
import com.meridian.question.QuestionService;
import com.meridian.quiz.AttemptService;
import com.meridian.quiz.Quiz;
import com.meridian.quiz.QuizAttempt;
import com.meridian.quiz.QuizAttemptAnswer;
import com.meridian.quiz.QuizAttemptAnswerRepository;
import com.meridian.quiz.QuizAttemptRepository;
import com.meridian.quiz.QuizQuestion;
import com.meridian.quiz.QuizQuestionRepository;
import com.meridian.rbac.Context;
import com.meridian.rbac.ContextService;
import com.meridian.rbac.PermissionService;
import com.meridian.user.UserRepository;
import java.math.BigDecimal;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class GradingAdminServiceTest {

    private final QuizAttemptAnswerRepository answerRepository = mock(QuizAttemptAnswerRepository.class);
    private final QuizAttemptRepository attemptRepository = mock(QuizAttemptRepository.class);
    private final QuizQuestionRepository quizQuestionRepository = mock(QuizQuestionRepository.class);
    private final GradeHistoryRepository historyRepository = mock(GradeHistoryRepository.class);
    private final GradingAdminService service = new GradingAdminService(answerRepository, attemptRepository,
            quizQuestionRepository, historyRepository, mock(PermissionService.class), mock(ContextService.class),
            mock(AttemptService.class), mock(QuestionService.class), mock(AnswerDisplayService.class),
            mock(UserRepository.class));

    private final UUID teacher = UUID.randomUUID();
    private QuizAttemptAnswer answer;

    @BeforeEach
    void setUp() {
        Context ctx = new Context();
        ctx.setId(9L);
        Quiz quiz = new Quiz();
        quiz.setId(1L);
        quiz.setContext(ctx);
        QuizAttempt attempt = new QuizAttempt();
        attempt.setId(5L);
        attempt.setQuiz(quiz);
        when(attemptRepository.findById(5L)).thenReturn(Optional.of(attempt));

        answer = new QuizAttemptAnswer();
        answer.setId(50L);
        answer.setAttemptId(5L);
        answer.setQuizQuestionId(500L);
        answer.setAwardedMark(null);
        when(answerRepository.findById(50L)).thenReturn(Optional.of(answer));

        QuizQuestion qq = new QuizQuestion();
        qq.setId(500L);
        qq.setMark(new BigDecimal("9"));
        when(quizQuestionRepository.findById(500L)).thenReturn(Optional.of(qq));
    }

    @Test
    void gradingStoresFeedbackOnAnswer_andLogsWhoChangedWhat() {
        service.gradeAnswer(teacher, 5L, 50L,
                new GradeAnswerRequest(new BigDecimal("6.5"), null, "  Good ideas, weak grammar.  "));

        assertThat(answer.getAwardedMark()).isEqualByComparingTo("6.5");
        assertThat(answer.getFeedback()).isEqualTo("Good ideas, weak grammar.");
        ArgumentCaptor<GradeHistory> log = ArgumentCaptor.forClass(GradeHistory.class);
        verify(historyRepository).save(log.capture());
        assertThat(log.getValue().getChangedBy()).isEqualTo(teacher);
        assertThat(log.getValue().getOldMark()).isNull();
        assertThat(log.getValue().getNewMark()).isEqualByComparingTo("6.5");
        assertThat(log.getValue().getReason()).isEqualTo("Good ideas, weak grammar.");
    }

    @Test
    void nullFeedbackKeepsOldComment_emptyFeedbackClearsIt() {
        answer.setFeedback("Old comment");
        service.gradeAnswer(teacher, 5L, 50L, new GradeAnswerRequest(new BigDecimal("7"), null, null));
        assertThat(answer.getFeedback()).isEqualTo("Old comment");

        service.gradeAnswer(teacher, 5L, 50L, new GradeAnswerRequest(new BigDecimal("7"), null, ""));
        assertThat(answer.getFeedback()).isNull();
        verify(answerRepository, org.mockito.Mockito.times(2)).save(any());
    }
}
