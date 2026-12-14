package com.meridian.gradebook.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;

/**
 * Chấm/sửa điểm 1 câu trả lời. {@code feedback} = nhận xét cho học viên (lưu vào câu trả lời, học viên thấy khi
 * xem lại; null = giữ nguyên nhận xét cũ, chuỗi rỗng = xóa nhận xét). {@code reason} = ghi chú cũ, chỉ ghi vào
 * nhật ký — giữ lại cho client cũ.
 */
public record GradeAnswerRequest(
        @NotNull(message = "awardedMark là bắt buộc") BigDecimal awardedMark,
        @Size(max = 2000, message = "Ghi chú tối đa 2000 ký tự") String reason,
        @Size(max = 5000, message = "Nhận xét tối đa 5000 ký tự") String feedback) {
}
