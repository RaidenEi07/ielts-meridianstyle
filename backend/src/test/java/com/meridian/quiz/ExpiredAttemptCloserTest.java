package com.meridian.quiz;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/** Lượt làm bài quá hạn mà học viên bỏ dở phải được tự nộp; một lượt lỗi không chặn các lượt khác. */
@ExtendWith(MockitoExtension.class)
class ExpiredAttemptCloserTest {

    @Mock private QuizAttemptRepository attemptRepository;
    @Mock private AttemptService attemptService;

    @Test
    void finalizesEveryExpiredAttempt_andKeepsGoingWhenOneFails() {
        when(attemptRepository.findExpiredInProgressIds(any())).thenReturn(List.of(1L, 2L, 3L));
        when(attemptService.finalizeIfExpired(1L)).thenReturn(true);
        when(attemptService.finalizeIfExpired(2L)).thenThrow(new IllegalStateException("hỏng"));
        when(attemptService.finalizeIfExpired(3L)).thenReturn(true);

        new ExpiredAttemptCloser(attemptRepository, attemptService).closeExpiredAttempts();

        verify(attemptService).finalizeIfExpired(1L);
        verify(attemptService).finalizeIfExpired(2L);
        verify(attemptService).finalizeIfExpired(3L);
    }

    @Test
    void leavesAGracePeriodBeforeClosing() {
        when(attemptRepository.findExpiredInProgressIds(any())).thenReturn(List.of());
        Instant before = Instant.now();

        new ExpiredAttemptCloser(attemptRepository, attemptService).closeExpiredAttempts();

        ArgumentCaptor<Instant> cutoff = ArgumentCaptor.forClass(Instant.class);
        verify(attemptRepository).findExpiredInProgressIds(cutoff.capture());
        // trình duyệt được ít nhất 1 phút để tự nộp đúng lúc hết giờ trước khi máy chủ đóng hộ
        org.assertj.core.api.Assertions.assertThat(cutoff.getValue()).isBefore(before.minus(Duration.ofMinutes(1)));
    }
}
