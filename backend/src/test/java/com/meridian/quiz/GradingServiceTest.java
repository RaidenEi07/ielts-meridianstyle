package com.meridian.quiz;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

import com.meridian.question.QuestionService;
import com.meridian.question.dto.QuestionDetailDto;
import com.meridian.question.dto.QuestionParts;
import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Kiểm tra tự chấm cho từng loại câu hỏi khách quan (all-or-nothing).
 * Essay không tự chấm (cần chấm tay).
 */
@ExtendWith(MockitoExtension.class)
class GradingServiceTest {

    @Mock
    private QuestionService questionService;

    private final ObjectMapper json = new ObjectMapper();
    private GradingService gradingService;

    private static final Long QID = 1L;

    private void stub(QuestionDetailDto dto) {
        gradingService = new GradingService(questionService);
        when(questionService.getQuestion(QID)).thenReturn(dto);
    }

    private QuestionDetailDto dto(String type, JsonNode settings,
            List<QuestionParts.Option> options, List<QuestionParts.MatchingPair> pairs,
            List<QuestionParts.DragItem> items, List<QuestionParts.ClozeSubAnswer> cloze) {
        return dto(type, settings, options, pairs, items, cloze, List.of());
    }

    private QuestionDetailDto dto(String type, JsonNode settings,
            List<QuestionParts.Option> options, List<QuestionParts.MatchingPair> pairs,
            List<QuestionParts.DragItem> items, List<QuestionParts.ClozeSubAnswer> cloze,
            List<QuestionParts.GridRow> gridRows) {
        return new QuestionDetailDto(QID, type, "Q", "stem", 1L, "cat", null, null, null, null,
                null, BigDecimal.ONE, settings, List.of(), options, pairs, items, List.of(), cloze,
                List.of(), gridRows, null);
    }

    @Test
    void multipleChoiceCorrectSelectionIsGraded() {
        var options = List.of(
                new QuestionParts.Option(10L, "China", true, null, 0),
                new QuestionParts.Option(11L, "Brazil", false, null, 1));
        stub(dto("MULTIPLE_CHOICE", null, options, null, null, null));

        var right = gradingService.grade(QID, json.readTree("{\"selectedOptionIds\":[10]}"));
        var wrong = gradingService.grade(QID, json.readTree("{\"selectedOptionIds\":[11]}"));

        assertThat(right.autoGraded()).isTrue();
        assertThat(right.correct()).isTrue();
        assertThat(wrong.correct()).isFalse();
    }

    @Test
    void trueFalseNotGivenSingleSelection() {
        var options = List.of(
                new QuestionParts.Option(20L, "True", true, null, 0),
                new QuestionParts.Option(21L, "False", false, null, 1),
                new QuestionParts.Option(22L, "Not Given", false, null, 2));
        stub(dto("TRUE_FALSE_NOT_GIVEN", null, options, null, null, null));

        var right = gradingService.grade(QID, json.readTree("{\"selectedOptionId\":20}"));
        var wrong = gradingService.grade(QID, json.readTree("{\"selectedOptionId\":21}"));

        assertThat(right.correct()).isTrue();
        assertThat(wrong.correct()).isFalse();
    }

    @Test
    void shortAnswerIsCaseInsensitiveByDefault() {
        JsonNode settings = json.readTree(
                "{\"acceptedAnswers\":[\"water\",\"leaves\"],\"caseSensitive\":false}");
        stub(dto("SHORT_ANSWER", settings, null, null, null, null));

        var right = gradingService.grade(QID, json.readTree("{\"text\":\"Water\"}"));
        var wrong = gradingService.grade(QID, json.readTree("{\"text\":\"tea\"}"));

        assertThat(right.correct()).isTrue();
        assertThat(wrong.correct()).isFalse();
    }

