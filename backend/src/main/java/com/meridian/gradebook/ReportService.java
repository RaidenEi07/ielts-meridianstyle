package com.meridian.gradebook;

import com.meridian.catalog.Course;
import com.meridian.catalog.CourseSection;
import com.meridian.catalog.CourseSectionRepository;
import com.meridian.catalog.Enrollment;
import com.meridian.catalog.EnrollmentRepository;
import com.meridian.catalog.CourseRepository;
import com.meridian.common.ApiException;
import com.meridian.gradebook.dto.ReportDtos.AttemptSummary;
import com.meridian.gradebook.dto.ReportDtos.CourseAttemptRow;
import com.meridian.gradebook.dto.ReportDtos.CourseGradebook;
import com.meridian.gradebook.dto.ReportDtos.CourseGradebookQuizRow;
import com.meridian.gradebook.dto.ReportDtos.CourseGradebookSectionRow;
import com.meridian.gradebook.dto.ReportDtos.CourseGradebookStudentRow;
import com.meridian.gradebook.dto.ReportDtos.GradebookRow;
import com.meridian.gradebook.dto.ReportDtos.MonthlyPoint;
import com.meridian.gradebook.dto.ReportDtos.QuizReport;
import com.meridian.gradebook.dto.ReportDtos.QuizReportRow;
import com.meridian.gradebook.dto.ReportDtos.QuizReportStats;
import com.meridian.gradebook.dto.ReportDtos.SectionGradebook;
import com.meridian.gradebook.dto.ReportDtos.SectionGradebookCell;
import com.meridian.gradebook.dto.ReportDtos.SectionGradebookQuiz;
import com.meridian.gradebook.dto.ReportDtos.SectionGradebookStudentRow;
import com.meridian.gradebook.dto.ReportDtos.SkillBreakdown;
import com.meridian.gradebook.dto.ReportDtos.SystemAnalytics;
import com.meridian.gradebook.dto.ReportDtos.TypeBreakdown;
import com.meridian.quiz.AttemptStatus;
import com.meridian.quiz.Quiz;
import com.meridian.quiz.QuizAttempt;
import com.meridian.quiz.QuizAttemptAnswer;
import com.meridian.quiz.QuizAttemptAnswerRepository;
import com.meridian.quiz.QuizAttemptRepository;
import com.meridian.quiz.QuizQuestion;
import com.meridian.quiz.QuizQuestionRepository;
import com.meridian.quiz.QuizRepository;
import com.meridian.question.QuestionService;
import com.meridian.rbac.Context;
import com.meridian.rbac.ContextService;
import com.meridian.rbac.PermissionService;
import com.meridian.user.User;
import com.meridian.user.UserRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ReportService {

    private final QuizAttemptRepository attemptRepository;
    private final QuizRepository quizRepository;
    private final EnrollmentRepository enrollmentRepository;
    private final CourseRepository courseRepository;
    private final CourseSectionRepository courseSectionRepository;
    private final UserRepository userRepository;
    private final PermissionService permissionService;
    private final ContextService contextService;
    private final QuizAttemptAnswerRepository answerRepository;
    private final QuizQuestionRepository quizQuestionRepository;
    private final QuestionService questionService;
    private final GradeHistoryRepository gradeHistoryRepository;

    public ReportService(QuizAttemptRepository attemptRepository, QuizRepository quizRepository,
            EnrollmentRepository enrollmentRepository, CourseRepository courseRepository,
            CourseSectionRepository courseSectionRepository,
            UserRepository userRepository, PermissionService permissionService,
            ContextService contextService, QuizAttemptAnswerRepository answerRepository,
            QuizQuestionRepository quizQuestionRepository, QuestionService questionService,
            GradeHistoryRepository gradeHistoryRepository) {
        this.attemptRepository = attemptRepository;
        this.quizRepository = quizRepository;
        this.enrollmentRepository = enrollmentRepository;
        this.courseRepository = courseRepository;
        this.courseSectionRepository = courseSectionRepository;
        this.userRepository = userRepository;
        this.permissionService = permissionService;
        this.contextService = contextService;
        this.answerRepository = answerRepository;
        this.quizQuestionRepository = quizQuestionRepository;
        this.questionService = questionService;
        this.gradeHistoryRepository = gradeHistoryRepository;
    }

    // ---- Student gradebook (điểm của tôi) ----

    @Transactional(readOnly = true)
    public List<GradebookRow> myGradebook(UUID uid, Long courseId) {
        permissionService.requireSystemCapability(uid, "grade:view");
        return gradebookForUser(uid, courseId);
    }

    /**
     * Admin/manager xem sổ điểm của bất kỳ học sinh nào (theo dõi toàn bộ kết
     * quả). Không dùng {@link #myGradebook} vì capability ở đó kiểm tra trên
     * chính {@code uid} (học sinh tự xem điểm mình) — ở đây cần kiểm tra
     * quyền của ADMIN/MANAGER, còn dữ liệu lấy theo {@code targetUserId}.
     * Kiểm 'user:manage' HOẶC 'enrollment:manage' (V41, không phải
     * 'grade:view' — capability đó học sinh cũng có, dùng nhầm sẽ lộ điểm
     * học sinh khác cho chính học sinh).
     */
    @Transactional(readOnly = true)
    public List<GradebookRow> adminStudentGradebook(UUID adminUid, UUID targetUserId, Long courseId) {
        requireAdminOrManager(adminUid);
        return gradebookForUser(targetUserId, courseId);
    }

    private void requireAdminOrManager(UUID uid) {
        boolean allowed = permissionService.hasSystemCapability(uid, "user:manage")
                || permissionService.hasSystemCapability(uid, "enrollment:manage");
        if (!allowed) {
            throw ApiException.forbidden("Thiếu quyền 'user:manage'");
        }
    }

    /**
     * Lấy sổ điểm (điểm cao nhất mỗi quiz đã làm) của một user bất kỳ — dùng
     * chung cho học sinh xem điểm mình, admin xem điểm bất kỳ ai, và giáo viên
     * xem điểm học sinh mình quản lý. Caller chịu trách nhiệm kiểm tra quyền
     * trước khi gọi — method này không tự kiểm tra.
     */
    @Transactional(readOnly = true)
    public List<GradebookRow> gradebookForUser(UUID targetUserId, Long courseId) {
        Map<Long, List<QuizAttempt>> byQuiz = attemptRepository
                .findByUserIdOrderByStartedAtDesc(targetUserId).stream()
                .collect(Collectors.groupingBy(a -> a.getQuiz().getId()));

        List<GradebookRow> rows = new ArrayList<>();
        for (var entry : byQuiz.entrySet()) {
            if (!quizRepository.existsById(entry.getKey())) {
                // Quiz đã bị xóa nhưng còn attempt cũ tham chiếu tới — bỏ qua bản ghi
                // rác này thay vì để nó làm hỏng toàn bộ sổ điểm của user.
                continue;
            }
            List<QuizAttempt> attempts = entry.getValue();
            Quiz quiz = attempts.get(0).getQuiz();
            com.meridian.catalog.Course course;
            try {
                // .getCourse() có thể ném ObjectNotFoundException nếu khóa học chứa
                // quiz này đã bị xóa (mềm) nhưng attempt cũ vẫn còn tham chiếu tới —
                // bỏ qua bản ghi rác này, giống cách xử lý quiz đã xóa ở trên.
                course = quiz.getSection().getCourse();
                course.getTitle();
            } catch (RuntimeException e) {
                continue;
            }
            if (courseId != null && !course.getId().equals(courseId)) {
                continue;
            }
            QuizAttempt best = attempts.stream()
                    .max(Comparator.comparing(a -> a.getRawScore() != null
                            ? a.getRawScore() : BigDecimal.valueOf(-1)))
                    .orElse(attempts.get(0));
            List<AttemptSummary> attemptList = attempts.stream()
                    .sorted(Comparator.comparing(QuizAttempt::getStartedAt).reversed())
                    .map(a -> new AttemptSummary(a.getId(), a.getAttemptNumber(),
                            a.getStatus().name(), a.getSubmittedAt(), a.getRawScore(),
                            a.getMaxScore(), a.getBandScore(), a.getViolations()))
                    .toList();
            rows.add(new GradebookRow(quiz.getId(), quiz.getTitle(), course.getId(),
                    course.getTitle(), best.getRawScore(), best.getMaxScore(),
                    best.getBandScore(), best.getStatus().name(), attempts.size(),
                    best.getSubmittedAt(), attemptList));
        }
        rows.sort(Comparator.comparing(GradebookRow::courseName));
        return rows;
    }

    /**
     * Admin xem thống kê "dạng câu hỏi hay sai" của bất kỳ học sinh nào — gộp
     * toàn bộ lịch sử làm bài (mọi quiz/khóa học), không tách riêng từng quiz.
     */
    @Transactional(readOnly = true)
    public List<TypeBreakdown> adminWrongAnswerTypes(UUID adminUid, UUID targetUserId) {
        requireAdminOrManager(adminUid);
        return wrongAnswerTypesForUser(targetUserId);
    }

    /**
     * Gộp toàn bộ câu trả lời (mọi lượt làm, mọi quiz) của 1 user, đếm số câu
     * đúng/sai theo từng dạng câu hỏi — bỏ qua câu chưa chấm (correct = null,
     * ví dụ Essay chưa được giáo viên chấm tay). Caller chịu trách nhiệm kiểm
     * tra quyền trước khi gọi, giống {@link #gradebookForUser}.
     */
    @Transactional(readOnly = true)
    public List<TypeBreakdown> wrongAnswerTypesForUser(UUID targetUserId) {
        List<Long> gradedAttemptIds = attemptRepository.findByUserIdOrderByStartedAtDesc(targetUserId)
                .stream()
                .filter(a -> a.getStatus() == AttemptStatus.GRADED)
                .map(QuizAttempt::getId)
                .toList();
        if (gradedAttemptIds.isEmpty()) {
            return List.of();
        }

        Map<String, long[]> tally = new LinkedHashMap<>(); // [correctCount, wrongCount]
        for (QuizAttemptAnswer answer : answerRepository.findByAttemptIdIn(gradedAttemptIds)) {
            if (answer.getCorrect() == null) {
                continue;
            }
            QuizQuestion qq = quizQuestionRepository.findById(answer.getQuizQuestionId()).orElse(null);
            if (qq == null || !quizRepository.existsById(qq.getQuizId())) {
                continue;
            }
            String type;
            try {
                type = questionService.getQuestion(qq.getQuestionId()).type();
            } catch (RuntimeException e) {
                continue;
            }
            long[] counts = tally.computeIfAbsent(type, t -> new long[2]);
            if (answer.getCorrect()) {
                counts[0]++;
            } else {
                counts[1]++;
            }
        }

        return tally.entrySet().stream()
                .map(e -> new TypeBreakdown(e.getKey(), e.getValue()[0], e.getValue()[1]))
                .sorted(Comparator.comparingLong(TypeBreakdown::wrongCount).reversed())
                .toList();
    }

    private static final String[] SKILL_KEYWORDS = {"listening", "reading", "writing", "speaking"};

    /** Suy ra kỹ năng IELTS của 1 quiz từ tên quiz (vd "reading 36" → READING) —
     * quy ước đặt tên nhất quán trong toàn bộ ngân hàng đề hiện có. Trả về
     * null nếu tên quiz không khớp từ khóa nào (vd bài trẻ em không theo kỹ
     * năng IELTS) — caller bỏ qua câu trả lời đó khỏi thống kê theo kỹ năng. */
    private String skillOfQuiz(Quiz quiz) {
        if (quiz == null || quiz.getTitle() == null) {
            return null;
        }
        String lower = quiz.getTitle().toLowerCase();
        for (String kw : SKILL_KEYWORDS) {
            if (lower.contains(kw)) {
                return kw.toUpperCase();
            }
        }
        return null;
    }

    /**
     * Gộp toàn bộ câu trả lời (mọi lượt làm, mọi quiz) của 1 user, đếm số câu
     * đúng/sai theo từng KỸ NĂNG IELTS (Nghe/Đọc/Viết) — khác
     * {@link #wrongAnswerTypesForUser} vốn gộp theo DẠNG câu hỏi (Trắc
     * nghiệm/Điền khuyết...). Dùng cho gợi ý khóa học theo điểm yếu thực tế.
     */
    @Transactional(readOnly = true)
    public List<SkillBreakdown> skillBreakdownForUser(UUID targetUserId) {
        List<Long> gradedAttemptIds = attemptRepository.findByUserIdOrderByStartedAtDesc(targetUserId)
                .stream()
                .filter(a -> a.getStatus() == AttemptStatus.GRADED)
                .map(QuizAttempt::getId)
                .toList();
        if (gradedAttemptIds.isEmpty()) {
            return List.of();
        }

        Map<String, long[]> tally = new LinkedHashMap<>(); // [correctCount, wrongCount]
        Map<Long, String> skillByQuizId = new java.util.HashMap<>();
        for (QuizAttemptAnswer answer : answerRepository.findByAttemptIdIn(gradedAttemptIds)) {
            if (answer.getCorrect() == null) {
                continue;
            }
            QuizQuestion qq = quizQuestionRepository.findById(answer.getQuizQuestionId()).orElse(null);
            if (qq == null) {
                continue;
            }
            String skill = skillByQuizId.computeIfAbsent(qq.getQuizId(),
                    id -> skillOfQuiz(quizRepository.findById(id).orElse(null)));
            if (skill == null) {
                continue;
            }
            long[] counts = tally.computeIfAbsent(skill, s -> new long[2]);
            if (answer.getCorrect()) {
                counts[0]++;
            } else {
                counts[1]++;
            }
        }

        return tally.entrySet().stream()
                .map(e -> new SkillBreakdown(e.getKey(), e.getValue()[0], e.getValue()[1]))
                .sorted(Comparator.comparingLong(SkillBreakdown::wrongCount).reversed())
                .toList();
    }

    // ---- Teacher quiz report ----

    @Transactional(readOnly = true)
    public QuizReport quizReport(UUID uid, Long quizId) {
        Quiz quiz = quizRepository.findById(quizId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy quiz"));
        permissionService.requireCapability(uid, "report:viewlive", ctxId(quiz.getContext()));

        List<QuizAttempt> attempts = attemptRepository.findByQuizIdOrderByStartedAtDesc(quizId);
        List<QuizAttempt> graded = attempts.stream()
                .filter(a -> a.getRawScore() != null).toList();

        BigDecimal avg = graded.isEmpty() ? BigDecimal.ZERO : scale(
                graded.stream().map(QuizAttempt::getRawScore)
                        .reduce(BigDecimal.ZERO, BigDecimal::add)
                        .divide(BigDecimal.valueOf(graded.size()), 4, RoundingMode.HALF_UP));
        BigDecimal max = graded.stream().map(QuizAttempt::getRawScore)
                .max(Comparator.naturalOrder()).orElse(BigDecimal.ZERO);
        BigDecimal min = graded.stream().map(QuizAttempt::getRawScore)
                .min(Comparator.naturalOrder()).orElse(BigDecimal.ZERO);
        BigDecimal avgViol = attempts.isEmpty() ? BigDecimal.ZERO : scale(
                BigDecimal.valueOf(attempts.stream().mapToInt(QuizAttempt::getViolations).sum())
                        .divide(BigDecimal.valueOf(attempts.size()), 4, RoundingMode.HALF_UP));

        // Nhóm theo học viên -> best attempt
        Map<UUID, List<QuizAttempt>> byUser = attempts.stream()
                .collect(Collectors.groupingBy(QuizAttempt::getUserId, LinkedHashMap::new, Collectors.toList()));

        long passCount = 0;
        List<QuizReportRow> rows = new ArrayList<>();
        for (var e : byUser.entrySet()) {
            QuizAttempt best = e.getValue().stream()
                    .max(Comparator.comparing(a -> a.getRawScore() != null
                            ? a.getRawScore() : BigDecimal.valueOf(-1)))
                    .orElse(e.getValue().get(0));
            String name = userRepository.findById(e.getKey())
                    .map(u -> u.getFullName()).orElse("(đã xóa)");
            if (quiz.getPassMark() != null && best.getRawScore() != null
                    && best.getRawScore().compareTo(quiz.getPassMark()) >= 0) {
                passCount++;
            }
            rows.add(new QuizReportRow(e.getKey(), name, e.getValue().size(),
                    best.getRawScore(), best.getBandScore(), best.getStatus().name(),
                    best.getViolations()));
        }
        BigDecimal passRate = byUser.isEmpty() ? BigDecimal.ZERO : scale(
                BigDecimal.valueOf(passCount)
                        .divide(BigDecimal.valueOf(byUser.size()), 4, RoundingMode.HALF_UP)
                        .multiply(BigDecimal.valueOf(100)));

        QuizReportStats stats = new QuizReportStats(attempts.size(), byUser.size(),
                graded.size(), avg, max, min, passRate, avgViol);
        return new QuizReport(quizId, quiz.getTitle(),
                attempts.isEmpty() ? null : attempts.get(0).getMaxScore(), stats, rows);
    }

    // ---- Course gradebook (quản lý điểm 1 khóa học) ----

    /**
     * Sổ điểm CẢ khóa học — khác {@link #gradebookForUser} (phải chọn 1 học
     * viên trước) và {@link #quizReport} (phải chọn 1 đề trước): ở đây chọn
     * 1 khóa học là thấy hết — mọi học viên đã ghi danh × mọi đề trong khóa,
     * theo 2 chiều (theo học viên / theo đề). Cùng quyền 'report:viewlive'
     * tính theo context của KHÓA HỌC như quizReport tính theo context của
     * quiz — admin có report:viewlive hệ thống thì xem được mọi khóa; giáo
     * viên chỉ được cấp report:viewlive riêng ở 1 khóa (qua "Quyền theo khóa
     * học") thì chỉ xem được đúng khóa đó, không cần nằm trong roster nào.
     */
    @Transactional(readOnly = true)
    public CourseGradebook courseGradebook(UUID uid, Long courseId) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy khóa học"));
        permissionService.requireCapability(uid, "report:viewlive", ctxId(course.getContext()));

        List<CourseSection> sections = courseSectionRepository.findByCourseIdOrderBySortOrderAscIdAsc(courseId);
        Map<Long, String> sectionTitleById = sections.stream()
                .collect(Collectors.toMap(CourseSection::getId, CourseSection::getTitle));
        List<Long> sectionIds = new ArrayList<>(sectionTitleById.keySet());

        List<Quiz> quizzes = sectionIds.isEmpty()
                ? List.of() : quizRepository.findBySectionIdIn(sectionIds);
        List<Long> quizIds = quizzes.stream().map(Quiz::getId).toList();

        // 1 query duy nhất cho MỌI attempt trong cả khóa — khóa nhiều đề (vd
        // IELTS-PREP 150 đề) gọi quizReport() lặp lại 150 lần sẽ rất chậm.
        List<QuizAttempt> attempts = quizIds.isEmpty()
                ? List.of() : attemptRepository.findByQuizIdIn(quizIds);
        Map<Long, List<QuizAttempt>> attemptsByQuiz = attempts.stream()
                .collect(Collectors.groupingBy(a -> a.getQuiz().getId()));
        Map<UUID, List<QuizAttempt>> attemptsByUser = attempts.stream()
                .collect(Collectors.groupingBy(QuizAttempt::getUserId));

        List<CourseGradebookQuizRow> quizRows = new ArrayList<>();
        for (Quiz quiz : quizzes) {
            List<QuizAttempt> qAttempts = attemptsByQuiz.getOrDefault(quiz.getId(), List.of());
            List<QuizAttempt> graded = qAttempts.stream().filter(a -> a.getRawScore() != null).toList();
            Map<UUID, List<QuizAttempt>> byUser = qAttempts.stream()
                    .collect(Collectors.groupingBy(QuizAttempt::getUserId));
            BigDecimal avg = graded.isEmpty() ? null : scale(
                    graded.stream().map(QuizAttempt::getRawScore)
                            .reduce(BigDecimal.ZERO, BigDecimal::add)
                            .divide(BigDecimal.valueOf(graded.size()), 4, RoundingMode.HALF_UP));
            long passCount = 0;
            for (var e : byUser.entrySet()) {
                QuizAttempt best = e.getValue().stream()
                        .max(Comparator.comparing(a -> a.getRawScore() != null
                                ? a.getRawScore() : BigDecimal.valueOf(-1)))
                        .orElse(null);
                if (quiz.getPassMark() != null && best != null && best.getRawScore() != null
                        && best.getRawScore().compareTo(quiz.getPassMark()) >= 0) {
                    passCount++;
                }
            }
            BigDecimal passRate = byUser.isEmpty() ? null : scale(
                    BigDecimal.valueOf(passCount)
                            .divide(BigDecimal.valueOf(byUser.size()), 4, RoundingMode.HALF_UP)
                            .multiply(BigDecimal.valueOf(100)));
            // .getSection().getId() đọc thẳng FK trên proxy lazy, không chạm DB
            // — an toàn kể cả khi section đã bị xóa mềm sau khi quiz được tạo
            // (khớp cách xử lý EntityNotFoundException đã sửa ở AttemptService,
            // chỉ khác là ở đây tránh được từ đầu thay vì phải try/catch, vì
            // đằng nào cũng chỉ cần đúng cái id để tra sectionTitleById).
            String sectionTitle = sectionTitleById.getOrDefault(quiz.getSection().getId(), "—");
            quizRows.add(new CourseGradebookQuizRow(quiz.getId(), quiz.getTitle(), sectionTitle,
                    qAttempts.isEmpty() ? null : qAttempts.get(0).getMaxScore(),
                    byUser.size(), graded.size(), avg, passRate));
        }

        List<Enrollment> enrollments = enrollmentRepository.findByCourseId(courseId);
        List<CourseGradebookStudentRow> studentRows = new ArrayList<>();
        for (Enrollment enr : enrollments) {
            UUID userId = enr.getUser().getId();
            List<QuizAttempt> userAttempts = attemptsByUser.getOrDefault(userId, List.of());
            Map<Long, List<QuizAttempt>> byQuiz = userAttempts.stream()
                    .collect(Collectors.groupingBy(a -> a.getQuiz().getId()));

            List<BigDecimal> percents = new ArrayList<>();
            BigDecimal bestBand = null;
            for (List<QuizAttempt> qa : byQuiz.values()) {
                QuizAttempt best = qa.stream()
                        .max(Comparator.comparing(a -> a.getRawScore() != null
                                ? a.getRawScore() : BigDecimal.valueOf(-1)))
                        .orElse(null);
                if (best == null) {
                    continue;
                }
                if (best.getRawScore() != null && best.getMaxScore() != null
                        && best.getMaxScore().compareTo(BigDecimal.ZERO) > 0) {
                    percents.add(best.getRawScore()
                            .divide(best.getMaxScore(), 6, RoundingMode.HALF_UP)
                            .multiply(BigDecimal.valueOf(100)));
                }
                if (best.getBandScore() != null && (bestBand == null || best.getBandScore().compareTo(bestBand) > 0)) {
                    bestBand = best.getBandScore();
                }
            }
            Instant lastActivity = null;
            for (QuizAttempt a : userAttempts) {
                Instant t = a.getSubmittedAt() != null ? a.getSubmittedAt() : a.getStartedAt();
                if (t != null && (lastActivity == null || t.isAfter(lastActivity))) {
                    lastActivity = t;
                }
            }
            BigDecimal avgPercent = percents.isEmpty() ? null : scale(
                    percents.stream().reduce(BigDecimal.ZERO, BigDecimal::add)
                            .divide(BigDecimal.valueOf(percents.size()), 4, RoundingMode.HALF_UP));

            studentRows.add(new CourseGradebookStudentRow(userId, enr.getUser().getFullName(),
                    enr.getUser().getUsername(), enr.getUser().getEmail(), enr.getEnrolledAt(),
                    byQuiz.size(), quizzes.size(), avgPercent, bestBand, lastActivity));
        }
        studentRows.sort(Comparator.comparing(CourseGradebookStudentRow::userName,
                Comparator.nullsLast(Comparator.naturalOrder())));

        BigDecimal avgCompletion = (studentRows.isEmpty() || quizzes.isEmpty()) ? BigDecimal.ZERO : scale(
                BigDecimal.valueOf(studentRows.stream()
                        .mapToInt(CourseGradebookStudentRow::quizzesAttempted).sum())
                        .divide(BigDecimal.valueOf((long) studentRows.size() * quizzes.size()), 6,
                                RoundingMode.HALF_UP)
                        .multiply(BigDecimal.valueOf(100)));
        List<BigDecimal> validAvgs = studentRows.stream()
                .map(CourseGradebookStudentRow::avgPercent)
                .filter(p -> p != null)
                .toList();
        BigDecimal avgScorePercent = validAvgs.isEmpty() ? BigDecimal.ZERO : scale(
                validAvgs.stream().reduce(BigDecimal.ZERO, BigDecimal::add)
                        .divide(BigDecimal.valueOf(validAvgs.size()), 4, RoundingMode.HALF_UP));

        return new CourseGradebook(courseId, course.getTitle(), enrollments.size(), quizzes.size(),
                avgCompletion, avgScorePercent, studentRows, quizRows,
                sectionSummaries(sections, quizzes, enrollments, attemptsByUser));
    }

    /**
     * Mỗi section có đề thi: bao nhiêu đề, bao nhiêu học viên ghi danh đã làm ít nhất 1 đề, điểm
     * trung bình (mỗi học viên lấy điểm cao nhất từng đề trong section rồi trung bình, sau đó
     * trung bình các học viên). Section không có đề thi bị bỏ qua — không có gì để xem điểm.
     */
    private List<CourseGradebookSectionRow> sectionSummaries(List<CourseSection> sections,
            List<Quiz> quizzes, List<Enrollment> enrollments, Map<UUID, List<QuizAttempt>> attemptsByUser) {
        Map<Long, Set<Long>> quizIdsBySection = new java.util.HashMap<>();
        for (Quiz q : quizzes) {
            // .getSection().getId() đọc thẳng FK trên proxy lazy, không chạm DB (xem courseGradebook).
            quizIdsBySection.computeIfAbsent(q.getSection().getId(), k -> new java.util.HashSet<>()).add(q.getId());
        }
        List<CourseGradebookSectionRow> rows = new ArrayList<>();
        for (CourseSection sec : sections) {
            Set<Long> quizIds = quizIdsBySection.get(sec.getId());
            if (quizIds == null || quizIds.isEmpty()) {
                continue;
            }
            int attempted = 0;
            List<BigDecimal> studentAvgs = new ArrayList<>();
            for (Enrollment enr : enrollments) {
                Map<Long, List<QuizAttempt>> byQuiz = attemptsByUser
                        .getOrDefault(enr.getUser().getId(), List.of()).stream()
                        .filter(a -> quizIds.contains(a.getQuiz().getId()))
                        .collect(Collectors.groupingBy(a -> a.getQuiz().getId()));
                if (byQuiz.isEmpty()) {
                    continue;
                }
                attempted++;
                List<BigDecimal> percents = byQuiz.values().stream()
                        .map(list -> percentOf(bestAttempt(list)))
                        .filter(Objects::nonNull).toList();
                if (!percents.isEmpty()) {
                    studentAvgs.add(average(percents));
                }
            }
            rows.add(new CourseGradebookSectionRow(sec.getId(), sec.getTitle(), quizIds.size(), attempted,
                    studentAvgs.isEmpty() ? null : average(studentAvgs)));
        }
        return rows;
    }

    /**
     * Điểm của 1 section: mọi học viên ghi danh × mọi đề trong section (vd UNIT 1_listening có 4 bài
     * homework thì mỗi học viên 1 dòng, 4 cột điểm + điểm trung bình section). Mỗi ô lấy lượt làm có
     * điểm cao nhất, cùng cách tính với sổ điểm cả khóa. Cùng quyền 'report:viewlive' theo context
     * của khóa học như {@link #courseGradebook}.
     */
    @Transactional(readOnly = true)
    public SectionGradebook sectionGradebook(UUID uid, Long courseId, Long sectionId) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy khóa học"));
        permissionService.requireCapability(uid, "report:viewlive", ctxId(course.getContext()));
        CourseSection section = courseSectionRepository.findById(sectionId)
                .filter(s -> s.getCourse().getId().equals(courseId))
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy section trong khóa học này"));

        List<Quiz> quizzes = new ArrayList<>(quizRepository.findBySectionIdIn(List.of(sectionId)));
        quizzes.sort(Comparator.comparingInt(Quiz::getSortOrder).thenComparing(Quiz::getId));
        List<Long> quizIds = quizzes.stream().map(Quiz::getId).toList();
        List<QuizAttempt> attempts = quizIds.isEmpty()
                ? List.of() : attemptRepository.findByQuizIdIn(quizIds);
        Map<UUID, Map<Long, List<QuizAttempt>>> attemptsByUserQuiz = attempts.stream()
                .collect(Collectors.groupingBy(QuizAttempt::getUserId,
                        Collectors.groupingBy(a -> a.getQuiz().getId())));

        List<SectionGradebookQuiz> columns = new ArrayList<>();
        for (Quiz quiz : quizzes) {
            BigDecimal maxScore = attempts.stream()
                    .filter(a -> a.getQuiz().getId().equals(quiz.getId()) && a.getMaxScore() != null)
                    .map(QuizAttempt::getMaxScore).findFirst().orElse(null);
            columns.add(new SectionGradebookQuiz(quiz.getId(), quiz.getTitle(), maxScore));
        }

        List<SectionGradebookStudentRow> rows = new ArrayList<>();
        for (Enrollment enr : enrollmentRepository.findByCourseId(courseId)) {
            Map<Long, List<QuizAttempt>> byQuiz = attemptsByUserQuiz
                    .getOrDefault(enr.getUser().getId(), Map.of());
            List<SectionGradebookCell> cells = new ArrayList<>();
            List<BigDecimal> percents = new ArrayList<>();
            int attempted = 0;
            for (Quiz quiz : quizzes) {
                SectionGradebookCell cell = cellFor(quiz.getId(), byQuiz.getOrDefault(quiz.getId(), List.of()));
                cells.add(cell);
                if (cell.attempts() > 0) {
                    attempted++;
                }
                if (cell.percent() != null) {
                    percents.add(cell.percent());
                }
            }
            rows.add(new SectionGradebookStudentRow(enr.getUser().getId(), enr.getUser().getFullName(),
                    enr.getUser().getUsername(), cells, attempted,
                    percents.isEmpty() ? null : average(percents)));
        }
        rows.sort(Comparator.comparing(SectionGradebookStudentRow::userName,
                Comparator.nullsLast(Comparator.naturalOrder())));

        return new SectionGradebook(courseId, course.getTitle(), section.getId(), section.getTitle(),
                columns, rows);
    }

    private SectionGradebookCell cellFor(Long quizId, List<QuizAttempt> attempts) {
        QuizAttempt best = bestAttempt(attempts);
        if (best == null) {
            return new SectionGradebookCell(quizId, null, null, null, null, 0, false, null, null, null, null);
        }
        // Chưa lượt nào có điểm (vd đang làm dở) → hiện lượt MỚI NHẤT thay vì 1 lượt bất kỳ.
        if (best.getRawScore() == null) {
            best = attempts.stream().max(Comparator.comparing(QuizAttempt::getStartedAt,
                    Comparator.nullsFirst(Comparator.naturalOrder()))).orElse(best);
        }
        BigDecimal percent = percentOf(best);
        return new SectionGradebookCell(quizId, best.getRawScore(), best.getMaxScore(),
                percent == null ? null : scale(percent), best.getBandScore(), attempts.size(),
                best.getRawScore() != null, best.getId(), best.getStartedAt(), best.getSubmittedAt(),
                best.getStatus() == null ? null : best.getStatus().name());
    }

    /**
     * MỌI lượt làm bài của mọi tài khoản trên các đề của khóa (tab "Tất cả lượt làm"), mới bắt đầu trước. Cùng
     * quyền với sổ điểm khóa (report:viewlive tại khóa). 3 truy vấn gộp cho cả khóa, không lặp theo lượt.
     */
    @Transactional(readOnly = true)
    public List<CourseAttemptRow> courseAttempts(UUID uid, Long courseId) {
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy khóa học"));
        permissionService.requireCapability(uid, "report:viewlive", ctxId(course.getContext()));

        List<CourseSection> sections = courseSectionRepository.findByCourseIdOrderBySortOrderAscIdAsc(courseId);
        Map<Long, String> sectionTitleById = sections.stream()
                .collect(Collectors.toMap(CourseSection::getId, CourseSection::getTitle));
        if (sectionTitleById.isEmpty()) {
            return List.of();
        }
        Map<Long, Quiz> quizById = quizRepository.findBySectionIdIn(new ArrayList<>(sectionTitleById.keySet()))
                .stream().collect(Collectors.toMap(Quiz::getId, q -> q));
        if (quizById.isEmpty()) {
            return List.of();
        }
        List<QuizAttempt> attempts = attemptRepository.findByQuizIdIn(new ArrayList<>(quizById.keySet()));
        if (attempts.isEmpty()) {
            return List.of();
        }
        List<Long> attemptIds = attempts.stream().map(QuizAttempt::getId).toList();
        java.util.Set<Long> ungraded = new java.util.HashSet<>();
        java.util.Set<Long> edited = new java.util.HashSet<>();
        for (int i = 0; i < attemptIds.size(); i += 5000) {
            List<Long> chunk = attemptIds.subList(i, Math.min(attemptIds.size(), i + 5000));
            ungraded.addAll(answerRepository.findAttemptIdsWithUngradedEssay(chunk));
            edited.addAll(gradeHistoryRepository.findAttemptIdsWithHistory(chunk));
        }
        Map<UUID, User> users = userRepository.findAllById(attempts.stream().map(QuizAttempt::getUserId)
                .distinct().toList()).stream().collect(Collectors.toMap(User::getId, u -> u));

        return attempts.stream()
                .sorted(Comparator.comparing(QuizAttempt::getStartedAt,
                        Comparator.nullsLast(Comparator.reverseOrder())))
                .map(a -> {
                    Quiz quiz = quizById.get(a.getQuiz().getId());
                    User u = users.get(a.getUserId());
                    Long sectionId = quiz.getSection() != null ? quiz.getSection().getId() : null;
                    return new CourseAttemptRow(a.getId(), a.getUserId(),
                            u != null ? u.getFullName() : null, u != null ? u.getUsername() : null,
                            quiz.getId(), quiz.getTitle(), sectionId,
                            sectionId != null ? sectionTitleById.get(sectionId) : null,
                            a.getAttemptNumber(), a.getStatus() == null ? null : a.getStatus().name(),
                            a.getStartedAt(), a.getSubmittedAt(), a.getRawScore(), a.getMaxScore(),
                            a.getBandScore(), a.getViolations(),
                            ungraded.contains(a.getId()) && a.getStatus() != AttemptStatus.IN_PROGRESS,
                            edited.contains(a.getId()));
                }).toList();
    }

    /** Lượt làm có điểm cao nhất; lượt chưa có điểm xếp sau mọi lượt đã có điểm. */
    static QuizAttempt bestAttempt(List<QuizAttempt> attempts) {
        return attempts.stream()
                .max(Comparator.comparing(a -> a.getRawScore() != null
                        ? a.getRawScore() : BigDecimal.valueOf(-1)))
                .orElse(null);
    }

    /** Phần trăm điểm của 1 lượt làm, null nếu chưa có điểm hoặc không có điểm tối đa. */
    static BigDecimal percentOf(QuizAttempt a) {
        if (a == null || a.getRawScore() == null || a.getMaxScore() == null
                || a.getMaxScore().compareTo(BigDecimal.ZERO) <= 0) {
            return null;
        }
        return a.getRawScore().divide(a.getMaxScore(), 6, RoundingMode.HALF_UP)
                .multiply(BigDecimal.valueOf(100));
    }

    private BigDecimal average(List<BigDecimal> values) {
        return scale(values.stream().reduce(BigDecimal.ZERO, BigDecimal::add)
                .divide(BigDecimal.valueOf(values.size()), 4, RoundingMode.HALF_UP));
    }

    // ---- Admin system analytics ----

    @Transactional(readOnly = true)
    public SystemAnalytics systemAnalytics(UUID uid) {
        permissionService.requireSystemCapability(uid, "report:viewlive");
        // Doanh thu chỉ dành cho quản trị viên hệ thống: giáo viên (có report:viewlive) vẫn xem số người dùng,
        // khóa học, ghi danh, lượt thi nhưng không thấy doanh thu (quyết định của chủ dự án 04/11/2026).
        boolean showRevenue = permissionService.hasSystemCapability(uid, "system:manage");

        // Tính trong CSDL thay vì tải toàn bộ ghi danh, và bỏ qua khóa đã xóa (đọc khóa đã xóa qua
        // ghi danh từng làm API này lỗi 500 ngay khi admin xóa một khóa còn học viên).
        BigDecimal revenue = showRevenue ? enrollmentRepository.sumPriceOfLiveCourses() : null;

        // 6 tháng gần nhất
        Map<String, long[]> monthCount = new LinkedHashMap<>();
        Map<String, BigDecimal> monthRevenue = new LinkedHashMap<>();
        YearMonth now = YearMonth.now(ZoneOffset.UTC);
        List<String> months = new ArrayList<>();
        for (int i = 5; i >= 0; i--) {
            String key = now.minusMonths(i).toString();
            months.add(key);
            monthCount.put(key, new long[] {0});
            monthRevenue.put(key, BigDecimal.ZERO);
        }
        Instant since = now.minusMonths(5).atDay(1).atStartOfDay(ZoneOffset.UTC).toInstant();
        for (Object[] row : enrollmentRepository.enrolledAtAndPriceSince(since)) {
            Instant enrolledAt = (Instant) row[0];
            BigDecimal price = row[1] == null ? BigDecimal.ZERO : (BigDecimal) row[1];
            String key = YearMonth.from(enrolledAt.atOffset(ZoneOffset.UTC)).toString();
            if (monthCount.containsKey(key)) {
                monthCount.get(key)[0]++;
                monthRevenue.put(key, monthRevenue.get(key).add(price));
            }
        }
        List<MonthlyPoint> monthly = months.stream()
                .map(m -> new MonthlyPoint(m, monthCount.get(m)[0], showRevenue ? monthRevenue.get(m) : null))
                .toList();

        return new SystemAnalytics(userRepository.count(), courseRepository.count(),
                enrollmentRepository.countInLiveCourses(), quizRepository.count(),
                attemptRepository.count(), revenue, monthly);
    }

    private BigDecimal scale(BigDecimal v) {
        return v.setScale(2, RoundingMode.HALF_UP);
    }

    private Long ctxId(Context ctx) {
        return ctx == null ? contextService.requireSystemContext().getId() : ctx.getId();
    }
}
