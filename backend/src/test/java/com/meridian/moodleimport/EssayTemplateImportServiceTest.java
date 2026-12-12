package com.meridian.moodleimport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.meridian.catalog.Course;
import com.meridian.catalog.CourseRepository;
import com.meridian.catalog.CourseSection;
import com.meridian.catalog.CourseSectionRepository;
import com.meridian.common.ApiException;
import com.meridian.moodleimport.dto.EssayTemplateImportDtos.Item;
import com.meridian.moodleimport.dto.EssayTemplateImportDtos.Result;
import com.meridian.question.Question;
import com.meridian.question.QuestionRepository;
import com.meridian.question.QuestionType;
import com.meridian.quiz.Quiz;
import com.meridian.quiz.QuizPageRepository;
import com.meridian.quiz.QuizQuestion;
import com.meridian.quiz.QuizQuestionRepository;
import com.meridian.quiz.QuizRepository;
import com.meridian.rbac.Context;
import com.meridian.rbac.ContextService;
import com.meridian.rbac.PermissionService;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import tools.jackson.databind.json.JsonMapper;

/** Khớp chương → quiz → thứ tự câu Essay; đề lệch thì bỏ qua; áp dụng giữ các cài đặt khác của câu. */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class EssayTemplateImportServiceTest {

    @Mock private CourseRepository courseRepository;
    @Mock private CourseSectionRepository sectionRepository;
    @Mock private QuizRepository quizRepository;
    @Mock private QuizPageRepository pageRepository;
    @Mock private QuizQuestionRepository quizQuestionRepository;
    @Mock private QuestionRepository questionRepository;
    @Mock private PermissionService permissionService;
    @Mock private ContextService contextService;

    private EssayTemplateImportService service;
    private final UUID admin = UUID.randomUUID();
    private Question first;
    private Question second;
    private Question otherUnit;

    @BeforeEach
    void setUp() {
        service = new EssayTemplateImportService(courseRepository, sectionRepository, quizRepository, pageRepository,
                quizQuestionRepository, questionRepository, permissionService, contextService,
                JsonMapper.builder().build());
        Context ctx = new Context();
        ctx.setId(341L);
        Course course = new Course();
        course.setId(15L);
        course.setContext(ctx);
        when(courseRepository.findById(15L)).thenReturn(Optional.of(course));

        CourseSection unit1 = section(1L, "UNIT 1_WRITING");
        CourseSection unit2 = section(2L, "UNIT 2_WRITING");
        when(sectionRepository.findByCourseIdOrderBySortOrderAscIdAsc(15L)).thenReturn(List.of(unit1, unit2));
        // Cả 2 chương đều có quiz "Homework" — phải chọn đúng quiz của UNIT 1 theo tên chương.
        Quiz hw1 = quiz(10L, "Homework", unit1);
        Quiz hw2 = quiz(20L, "Homework", unit2);
        when(quizRepository.findBySectionIdIn(any())).thenReturn(List.of(hw1, hw2));
        when(pageRepository.findByQuizIdOrderByPageNumberAsc(anyLong())).thenReturn(List.of());

        first = essay(100L, "<p>Write a complete essay.</p>", null);
        second = essay(101L, "<p>Describe the chart</p>", "{\"wordLimit\":150}");
        otherUnit = essay(200L, "<p>Write a complete essay.</p>", null);
        Question mc = new Question();
        mc.setId(150L);
        mc.setType(QuestionType.MULTIPLE_CHOICE);
        when(quizQuestionRepository.findByQuizIdOrderBySortOrderAscIdAsc(10L))
                .thenReturn(List.of(qq(1L, 10L, 100L, 0), qq(2L, 10L, 150L, 1), qq(3L, 10L, 101L, 2)));
        when(quizQuestionRepository.findByQuizIdOrderBySortOrderAscIdAsc(20L)).thenReturn(List.of(qq(4L, 20L, 200L, 0)));
        when(questionRepository.findAllById(any())).thenReturn(List.of(first, second, otherUnit, mc));
        when(questionRepository.findById(100L)).thenReturn(Optional.of(first));
        when(questionRepository.findById(101L)).thenReturn(Optional.of(second));
    }

    @Test
    void matchesBySectionQuizAndEssayOrder_thenApplyKeepsOtherSettings() {
        Result preview = service.plan(admin, 15L, MoodleBackupParser.parse(MoodleBackupParserTest.files()));

        assertThat(preview.withTemplate()).isEqualTo(2);
        assertThat(preview.toUpdate()).isEqualTo(2);
        assertThat(preview.items()).extracting(Item::questionId).containsExactly(100L, 101L);
        verify(questionRepository, never()).save(any());

        Result applied = service.apply(admin, 15L, preview.planId());

        assertThat(applied.applied()).isTrue();
        assertThat(first.getSettings()).contains("<table><tr><td>food: ...</td></tr></table>");
        assertThat(second.getSettings()).contains("\"wordLimit\":150").contains("<p>Line 1</p>");
        assertThat(otherUnit.getSettings()).isNull();
    }

    @Test
    void promptMismatchIsSkippedNotGuessed() {
        first.setStem("<p>A totally different writing prompt</p>");

        Result preview = service.plan(admin, 15L, MoodleBackupParser.parse(MoodleBackupParserTest.files()));

        assertThat(preview.items().get(0).status()).isEqualTo("UNSURE");
        assertThat(preview.items().get(0).questionId()).isNull();
        service.apply(admin, 15L, preview.planId());
        assertThat(first.getSettings()).isNull();
    }

    @Test
    void sameTemplateIsReportedAsAlreadyThere() {
        first.setSettings("{\"responseTemplate\":\"<table><tr><td>food: ...</td></tr></table>\"}");

        Result preview = service.plan(admin, 15L, MoodleBackupParser.parse(MoodleBackupParserTest.files()));

        assertThat(preview.items().get(0).status()).isEqualTo("SAME");
        assertThat(preview.same()).isEqualTo(1);
    }

    @Test
    void planBelongsToItsAuthor() {
        Result preview = service.plan(admin, 15L, MoodleBackupParser.parse(MoodleBackupParserTest.files()));

        assertThatThrownBy(() -> service.apply(UUID.randomUUID(), 15L, preview.planId()))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> service.apply(admin, 15L, "nope")).isInstanceOf(ApiException.class);
    }

    @Test
    void promptCheckToleratesEditsButNotADifferentQuestion() {
        String moodle = EssayTemplateImportService.norm("Homework 2: Write the introduction to these following topics. "
                + "Today food travels thousands of miles from the farm to the consumer.");
        assertThat(EssayTemplateImportService.stemAgrees(moodle,
                EssayTemplateImportService.norm("<p>Today food travels thousands of miles from the farm to the consumer.</p>")))
                .isTrue();
        assertThat(EssayTemplateImportService.stemAgrees(moodle, "")).isTrue();
        assertThat(EssayTemplateImportService.stemAgrees(moodle,
                EssayTemplateImportService.norm("Describe the chart about unemployment in Ireland"))).isFalse();
    }

    private static CourseSection section(Long id, String title) {
        CourseSection s = new CourseSection();
        s.setId(id);
        s.setTitle(title);
        return s;
    }

    private static Quiz quiz(Long id, String title, CourseSection section) {
        Quiz q = new Quiz();
        q.setId(id);
        q.setTitle(title);
        q.setSection(section);
        return q;
    }

    private static Question essay(Long id, String stem, String settings) {
        Question q = new Question();
        q.setId(id);
        q.setType(QuestionType.ESSAY);
        q.setStem(stem);
        q.setSettings(settings);
        return q;
    }

    private static QuizQuestion qq(Long id, Long quizId, Long questionId, int sort) {
        QuizQuestion qq = new QuizQuestion();
        qq.setId(id);
        qq.setQuizId(quizId);
        qq.setQuestionId(questionId);
        qq.setSortOrder(sort);
        return qq;
    }
}
