package com.meridian.catalog;

import com.meridian.access.AccessRuleService;
import com.meridian.access.AccessRuleService.AccessState;
import com.meridian.common.ApiException;
import com.meridian.rbac.ContextService;
import com.meridian.rbac.PermissionService;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Ai được xem NỘI DUNG HỌC của một khóa (video, phụ đề, tài liệu bài tập về nhà, câu hỏi chèn trong video,
 * lồng tiếng, danh sách đề): người đã được ghi danh, hoặc người phụ trách khóa (course:manage hoặc
 * report:viewlive tại context của khóa — quản trị viên, giáo viên, quản lý, quản lý chi nhánh).
 *
 * <p>Trang giới thiệu khóa (tiêu đề, mô tả, mục tiêu, tên các buổi) vẫn công khai để quảng bá; chỉ phần nội
 * dung học bị khóa. Học viên không tự ghi danh được nữa — chỉ quản trị viên hoặc giáo viên ghi danh.
 *
 * <p>Chạy trong transaction chỉ đọc: buổi học trỏ tới khóa học dạng lazy, và open-in-view đang tắt — không có
 * transaction thì đọc context của khóa (để xét quyền nhân sự) sẽ lỗi LazyInitializationException.
 */
@Component
@Transactional(readOnly = true)
public class CourseAccessGuard {

    public static final String NOT_ENROLLED =
            "Bạn cần được giáo viên hoặc quản trị viên ghi danh vào khóa học này để xem nội dung.";

    private final EnrollmentRepository enrollmentRepository;
    private final CourseRepository courseRepository;
    private final CourseSectionRepository sectionRepository;
    private final PermissionService permissionService;
    private final ContextService contextService;
    private final AccessRuleService accessRules;

    public CourseAccessGuard(EnrollmentRepository enrollmentRepository, CourseRepository courseRepository,
            CourseSectionRepository sectionRepository, PermissionService permissionService,
            ContextService contextService, AccessRuleService accessRules) {
        this.accessRules = accessRules;
        this.enrollmentRepository = enrollmentRepository;
        this.courseRepository = courseRepository;
        this.sectionRepository = sectionRepository;
        this.permissionService = permissionService;
        this.contextService = contextService;
    }

    public boolean canAccessContent(UUID userId, Course course) {
        if (userId == null || course == null) {
            return false;
        }
        if (enrollmentRepository.existsByUserIdAndCourseId(userId, course.getId())) {
            return true;
        }
        Long ctx = course.getContext() != null
                ? course.getContext().getId() : contextService.requireSystemContext().getId();
        return permissionService.hasCapability(userId, "course:manage", ctx)
                || permissionService.hasCapability(userId, "report:viewlive", ctx);
    }

    /** Người phụ trách khóa (sửa khóa hoặc xem báo cáo) — luôn vào được buổi / bài đang bị khóa theo điều kiện. */
    public boolean isStaff(UUID userId, Course course) {
        if (userId == null || course == null) {
            return false;
        }
        Long ctx = course.getContext() != null
                ? course.getContext().getId() : contextService.requireSystemContext().getId();
        return permissionService.hasCapability(userId, "course:manage", ctx)
                || permissionService.hasCapability(userId, "report:viewlive", ctx);
    }

    public boolean isStaff(UUID userId, Long courseId) {
        return courseRepository.findById(courseId).map(c -> isStaff(userId, c)).orElse(false);
    }

    /** Người được sửa khóa (course:manage tại context của khóa) — thấy cả buổi học đang ẩn để chỉnh sửa. */
    public boolean canManage(UUID userId, Long courseId) {
        if (userId == null) {
            return false;
        }
        return courseRepository.findById(courseId).map(c -> permissionService.hasCapability(userId, "course:manage",
                c.getContext() != null ? c.getContext().getId() : contextService.requireSystemContext().getId()))
                .orElse(false);
    }

    public boolean canAccessContent(UUID userId, Long courseId) {
        return courseRepository.findById(courseId).map(c -> canAccessContent(userId, c)).orElse(false);
    }

    public void requireCourseAccess(UUID userId, Long courseId) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy khóa học"));
        if (!canAccessContent(userId, course)) {
            throw ApiException.forbidden(NOT_ENROLLED);
        }
    }

    public void requireSectionAccess(UUID userId, Long sectionId) {
        CourseSection section = sectionRepository.findById(sectionId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy buổi học"));
        if (!canAccessContent(userId, section.getCourse())) {
            throw ApiException.forbidden(NOT_ENROLLED);
        }
        if (section.getAccessRules() != null && !isStaff(userId, section.getCourse())) {
            AccessState st = accessRules.forUser(userId).evaluate(section.getAccessRules());
            if (st.locked()) {
                throw ApiException.forbidden("Buổi học này đang khóa: " + String.join("; ", st.reasons()));
            }
        }
    }

    /**
     * Áp điều kiện mở/khóa lên danh sách buổi cho người xem: người sửa khóa thấy nguyên (kèm JSON điều kiện), người
     * phụ trách khác thấy hết nhưng không kèm JSON, học viên: buổi "ẩn khi khóa" bị bỏ, buổi đang khóa mất video.
     */
    public java.util.List<com.meridian.catalog.dto.SectionDto> applySectionAccess(UUID viewer, Long courseId,
            java.util.List<com.meridian.catalog.dto.SectionDto> sections) {
        if (canManage(viewer, courseId)) {
            return sections;
        }
        if (isStaff(viewer, courseId)) {
            return sections.stream().map(com.meridian.catalog.dto.SectionDto::withoutRules).toList();
        }
        AccessRuleService.Evaluator ev = accessRules.forUser(viewer);
        return sections.stream()
                .map(s -> {
                    AccessState st = ev.evaluate(s.accessRules());
                    return st.hidden() ? null : s.withAccess(st);
                })
                .filter(java.util.Objects::nonNull)
                .toList();
    }
}
