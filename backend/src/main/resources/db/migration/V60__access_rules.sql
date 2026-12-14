-- Điều kiện mở/khóa (giống "Restrict access" của Moodle) cho buổi học và bài quiz.
-- NULL = không giới hạn. Nội dung là JSON {match, hideWhenLocked, conditions[]} do AccessRuleService kiểm tra.
ALTER TABLE course_sections ADD COLUMN access_rules JSONB;
ALTER TABLE quizzes ADD COLUMN access_rules JSONB;
