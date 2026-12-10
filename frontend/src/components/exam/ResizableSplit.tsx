"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Khung chia đôi màn hình theo chiều ngang, có thanh kéo ở giữa để đổi tỉ lệ —
 * dùng chung cho phần Đọc (bài đọc | câu hỏi) và phần Viết (đề bài | ô soạn),
 * bám đúng bố cục phòng thi IELTS trên máy thật (và YouPass): hai cột cuộn độc
 * lập, chỉ thanh giữa kéo được.
 *
 * Tách riêng (thay vì lặp lại logic kéo cũ trong ReadingSplitPane) để Đọc và
 * Viết dùng y hệt một cơ chế — kéo bằng chuột lẫn chạm, kẹp trong [min,max],
 * và không chọn nhầm chữ trong lúc kéo.
 */
export function ResizableSplit({
  left,
  right,
  initialLeftPct = 50,
  minPct = 30,
  maxPct = 70,
  heightStyle,
  testId,
}: {
  left: React.ReactNode;
  right: React.ReactNode;
  /** Tỉ lệ cột trái ban đầu (%). */
  initialLeftPct?: number;
  minPct?: number;
  maxPct?: number;
  /** Chiều cao vùng chia — mặc định lấp đầy khung cha (đã bị giới hạn chiều
   * cao bởi ExamChrome qua flex-1/min-h-0). */
  heightStyle?: string;
  testId?: string;
}) {
  const [leftPct, setLeftPct] = useState(initialLeftPct);
  const containerRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const moveTo = useCallback(
    (clientX: number) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const pct = ((clientX - rect.left) / rect.width) * 100;
      setLeftPct(Math.min(maxPct, Math.max(minPct, pct)));
    },
    [minPct, maxPct],
  );

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      e.preventDefault();
      moveTo(e.clientX);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!draggingRef.current || e.touches.length === 0) return;
      moveTo(e.touches[0].clientX);
    };
    const stop = () => {
      draggingRef.current = false;
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", stop);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", stop);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", stop);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", stop);
    };
  }, [moveTo]);

  const startDrag = () => {
    draggingRef.current = true;
    // Chặn bôi đen chữ và giữ con trỏ kéo trong suốt thao tác, kể cả khi chuột
    // trượt ra ngoài thanh chia.
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
  };

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      className="flex h-full"
      style={heightStyle ? { height: heightStyle } : undefined}
    >
      <div className="min-w-0 overflow-y-auto" style={{ width: `${leftPct}%` }}>
        {left}
      </div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-valuenow={Math.round(leftPct)}
        onMouseDown={startDrag}
        onTouchStart={startDrag}
        title="Kéo để đổi tỉ lệ hai cột"
        data-testid="exam-split-handle"
        className="group relative flex w-2 shrink-0 cursor-col-resize items-center justify-center bg-border transition-colors hover:bg-text"
      >
        {/* Núm kéo nổi ở giữa thanh — gợi ý kéo được, giống thanh chia của
            giao diện thi thật; dùng ký tự mũi tên hai chiều thay vì icon để
            không kéo thêm phụ thuộc. */}
        <span className="pointer-events-none absolute grid h-7 w-5 place-items-center rounded-sm border border-border bg-surface text-[10px] leading-none text-muted group-hover:border-text group-hover:text-text">
          ⟷
        </span>
      </div>
      <div className="min-w-0 flex-1 overflow-y-auto" style={{ width: `${100 - leftPct}%` }}>
        {right}
      </div>
    </div>
  );
}
