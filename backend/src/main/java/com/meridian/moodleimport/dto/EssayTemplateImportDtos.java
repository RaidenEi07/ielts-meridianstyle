package com.meridian.moodleimport.dto;

import java.util.List;

/** Nhập khung trả lời (Response template) cho câu Essay từ bản sao lưu Moodle (.mbz). */
public final class EssayTemplateImportDtos {

    private EssayTemplateImportDtos() {
    }

    /**
     * Một câu Essay CÓ khung trả lời trong tệp .mbz và kết quả khớp với câu trên web.
     *
     * @param status UPDATE (sẽ điền / đã điền khi applied), SAME (câu trên web đã có đúng khung này),
     *               UNSURE (tìm thấy nhưng không chắc là đúng câu — bỏ qua), NO_MATCH (không tìm thấy)
     */
    public record Item(String moodleSection, String moodleQuiz, String moodleQuestionName, Long questionId,
            String quizTitle, String status, String note, String templatePreview) {
    }

    /**
     * @param planId gửi lại ở bước "Áp dụng" (giữ 30 phút) — khỏi phải tải lại tệp .mbz lớn lần nữa
     */
    public record Result(String planId, boolean applied, int moodleEssays, int withTemplate, int toUpdate, int same,
            int unsure, int noMatch, List<Item> items) {
    }
}
