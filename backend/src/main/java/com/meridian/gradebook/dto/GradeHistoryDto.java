package com.meridian.gradebook.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

/** 1 dòng nhật ký chấm/sửa điểm: ai (tên + tên đăng nhập), lúc nào, câu nào, điểm cũ → mới, nhận xét. */
public record GradeHistoryDto(
        Long id, Long answerId, UUID changedBy, String changedByName, String changedByUsername,
        String questionName, BigDecimal oldMark, BigDecimal newMark, String reason, Instant createdAt) {
}
