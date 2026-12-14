-- Nhận xét của giáo viên cho từng câu trả lời (chủ yếu bài Writing chấm tay) — học viên thấy khi xem lại bài.
ALTER TABLE quiz_attempt_answers ADD COLUMN feedback TEXT;

-- Nhật ký chấm/sửa điểm giữ nguyên văn nhận xét (trước đây giới hạn 255 ký tự).
ALTER TABLE grade_history ALTER COLUMN reason TYPE TEXT;
