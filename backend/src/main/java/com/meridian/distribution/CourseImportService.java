package com.meridian.distribution;

import com.meridian.catalog.Course;
import com.meridian.catalog.CourseCategory;
import com.meridian.catalog.CourseCategoryRepository;
import com.meridian.catalog.CourseRepository;
import com.meridian.catalog.CourseSection;
import com.meridian.catalog.CourseSectionRepository;
import com.meridian.catalog.CatalogService;
import com.meridian.catalog.CourseAudienceGroup;
import com.meridian.catalog.dto.CategoryDto;
import com.meridian.catalog.dto.CategoryRequests;
import com.meridian.catalog.dto.CourseDetailDto;
import com.meridian.catalog.dto.CourseRequests;
import com.meridian.catalog.dto.SectionDto;
import com.meridian.common.ApiException;
import com.meridian.distribution.dto.CourseBundle;
import com.meridian.distribution.dto.CourseImportSummaryDto;
import com.meridian.question.Passage;
import com.meridian.question.PassageRepository;
import com.meridian.question.Question;
import com.meridian.question.QuestionCategory;
import com.meridian.question.QuestionCategoryRepository;
import com.meridian.question.QuestionRepository;
import com.meridian.question.QuestionService;
import com.meridian.question.QuestionTaxonomyService;
import com.meridian.question.dto.PassageDto;
import com.meridian.question.dto.QuestionBankRequests;
import com.meridian.question.dto.QuestionCategoryDto;
import com.meridian.question.dto.QuestionDetailDto;
import com.meridian.question.dto.QuestionUpsertRequest;
import com.meridian.quiz.Quiz;
import com.meridian.quiz.QuizQuestion;
import com.meridian.quiz.QuizAttemptAnswerRepository;
import com.meridian.quiz.QuizQuestionRepository;
import com.meridian.quiz.QuizRepository;
import com.meridian.quiz.QuizService;
import com.meridian.quiz.dto.QuizDtos.QuizDetailDto;
import com.meridian.quiz.dto.QuizDtos.QuizPageDto;
import com.meridian.quiz.dto.QuizRequests;
import com.meridian.user.UserRepository;
import com.meridian.vocab.VocabCard;
import com.meridian.vocab.VocabCardRepository;
import com.meridian.vocab.VocabSet;
import com.meridian.vocab.VocabSetRepository;
import java.math.BigDecimal;
import java.util.Objects;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Nhận 1 khóa học được điều phối từ web tổng và tạo/cập nhật lại trên web con — tái sử dụng
 * theo tên/shortname ở mọi cấp (danh mục, khóa học, section, quiz, danh mục câu hỏi, passage,
 * câu hỏi) để gửi lại cùng 1 khóa học nhiều lần chỉ cập nhật thay vì tạo trùng. Toàn bộ việc
 * ghi DB đi qua đúng các service hiện có ({@link CatalogService}, {@link QuizService},
 * {@link QuestionService}, {@link QuestionTaxonomyService}) — không viết logic ghi DB riêng.
 *
 * <p>Các service đó đòi hỏi 1 UUID người dùng thật để kiểm tra quyền {@code course:manage}; vì
 * request này xác thực bằng API key (không có người dùng đăng nhập), ta mượn tài khoản admin
 * mặc định của chính deployment này làm actor — admin luôn có đủ quyền hệ thống theo đúng seed
 * RBAC dùng chung giữa web tổng/web con.
 */
@Service
public class CourseImportService {

    private final CourseCategoryRepository courseCategoryRepository;
    private final CourseRepository courseRepository;
    private final CourseSectionRepository sectionRepository;
    private final QuizRepository quizRepository;
    private final QuizQuestionRepository quizQuestionRepository;
    private final QuestionCategoryRepository questionCategoryRepository;
    private final PassageRepository passageRepository;
    private final QuestionRepository questionRepository;
    private final UserRepository userRepository;
    private final CatalogService catalogService;
    private final QuizService quizService;
    private final QuestionService questionService;
    private final QuestionTaxonomyService questionTaxonomyService;
    private final VocabSetRepository vocabSetRepository;
    private final VocabCardRepository vocabCardRepository;
    private final QuizAttemptAnswerRepository attemptAnswerRepository;
    private final Environment env;

