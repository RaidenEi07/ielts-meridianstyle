package com.meridian.catalog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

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
import com.meridian.user.User;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/** Vai trò trong khóa + gỡ ghi danh từ bảng "Học viên đăng ký". */
@ExtendWith(MockitoExtension.class)
class CourseMemberServiceTest {

    @Mock private CourseRepository courseRepository;
    @Mock private EnrollmentRepository enrollmentRepository;
    @Mock private RoleRepository roleRepository;
    @Mock private RoleAssignmentRepository roleAssignmentRepository;
    @Mock private PermissionService permissionService;
    @Mock private ContextService contextService;
    @Mock private SchoolClassMemberRepository classMemberRepository;

    private CourseMemberService service;
    private final UUID admin = UUID.randomUUID();
    private final UUID member = UUID.randomUUID();
    private Context ctx;
    private Course course;
    private Enrollment enrollment;

    @BeforeEach
    void setUp() {
        service = new CourseMemberService(courseRepository, enrollmentRepository, roleRepository,
                roleAssignmentRepository, permissionService, contextService, classMemberRepository);
        ctx = new Context();
        ctx.setId(341L);
        course = new Course();
        course.setId(15L);
        course.setContext(ctx);
        User u = new User();
        u.setId(member);
        enrollment = new Enrollment();
        enrollment.setId(31L);
        enrollment.setUser(u);
        enrollment.setCourse(course);
    }

    private Role role(String shortname) {
        Role r = new Role();
        r.setShortname(shortname);
        return r;
    }

    private RoleAssignment assignment(String shortname) {
        RoleAssignment ra = new RoleAssignment();
        ra.setUser(enrollment.getUser());
        ra.setRole(role(shortname));
        ra.setContext(ctx);
        return ra;
    }

    @Test
    void list_defaultsToStudent_andReadsTeacherAtCourseContext() {
        UUID other = UUID.randomUUID();
        User otherUser = new User();
        otherUser.setId(other);
        Enrollment e2 = new Enrollment();
        e2.setId(32L);
        e2.setUser(otherUser);
        when(courseRepository.findById(15L)).thenReturn(Optional.of(course));
        when(enrollmentRepository.findByCourseId(15L)).thenReturn(List.of(enrollment, e2));
        when(roleAssignmentRepository.findByContextIdWithRole(341L)).thenReturn(List.of(assignment("teacher")));

        List<CourseMember> members = service.list(admin, 15L);

        assertThat(members).containsExactlyInAnyOrder(
                new CourseMember(member, 31L, "teacher", List.of()),
                new CourseMember(other, 32L, "student", List.of()));
        verify(permissionService).requireCapability(admin, "report:viewlive", 341L);
    }

    @Test
    void setRole_teacher_replacesOldCourseRoleAndAssignsAtCourseContext() {
        RoleAssignment oldStudent = assignment("student");
        when(courseRepository.findById(15L)).thenReturn(Optional.of(course));
        when(enrollmentRepository.findByUserIdAndCourseId(member, 15L)).thenReturn(Optional.of(enrollment));
        when(roleAssignmentRepository.findByUserIdAndContextId(member, 341L)).thenReturn(List.of(oldStudent));
        when(roleRepository.findByShortname("teacher")).thenReturn(Optional.of(role("teacher")));

        CourseMember result = service.setRole(admin, 15L, member, "Teacher");

        assertThat(result.courseRole()).isEqualTo("teacher");
        verify(permissionService).requireSystemCapability(admin, "role:assign");
        verify(roleAssignmentRepository).delete(oldStudent);
        ArgumentCaptor<RoleAssignment> saved = ArgumentCaptor.forClass(RoleAssignment.class);
        verify(roleAssignmentRepository).save(saved.capture());
        assertThat(saved.getValue().getRole().getShortname()).isEqualTo("teacher");
        assertThat(saved.getValue().getContext().getId()).isEqualTo(341L);
    }

