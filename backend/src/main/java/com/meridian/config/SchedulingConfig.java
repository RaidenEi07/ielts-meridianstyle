package com.meridian.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/** Bật các tác vụ chạy định kỳ (vd. tự nộp lượt làm bài quá hạn — ExpiredAttemptCloser). */
@Configuration
@EnableScheduling
public class SchedulingConfig {
}