    public CourseImportService(CourseCategoryRepository courseCategoryRepository,
            CourseRepository courseRepository, CourseSectionRepository sectionRepository,
            QuizRepository quizRepository, QuizQuestionRepository quizQuestionRepository,
            QuestionCategoryRepository questionCategoryRepository,
            PassageRepository passageRepository, QuestionRepository questionRepository,
            UserRepository userRepository, CatalogService catalogService, QuizService quizService,
            QuestionService questionService, QuestionTaxonomyService questionTaxonomyService,
            VocabSetRepository vocabSetRepository, VocabCardRepository vocabCardRepository,
            QuizAttemptAnswerRepository attemptAnswerRepository, Environment env) {
        this.courseCategoryRepository = courseCategoryRepository;
        this.courseRepository = courseRepository;
        this.sectionRepository = sectionRepository;
        this.quizRepository = quizRepository;
        this.quizQuestionRepository = quizQuestionRepository;
        this.questionCategoryRepository = questionCategoryRepository;
        this.passageRepository = passageRepository;
        this.questionRepository = questionRepository;
        this.userRepository = userRepository;
        this.catalogService = catalogService;
        this.quizService = quizService;
        this.questionService = questionService;
        this.questionTaxonomyService = questionTaxonomyService;
        this.vocabSetRepository = vocabSetRepository;
        this.vocabCardRepository = vocabCardRepository;
        this.attemptAnswerRepository = attemptAnswerRepository;
        this.env = env;
    }

