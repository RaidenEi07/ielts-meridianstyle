package com.meridian.quiz.dto;

import com.meridian.question.Audience;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import tools.jackson.databind.JsonNode;

/** DTO cho luồng làm bài (player) và quản lý lượt làm (teacher). */
public final class AttemptDtos {

    private AttemptDtos() {
    }

    /** Lựa chọn hiển thị cho thí sinh — KHÔNG kèm cờ đáp án đúng. */
    public record PlayerOption(Long id, String content) {
    }

    /** Cặp Matching hiển thị cho thí sinh — chỉ có vế trái, không kèm vế phải đúng. */
    public record PlayerMatchingPair(Long id, String leftItem, String leftImageUrl) {
    }

    /** Một lựa chọn trong pool vế phải (đã xáo trộn) — value dùng để so khớp khi chấm. */
    public record PlayerMatchingOption(String value, String imageUrl) {
    }

    /** Item kéo-thả hiển thị cho thí sinh — KHÔNG kèm target đúng. */
    public record PlayerDragItem(Long id, String content) {
    }

    /** Vùng thả trên ảnh — vị trí không phải bí mật, chỉ item->zone mới là đáp án. */
    public record PlayerDragZone(Long id, String label, int x, int y, int width, int height) {
    }

    /** Ô điền khuyết — kèm options (nếu SELECT), KHÔNG kèm acceptedAnswers. */
    public record PlayerClozeSubAnswer(Long id, int subIndex, String subType, JsonNode options) {
    }

    /** Cột dùng chung của câu hỏi Grid Matching. description = đoạn chú giải
     * hiện trong bảng chú giải SAU lưới (vd "The alone condition"). */
    public record PlayerGridColumn(String label, String description) {
    }

    /** Một hàng của Grid Matching — KHÔNG kèm cột đúng. */
    public record PlayerGridRow(Long id, String rowText) {
    }

    /** Câu hỏi cho thí sinh — đã loại bỏ mọi thông tin đáp án.
     * groupIntro: chỉ khác null ở câu hỏi ĐẦU TIÊN của 1 nhóm câu hỏi chia sẻ
     * chung 1 đoạn hướng dẫn (vd "Questions 14-19 / Do the following..." +
     * chú thích YES/NO/NOT GIVEN) — frontend gộp hiển thị các câu liên tiếp
     * cùng type MULTIPLE_CHOICE/TRUE_FALSE_NOT_GIVEN cho tới câu tiếp theo có
     * groupIntro riêng (hoặc hết trang) thành 1 khối dùng chung tiêu đề. */
    public record PlayerQuestion(
            Long quizQuestionId,
            Long questionId,
            String type,
            String name,
            String stem,
            BigDecimal mark,
            Long pageId,
            Long passageId,
            JsonNode settings,
            List<PlayerOption> options,
            List<PlayerMatchingPair> matchingPairs,
            List<PlayerMatchingOption> matchingRightPool,
            List<PlayerDragItem> dragItems,
            List<PlayerDragZone> dragZones,
            List<PlayerClozeSubAnswer> clozeSubAnswers,
            List<PlayerGridColumn> gridColumns,
            List<PlayerGridRow> gridRows,
            Audience audience,
            Integer correctAnswerCount,
            String groupIntro) {
    }

    /** Một trang thi (Part) kèm passage/audio để render split-pane / listening. */
    public record PagePlayer(
            Long id,
            int pageNumber,
            String partLabel,
            Long passageId,
            String passageTitle,
            String passageKind,
            String passageContent,
            String passageAudioUrl) {
    }

    /** Toàn bộ trạng thái lượt làm cho thí sinh. */
    public record AttemptPlayer(
            Long attemptId,
            Long quizId,
            String quizTitle,
            String status,
            Instant startedAt,
            Instant deadlineAt,
            Integer timeLimitSeconds,
            boolean antiCheatEnabled,
            int maxViolations,
            int violations,
            String examTemplateCode,
            boolean audioControlsEnabled,
            boolean blockBrowserFind,
            List<PagePlayer> pages,
            List<PlayerQuestion> questions,
            Map<Long, JsonNode> savedAnswers) {
    }

    /**
     * explanation/answerParagraphIndex/answerParagraphHtml chỉ populate ở kết quả
     * SAU KHI nộp bài ({@link com.meridian.quiz.AttemptService#buildResult}) —
     * KHÔNG bao giờ xuất hiện ở {@link PlayerQuestion} trong lúc đang làm bài.
     */
    public record GradedItem(
            Long quizQuestionId,
            String type,
            String name,
            BigDecimal mark,
            BigDecimal awardedMark,
            Boolean correct,
            String explanation,
            Integer answerParagraphIndex,
            String answerParagraphHtml,
            List<String> correctAnswerLines,
            String groupIntro,
            /** ID các lựa chọn ĐÚNG (MULTIPLE_CHOICE/TRUE_FALSE_NOT_GIVEN) — để
             * tô màu ngay tại đúng vị trí lựa chọn đó lúc xem lại, thay vì chỉ
             * liệt kê text "Đáp án đúng" tách rời bên dưới. Rỗng với mọi dạng
             * câu hỏi khác (Cloze/Matching/Kéo-thả/Lưới vẫn chỉ có text). */
            List<Long> correctOptionIds,
            /** subIndex (dạng chuỗi, khớp key JSON của response.subs) -> ô
             * trống đó điền đúng hay sai — chỉ có với CLOZE, để tô màu ngay
             * tại từng ô trống lúc xem lại thay vì chỉ hiện điểm tổng cả câu.
             * Rỗng với mọi dạng câu hỏi khác. */
            java.util.Map<String, Boolean> clozeSubCorrect,
            /** Kéo-thả vào câu (DRAG_DROP_TEXT): nhãn ô trống -> ô đó đặt đúng hay sai — để tô màu từng ô lúc xem lại
             * (vd từng ô tiêu đề Matching Headings trong bài đọc). Rỗng với mọi dạng câu hỏi khác. */
            java.util.Map<String, Boolean> dragSlotCorrect,
            /** Nhận xét của giáo viên cho câu này (chấm tay / sửa điểm), null nếu chưa có. */
            String feedback) {
    }

    public record AttemptResult(
            Long attemptId,
            String status,
            BigDecimal rawScore,
            BigDecimal maxScore,
            BigDecimal bandScore,
            int violations,
            Instant submittedAt,
            List<GradedItem> breakdown) {
    }

    /** Tóm tắt lượt làm cho giáo viên. */
    public record AttemptSummary(
            Long id,
            UUID userId,
            int attemptNumber,
            String status,
            Instant startedAt,
            Instant submittedAt,
            BigDecimal rawScore,
            BigDecimal maxScore,
            BigDecimal bandScore,
            int violations,
            Long quizId,
            String quizTitle,
            Long courseId,
            String courseTitle,
            boolean allowReviewAfterSubmit) {
    }

    public record LogDto(Long id, String eventType, String detail, Instant createdAt) {
    }

    /** Phản hồi khi log sự kiện anti-cheat. */
    public record ViolationResult(int violations, boolean autoSubmitted) {
    }
}
