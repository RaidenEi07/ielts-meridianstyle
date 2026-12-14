package com.meridian.quiz.dto;

import com.meridian.catalog.CourseAudienceGroup;
import java.math.BigDecimal;
import java.util.List;

/** Các DTO phản hồi cho quản lý quiz. */
public final class QuizDtos {

    private QuizDtos() {
    }

    public record QuizDto(
            Long id,
            Long sectionId,
            Long courseId,
            String title,
            String intro,
            Integer timeLimitSeconds,
            int maxAttempts,
            boolean shuffleQuestions,
            boolean antiCheatEnabled,
            int maxViolations,
            BigDecimal passMark,
            String status,
            Long contextId,
            long questionCount,
            String examTemplateCode,
            CourseAudienceGroup audienceGroup,
            boolean allowReviewAfterSubmit,
            boolean audioControlsEnabled,
            /** Điều kiện mở/khóa (JSON) — chỉ trả cho người sửa được khóa. */
            @com.fasterxml.jackson.annotation.JsonRawValue String accessRules,
            /** Kết quả xét điều kiện (gồm cả điều kiện của buổi học) cho học viên đang xem. */
            boolean locked,
            java.util.List<String> lockReasons,
            java.time.Instant closesAt,
            boolean blockBrowserFind) {

        public QuizDto withAccess(com.meridian.access.AccessRuleService.AccessState st) {
            return new QuizDto(id, sectionId, courseId, title, intro, timeLimitSeconds, maxAttempts,
                    shuffleQuestions, antiCheatEnabled, maxViolations, passMark, status, contextId, questionCount,
                    examTemplateCode, audienceGroup, allowReviewAfterSubmit, audioControlsEnabled, null,
                    st.locked(), st.reasons(), st.closesAt(), blockBrowserFind);
        }
    }

    public record QuizQuestionDto(
            Long quizQuestionId,
            Long questionId,
            String type,
            String name,
            BigDecimal mark,
            Long pageId,
            int sortOrder,
            String groupIntro) {
    }

    public record QuizPageDto(Long id, int pageNumber, String partLabel, Long passageId) {
    }

    /** Chi tiết quiz cho giáo viên (kèm câu hỏi + page). */
    public record QuizDetailDto(
            QuizDto quiz,
            List<QuizPageDto> pages,
            List<QuizQuestionDto> questions) {
    }
}