    @Transactional
    public CourseImportSummaryDto importCourse(CourseBundle.Manifest manifest) {
        UUID actorId = resolveActorId();
        List<String> warnings = new ArrayList<>();

        boolean categoryReused;
        CourseCategory category;
        Optional<CourseCategory> existingCategory =
                courseCategoryRepository.findByNameIgnoreCase(manifest.category().name());
        if (existingCategory.isPresent()) {
            category = existingCategory.get();
            categoryReused = true;
        } else {
            CategoryDto created = catalogService.createCategory(actorId, new CategoryRequests.Create(
                    manifest.category().name(), null, manifest.category().description(),
                    manifest.category().examTemplateCode(),
                    parseAudienceGroup(manifest.category().audienceGroup())));
            category = courseCategoryRepository.findById(created.id()).orElseThrow();
            categoryReused = false;
        }

        CourseBundle.CourseInfoBundle cb = manifest.course();
        boolean courseCreated;
        Long courseId;
        Optional<Course> existingCourse = courseRepository.findByShortname(cb.shortname());
        if (existingCourse.isPresent()) {
            Course existing = existingCourse.get();
            courseId = existing.getId();
            // Bảo vệ nội dung khóa học đã bị sửa CỤC BỘ ở web con (vd giáo viên
            // tùy biến mô tả/giá riêng) — bỏ qua ghi đè, chỉ báo warning, thay vì
            // luôn áp bản mới nhất từ web tổng lên như trước (xem V48).
            if (existing.isLocallyModified()) {
                warnings.add("Khóa học \"" + cb.title()
                        + "\" đã bị sửa cục bộ ở web con — bỏ qua cập nhật nội dung khóa học từ web tổng để không ghi đè bản đã sửa.");
            } else {
                catalogService.updateCourse(actorId, courseId, new CourseRequests.UpdateCourse(
                        category.getId(), cb.title(), cb.summary(), cb.coverImageUrl(), cb.price(),
                        cb.status(), cb.descriptionHtml(), cb.objectives(), cb.prerequisites()));
                courseRepository.clearLocallyModified(courseId);
            }
            courseCreated = false;
        } else {
            CourseDetailDto created = catalogService.createCourse(actorId, new CourseRequests.CreateCourse(
                    category.getId(), cb.title(), cb.shortname(), cb.summary(), cb.coverImageUrl(),
                    cb.price(), cb.status(), cb.descriptionHtml(), cb.objectives(), cb.prerequisites()));
            courseId = created.id();
            // createCourse() tự làm 2 lượt save (tạo rồi gắn context riêng) —
            // lượt 2 đã có id nên bị @PreUpdate coi là "sửa", tự bật
            // locallyModified lên true dù đây là khóa học VỪA đồng bộ, chưa ai
            // đụng vào cục bộ. Tắt lại ngay cho đúng ý nghĩa của cờ này.
            courseRepository.clearLocallyModified(courseId);
            courseCreated = true;
        }

        // Danh mục cha phải được liệt kê trước danh mục con trong manifest (xem javadoc
        // CourseBundle.QuestionCategoryBundle), nên duyệt tuần tự là đủ để parentRef luôn
        // đã có trong map trước khi con của nó cần tra cứu. Tra cứu trùng tên đã tính luôn
        // theo đúng cha (không còn theo tên suông) để "Reading"/"Listening" ở các Mock test
        // khác nhau không bị nhầm lẫn.
        Map<String, Long> questionCategoryIdByRef = new HashMap<>();
        int qCategoriesCreated = 0;
        int qCategoriesReused = 0;
        for (CourseBundle.QuestionCategoryBundle qc : manifest.questionCategories()) {
            Long parentId = qc.parentRef() != null ? questionCategoryIdByRef.get(qc.parentRef()) : null;
            Optional<QuestionCategory> existing = parentId != null
                    ? questionCategoryRepository.findByNameIgnoreCaseAndParent_Id(qc.name(), parentId)
                    : questionCategoryRepository.findByNameIgnoreCaseAndParentIsNull(qc.name());
            if (existing.isPresent()) {
                questionCategoryIdByRef.put(qc.refId(), existing.get().getId());
                qCategoriesReused++;
            } else {
                QuestionCategoryDto created = questionTaxonomyService.createCategory(
                        new QuestionBankRequests.CreateCategory(qc.name(), parentId, qc.description(), null));
                questionCategoryIdByRef.put(qc.refId(), created.id());
                qCategoriesCreated++;
            }
        }

        Map<String, Long> passageIdByRef = new HashMap<>();
        int passagesCreated = 0;
        int passagesReused = 0;
        for (CourseBundle.PassageBundle pb : manifest.passages()) {
            QuestionBankRequests.UpsertPassage preq =
                    new QuestionBankRequests.UpsertPassage(pb.title(), pb.kind(), pb.content(), pb.audioUrl());
            // Nhận diện theo masterId (gói v3) — trước đây chỉ dò theo TIÊU ĐỀ nên các bài đọc
            // khác nhau cùng tên (vd 25 bài "Part 4") bị gộp vào 1 bài, và nội dung sửa bên web
            // tổng không bao giờ được cập nhật. Không có masterId khớp: chỉ dùng lại bài cùng
            // tiêu đề khi nội dung + audio GIỐNG HỆT, còn lại tạo bài mới (bài cũ bị gộp nhầm
            // vẫn nằm đó cho các lượt làm bài cũ, chỉ không còn được trang/câu hỏi nào trỏ tới).
            Passage match = pb.masterId() != null
                    ? passageRepository.findFirstByMasterPassageIdOrderByIdAsc(pb.masterId()).orElse(null)
                    : null;
            if (match == null) {
                match = passageRepository.findByTitleIgnoreCaseOrderByIdAsc(pb.title()).stream()
                        .filter(p -> (pb.masterId() == null || p.getMasterPassageId() == null)
                                && Objects.equals(p.getContent(), pb.content())
                                && Objects.equals(p.getAudioUrl(), pb.audioUrl())
                                && p.getKind().name().equalsIgnoreCase(pb.kind()))
                        .findFirst().orElse(null);
            }
            Long passageId;
            if (match != null) {
                boolean changed = !Objects.equals(match.getTitle(), pb.title())
                        || !Objects.equals(match.getContent(), pb.content())
                        || !Objects.equals(match.getAudioUrl(), pb.audioUrl())
                        || !match.getKind().name().equalsIgnoreCase(pb.kind());
                if (changed) {
                    questionTaxonomyService.updatePassage(match.getId(), preq);
                }
                passageId = match.getId();
                passagesReused++;
            } else {
                passageId = questionTaxonomyService.createPassage(preq).id();
                passagesCreated++;
            }
            if (pb.masterId() != null) {
                Passage entity = passageRepository.findById(passageId).orElseThrow();
                if (!pb.masterId().equals(entity.getMasterPassageId())) {
                    entity.setMasterPassageId(pb.masterId());
                    passageRepository.save(entity);
                }
            }
            passageIdByRef.put(pb.refId(), passageId);
        }

        Map<String, Long> questionIdByRef = new HashMap<>();
        int questionsCreated = 0;
        int questionsReused = 0;
        int questionsUpdated = 0;
        for (CourseBundle.QuestionBundle qb : manifest.questions()) {
            Long categoryId = qb.categoryRef() != null ? questionCategoryIdByRef.get(qb.categoryRef()) : null;
            if (categoryId == null) {
                warnings.add("Bỏ qua câu hỏi \"" + qb.name() + "\": thiếu danh mục câu hỏi");
                continue;
            }
            Long passageId = qb.passageRef() != null ? passageIdByRef.get(qb.passageRef()) : null;
            QuestionUpsertRequest req = new QuestionUpsertRequest(
                    categoryId, qb.type(), qb.name(), qb.stem(), passageId, qb.answerParagraphIndex(),
                    qb.explanation(), qb.defaultMark(), qb.settings(), qb.tags(), qb.options(),
                    qb.matchingPairs(), qb.dragItems(), qb.dragZones(), qb.clozeSubAnswers(),
                    qb.gridColumns(), qb.gridRows());

            // Nhận diện ưu tiên theo masterId (ổn định qua các lần gửi lại, kể
            // cả khi câu hỏi đã bị đổi tên bên web tổng — trước đây dò thuần
            // theo tên nên đổi tên bên web tổng làm lần gửi lại tạo bản trùng
            // thay vì cập nhật bản cũ). Với masterId đã khớp, cập nhật toàn bộ
            // nội dung để web con phản ánh đúng bản mới nhất bên web tổng —
            // TRỪ KHI câu hỏi đã bị sửa cục bộ ở web con từ lần đồng bộ trước
            // (isLocallyModified, xem V48), khi đó bỏ qua để không ghi đè mất
            // bản đã sửa.
            Optional<Question> byMaster = qb.masterId() != null
                    ? questionRepository.findByMasterQuestionId(qb.masterId())
                    : Optional.empty();
            if (byMaster.isPresent()) {
                Question existing = byMaster.get();
                if (existing.isLocallyModified()) {
                    warnings.add("Câu hỏi \"" + qb.name()
                            + "\" đã bị sửa cục bộ ở web con — bỏ qua cập nhật từ web tổng để không ghi đè bản đã sửa.");
                    questionIdByRef.put(qb.refId(), existing.getId());
                    continue;
                }
                if (sameContent(questionService.getQuestion(existing.getId()), req)) {
                    // Không đổi gì: không ghi lại (ghi lại sẽ tạo lại toàn bộ đáp án).
                    questionIdByRef.put(qb.refId(), existing.getId());
                    questionsReused++;
                    continue;
                }
                try {
                    QuestionDetailDto updated = questionService.updateQuestion(actorId, existing.getId(), req);
                    questionRepository.clearLocallyModified(updated.id());
                    questionIdByRef.put(qb.refId(), updated.id());
                    questionsUpdated++;
                } catch (ApiException e) {
                    warnings.add("Không cập nhật được câu hỏi \"" + qb.name() + "\": " + e.getMessage());
                    questionIdByRef.put(qb.refId(), existing.getId());
                }
                continue;
            }

            // Không có masterId khớp — dò theo tên (tương thích ngược với gói
            // định dạng v1, hoặc lần đầu gửi câu hỏi này). Nếu tìm thấy, gán
            // bù masterId ngay để lần gửi lại SAU nhận diện ổn định.
            // Chỉ ghép theo tên với câu CHƯA gắn masterId nào: 2 câu khác nhau bên web tổng
            // trùng tên trong cùng danh mục từng bị ghép chung vào 1 câu bên web con (câu sau
            // còn ghi đè masterId của câu trước), làm 1 quiz hiện nhầm câu của quiz khác.
            Optional<Question> byName = questionRepository
                    .findByCategoryIdAndNameIgnoreCaseOrderByIdAsc(categoryId, qb.name()).stream()
                    .filter(q -> qb.masterId() == null || q.getMasterQuestionId() == null)
                    .findFirst();
            if (byName.isPresent()) {
                if (qb.masterId() != null) {
                    Question entity = byName.get();
                    entity.setMasterQuestionId(qb.masterId());
                    questionRepository.save(entity);
                    // Chỉ đang GẮN masterId lần đầu (bookkeeping), không phải
                    // ai sửa nội dung cục bộ — không để save() ở trên (bị
                    // @PreUpdate coi là "sửa") làm lần resend SAU bị chặn oan.
                    questionRepository.clearLocallyModified(entity.getId());
                }
                questionIdByRef.put(qb.refId(), byName.get().getId());
                questionsReused++;
                continue;
            }

            try {
                QuestionDetailDto created = questionService.createQuestion(actorId, req);
                if (qb.masterId() != null) {
                    Question entity = questionRepository.findById(created.id()).orElseThrow();
                    entity.setMasterQuestionId(qb.masterId());
                    questionRepository.save(entity);
                    // save() ở trên đã có id nên bị @PreUpdate coi là "sửa", tự
                    // bật locallyModified lên true dù đây chỉ là gắn masterId
                    // lúc mới tạo, không phải ai sửa cục bộ. Tắt lại ngay.
                    questionRepository.clearLocallyModified(entity.getId());
                }
                questionIdByRef.put(qb.refId(), created.id());
                questionsCreated++;
            } catch (ApiException e) {
                warnings.add("Bỏ qua câu hỏi \"" + qb.name() + "\": " + e.getMessage());
            }
        }

        int sectionsCreated = 0;
        int sectionsReused = 0;
        int quizzesCreated = 0;
        int quizzesReused = 0;
        int vocabSetsCreated = 0;
        int staleRemoved = 0;
        int vocabCardsWritten = 0;
        List<CourseSection> existingSections = sectionRepository.findByCourseIdOrderBySortOrderAscIdAsc(courseId);
        for (CourseBundle.SectionBundle sb : manifest.sections()) {
            CourseSection matchedSection = existingSections.stream()
                    .filter(s -> s.getTitle().equalsIgnoreCase(sb.title()))
                    .findFirst().orElse(null);
            Long sectionId;
            if (matchedSection != null) {
                catalogService.updateSection(actorId, matchedSection.getId(), new CourseRequests.UpdateSection(
                        sb.title(), sb.sortOrder(), sb.videoUrl(), sb.subtitleUrl(), sb.shortDescription(),
                        sb.hidden(), null));
                sectionId = matchedSection.getId();
                sectionsReused++;
            } else {
                SectionDto created = catalogService.createSection(actorId, courseId, new CourseRequests.CreateSection(
                        sb.title(), sb.sortOrder(), sb.videoUrl(), sb.subtitleUrl(), sb.shortDescription(),
                        sb.hidden()));
                sectionId = created.id();
                sectionsCreated++;
            }

            if (sb.vocabSets() != null) {
                int[] v = importVocabSets(sectionId, sb.vocabSets());
                vocabSetsCreated += v[0];
                vocabCardsWritten += v[1];
            }

            List<Quiz> existingQuizzes = quizRepository.findBySectionIdOrderBySortOrderAscIdAsc(sectionId);
            for (CourseBundle.QuizBundle qb : sb.quizzes()) {
                Quiz matchedQuiz = existingQuizzes.stream()
                        .filter(q -> q.getTitle().equalsIgnoreCase(qb.title()))
                        .findFirst().orElse(null);
                Long quizId;
                if (matchedQuiz != null) {
                    quizService.updateQuiz(actorId, matchedQuiz.getId(), new QuizRequests.UpdateQuiz(
                            qb.title(), qb.intro(), qb.timeLimitSeconds(), qb.maxAttempts(),
                            qb.shuffleQuestions(), qb.antiCheatEnabled(), qb.maxViolations(),
                            qb.passMark(), qb.status(), qb.allowReviewAfterSubmit(), qb.audioControlsEnabled(),
                            null, qb.blockBrowserFind()));
                    quizId = matchedQuiz.getId();
                    quizzesReused++;
                } else {
                    QuizDetailDto created = quizService.createQuiz(actorId, new QuizRequests.CreateQuiz(
                            sectionId, qb.title(), qb.intro(), qb.timeLimitSeconds(), qb.maxAttempts(),
                            qb.shuffleQuestions(), qb.antiCheatEnabled(), qb.maxViolations(),
                            qb.passMark(), qb.status(), qb.allowReviewAfterSubmit(), qb.audioControlsEnabled()));
                    quizId = created.quiz().id();
                    if (Boolean.TRUE.equals(qb.blockBrowserFind())) {
                        quizService.updateQuiz(actorId, quizId, new QuizRequests.UpdateQuiz(
                                null, null, null, null, null, null, null, null, null, null, null, null, true));
                    }
                    quizzesCreated++;
                }

                java.util.Set<Long> keptQuizQuestionIds = new java.util.HashSet<>();
                Map<Integer, Long> pageIdByNumber = new HashMap<>();
                for (CourseBundle.QuizPageBundle pb : qb.pages()) {
                    Long passageId = pb.passageRef() != null ? passageIdByRef.get(pb.passageRef()) : null;
                    QuizPageDto page = quizService.setPage(actorId, quizId,
                            new QuizRequests.SetPage(pb.pageNumber(), pb.partLabel(), passageId));
                    pageIdByNumber.put(pb.pageNumber(), page.id());
                }

                for (CourseBundle.QuizQuestionBundle qqb : qb.questions()) {
                    Long questionId = questionIdByRef.get(qqb.questionRef());
                    if (questionId == null) {
                        continue;
                    }
                    Long pageId = qqb.pageNumber() != null ? pageIdByNumber.get(qqb.pageNumber()) : null;
                    // Ghi trực tiếp qua repository (thay vì quizService.importQuestions(),
                    // vốn LUÔN bỏ qua nếu cặp quiz+câu hỏi đã tồn tại và tự tính
                    // sortOrder theo countByQuizId) để lần gửi lại thực sự cập
                    // nhật điểm/trang/thứ tự/tiêu đề nhóm theo đúng gói mới nhất,
                    // dùng thẳng sortOrder đã xuất — không suy luận lại.
                    QuizQuestion qq = quizQuestionRepository.findByQuizIdAndQuestionId(quizId, questionId)
                            .orElseGet(() -> {
                                QuizQuestion fresh = new QuizQuestion();
                                fresh.setQuizId(quizId);
                                fresh.setQuestionId(questionId);
                                return fresh;
                            });
                    qq.setPageId(pageId);
                    qq.setMark(qqb.mark());
                    qq.setSortOrder(qqb.sortOrder());
                    qq.setGroupIntro(qqb.groupIntro());
                    keptQuizQuestionIds.add(quizQuestionRepository.save(qq).getId());
                }
                // Câu đã bị bỏ khỏi quiz bên web tổng (hoặc từng bị gắn nhầm): gỡ khỏi quiz bên
                // web con nếu chưa có học viên nào trả lời; đã có bài làm thì giữ lại để không
                // mất kết quả (xóa quiz_question sẽ xóa luôn các câu trả lời) và báo lại.
                for (QuizQuestion stale : quizQuestionRepository.findByQuizIdOrderBySortOrderAscIdAsc(quizId)) {
                    if (keptQuizQuestionIds.contains(stale.getId())) {
                        continue;
                    }
                    if (attemptAnswerRepository.existsByQuizQuestionId(stale.getId())) {
                        warnings.add("Quiz \"" + qb.title() + "\": giữ lại 1 câu không còn trong bản của web tổng vì đã có học viên làm.");
                    } else {
                        quizQuestionRepository.delete(stale);
                        staleRemoved++;
                    }
                }
            }
        }

        if (staleRemoved > 0) {
            warnings.add(0, "Đã gỡ " + staleRemoved + " câu khỏi quiz vì không còn trong bản của web tổng.");
        }
        if (vocabSetsCreated + vocabCardsWritten > 0) {
            warnings.add(0, "Từ vựng: " + vocabSetsCreated + " bộ thẻ mới, " + vocabCardsWritten
                    + " thẻ được tạo/cập nhật.");
        }
        return new CourseImportSummaryDto(
                categoryReused ? 0 : 1, categoryReused ? 1 : 0,
                courseCreated,
                sectionsCreated, sectionsReused,
                quizzesCreated, quizzesReused,
                qCategoriesCreated, qCategoriesReused,
                passagesCreated, passagesReused,
                questionsCreated, questionsReused, questionsUpdated,
                warnings);
    }

