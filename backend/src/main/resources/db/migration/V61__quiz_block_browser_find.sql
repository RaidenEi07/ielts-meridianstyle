-- Tùy chọn từng đề: chặn phím tìm trong trang (Ctrl/Cmd+F, F3, Ctrl+G) khi làm bài. Mặc định tắt.
ALTER TABLE quizzes ADD COLUMN block_browser_find BOOLEAN NOT NULL DEFAULT FALSE;
