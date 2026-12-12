package com.meridian.moodleimport;

import com.meridian.moodleimport.dto.EssayTemplateImportDtos.Result;
import com.meridian.security.CurrentUserProvider;
import java.util.Map;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** Nhập khung trả lời Essay từ .mbz vào các câu đã có trong 1 khóa — xem trước rồi mới áp dụng. */
@RestController
@RequestMapping("/api/admin/courses/{courseId}/essay-templates")
public class EssayTemplateImportController {

    private final EssayTemplateImportService service;
    private final CurrentUserProvider currentUser;

    public EssayTemplateImportController(EssayTemplateImportService service, CurrentUserProvider currentUser) {
        this.service = service;
        this.currentUser = currentUser;
    }

    @PostMapping("/mbz-preview")
    public Result preview(@PathVariable Long courseId, @RequestParam("file") MultipartFile file) {
        return service.preview(currentUser.require().id(), courseId, file);
    }

    @PostMapping("/apply")
    public Result apply(@PathVariable Long courseId, @RequestBody Map<String, String> body) {
        return service.apply(currentUser.require().id(), courseId, body.get("planId"));
    }
}
