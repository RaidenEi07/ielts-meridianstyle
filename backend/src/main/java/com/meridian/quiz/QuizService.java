package com.meridian.quiz;

import com.meridian.catalog.Course;
import com.meridian.catalog.CourseSection;
import com.meridian.catalog.CourseSectionRepository;
import com.meridian.common.ApiException;
import com.meridian.question.Question;
import com.meridian.question.QuestionRepository;
import com.meridian.question.QuestionService;
import com.meridian.quiz.dto.QuizDtos.QuizDetailDto;
import com.meridian.quiz.dto.QuizDtos.QuizDto;
import com.meridian.quiz.dto.QuizDtos.QuizPageDto;
import com.meridian.quiz.dto.QuizDtos.QuizQuestionDto;
import com.meridian.quiz.dto.QuizRequests;
import com.meridian.rbac.Context;
import com.meridian.rbac.ContextType;
import com.meridian.rbac.ContextService;
import com.meridian.rbac.PermissionService;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Quản lý quiz: CRUD, phân trang, import câu hỏi từ ngân hàng. */
@Service
public class QuizService {

    private static final String CAP = "course:manage";

    private final QuizRepository quizRepository;
    private final QuizPageRepository pageRepository;
    private final QuizQuestionRepository quizQuestionRepository;
    private final CourseSectionRepository sectionRepository;
    private final QuestionRepository questionRepository;
    private final QuestionService questionService;
    private final ContextService contextService;
    private final PermissionService permissionService;

    private final com.meridian.access.AccessRuleService accessRuleService;

    public QuizService(QuizRepository quizRepository, QuizPageRepository pageRepository,
            QuizQuestionRepository quizQuestionRepository,
            CourseSectionRepository sectionRepository,
            QuestionRepository questionRepository, QuestionService questionService,
            ContextService contextService, PermissionService permissionService,
            com.meridian.access.AccessRuleService accessRuleService) {
        this.accessRuleService = accessRuleService;
        this.quizRepository = quizRepository;
        this.pageRepository = pageRepository;
        this.quizQuestionRepository = quizQuestionRepository;
        this.sectionRepository = sectionRepository;
        this.questionRepository = questionRepository;
        this.questionService = questionService;
        this.contextService = contextService;
        this.permissionService = permissionService;
    }

    // ================= Management =================

    @Transactional
    public QuizDetailDto createQuiz(UUID uid, QuizRequests.CreateQuiz req) {
        CourseSection section = requireSection(req.sectionId());
        Context courseCtx = section.getCourse().getContext();
        permissionService.requireCapability(uid, CAP, contextId(courseCtx));

        Quiz quiz = new Quiz();
        quiz.setSection(section);
        quiz.setSortOrder((int) quizRepository.countBySectionId(section.getId()));
        applyCreate(quiz, req);
        quiz = quizRepository.saveAndFlush(quiz);

        Context ctx = contextService.createContext(ContextType.QUIZ, quiz.getId(), courseCtx);
        quiz.setContext(ctx);
        quiz = quizRepository.save(quiz);
        return detail(quiz);
    }

    @Transactional
    public QuizDetailDto updateQuiz(UUID uid, Long id, QuizRequests.UpdateQuiz req) {
        Quiz quiz = requireQuiz(id);
        permissionService.requireCapability(uid, CAP, contextId(quiz.getContext()));
        applyUpdate(quiz, req);
        return detail(quizRepository.save(quiz));
    }

    @Transactional
    public void deleteQuiz(UUID uid, Long id) {
        Quiz quiz = requireQuiz(id);
        permissionService.requireCapability(uid, CAP, contextId(quiz.getContext()));
        quiz.setDeletedAt(java.time.Instant.now());
        quizRepository.save(quiz);
    }

    @Transactional(readOnly = true)
    public QuizDetailDto getQuizDetail(UUID uid, Long id) {
        Quiz quiz = requireQuiz(id);
        permissionService.requireCapability(uid, CAP, contextId(quiz.getContext()));
        return detail(quiz);
    }