    /**
     * Ghép bộ thẻ từ vựng theo TIÊU ĐỀ trong section, thẻ theo VỊ TRÍ trong bộ: thẻ cũ được sửa
     * tại chỗ (giữ id, nên bài ghi âm học viên đã nộp vẫn gắn đúng thẻ), thẻ thừa chỉ bị xóa
     * khi bên web tổng đã bỏ bớt. Trả về {số bộ mới, số thẻ đã tạo/sửa}.
     */
    private int[] importVocabSets(Long sectionId, List<CourseBundle.VocabSetBundle> sets) {
        CourseSection section = sectionRepository.findById(sectionId).orElseThrow();
        List<VocabSet> existingSets = vocabSetRepository.findBySection_IdOrderBySortOrderAscIdAsc(sectionId);
        int setsCreated = 0;
        int cardsWritten = 0;
        for (CourseBundle.VocabSetBundle vb : sets) {
            VocabSet set = existingSets.stream()
                    .filter(x -> x.getTitle().equalsIgnoreCase(vb.title()))
                    .findFirst().orElse(null);
            if (set == null) {
                set = new VocabSet();
                set.setSection(section);
                setsCreated++;
            }
            set.setTitle(vb.title());
            set.setSortOrder(vb.sortOrder());
            set = vocabSetRepository.save(set);

            List<VocabCard> cards = new ArrayList<>(vocabCardRepository.findBySet_IdOrderBySortOrderAscIdAsc(set.getId()));
            List<CourseBundle.VocabCardBundle> wanted = vb.cards() != null ? vb.cards() : List.of();
            for (int i = 0; i < wanted.size(); i++) {
                CourseBundle.VocabCardBundle cb = wanted.get(i);
                VocabCard card = i < cards.size() ? cards.get(i) : new VocabCard();
                VocabCard.CardType type = parseCardType(cb.cardType());
                boolean changed = card.getId() == null
                        || card.getCardType() != type
                        || !Objects.equals(card.getText(), cb.text())
                        || !Objects.equals(card.getAcceptedAnswer(), cb.acceptedAnswer())
                        || !Objects.equals(card.getAudioUrl(), cb.audioUrl() != null ? cb.audioUrl() : "")
                        || card.getSortOrder() != cb.sortOrder();
                if (changed) {
                    card.setSet(set);
                    card.setCardType(type);
                    card.setText(cb.text() != null ? cb.text() : "");
                    card.setAcceptedAnswer(cb.acceptedAnswer());
                    card.setAudioUrl(cb.audioUrl() != null ? cb.audioUrl() : "");
                    card.setSortOrder(cb.sortOrder());
                    vocabCardRepository.save(card);
                    cardsWritten++;
                }
            }
            if (cards.size() > wanted.size()) {
                vocabCardRepository.deleteAll(cards.subList(wanted.size(), cards.size()));
            }
        }
        return new int[] {setsCreated, cardsWritten};
    }

