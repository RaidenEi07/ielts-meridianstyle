package com.meridian.catalog.dto;

import com.meridian.access.AccessRuleService.AccessState;
import com.meridian.catalog.CourseSection;
import java.time.Instant;
import java.util.List;

/**
 * accessRules: điều kiện mở/khóa dạng JSON — chỉ trả cho người sửa được khóa. locked / lockReasons / closesAt: kết
 * quả xét điều kiện cho người đang xem (học viên); người phụ trách khóa luôn thấy locked=false.
 */
public record SectionDto(Long id, String title, int sortOrder, String videoUrl, String subtitleUrl,
        String shortDescription, boolean hidden, @com.fasterxml.jackson.annotation.JsonRawValue String accessRules, boolean locked, List<String> lockReasons,
        Instant closesAt) {

    public static SectionDto from(CourseSection s) {
        return new SectionDto(s.getId(), s.getTitle(), s.getSortOrder(), s.getVideoUrl(),
                s.getSubtitleUrl(), s.getShortDescription(), s.isHidden(), s.getAccessRules(), false, List.of(), null);
    }

    /** Chỉ phần đề cương (tên, mô tả ngắn) — dùng khi người xem chưa được ghi danh khóa này. */
    public SectionDto outline() {
        return new SectionDto(id, title, sortOrder, null, null, shortDescription, hidden, null, locked, lockReasons,
                closesAt);
    }

    /** Bỏ JSON điều kiện (có thể chứa mẫu email/lớp) với người không sửa được khóa. */
    public SectionDto withoutRules() {
        return new SectionDto(id, title, sortOrder, videoUrl, subtitleUrl, shortDescription, hidden, null, locked,
                lockReasons, closesAt);
    }

    /** Kết quả xét điều kiện cho học viên: đang khóa thì bỏ luôn video / phụ đề. */
    public SectionDto withAccess(AccessState st) {
        return new SectionDto(id, title, sortOrder, st.locked() ? null : videoUrl, st.locked() ? null : subtitleUrl,
                shortDescription, hidden, null, st.locked(), st.reasons(), st.closesAt());
    }
}
