package com.meridian.catalog;

import com.meridian.catalog.dto.CourseMemberDtos.BulkResult;
import com.meridian.catalog.dto.CourseMemberDtos.CourseMember;
import com.meridian.classroom.SchoolClassMemberRepository;
import com.meridian.common.ApiException;
import com.meridian.rbac.Context;
import com.meridian.rbac.ContextService;
import com.meridian.rbac.PermissionService;
import com.meridian.rbac.Role;
import com.meridian.rbac.RoleAssignment;
import com.meridian.rbac.RoleAssignmentRepository;
import com.meridian.rbac.RoleRepository;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Quản lý thành viên ngay trong bảng "Học viên đăng ký" của 1 khóa: xem/đổi vai trò TRONG khóa và gỡ ghi danh.
 *
 * <p>Vai trò trong khóa = role gán tại context COURSE của khóa đó (giống Moodle), độc lập với vai trò hệ thống.
 * Chưa gán gì = "student". "teacher" tại khóa cho người đó quyền của giáo viên (quản lý, chấm, xem báo cáo) chỉ
 * trong khóa này — vì vậy đổi vai trò cần 'role:assign' (admin), không chỉ 'enrollment:manage' (quản lý / quản lý
 * chi nhánh vốn không được sửa nội dung khóa).
 */
@Service
public class CourseMemberService {

    static final String ROLE_STUDENT = "student";
    static final String ROLE_TEACHER = "teacher";
    private static final Set<String> COURSE_ROLES = Set.of(ROLE_STUDENT, ROLE_TEACHER);

    private final CourseRepository courseRepository;
    private final EnrollmentRepository enrollmentRepository;
    private final RoleRepository roleRepository;
    private final RoleAssignmentRepository roleAssignmentRepository;
    private final PermissionService permissionService;
    private final ContextService contextService;
    private final SchoolClassMemberRepository classMemberRepository;

    public CourseMemberService(CourseRepository courseRepository, EnrollmentRepository enrollmentRepository,
            RoleRepository roleRepository, RoleAssignmentRepository roleAssignmentRepository,
            PermissionService permissionService, ContextService contextService,
            SchoolClassMemberRepository classMemberRepository) {
        this.classMemberRepository = classMemberRepository;
        this.courseRepository = courseRepository;
        this.enrollmentRepository = enrollmentRepository;
        this.roleRepository = roleRepository;
        this.roleAssignmentRepository = roleAssignmentRepository;
        this.permissionService = permissionService;
        this.contextService = contextService;
    }

    /** Ai xem được sổ điểm khóa (report:viewlive tại khóa) thì xem được vai trò trong khóa. */
    @Transactional(readOnly = true)
    public List<CourseMember> list(UUID actorId, Long courseId) {
        Course course = requireCourse(courseId);
        permissionService.requireCapability(actorId, "report:viewlive", contextIdOf(course));
        Map<UUID, String> roles = courseRoles(course);
        List<Enrollment> enrollments = enrollmentRepository.findByCourseId(courseId);
        Map<UUID, List<String>> classes = new HashMap<>();
        if (!enrollments.isEmpty()) {
            List<UUID> ids = enrollments.stream().map(e -> e.getUser().getId()).toList();
            for (Object[] row : classMemberRepository.findClassNamesByUserIds(ids)) {
                classes.computeIfAbsent((UUID) row[0], k -> new ArrayList<>()).add((String) row[1]);
            }
        }
        return enrollments.stream()
                .map(e -> new CourseMember(e.getUser().getId(), e.getId(),
                        roles.getOrDefault(e.getUser().getId(), ROLE_STUDENT),
                        classes.getOrDefault(e.getUser().getId(), List.of())))
                .toList();
    }

    /** Đổi vai trò trong khóa cho nhiều người cùng lúc (1 giao dịch); ai không còn ghi danh thì bỏ qua. */
    @Transactional
    public BulkResult setRoleBulk(UUID actorId, Long courseId, List<UUID> userIds, String role) {
        permissionService.requireSystemCapability(actorId, "role:assign");
        int done = 0;
        int skipped = 0;
        for (UUID userId : new LinkedHashSet<>(userIds)) {
            if (enrollmentRepository.findByUserIdAndCourseId(userId, courseId).isEmpty()) {
                skipped++;
                continue;
            }
            setRole(actorId, courseId, userId, role);
            done++;
        }
        return new BulkResult(done, skipped);
    }

