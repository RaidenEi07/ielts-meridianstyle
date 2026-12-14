package com.meridian.gradebook;

import com.meridian.common.ApiException;
import com.meridian.gradebook.dto.AnswerGradingDto;
import com.meridian.gradebook.dto.AttemptAnswersDto;
import com.meridian.gradebook.dto.GradeAnswerRequest;
import com.meridian.gradebook.dto.GradeHistoryDto;
import com.meridian.question.QuestionService;
import com.meridian.quiz.AttemptService;
import com.meridian.quiz.QuizAttempt;
import com.meridian.quiz.QuizAttemptAnswer;
import com.meridian.quiz.QuizAttemptAnswerRepository;
import com.meridian.quiz.QuizAttemptRepository;
import com.meridian.quiz.QuizQuestion;
import com.meridian.quiz.QuizQuestionRepository;
import com.meridian.quiz.dto.AttemptDtos.AttemptResult;
import com.meridian.rbac.Context;
import com.meridian.rbac.ContextService;
import com.meridian.rbac.PermissionService;
import com.meridian.question.dto.QuestionDetailDto;
import com.meridian.user.User;
import com.meridian.user.UserRepository;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Chấm tay câu trả lời (Essay) + ghi audit, rồi tính lại điểm lượt làm. */
@Service
public class GradingAdminService {

    /** Tối đa số lượt làm mỗi lần xuất kèm đề + bài làm. */
    static final int MAX_BULK_ATTEMPTS = 300;

    private final QuizAttemptAnswerRepository answerRepository;
    private final QuizAttemptRepository attemptRepository;
    private final QuizQuestionRepository quizQuestionRepository;
    private final GradeHistoryRepository gradeHistoryRepository;
    private final PermissionService permissionService;
    private final ContextService contextService;
    private final AttemptService attemptService;
    private final QuestionService questionService;
    private final AnswerDisplayService answerDisplayService;
    private final UserRepository userRepository;

    public GradingAdminService(QuizAttemptAnswerRepository answerRepository,
            QuizAttemptRepository attemptRepository,
            QuizQuestionRepository quizQuestionRepository,
            GradeHistoryRepository gradeHistoryRepository,
            PermissionService permissionService, ContextService contextService,
            AttemptService attemptService, QuestionService questionService,
            AnswerDisplayService answerDisplayService, UserRepository userRepository) {
        this.answerRepository = answerRepository;
        this.attemptRepository = attemptRepository;
        this.quizQuestionRepository = quizQuestionRepository;
        this.gradeHistoryRepository = gradeHistoryRepository;
        this.permissionService = permissionService;
        this.contextService = contextService;
        this.attemptService = attemptService;
        this.questionService = questionService;
        this.answerDisplayService = answerDisplayService;
        this.userRepository = userRepository;
    }

