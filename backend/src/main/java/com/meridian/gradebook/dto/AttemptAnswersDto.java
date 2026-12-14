package com.meridian.gradebook.dto;

import java.util.List;

/** Câu trả lời của 1 lượt làm (dùng cho xuất nhiều bài làm cùng lúc kèm đề + bài làm). */
public record AttemptAnswersDto(Long attemptId, List<AnswerGradingDto> answers) {
}