    /** Xóa nhiều người khỏi khóa cùng lúc (1 giao dịch); ai không còn ghi danh thì bỏ qua. */
    @Transactional
    public BulkResult removeBulk(UUID actorId, Long courseId, List<UUID> userIds) {
        permissionService.requireSystemCapability(actorId, "enrollment:manage");
        int done = 0;
        int skipped = 0;
        for (UUID userId : new LinkedHashSet<>(userIds)) {
            if (enrollmentRepository.findByUserIdAndCourseId(userId, courseId).isEmpty()) {
                skipped++;
                continue;
            }
            remove(actorId, courseId, userId);
            done++;
        }
        return new BulkResult(done, skipped);
    }

    @Transactional
    public CourseMember setRole(UUID actorId, Long courseId, UUID userId, String role) {
        permissionService.requireSystemCapability(actorId, "role:assign");
        String wanted = role == null ? "" : role.trim().toLowerCase();
        if (!COURSE_ROLES.contains(wanted)) {
            throw ApiException.badRequest("Vai trò trong khóa chỉ được là Học viên hoặc Giáo viên");
        }
        Course course = requireCourse(courseId);
        Enrollment enrollment = requireEnrollment(userId, courseId);
        Context ctx = course.getContext();
        if (ctx == null) {
            throw ApiException.badRequest("Khóa học chưa có context phân quyền");
        }
        // Gỡ vai trò học viên/giáo viên cũ của người này TẠI khóa (không đụng vai trò hệ thống hay khóa khác).
        roleAssignmentRepository.findByUserIdAndContextId(userId, ctx.getId()).stream()
                .filter(ra -> COURSE_ROLES.contains(ra.getRole().getShortname()))
                .forEach(roleAssignmentRepository::delete);
        if (ROLE_TEACHER.equals(wanted)) {
            Role teacher = roleRepository.findByShortname(ROLE_TEACHER)
                    .orElseThrow(() -> ApiException.notFound("Không tìm thấy vai trò Giáo viên"));
            RoleAssignment ra = new RoleAssignment();
            ra.setUser(enrollment.getUser());
            ra.setRole(teacher);
            ra.setContext(ctx);
            roleAssignmentRepository.save(ra);
        }
        return new CourseMember(userId, enrollment.getId(), wanted, List.of());
    }

    /** Gỡ ghi danh + mọi vai trò gán riêng tại khóa (như Moodle: hủy ghi danh thì mất luôn vai trò trong khóa). */
    @Transactional
    public void remove(UUID actorId, Long courseId, UUID userId) {
        permissionService.requireSystemCapability(actorId, "enrollment:manage");
        Course course = requireCourse(courseId);
        Enrollment enrollment = requireEnrollment(userId, courseId);
        if (course.getContext() != null) {
            roleAssignmentRepository.deleteAll(
                    roleAssignmentRepository.findByUserIdAndContextId(userId, course.getContext().getId()));
        }
        enrollmentRepository.delete(enrollment);
    }

    private Map<UUID, String> courseRoles(Course course) {
        Map<UUID, String> roles = new HashMap<>();
        if (course.getContext() == null) {
            return roles;
        }
        for (RoleAssignment ra : roleAssignmentRepository.findByContextIdWithRole(course.getContext().getId())) {
            String shortname = ra.getRole().getShortname();
            if (ROLE_TEACHER.equals(shortname)) {
                roles.put(ra.getUser().getId(), ROLE_TEACHER);
            } else if (ROLE_STUDENT.equals(shortname)) {
                roles.putIfAbsent(ra.getUser().getId(), ROLE_STUDENT);
            }
        }
        return roles;
    }

    private Course requireCourse(Long courseId) {
        return courseRepository.findById(courseId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy khóa học"));
    }

    private Enrollment requireEnrollment(UUID userId, Long courseId) {
        return enrollmentRepository.findByUserIdAndCourseId(userId, courseId)
                .orElseThrow(() -> ApiException.notFound("Tài khoản này chưa ghi danh khóa học"));
    }

    private Long contextIdOf(Course course) {
        return course.getContext() == null
                ? contextService.requireSystemContext().getId()
                : course.getContext().getId();
    }
}
