-- Web con nhớ bài đọc (passage) của mình đến từ passage nào bên web tổng, giống
-- questions.master_question_id (V43). Trước đây passage chỉ được dò theo TIÊU ĐỀ, nên
-- nhiều bài đọc khác nhau cùng tên (vd 25 bài "Part 4") bị gộp nhầm vào 1 bài, và
-- nội dung sửa bên web tổng không bao giờ được cập nhật khi gửi lại.
ALTER TABLE passages ADD COLUMN master_passage_id BIGINT;
CREATE INDEX ix_passages_master_passage_id ON passages (master_passage_id);
