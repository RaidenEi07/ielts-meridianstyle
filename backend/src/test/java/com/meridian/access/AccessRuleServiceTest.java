package com.meridian.access;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.meridian.catalog.Course;
import com.meridian.catalog.CourseSection;
import com.meridian.classroom.SchoolClassMemberRepository;
import com.meridian.common.ApiException;
import com.meridian.quiz.AttemptStatus;
import com.meridian.quiz.Quiz;
import com.meridian.quiz.QuizAttempt;
import com.meridian.quiz.QuizAttemptRepository;
import com.meridian.quiz.QuizRepository;
import com.meridian.user.User;
import com.meridian.user.UserRepository;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

class AccessRuleServiceTest {

    private final ObjectMapper json = JsonMapper.builder().build();
    private final UserRepository users = mock(UserRepository.class);
    private final SchoolClassMemberRepository classes = mock(SchoolClassMemberRepository.class);
    private final QuizRepository quizzes = mock(QuizRepository.class);
    private final QuizAttemptRepository attempts = mock(QuizAttemptRepository.class);
    private AccessRuleService service;
    private final UUID uid = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        service = new AccessRuleService(json, users, classes, quizzes, attempts);
        User u = new User();
        u.setId(uid);
        u.setUsername("hv.an");
        u.setEmail("an@sunshine.edu.vn");
        u.setFullName("Nguyễn Văn An");
        when(users.findById(uid)).thenReturn(Optional.of(u));
        when(classes.findClassNamesByUserIds(any())).thenReturn(List.<Object[]>of(new Object[] {uid, "IELTS 6.5 K1"}));
        Course course = new Course();
        course.setId(5L);
        CourseSection section = new CourseSection();
        section.setCourse(course);
        Quiz a = new Quiz();
        a.setId(11L);
        a.setTitle("Reading 1");
        a.setSection(section);
        when(quizzes.findById(11L)).thenReturn(Optional.of(a));
        when(attempts.findByQuizIdAndUserIdOrderByAttemptNumberDesc(anyLong(), any())).thenReturn(List.of());
    }

    private String norm(String raw) {
        return service.normalize(json.readTree(raw), 5L, 99L);
    }

    private AccessRuleService.AccessState eval(String raw) {
        return service.forUser(uid).evaluate(norm(raw));
    }

    private void bestAttempt(String raw, String max) {
        QuizAttempt at = new QuizAttempt();
        at.setStatus(AttemptStatus.GRADED);
        at.setRawScore(new BigDecimal(raw));
        at.setMaxScore(new BigDecimal(max));
        when(attempts.findByQuizIdAndUserIdOrderByAttemptNumberDesc(eq(11L), eq(uid))).thenReturn(List.of(at));
    }

    @Test
    void emptyRulesMeanNoRestriction() {
        assertThat(norm("{\"match\":\"ALL\",\"conditions\":[]}")).isNull();
        assertThat(service.forUser(uid).evaluate(null).locked()).isFalse();
    }

    @Test
    void dateWindow_opensAndCloses() {
        Instant future = Instant.now().plus(2, ChronoUnit.DAYS);
        Instant past = Instant.now().minus(2, ChronoUnit.DAYS);
        var notYet = eval("{\"conditions\":[{\"type\":\"DATE_FROM\",\"at\":\"" + future + "\"}]}");
        assertThat(notYet.locked()).isTrue();
        assertThat(notYet.reasons().get(0)).startsWith("Mở từ ");

        var open = eval("{\"conditions\":[{\"type\":\"DATE_FROM\",\"at\":\"" + past + "\"},"
                + "{\"type\":\"DATE_UNTIL\",\"at\":\"" + future + "\"}]}");
        assertThat(open.locked()).isFalse();
        assertThat(open.closesAt()).isEqualTo(future);

        var closed = eval("{\"conditions\":[{\"type\":\"DATE_UNTIL\",\"at\":\"" + past + "\"}]}");
        assertThat(closed.locked()).isTrue();
        assertThat(closed.reasons().get(0)).startsWith("Đã đóng lúc ");
    }

    @Test
    void scoreOnPreviousQuiz_bestAttemptCounts() {
        String rule = "{\"conditions\":[{\"type\":\"SCORE\",\"quizId\":11,\"min\":6,\"unit\":\"POINTS\"}]}";
        var none = eval(rule);
        assertThat(none.locked()).isTrue();
        assertThat(none.reasons().get(0)).contains("Reading 1").contains("chưa làm");

        bestAttempt("5", "10");
        assertThat(eval(rule).reasons().get(0)).contains("5/10");

        bestAttempt("6", "10");
        assertThat(eval(rule).locked()).isFalse();

        bestAttempt("6", "10");
        assertThat(eval("{\"conditions\":[{\"type\":\"SCORE\",\"quizId\":11,\"min\":70,\"unit\":\"PERCENT\"}]}")
                .locked()).isTrue();
        assertThat(eval("{\"conditions\":[{\"type\":\"SCORE\",\"quizId\":11,\"max\":7,\"unit\":\"POINTS\"}]}")
                .locked()).isFalse();
    }

    @Test
    void userFields_emailClassName_caseInsensitive() {
        assertThat(eval("{\"conditions\":[{\"type\":\"USER\",\"field\":\"EMAIL\",\"op\":\"CONTAINS\","
                + "\"value\":\"@SUNSHINE\"}]}").locked()).isFalse();
        assertThat(eval("{\"conditions\":[{\"type\":\"USER\",\"field\":\"EMAIL\",\"op\":\"ENDS_WITH\","
                + "\"value\":\"@gmail.com\"}]}").locked()).isTrue();
        assertThat(eval("{\"conditions\":[{\"type\":\"USER\",\"field\":\"CLASS\",\"op\":\"EQUALS\","
                + "\"value\":\"ielts 6.5 k1\"}]}").locked()).isFalse();
        assertThat(eval("{\"conditions\":[{\"type\":\"USER\",\"field\":\"CLASS\",\"op\":\"NOT_CONTAINS\","
                + "\"value\":\"6.5\"}]}").locked()).isTrue();
        assertThat(eval("{\"conditions\":[{\"type\":\"USER\",\"field\":\"USERNAME\",\"op\":\"STARTS_WITH\","
                + "\"value\":\"hv.\"}]}").locked()).isFalse();
    }

    @Test
    void anyAndNestedGroups_combine() {
        Instant past = Instant.now().minus(1, ChronoUnit.DAYS);
        // (email chứa @gmail HOẶC lớp chứa 6.5) VÀ đã mở
        String rule = "{\"match\":\"ALL\",\"conditions\":["
                + "{\"type\":\"DATE_FROM\",\"at\":\"" + past + "\"},"
                + "{\"type\":\"GROUP\",\"match\":\"ANY\",\"conditions\":["
                + "{\"type\":\"USER\",\"field\":\"EMAIL\",\"op\":\"CONTAINS\",\"value\":\"@gmail\"},"
                + "{\"type\":\"USER\",\"field\":\"CLASS\",\"op\":\"CONTAINS\",\"value\":\"6.5\"}]}]}";
        assertThat(eval(rule).locked()).isFalse();

        String bothFail = "{\"match\":\"ANY\",\"conditions\":["
                + "{\"type\":\"USER\",\"field\":\"EMAIL\",\"op\":\"CONTAINS\",\"value\":\"@gmail\"},"
                + "{\"type\":\"QUIZ_DONE\",\"quizId\":11}]}";
        var st = eval(bothFail);
        assertThat(st.locked()).isTrue();
        assertThat(st.reasons().get(0)).startsWith("Cần thỏa một trong các điều kiện");
    }

    @Test
    void hideWhenLocked_onlyHidesWhileLocked() {
        Instant future = Instant.now().plus(1, ChronoUnit.DAYS);
        var st = eval("{\"hideWhenLocked\":true,\"conditions\":[{\"type\":\"DATE_FROM\",\"at\":\"" + future + "\"}]}");
        assertThat(st.hidden()).isTrue();
        var open = eval("{\"hideWhenLocked\":true,\"conditions\":[{\"type\":\"DATE_UNTIL\",\"at\":\"" + future + "\"}]}");
        assertThat(open.hidden()).isFalse();
    }

    @Test
    void anonymousViewerFailsUserConditions() {
        String rules = norm("{\"conditions\":[{\"type\":\"USER\",\"field\":\"EMAIL\",\"op\":\"CONTAINS\",\"value\":\"a\"}]}");
        assertThat(service.forUser(null).evaluate(rules).locked()).isTrue();
    }

    @Test
    void invalidInputIsRejected() {
        assertThatThrownBy(() -> norm("{\"conditions\":[{\"type\":\"SCORE\",\"quizId\":99,\"min\":5}]}"))
                .isInstanceOf(ApiException.class).hasMessageContaining("chính bài này");
        assertThatThrownBy(() -> norm("{\"conditions\":[{\"type\":\"SCORE\",\"quizId\":11}]}"))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> norm("{\"conditions\":[{\"type\":\"USER\",\"field\":\"EMAIL\",\"value\":\"\"}]}"))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> norm("{\"conditions\":[{\"type\":\"DATE_FROM\",\"at\":\"hôm qua\"}]}"))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> norm("{\"conditions\":[{\"type\":\"GROUP\",\"conditions\":["
                + "{\"type\":\"GROUP\",\"conditions\":[{\"type\":\"QUIZ_DONE\",\"quizId\":11}]}]}]}"))
                .isInstanceOf(ApiException.class);
        when(quizzes.findById(12L)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> norm("{\"conditions\":[{\"type\":\"QUIZ_DONE\",\"quizId\":12}]}"))
                .isInstanceOf(ApiException.class);
    }
}
