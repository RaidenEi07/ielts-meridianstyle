package com.meridian.quiz;

import java.time.Duration;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Định kỳ tự nộp + chấm các lượt làm bài có giới hạn thời gian đã quá hạn mà học viên bỏ dở (đóng trình duyệt,
 * mất mạng). Trước đây các lượt này kẹt ở "đang làm" cho tới khi học viên mở lại đề, nên không có điểm trong sổ.
 */
@Component
public class ExpiredAttemptCloser {

    private static final Logger log = LoggerFactory.getLogger(ExpiredAttemptCloser.class);

    /** Chừa thời gian cho trình duyệt tự nộp đúng lúc hết giờ trước khi máy chủ đóng hộ. */
    private static final Duration GRACE = Duration.ofMinutes(2);

    private final QuizAttemptRepository attemptRepository;
    private final AttemptService attemptService;

    public ExpiredAttemptCloser(QuizAttemptRepository attemptRepository, AttemptService attemptService) {
        this.attemptRepository = attemptRepository;
        this.attemptService = attemptService;
    }

    @Scheduled(initialDelayString = "PT1M", fixedDelayString = "${meridian.attempts.expiry-sweep:PT5M}")
    public void closeExpiredAttempts() {
        int closed = 0;
        for (Long id : attemptRepository.findExpiredInProgressIds(Instant.now().minus(GRACE))) {
            try {
                if (attemptService.finalizeIfExpired(id)) {
                    closed++;
                }
            } catch (RuntimeException e) {
                log.warn("Không tự nộp được lượt làm bài {} đã quá hạn: {}", id, e.getMessage());
            }
        }
        if (closed > 0) {
            log.info("Đã tự nộp {} lượt làm bài quá hạn", closed);
        }
    }
}