    private VocabCard.CardType parseCardType(String raw) {
        try {
            return raw != null ? VocabCard.CardType.valueOf(raw) : VocabCard.CardType.WORD;
        } catch (IllegalArgumentException e) {
            return VocabCard.CardType.WORD;
        }
    }

    /** Câu hỏi bên web con đã giống hệt bản mới gửi sang (bỏ qua id của từng đáp án). */
    private boolean sameContent(QuestionDetailDto d, QuestionUpsertRequest r) {
        return Objects.equals(d.categoryId(), r.categoryId())
                && d.type().equalsIgnoreCase(r.type())
                && Objects.equals(d.name(), r.name())
                && Objects.equals(d.stem(), r.stem())
                && Objects.equals(d.passageId(), r.passageId())
                && Objects.equals(d.answerParagraphIndex(), r.answerParagraphIndex())
                && Objects.equals(d.explanation(), r.explanation())
                && sameMark(d.defaultMark(), r.defaultMark())
                && Objects.equals(nn(d.settings()), nn(r.settings()))
                && Objects.equals(new java.util.HashSet<>(nz(d.tags())), new java.util.HashSet<>(nz(r.tags())))
                && nz(d.options()).stream().map(o -> o.withoutId()).toList()
                        .equals(nz(r.options()).stream().map(o -> o.withoutId()).toList())
                && nz(d.matchingPairs()).stream().map(o -> o.withoutId()).toList()
                        .equals(nz(r.matchingPairs()).stream().map(o -> o.withoutId()).toList())
                && nz(d.dragItems()).stream().map(o -> o.withoutId()).toList()
                        .equals(nz(r.dragItems()).stream().map(o -> o.withoutId()).toList())
                && nz(d.dragZones()).stream().map(o -> o.withoutId()).toList()
                        .equals(nz(r.dragZones()).stream().map(o -> o.withoutId()).toList())
                && nz(d.clozeSubAnswers()).stream().map(CourseImportService::cloze).toList()
                        .equals(nz(r.clozeSubAnswers()).stream().map(CourseImportService::cloze).toList())
                && nz(d.gridColumns()).stream().map(o -> o.withoutId()).toList()
                        .equals(nz(r.gridColumns()).stream().map(o -> o.withoutId()).toList())
                && nz(d.gridRows()).stream().map(o -> o.withoutId()).toList()
                        .equals(nz(r.gridRows()).stream().map(o -> o.withoutId()).toList());
    }