    /**
     * Danh sách câu trả lời của một lượt làm (kèm answerId) cho giáo viên chấm.
     * Duyệt theo TOÀN BỘ câu hỏi của quiz (không chỉ những câu đã có trong
     * quiz_attempt_answers) — thí sinh bỏ trống 1 câu thì không có row nào cho
     * câu đó, nếu chỉ liệt kê theo answerRepository sẽ lặng lẽ thiếu mất các
     * câu bị bỏ trống, gây hiểu lầm khi đối chiếu với điểm tổng của lượt làm.
     */
    @Transactional(readOnly = true)
    public List<AnswerGradingDto> answersForGrading(UUID uid, Long attemptId) {
        QuizAttempt attempt = attemptRepository.findById(attemptId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy lượt làm"));
        permissionService.requireCapability(uid, "quiz:regrade", ctxId(attempt.getQuiz().getContext()));
        return buildAnswers(attempt, new HashMap<>(), new HashMap<>());
    }

    /**
     * Câu trả lời của nhiều lượt làm cùng lúc — cho "xuất kèm đề + bài làm". Câu hỏi được tải 1 lần cho mọi lượt
     * dùng chung đề (không tải lại từng câu cho từng lượt). Quyền kiểm theo từng đề, giống xem 1 lượt.
     */
    @Transactional(readOnly = true)
    public List<AttemptAnswersDto> answersForGradingBulk(UUID uid, List<Long> attemptIds) {
        List<Long> ids = attemptIds == null ? List.of()
                : new ArrayList<>(new LinkedHashSet<>(attemptIds.stream().filter(Objects::nonNull).toList()));
        if (ids.isEmpty()) {
            return List.of();
        }
        if (ids.size() > MAX_BULK_ATTEMPTS) {
            throw ApiException.badRequest("Mỗi lần xuất tối đa " + MAX_BULK_ATTEMPTS + " bài làm");
        }
        Map<Long, QuizAttempt> byId = attemptRepository.findAllById(ids).stream()
                .collect(Collectors.toMap(QuizAttempt::getId, Function.identity()));
        Set<Long> checkedContexts = new HashSet<>();
        Map<Long, QuestionDetailDto> questionCache = new HashMap<>();
        Map<Long, List<QuizQuestion>> quizQuestionCache = new HashMap<>();
        List<AttemptAnswersDto> out = new ArrayList<>();
        for (Long id : ids) {
            QuizAttempt attempt = byId.get(id);
            if (attempt == null) {
                continue;
            }
            Long ctx = ctxId(attempt.getQuiz().getContext());
            if (checkedContexts.add(ctx)) {
                permissionService.requireCapability(uid, "quiz:regrade", ctx);
            }
            out.add(new AttemptAnswersDto(id, buildAnswers(attempt, questionCache, quizQuestionCache)));
        }
        return out;
    }

    private List<AnswerGradingDto> buildAnswers(QuizAttempt attempt, Map<Long, QuestionDetailDto> questionCache,
            Map<Long, List<QuizQuestion>> quizQuestionCache) {
        Map<Long, QuizAttemptAnswer> answersByQuizQuestionId = answerRepository.findByAttemptId(attempt.getId())
                .stream()
                .collect(Collectors.toMap(QuizAttemptAnswer::getQuizQuestionId, a -> a, (x, y) -> x));

        List<QuizQuestion> quizQuestions = quizQuestionCache.computeIfAbsent(attempt.getQuiz().getId(),
                quizQuestionRepository::findByQuizIdOrderBySortOrderAscIdAsc);

        return quizQuestions.stream().map(qq -> {
            var q = questionCache.computeIfAbsent(qq.getQuestionId(), questionService::getQuestion);
            String type = q.type();
            String stem = q.stem() != null ? q.stem() : q.name();
            QuizAttemptAnswer a = answersByQuizQuestionId.get(qq.getId());
            if (a == null) {
                var display = answerDisplayService.describe(q, null);
                return new AnswerGradingDto(null, qq.getId(), type, q.name(), null,
                        qq.getMark(), BigDecimal.ZERO, null, "ESSAY".equals(type), false,
                        stem, display.correctAnswerText(), null, null);
            }
            var display = answerDisplayService.describe(q, a.getResponse());
            return new AnswerGradingDto(a.getId(), qq.getId(), type, q.name(), a.getResponse(),
                    qq.getMark(), a.getAwardedMark(), a.getCorrect(), "ESSAY".equals(type), true,
                    stem, display.correctAnswerText(), display.studentAnswerText(), a.getFeedback());
        }).toList();
    }

    @Transactional
    public AttemptResult gradeAnswer(UUID uid, Long attemptId, Long answerId,
            GradeAnswerRequest req) {
        QuizAttempt attempt = attemptRepository.findById(attemptId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy lượt làm"));
        permissionService.requireCapability(uid, "quiz:regrade", ctxId(attempt.getQuiz().getContext()));

        QuizAttemptAnswer answer = answerRepository.findById(answerId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy câu trả lời"));
        if (!answer.getAttemptId().equals(attemptId)) {
            throw ApiException.badRequest("Câu trả lời không thuộc lượt làm này");
        }

        QuizQuestion qq = quizQuestionRepository.findById(answer.getQuizQuestionId())
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy câu trong quiz"));
        BigDecimal mark = req.awardedMark();
        if (mark.compareTo(BigDecimal.ZERO) < 0 || mark.compareTo(qq.getMark()) > 0) {
            throw ApiException.badRequest("Điểm phải trong khoảng 0.." + qq.getMark());
        }

        String feedback = req.feedback() == null ? null : req.feedback().strip();
        String note = feedback != null && !feedback.isEmpty() ? feedback
                : (req.reason() == null || req.reason().isBlank() ? null : req.reason().strip());

        GradeHistory history = new GradeHistory();
        history.setAttemptId(attemptId);
        history.setAnswerId(answerId);
        history.setChangedBy(uid);
        history.setOldMark(answer.getAwardedMark());
        history.setNewMark(mark);
        history.setReason(note);
        gradeHistoryRepository.save(history);

        answer.setAwardedMark(mark);
        answer.setCorrect(mark.compareTo(BigDecimal.ZERO) > 0);
        if (feedback != null) {
            answer.setFeedback(feedback.isEmpty() ? null : feedback);
        }
        answerRepository.save(answer);

        return attemptService.recomputeScores(attemptId);
    }

    /** Nhật ký chấm/sửa điểm của 1 lượt làm, mới nhất trước — kèm tên người sửa và tên câu hỏi. */
    @Transactional(readOnly = true)
    public List<GradeHistoryDto> history(UUID uid, Long attemptId) {
        QuizAttempt attempt = attemptRepository.findById(attemptId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy lượt làm"));
        permissionService.requireCapability(uid, "quiz:regrade", ctxId(attempt.getQuiz().getContext()));
        List<GradeHistory> rows = gradeHistoryRepository.findByAttemptIdOrderByCreatedAtDesc(attemptId);
        if (rows.isEmpty()) {
            return List.of();
        }
        Map<UUID, User> users = userRepository.findAllById(rows.stream().map(GradeHistory::getChangedBy)
                .filter(Objects::nonNull).distinct().toList()).stream()
                .collect(Collectors.toMap(User::getId, Function.identity()));
        // answerId -> tên câu hỏi (qua quiz_question -> question).
        Map<Long, String> questionNameByAnswer = new HashMap<>();
        Map<Long, QuizQuestion> qqById = quizQuestionRepository.findByQuizIdOrderBySortOrderAscIdAsc(
                attempt.getQuiz().getId()).stream().collect(Collectors.toMap(QuizQuestion::getId, x -> x));
        int[] position = {0};
        Map<Long, Integer> numberByQq = new HashMap<>();
        qqById.values().stream()
                .sorted(java.util.Comparator.comparingInt(QuizQuestion::getSortOrder)
                        .thenComparing(QuizQuestion::getId))
                .forEach(x -> numberByQq.put(x.getId(), ++position[0]));
        for (QuizAttemptAnswer a : answerRepository.findByAttemptId(attemptId)) {
            QuizQuestion qq = qqById.get(a.getQuizQuestionId());
            if (qq == null) {
                continue;
            }
            String name;
            try {
                name = questionService.getQuestion(qq.getQuestionId()).name();
            } catch (ApiException e) {
                name = null;
            }
            questionNameByAnswer.put(a.getId(), "Câu " + numberByQq.get(qq.getId())
                    + (name != null && !name.isBlank() ? " — " + name : ""));
        }
        return rows.stream().map(h -> {
            User u = h.getChangedBy() == null ? null : users.get(h.getChangedBy());
            return new GradeHistoryDto(h.getId(), h.getAnswerId(), h.getChangedBy(),
                    u != null ? u.getFullName() : null, u != null ? u.getUsername() : null,
                    h.getAnswerId() != null ? questionNameByAnswer.get(h.getAnswerId()) : null,
                    h.getOldMark(), h.getNewMark(), h.getReason(), h.getCreatedAt());
        }).toList();
    }

    private Long ctxId(Context ctx) {
        return ctx == null ? contextService.requireSystemContext().getId() : ctx.getId();
    }
}
