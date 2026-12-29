package com.meridian.distribution;

import com.meridian.distribution.dto.CourseBundle;
import com.meridian.distribution.dto.CourseImportSummaryDto;
import java.util.ArrayList;
import java.util.List;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** Nhận khóa học được điều phối từ web tổng — xác thực bằng API key (xem {@link CourseImportApiKeyFilter}). */
@RestController
@RequestMapping("/api/catalog")
public class CourseImportController {

    private final CourseImportService service;
    private final MediaMirrorService mediaMirror;
    private final ObjectMapper json;

    public CourseImportController(CourseImportService service, MediaMirrorService mediaMirror, ObjectMapper json) {
        this.service = service;
        this.mediaMirror = mediaMirror;
        this.json = json;
    }

    /**
     * Nhận gói dưới dạng chuỗi thô để chép file audio/ảnh của web tổng về máy mình và đổi link
     * TRƯỚC khi đọc gói (xem {@link MediaMirrorService}); việc tải file nằm ngoài transaction nhập.
     */
    @PostMapping(value = "/import", consumes = MediaType.APPLICATION_JSON_VALUE)
    public CourseImportSummaryDto importCourse(@RequestBody String body) {
        JsonNode source = json.readTree(body).path("sourceUploadsBase");
        MediaMirrorService.Result media = mediaMirror.mirror(body,
                source.isString() ? source.asString() : null);
        CourseBundle.Manifest manifest = json.readValue(media.json(), CourseBundle.Manifest.class);
        CourseImportSummaryDto s = service.importCourse(manifest);
        List<String> warnings = new ArrayList<>(MediaMirrorService.describe(media));
        warnings.addAll(s.warnings());
        return new CourseImportSummaryDto(s.categoriesCreated(), s.categoriesReused(), s.courseCreated(),
                s.sectionsCreated(), s.sectionsReused(), s.quizzesCreated(), s.quizzesReused(),
                s.questionCategoriesCreated(), s.questionCategoriesReused(), s.passagesCreated(),
                s.passagesReused(), s.questionsCreated(), s.questionsReused(), s.questionsUpdated(), warnings);
    }
}