    @Test
    void matchingRequiresAllPairsCorrect() {
        var pairs = List.of(
                new QuestionParts.MatchingPair(1L, "Japan", "Green tea", 0, null, null),
                new QuestionParts.MatchingPair(2L, "England", "Black tea", 1, null, null));
        stub(dto("MATCHING", null, null, pairs, null, null));

        var allCorrect = gradingService.grade(QID,
                json.readTree("{\"matches\":{\"1\":\"Green tea\",\"2\":\"Black tea\"}}"));
        var oneWrong = gradingService.grade(QID,
                json.readTree("{\"matches\":{\"1\":\"Black tea\",\"2\":\"Black tea\"}}"));

        assertThat(allCorrect.correct()).isTrue();
        assertThat(oneWrong.correct()).isFalse();
    }

    @Test
    void clozeRequiresAllSubAnswersCorrect() {
        var subs = List.of(
                new QuestionParts.ClozeSubAnswer(1L, 1, "TEXT",
                        json.readTree("[\"Paris\"]"), null, 0, false),
                new QuestionParts.ClozeSubAnswer(2L, 2, "SELECT",
                        json.readTree("[\"a city\"]"), json.readTree("[\"a city\",\"a river\"]"), 1, false));
        stub(dto("CLOZE", null, null, null, null, subs));

        var right = gradingService.grade(QID,
                json.readTree("{\"subs\":{\"1\":\"Paris\",\"2\":\"a city\"}}"));
        var wrong = gradingService.grade(QID,
                json.readTree("{\"subs\":{\"1\":\"Paris\",\"2\":\"a river\"}}"));

        assertThat(right.correct()).isTrue();
        assertThat(wrong.correct()).isFalse();
    }

    @Test
    void clozePartialCreditGivesFractionalScore() {
        var subs = List.of(
                new QuestionParts.ClozeSubAnswer(1L, 1, "TEXT", json.readTree("[\"a\"]"), null, 0, false),
                new QuestionParts.ClozeSubAnswer(2L, 2, "TEXT", json.readTree("[\"b\"]"), null, 1, false),
                new QuestionParts.ClozeSubAnswer(3L, 3, "TEXT", json.readTree("[\"c\"]"), null, 2, false),
                new QuestionParts.ClozeSubAnswer(4L, 4, "TEXT", json.readTree("[\"d\"]"), null, 3, false));
        stub(dto("CLOZE", null, null, null, null, subs));

        var threeOfFour = gradingService.grade(QID,
                json.readTree("{\"subs\":{\"1\":\"a\",\"2\":\"b\",\"3\":\"c\",\"4\":\"WRONG\"}}"));

        assertThat(threeOfFour.correct()).isFalse();
        assertThat(threeOfFour.fraction()).isEqualByComparingTo(new BigDecimal("0.75"));
    }

    @Test
    void multipleChoiceWithTwoCorrectAnswersGivesPartialCredit() {
        var options = List.of(
                new QuestionParts.Option(10L, "Infoterra", true, null, 0),
                new QuestionParts.Option(11L, "RapidEye", true, null, 1),
                new QuestionParts.Option(12L, "Sevepi", false, null, 2));
        stub(dto("MULTIPLE_CHOICE", null, options, null, null, null));

        var oneOfTwo = gradingService.grade(QID, json.readTree("{\"selectedOptionIds\":[10]}"));
        var bothCorrect = gradingService.grade(QID, json.readTree("{\"selectedOptionIds\":[10,11]}"));
        var oneCorrectPlusWrong = gradingService.grade(QID, json.readTree("{\"selectedOptionIds\":[10,12]}"));

        assertThat(oneOfTwo.correct()).isFalse();
        assertThat(oneOfTwo.fraction()).isEqualByComparingTo(new BigDecimal("0.5"));
        assertThat(bothCorrect.correct()).isTrue();
        assertThat(bothCorrect.fraction()).isEqualByComparingTo(BigDecimal.ONE);
        assertThat(oneCorrectPlusWrong.fraction()).isEqualByComparingTo(new BigDecimal("0.5"));
    }

    @Test
    void multipleChoiceSingleAnswerSettingStaysAllOrNothingEvenWithTwoCorrectOptionsDeclared() {
        JsonNode settings = json.readTree("{\"singleAnswer\":true}");
        var options = List.of(
                new QuestionParts.Option(10L, "A", true, null, 0),
                new QuestionParts.Option(11L, "B", true, null, 1));
        stub(dto("MULTIPLE_CHOICE", settings, options, null, null, null));

        var partial = gradingService.grade(QID, json.readTree("{\"selectedOptionIds\":[10]}"));

        assertThat(partial.correct()).isFalse();
        assertThat(partial.fraction()).isEqualByComparingTo(BigDecimal.ZERO);
    }