    @Transactional(readOnly = true)
    public List<QuizDto> listBySection(UUID uid, Long sectionId) {
        CourseSection section = requireSection(sectionId);
        permissionService.requireCapability(uid, CAP, contextId(section.getCourse().getContext()));
        return quizRepository.findBySectionIdOrderBySortOrderAscIdAsc(sectionId).stream()
                .map(this::toDto).toList();
    }

    @Transactional
    public List<QuizQuestionDto> importQuestions(UUID uid, Long quizId,
            QuizRequests.ImportQuestions req) {
        Quiz quiz = requireQuiz(quizId);
        permissionService.requireCapability(uid, CAP, contextId(quiz.getContext()));

        int order = (int) quizQuestionRepository.countByQuizId(quizId);
        for (Long questionId : req.questionIds()) {
            Question q = questionRepository.findById(questionId)
                    .orElseThrow(() -> ApiException.notFound("Không tìm thấy câu hỏi " + questionId));
            if (quizQuestionRepository.existsByQuizIdAndQuestionId(quizId, questionId)) {
                continue;
            }
            QuizQuestion qq = new QuizQuestion();
            qq.setQuizId(quizId);
            qq.setQuestionId(q.getId());
            qq.setPageId(req.pageId());
            qq.setMark(req.mark() != null ? req.mark() : defaultMarkFor(q));
            qq.setSortOrder(order++);
            quizQuestionRepository.save(qq);
        }
        return listQuizQuestions(quizId);
    }

    /**
     * Mặc định điểm khi gắn câu hỏi mới vào quiz, không chỉ định điểm sẵn:
     * 1 điểm cho mỗi ô trống (Cloze) hoặc mỗi đáp án đúng (MC nhiều đáp án),
     * khớp cách chấm điểm từng phần — mọi dạng khác giữ mặc định 1 như cũ.
     * Chỉ áp dụng cho lần gắn MỚI, không đụng tới các quiz_questions đã có.
     */
    /**
     * Điểm khi gắn câu vào đề mà không nhập điểm: "Điểm mặc định" người soạn đã đặt trong ngân hàng (khác 1 —
     * 1 là giá trị sẵn có của cột, coi như chưa đặt); nếu chưa đặt thì điền khuyết = số ô, trắc nghiệm nhiều
     * đáp án = số đáp án đúng, còn lại 1. Trước đây điểm mặc định bị bỏ qua hoàn toàn (tự luận 9 điểm vào đề
     * thành 1 điểm).
     */
    private BigDecimal defaultMarkFor(Question q) {
        if (q.getDefaultMark() != null && q.getDefaultMark().compareTo(BigDecimal.ONE) != 0
                && q.getDefaultMark().signum() > 0) {
            return q.getDefaultMark();
        }
        var detail = questionService.getQuestion(q.getId());
        int count = switch (detail.type()) {
            case "CLOZE" -> detail.clozeSubAnswers().size();
            case "MULTIPLE_CHOICE" -> (int) detail.options().stream()
                    .filter(o -> o.correct()).count();
            default -> 1;
        };
        return BigDecimal.valueOf(Math.max(1, count));
    }

