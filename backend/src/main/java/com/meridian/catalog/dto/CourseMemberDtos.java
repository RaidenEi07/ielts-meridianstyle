package com.meridian.catalog.dto;

import jakarta.validation.constraints.NotBlank;
import java.util.UUID;

/** Thành viên đã ghi danh 1 khóa học + vai trò của họ TRONG khóa đó (không phải vai trò hệ thống). */
public final class CourseMemberDtos {

    private CourseMemberDtos() {
    }

    /**
     * @param courseRole "student" (mặc định — chưa gán vai trò riêng trong khóa) hoặc "teacher" (giáo viên của
     *                   riêng khóa này: có quyền quản lý/chấm khóa này dù vai trò hệ thống là học viên).
     */
    public record CourseMember(UUID userId, Long enrollmentId, String courseRole) {
    }

    public record SetCourseRole(@NotBlank(message = "Thiếu vai trò") String role) {
    }
}