    @Test
    void clozeCaseSensitivityIsPerSubAnswer() {
        var subs = List.of(
                new QuestionParts.ClozeSubAnswer(1L, 1, "TEXT",
                        json.readTree("[\"Paris\"]"), null, 0, true),
                new QuestionParts.ClozeSubAnswer(2L, 2, "TEXT",
                        json.readTree("[\"paris\"]"), null, 1, false));
        stub(dto("CLOZE", null, null, null, null, subs));

        var wrongCaseOnStrictSub = gradingService.grade(QID,
                json.readTree("{\"subs\":{\"1\":\"paris\",\"2\":\"paris\"}}"));
        var correctCaseOnStrictSub = gradingService.grade(QID,
                json.readTree("{\"subs\":{\"1\":\"Paris\",\"2\":\"PARIS\"}}"));

        assertThat(wrongCaseOnStrictSub.correct()).isFalse();
        assertThat(correctCaseOnStrictSub.correct()).isTrue();
    }

    @Test
    void dragDropTextRequiresAllItemsAtCorrectTarget() {
        var items = List.of(
                new QuestionParts.DragItem(101L, "Earth", "1", 0),
                new QuestionParts.DragItem(102L, "Sun", "2", 1));
        stub(dto("DRAG_DROP_TEXT", null, null, null, items, null));

        var right = gradingService.grade(QID,
                json.readTree("{\"placements\":{\"101\":\"1\",\"102\":\"2\"}}"));
        var wrong = gradingService.grade(QID,
                json.readTree("{\"placements\":{\"101\":\"2\",\"102\":\"1\"}}"));

        assertThat(right.correct()).isTrue();
        assertThat(wrong.correct()).isFalse();
    }

    @Test
    void dragSlotResultsMarkEachBlankRightOrWrong() {
        gradingService = new GradingService(questionService);
        var items = List.of(
                new QuestionParts.DragItem(101L, "Heading i", "A", 0),
                new QuestionParts.DragItem(102L, "Heading ii", "B", 1),
                new QuestionParts.DragItem(103L, "Heading iii", "C", 2),
                new QuestionParts.DragItem(104L, "Distractor", null, 3));
        var q = dto("DRAG_DROP_TEXT", null, null, null, items, null);

        // A đúng, B đặt mục gây nhiễu, C để trống.
        var res = gradingService.dragSlotResults(q,
                json.readTree("{\"placements\":{\"101\":\"A\",\"104\":\"B\"}}"));

        assertThat(res).containsEntry("A", true).containsEntry("B", false).containsEntry("C", false);
        assertThat(gradingService.dragSlotResults(q, null)).containsOnlyKeys("A", "B", "C")
                .doesNotContainValue(true);
    }

    @Test
    void gridMatchingRequiresAllRowsCorrect() {
        var rows = List.of(
                new QuestionParts.GridRow(1L, "Cat", "A", 0),
                new QuestionParts.GridRow(2L, "Dog", "B", 1));
        stub(dto("GRID_MATCHING", null, null, null, null, null, rows));

        var allCorrect = gradingService.grade(QID,
                json.readTree("{\"choices\":{\"1\":\"A\",\"2\":\"B\"}}"));
        var oneWrong = gradingService.grade(QID,
                json.readTree("{\"choices\":{\"1\":\"B\",\"2\":\"B\"}}"));

        assertThat(allCorrect.correct()).isTrue();
        assertThat(oneWrong.correct()).isFalse();
    }

    @Test
    void essayIsNeverAutoGraded() {
        stub(dto("ESSAY", null, null, null, null, null));

        var result = gradingService.grade(QID, json.readTree("{\"text\":\"my essay\"}"));

        assertThat(result.autoGraded()).isFalse();
        assertThat(result.correct()).isNull();
    }
}
