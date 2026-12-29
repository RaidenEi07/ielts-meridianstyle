package com.meridian.question.dto;

import tools.jackson.databind.JsonNode;

/** Gom các DTO cấu phần con của câu hỏi (dùng cho cả request và response). */
public final class QuestionParts {

    private QuestionParts() {
    }

    /** Multiple Choice / True-False-Not Given. */
    public record Option(
            Long id, String content, boolean correct, String feedback, int sortOrder) {
        public Option withoutId() {
            return new Option(null, content, correct, feedback, sortOrder);
        }
    }

    /** Matching. */
    public record MatchingPair(
            Long id, String leftItem, String rightItem, int sortOrder,
            String leftImageUrl, String rightImageUrl) {
        public MatchingPair withoutId() {
            return new MatchingPair(null, leftItem, rightItem, sortOrder, leftImageUrl, rightImageUrl);
        }
    }

    /** Drag & drop (text/marker): target = số placeholder hoặc nhãn zone. */
    public record DragItem(
            Long id, String content, String correctTarget, int sortOrder) {
        public DragItem withoutId() {
            return new DragItem(null, content, correctTarget, sortOrder);
        }
    }

    /** Drag & drop markers: vùng thả trên ảnh. */
    public record DragZone(
            Long id, String label, int x, int y, int width, int height, int sortOrder) {
        public DragZone withoutId() {
            return new DragZone(null, label, x, y, width, height, sortOrder);
        }
    }

    /** Cloze: một ô trả lời. */
    public record ClozeSubAnswer(
            Long id,
            int subIndex,
            String subType,
            JsonNode acceptedAnswers,
            JsonNode options,
            int sortOrder,
            boolean caseSensitive) {
        public ClozeSubAnswer withoutId() {
            return new ClozeSubAnswer(null, subIndex, subType, acceptedAnswers, options, sortOrder, caseSensitive);
        }
    }

    /** Grid Matching: cột dùng chung cho mọi hàng. description = đoạn chú
     * giải riêng cho cột này (vd "The alone condition"), hiện trong bảng chú
     * giải SAU lưới chấm điểm — null/rỗng = không có mô tả. */
    public record GridColumn(Long id, String label, String description, int sortOrder) {
        public GridColumn withoutId() {
            return new GridColumn(null, label, description, sortOrder);
        }
    }

    /** Grid Matching: một hàng — đúng khi khớp correctColumnLabel. */
    public record GridRow(Long id, String rowText, String correctColumnLabel, int sortOrder) {
        public GridRow withoutId() {
            return new GridRow(null, rowText, correctColumnLabel, sortOrder);
        }
    }
}
