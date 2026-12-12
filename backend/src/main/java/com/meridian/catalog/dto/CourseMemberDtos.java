package com.meridian.catalog.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import java.util.List;
import java.util.UUID;

/** Thành viên đã ghi danh 1 khóa học + vai trò của họ TRONG khóa đó (không phải vai trò hệ thống). */
public final class CourseMemberDtos {

    private CourseMemberDtos() {
    }

    /**
     * @param courseRole "student" (mặc định — chưa gán vai trò riêng trong khóa) hoặc "teacher" (giáo viên của
     *                   riêng khóa này: có quyền quản lý/chấm khóa này dù vai trò hệ thống là học viên).
     */
    public record CourseMember(UUID userId, Long enrollmentId, String courseRole, List<String> classNames) {
    }

    /** Thao tác hàng loạt trên các dòng đã tick trong bảng học viên của khóa. */
    public record BulkMembers(@NotEmpty(message = "Chưa chọn tài khoản nào") List<UUID> userIds, String role) {
    }

    /** Số tài khoản đã đổi / bỏ qua (không còn ghi danh khóa). */
    public record BulkResult(int done, int skipped) {
    }

    public record SetCourseRole(@NotBlank(message = "Thiếu vai trò") String role) {
    }
}