    @Transactional
    public void removeQuestion(UUID uid, Long quizQuestionId) {
        QuizQuestion qq = quizQuestionRepository.findById(quizQuestionId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy câu trong quiz"));
        Quiz quiz = requireQuiz(qq.getQuizId());
        permissionService.requireCapability(uid, CAP, contextId(quiz.getContext()));
        quizQuestionRepository.delete(qq);
    }

    @Transactional
    public QuizQuestionDto updateQuestionMark(UUID uid, Long quizQuestionId, BigDecimal mark) {
        QuizQuestion qq = quizQuestionRepository.findById(quizQuestionId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy câu trong quiz"));
        Quiz quiz = requireQuiz(qq.getQuizId());
        permissionService.requireCapability(uid, CAP, contextId(quiz.getContext()));
        qq.setMark(mark);
        qq = quizQuestionRepository.save(qq);
        Question q = questionRepository.findById(qq.getQuestionId()).orElse(null);
        return new QuizQuestionDto(qq.getId(), qq.getQuestionId(),
                q != null ? q.getType().name() : null,
                q != null ? q.getName() : "(đã xóa)",
                qq.getMark(), qq.getPageId(), qq.getSortOrder(), qq.getGroupIntro());
    }

    /**
     * Đoạn hướng dẫn dùng chung cho 1 nhóm câu hỏi (vd "Questions 14-19 / Do
     * the following statements agree..." + chú thích YES/NO/NOT GIVEN) — gắn
     * vào ĐÚNG lượt gán câu hỏi này vào quiz này (quiz_questions), không đụng
     * tới nội dung câu hỏi dùng chung ở ngân hàng câu hỏi. Truyền rỗng/null để
     * gỡ (câu hỏi không còn mở đầu nhóm nào nữa).
     */
    @Transactional
    public QuizQuestionDto updateGroupIntro(UUID uid, Long quizQuestionId, String groupIntro) {
        QuizQuestion qq = quizQuestionRepository.findById(quizQuestionId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy câu trong quiz"));
        Quiz quiz = requireQuiz(qq.getQuizId());
        permissionService.requireCapability(uid, CAP, contextId(quiz.getContext()));
        qq.setGroupIntro(isBlankHtml(groupIntro) ? null : groupIntro);
        qq = quizQuestionRepository.save(qq);
        Question q = questionRepository.findById(qq.getQuestionId()).orElse(null);
        return new QuizQuestionDto(qq.getId(), qq.getQuestionId(),
                q != null ? q.getType().name() : null,
                q != null ? q.getName() : "(đã xóa)",
                qq.getMark(), qq.getPageId(), qq.getSortOrder(), qq.getGroupIntro());
    }

    /**
     * Di chuyển 1 câu đã gắn sang Part khác (kéo-thả giữa các Part trong danh
     * sách câu hỏi) — chỉ đổi page_id, KHÔNG đụng sortOrder ở đây; phía admin
     * luôn gọi kèm reorderQuestions() ngay sau để câu nằm đúng vị trí đã thả
     * trong Part mới (xem handleGroupDragEnd ở frontend).
     */
    @Transactional
    public QuizQuestionDto moveQuestionPage(UUID uid, Long quizQuestionId, Long pageId) {
        QuizQuestion qq = quizQuestionRepository.findById(quizQuestionId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy câu trong quiz"));
        Quiz quiz = requireQuiz(qq.getQuizId());
        permissionService.requireCapability(uid, CAP, contextId(quiz.getContext()));
        if (pageId != null) {
            QuizPage page = pageRepository.findById(pageId)
                    .orElseThrow(() -> ApiException.notFound("Không tìm thấy trang"));
            if (!page.getQuizId().equals(quiz.getId())) {
                throw ApiException.badRequest("Trang không thuộc quiz này");
            }
        }
        qq.setPageId(pageId);
        qq = quizQuestionRepository.save(qq);
        Question q = questionRepository.findById(qq.getQuestionId()).orElse(null);
        return new QuizQuestionDto(qq.getId(), qq.getQuestionId(),
                q != null ? q.getType().name() : null,
                q != null ? q.getName() : "(đã xóa)",
                qq.getMark(), qq.getPageId(), qq.getSortOrder(), qq.getGroupIntro());
    }

    @Transactional
    public QuizPageDto setPage(UUID uid, Long quizId, QuizRequests.SetPage req) {
        Quiz quiz = requireQuiz(quizId);
        permissionService.requireCapability(uid, CAP, contextId(quiz.getContext()));
        // Reading dùng tối đa 3 passage, nhưng Listening có 4 Part (1-10, 11-20,
        // 21-30, 31-40) — giới hạn cũ ở 3 khiến Part 4 (và đôi khi Part 2) không
        // bao giờ có chỗ hợp lệ để gắn câu hỏi vào, phải nằm mồ côi page_id=null.
        if (req.pageNumber() < 1 || req.pageNumber() > 4) {
            throw ApiException.badRequest("page_number phải trong khoảng 1..4");
        }
        QuizPage page = pageRepository.findByQuizIdOrderByPageNumberAsc(quizId).stream()
                .filter(p -> p.getPageNumber() == req.pageNumber())
                .findFirst().orElseGet(QuizPage::new);
        page.setQuizId(quizId);
        page.setPageNumber(req.pageNumber());
        page.setPartLabel(req.partLabel());
        page.setPassageId(req.passageId());
        page = pageRepository.save(page);
        return new QuizPageDto(page.getId(), page.getPageNumber(),
                page.getPartLabel(), page.getPassageId());
    }

    @Transactional
    public void deletePage(UUID uid, Long pageId) {
        QuizPage page = pageRepository.findById(pageId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy trang"));
        Quiz quiz = requireQuiz(page.getQuizId());
        permissionService.requireCapability(uid, CAP, contextId(quiz.getContext()));
        // Câu hỏi vẫn có thể đang gắn với trang này (page_id) — gỡ liên kết trước
        // khi xoá, tránh lỗi khoá ngoại thô và mồ côi câu hỏi khỏi quiz.
        List<QuizQuestion> attached = quizQuestionRepository.findByPageId(pageId);
        if (!attached.isEmpty()) {
            attached.forEach(qq -> qq.setPageId(null));
            quizQuestionRepository.saveAll(attached);
        }
        pageRepository.delete(page);
    }

    @Transactional
    public void reorderQuizzes(UUID uid, List<Long> quizIds) {
        List<Quiz> quizzes = quizRepository.findAllById(quizIds);
        if (quizzes.isEmpty()) {
            return;
        }
        Long sectionId = quizzes.get(0).getSection().getId();
        Map<Long, Quiz> byId = quizzes.stream().collect(Collectors.toMap(Quiz::getId, Function.identity()));
        int order = 0;
        for (Long id : quizIds) {
            Quiz quiz = byId.get(id);
            if (quiz == null || !quiz.getSection().getId().equals(sectionId)) {
                throw ApiException.badRequest("Quiz không hợp lệ: " + id);
            }
            permissionService.requireCapability(uid, CAP, contextId(quiz.getContext()));
            quiz.setSortOrder(order++);
        }
        quizRepository.saveAll(quizzes);
    }

    @Transactional
    public void reorderQuestions(UUID uid, Long quizId, List<Long> quizQuestionIds) {
        Quiz quiz = requireQuiz(quizId);
        permissionService.requireCapability(uid, CAP, contextId(quiz.getContext()));

        List<QuizQuestion> items = quizQuestionRepository.findAllById(quizQuestionIds);
        Map<Long, QuizQuestion> byId =
                items.stream().collect(Collectors.toMap(QuizQuestion::getId, Function.identity()));
        int order = 0;
        for (Long id : quizQuestionIds) {
            QuizQuestion qq = byId.get(id);
            if (qq == null || !qq.getQuizId().equals(quizId)) {
                throw ApiException.badRequest("Câu hỏi không hợp lệ trong quiz: " + id);
            }
            qq.setSortOrder(order++);
        }
        quizQuestionRepository.saveAll(items);
    }

    // ================= Student-facing reads =================

    @Transactional(readOnly = true)
    public List<QuizDto> listPublishedByCourse(Long courseId) {
        return listForCourse(courseId, false);
    }

    /** includeDrafts: người phụ trách khóa xem trước — thêm quiz DRAFT và quiz trong buổi đang ẩn (không có ARCHIVED). */
    @Transactional(readOnly = true)
    public List<QuizDto> listForCourse(Long courseId, boolean includeDrafts) {
        return sectionRepository.findByCourseIdOrderBySortOrderAscIdAsc(courseId).stream()
                .filter(s -> includeDrafts || !s.isHidden())
                .flatMap(s -> quizRepository.findBySectionIdOrderBySortOrderAscIdAsc(s.getId()).stream())
                .filter(q -> q.getStatus() == QuizStatus.PUBLISHED
                        || (includeDrafts && q.getStatus() == QuizStatus.DRAFT))
                .map(this::toDto)
                .toList();
    }

    /**
     * Danh sách quiz cho trang học viên, đã xét điều kiện mở/khóa của buổi + bài cho người đang xem: bài "ẩn khi
     * khóa" (hoặc nằm trong buổi "ẩn khi khóa") bị bỏ, bài đang khóa trả kèm lý do. JSON điều kiện không trả ra.
     */
    @Transactional(readOnly = true)
    public List<QuizDto> listForStudent(Long courseId, com.meridian.access.AccessRuleService.Evaluator ev) {
        List<QuizDto> out = new java.util.ArrayList<>();
        for (CourseSection s : sectionRepository.findByCourseIdOrderBySortOrderAscIdAsc(courseId)) {
            if (s.isHidden()) {
                continue;
            }
            var sectionState = ev.evaluate(s.getAccessRules());
            if (sectionState.hidden()) {
                continue;
            }
            for (Quiz q : quizRepository.findBySectionIdOrderBySortOrderAscIdAsc(s.getId())) {
                if (q.getStatus() != QuizStatus.PUBLISHED) {
                    continue;
                }
                var st = sectionState.and(ev.evaluate(q.getAccessRules()));
                if (!st.hidden()) {
                    out.add(toDto(q).withAccess(st));
                }
            }
        }
        return out;
    }

    // ================= Helpers =================

    Quiz requireQuiz(Long id) {
        return quizRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy quiz"));
    }

    private CourseSection requireSection(Long id) {
        return sectionRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy section"));
    }

    private QuizDetailDto detail(Quiz quiz) {
        List<QuizPageDto> pages = pageRepository
                .findByQuizIdOrderByPageNumberAsc(quiz.getId()).stream()
                .map(p -> new QuizPageDto(p.getId(), p.getPageNumber(),
                        p.getPartLabel(), p.getPassageId()))
                .toList();
        return new QuizDetailDto(toDto(quiz), pages, listQuizQuestions(quiz.getId()));
    }

    private List<QuizQuestionDto> listQuizQuestions(Long quizId) {
        return quizQuestionRepository.findByQuizIdOrderBySortOrderAscIdAsc(quizId).stream()
                .map(qq -> {
                    Question q = questionRepository.findById(qq.getQuestionId()).orElse(null);
                    return new QuizQuestionDto(qq.getId(), qq.getQuestionId(),
                            q != null ? q.getType().name() : null,
                            q != null ? q.getName() : "(đã xóa)",
                            qq.getMark(), qq.getPageId(), qq.getSortOrder(), qq.getGroupIntro());
                })
                .toList();
    }

    QuizDto toDto(Quiz quiz) {
        Course course = quiz.getSection().getCourse();
        var template = course.getCategory().getExamTemplate();
        return new QuizDto(
                quiz.getId(), quiz.getSection().getId(), course.getId(),
                quiz.getTitle(), quiz.getIntro(), quiz.getTimeLimitSeconds(),
                quiz.getMaxAttempts(), quiz.isShuffleQuestions(),
                quiz.isAntiCheatEnabled(), quiz.getMaxViolations(), quiz.getPassMark(),
                quiz.getStatus().name(),
                quiz.getContext() != null ? quiz.getContext().getId() : null,
                quizQuestionRepository.countByQuizId(quiz.getId()),
                template != null ? template.getCode() : null,
                course.getCategory().getAudienceGroup(),
                quiz.isAllowReviewAfterSubmit(),
                quiz.isAudioControlsEnabled(),
                quiz.getAccessRules(), false, List.of(), null, quiz.isBlockBrowserFind());
    }

    private void applyCreate(Quiz quiz, QuizRequests.CreateQuiz req) {
        quiz.setTitle(req.title());
        quiz.setIntro(req.intro());
        quiz.setTimeLimitSeconds(req.timeLimitSeconds());
        if (req.maxAttempts() != null) quiz.setMaxAttempts(req.maxAttempts());
        if (req.shuffleQuestions() != null) quiz.setShuffleQuestions(req.shuffleQuestions());
        if (req.antiCheatEnabled() != null) quiz.setAntiCheatEnabled(req.antiCheatEnabled());
        if (req.maxViolations() != null) quiz.setMaxViolations(req.maxViolations());
        quiz.setPassMark(req.passMark());
        quiz.setStatus(parseStatus(req.status(), QuizStatus.DRAFT));
        if (req.allowReviewAfterSubmit() != null) {
            quiz.setAllowReviewAfterSubmit(req.allowReviewAfterSubmit());
        }
        if (req.audioControlsEnabled() != null) {
            quiz.setAudioControlsEnabled(req.audioControlsEnabled());
        }
    }

    private void applyUpdate(Quiz quiz, QuizRequests.UpdateQuiz req) {
        if (req.title() != null && !req.title().isBlank()) quiz.setTitle(req.title());
        if (req.intro() != null) quiz.setIntro(req.intro());
        if (req.timeLimitSeconds() != null) quiz.setTimeLimitSeconds(req.timeLimitSeconds());
        if (req.maxAttempts() != null) quiz.setMaxAttempts(req.maxAttempts());
        if (req.shuffleQuestions() != null) quiz.setShuffleQuestions(req.shuffleQuestions());
        if (req.antiCheatEnabled() != null) quiz.setAntiCheatEnabled(req.antiCheatEnabled());
        if (req.maxViolations() != null) quiz.setMaxViolations(req.maxViolations());
        if (req.passMark() != null) quiz.setPassMark(req.passMark());
        if (req.status() != null) quiz.setStatus(parseStatus(req.status(), quiz.getStatus()));
        if (req.allowReviewAfterSubmit() != null) {
            quiz.setAllowReviewAfterSubmit(req.allowReviewAfterSubmit());
        }
        if (req.audioControlsEnabled() != null) {
            quiz.setAudioControlsEnabled(req.audioControlsEnabled());
        }
        if (req.blockBrowserFind() != null) {
            quiz.setBlockBrowserFind(req.blockBrowserFind());
        }
        if (req.accessRules() != null) {
            quiz.setAccessRules(accessRuleService.normalize(req.accessRules(),
                    quiz.getSection().getCourse().getId(), quiz.getId()));
        }
    }

    private QuizStatus parseStatus(String raw, QuizStatus fallback) {
        if (raw == null || raw.isBlank()) return fallback;
        try {
            return QuizStatus.valueOf(raw.toUpperCase());
        } catch (IllegalArgumentException e) {
            throw ApiException.badRequest("Trạng thái quiz không hợp lệ: " + raw);
        }
    }

    private Long contextId(Context ctx) {
        return ctx == null ? contextService.requireSystemContext().getId() : ctx.getId();
    }

    /**
     * "Rỗng" theo nghĩa người dùng thấy trên trình soạn thảo rich-text, không
     * chỉ theo String.isBlank(). Khi người dùng bôi đen xóa hết nội dung,
     * trình soạn thảo (TipTap) vẫn để lại 1 thẻ đoạn rỗng như "&lt;p&gt;&lt;/p&gt;"
     * — chuỗi đó trông trống trơn nhưng isBlank() trả về false, nên trước đây
     * bị lưu lại y nguyên thay vì null, khiến "Tiêu đề nhóm ✓" vẫn hiện dù đã
     * xóa (và preview thi thật vẫn bị chia nhóm theo đoạn rỗng đó).
     */
    private static boolean isBlankHtml(String html) {
        if (html == null) return true;
        return html.replaceAll("<[^>]+>", "").replace("&nbsp;", " ").isBlank();
    }
}