    @Test
    void setRole_student_onlyRemovesCourseTeacherRole() {
        RoleAssignment oldTeacher = assignment("teacher");
        when(courseRepository.findById(15L)).thenReturn(Optional.of(course));
        when(enrollmentRepository.findByUserIdAndCourseId(member, 15L)).thenReturn(Optional.of(enrollment));
        when(roleAssignmentRepository.findByUserIdAndContextId(member, 341L)).thenReturn(List.of(oldTeacher));

        service.setRole(admin, 15L, member, "student");

        verify(roleAssignmentRepository).delete(oldTeacher);
        verify(roleAssignmentRepository, never()).save(any());
    }

    @Test
    void setRole_rejectsUnknownRole_andNotEnrolled() {
        assertThatThrownBy(() -> service.setRole(admin, 15L, member, "admin"))
                .isInstanceOf(ApiException.class);
        when(courseRepository.findById(15L)).thenReturn(Optional.of(course));
        when(enrollmentRepository.findByUserIdAndCourseId(member, 15L)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.setRole(admin, 15L, member, "teacher"))
                .isInstanceOf(ApiException.class);
        verify(roleAssignmentRepository, never()).save(any());
    }

    @Test
    void setRole_needsRoleAssignCapability() {
        doThrow(ApiException.forbidden("no")).when(permissionService)
                .requireSystemCapability(admin, "role:assign");
        assertThatThrownBy(() -> service.setRole(admin, 15L, member, "teacher"))
                .isInstanceOf(ApiException.class);
        verify(roleAssignmentRepository, never()).save(any());
    }

    @Test
    void remove_deletesEnrollmentAndCourseRoles() {
        List<RoleAssignment> courseRoles = List.of(assignment("teacher"));
        when(courseRepository.findById(15L)).thenReturn(Optional.of(course));
        when(enrollmentRepository.findByUserIdAndCourseId(member, 15L)).thenReturn(Optional.of(enrollment));
        when(roleAssignmentRepository.findByUserIdAndContextId(member, 341L)).thenReturn(courseRoles);

        service.remove(admin, 15L, member);

        verify(permissionService).requireSystemCapability(admin, "enrollment:manage");
        verify(roleAssignmentRepository).deleteAll(courseRoles);
        verify(enrollmentRepository).delete(enrollment);
    }

    @Test
    void listIncludesEachMembersClassNames() {
        when(courseRepository.findById(15L)).thenReturn(Optional.of(course));
        when(enrollmentRepository.findByCourseId(15L)).thenReturn(List.of(enrollment));
        when(roleAssignmentRepository.findByContextIdWithRole(341L)).thenReturn(List.of());
        when(classMemberRepository.findClassNamesByUserIds(List.of(member)))
                .thenReturn(List.of(new Object[] {member, "Lớp 10A"}, new Object[] {member, "Lớp tối"}));

        List<CourseMember> list = service.list(admin, 15L);

        assertThat(list).singleElement().satisfies(m -> {
            assertThat(m.courseRole()).isEqualTo("student");
            assertThat(m.classNames()).containsExactly("Lớp 10A", "Lớp tối");
        });
    }

    @Test
    void removeBulkSkipsAccountsNoLongerEnrolled() {
        UUID gone = UUID.randomUUID();
        when(courseRepository.findById(15L)).thenReturn(Optional.of(course));
        when(enrollmentRepository.findByUserIdAndCourseId(member, 15L)).thenReturn(Optional.of(enrollment));
        when(enrollmentRepository.findByUserIdAndCourseId(gone, 15L)).thenReturn(Optional.empty());
        when(roleAssignmentRepository.findByUserIdAndContextId(member, 341L)).thenReturn(List.of());

        BulkResult r = service.removeBulk(admin, 15L, List.of(member, gone, member));

        assertThat(r.done()).isEqualTo(1);
        assertThat(r.skipped()).isEqualTo(1);
        verify(enrollmentRepository).delete(enrollment);
    }

    @Test
    void setRoleBulkNeedsRoleAssign() {
        doThrow(ApiException.forbidden("x")).when(permissionService).requireSystemCapability(admin, "role:assign");

        assertThatThrownBy(() -> service.setRoleBulk(admin, 15L, List.of(member), "teacher"))
                .isInstanceOf(ApiException.class);
        verify(roleAssignmentRepository, never()).save(any());
    }
}
