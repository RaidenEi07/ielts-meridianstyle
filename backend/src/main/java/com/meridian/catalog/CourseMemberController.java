package com.meridian.catalog;

import com.meridian.catalog.dto.CourseMemberDtos.BulkMembers;
import com.meridian.catalog.dto.CourseMemberDtos.BulkResult;
import com.meridian.catalog.dto.CourseMemberDtos.CourseMember;
import com.meridian.catalog.dto.CourseMemberDtos.SetCourseRole;
import com.meridian.security.CurrentUserProvider;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Thành viên của 1 khóa (bảng "Học viên đăng ký" trong trang Học viên &amp; điểm số). */
@RestController
@RequestMapping("/api/courses/{courseId}/members")
public class CourseMemberController {

    private final CourseMemberService service;
    private final CurrentUserProvider currentUser;

    public CourseMemberController(CourseMemberService service, CurrentUserProvider currentUser) {
        this.service = service;
        this.currentUser = currentUser;
    }

    @GetMapping
    public List<CourseMember> list(@PathVariable Long courseId) {
        return service.list(currentUser.require().id(), courseId);
    }

    @PostMapping("/bulk-role")
    public BulkResult setRoleBulk(@PathVariable Long courseId, @Valid @RequestBody BulkMembers req) {
        return service.setRoleBulk(currentUser.require().id(), courseId, req.userIds(), req.role());
    }

    @PostMapping("/bulk-remove")
    public BulkResult removeBulk(@PathVariable Long courseId, @Valid @RequestBody BulkMembers req) {
        return service.removeBulk(currentUser.require().id(), courseId, req.userIds());
    }

    @PutMapping("/{userId}/role")
    public CourseMember setRole(@PathVariable Long courseId, @PathVariable UUID userId,
            @Valid @RequestBody SetCourseRole req) {
        return service.setRole(currentUser.require().id(), courseId, userId, req.role());
    }

    @DeleteMapping("/{userId}")
    public ResponseEntity<Void> remove(@PathVariable Long courseId, @PathVariable UUID userId) {
        service.remove(currentUser.require().id(), courseId, userId);
        return ResponseEntity.noContent().build();
    }
}