    /** JSON null trong gói đọc ra thành NullNode, còn đọc từ DB là null — coi như nhau. */
    private static tools.jackson.databind.JsonNode nn(tools.jackson.databind.JsonNode n) {
        return n == null || n.isNull() || n.isMissingNode() ? null : n;
    }

    private static com.meridian.question.dto.QuestionParts.ClozeSubAnswer cloze(
            com.meridian.question.dto.QuestionParts.ClozeSubAnswer c) {
        return new com.meridian.question.dto.QuestionParts.ClozeSubAnswer(null, c.subIndex(), c.subType(),
                nn(c.acceptedAnswers()), nn(c.options()), c.sortOrder(), c.caseSensitive());
    }

    private static boolean sameMark(BigDecimal a, BigDecimal b) {
        return a == null ? b == null : b != null && a.compareTo(b) == 0;
    }

    private static <T> List<T> nz(List<T> l) {
        return l != null ? l : List.of();
    }

    private UUID resolveActorId() {
        String adminUsername = env.getProperty("ADMIN_USERNAME", "admin");
        return userRepository.findByUsernameIgnoreCase(adminUsername)
                .orElseThrow(() -> ApiException.badRequest(
                        "Không tìm thấy tài khoản admin để nhập khóa học"))
                .getId();
    }

    private CourseAudienceGroup parseAudienceGroup(String raw) {
        if (raw == null || raw.isBlank()) {
            return CourseAudienceGroup.IELTS;
        }
        try {
            return CourseAudienceGroup.valueOf(raw);
        } catch (IllegalArgumentException e) {
            return CourseAudienceGroup.IELTS;
        }
    }
}
