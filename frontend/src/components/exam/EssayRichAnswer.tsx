"use client";

import TextAlign from "@tiptap/extension-text-align";
import type { Editor, Extensions } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  Columns3,
  Italic,
  List,
  ListOrdered,
  Redo2,
  Rows3,
  Underline as UnderlineIcon,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { useEffect } from "react";
import {
  CustomTable,
  CustomTableCell,
  CustomTableHeader,
  CustomTableRow,
} from "@/components/richtext/TableExtensions";

/**
 * Bộ extension cho bài Essay có "khung trả lời" (Response template), dùng cả lúc học viên soạn lẫn lúc
 * giáo viên xem bài. Cố ý KHÔNG có link/ảnh: học viên chỉ điền chữ vào khung. Hiển thị bài qua
 * chính schema này còn có tác dụng lọc HTML: ProseMirror chỉ giữ thẻ/thuộc tính nằm trong schema,
 * nên HTML lạ học viên gửi thẳng qua API (script, onerror, javascript:...) không chạy được ở máy
 * giáo viên.
 */
export const ESSAY_ANSWER_EXTENSIONS: Extensions = [
  StarterKit.configure({ link: false }),
  TextAlign.configure({ types: ["paragraph", "tableCell", "tableHeader"] }),
  CustomTable,
  CustomTableRow,
  CustomTableCell,
  CustomTableHeader,
];

/** Khung trả lời "trống" (chỉ có thẻ rỗng, không chữ, không bảng) coi như không đặt. */
export function isBlankHtml(html: string | null | undefined): boolean {
  if (!html) return true;
  if (/<(table|img)\b/i.test(html)) return false;
  return html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim() === "";
}

export function essayPlainText(editor: Editor): string {
  return editor.getText({ blockSeparator: "\n" });
}

function ToolButton({
  icon: Icon,
  label,
  onClick,
  active,
  disabled,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      className={`rounded p-1.5 hover:bg-soft disabled:opacity-40 ${active ? "bg-soft text-accent" : "text-muted"}`}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

/**
 * Ô soạn bài Essay có định dạng, điền sẵn khung trả lời giáo viên đặt (vd 1 bảng) — học viên sửa ngay
 * trong khung đó. Lưu cả `html` (để xem lại đúng khung) lẫn `text` (đếm từ, CSV/PDF, chấm điểm như cũ).
 */
export function EssayRichAnswer({
  html,
  onChange,
  readOnly = false,
}: {
  html: string;
  onChange: (text: string, html: string) => void;
  readOnly?: boolean;
}) {
  const editor = useEditor({
    extensions: ESSAY_ANSWER_EXTENSIONS,
    content: html,
    editable: !readOnly,
    immediatelyRender: false,
    // Chỉ lưu khi học viên thực sự sửa: lúc mở, plugin bảng tự chuẩn hóa khung (thêm colgroup...) cũng phát
    // "update" — không chặn thì khung chưa đụng tới vẫn bị lưu thành bài làm và câu hiện như "đã trả lời".
    onUpdate: ({ editor }) => {
      if (editor.isFocused) onChange(essayPlainText(editor), editor.getHTML());
    },
    editorProps: {
      attributes: {
        class: "prose prose-sm dark:prose-invert max-w-none min-h-full px-6 py-5 focus:outline-none",
        "data-testid": "essay-rich-answer-content",
      },
    },
  });

  useEffect(() => {
    editor?.setEditable(!readOnly);
  }, [editor, readOnly]);

  // Bài đã lưu tải về sau khi ô soạn đã dựng (hoặc chuyển câu) — chỉ ghi đè khi học viên không đang gõ.
  useEffect(() => {
    if (editor && !editor.isFocused && html !== editor.getHTML()) {
      editor.commands.setContent(html, { emitUpdate: false });
    }
  }, [editor, html]);

  const inTable = editor?.isActive("table") ?? false;

  return (
    <div data-testid="EssayRichAnswer" className="flex min-h-0 flex-1 flex-col">
      {!readOnly && editor && (
        <div className="flex flex-wrap items-center gap-0.5 border-b border-border px-3 py-1">
          <ToolButton icon={Undo2} label="Hoàn tác" onClick={() => editor.chain().focus().undo().run()} />
          <ToolButton icon={Redo2} label="Làm lại" onClick={() => editor.chain().focus().redo().run()} />
          <span className="mx-1 h-5 w-px bg-border" />
          <ToolButton
            icon={Bold}
            label="Đậm"
            active={editor.isActive("bold")}
            onClick={() => editor.chain().focus().toggleBold().run()}
          />
          <ToolButton
            icon={Italic}
            label="Nghiêng"
            active={editor.isActive("italic")}
            onClick={() => editor.chain().focus().toggleItalic().run()}
          />
          <ToolButton
            icon={UnderlineIcon}
            label="Gạch chân"
            active={editor.isActive("underline")}
            onClick={() => editor.chain().focus().toggleUnderline().run()}
          />
          <span className="mx-1 h-5 w-px bg-border" />
          <ToolButton
            icon={List}
            label="Danh sách"
            active={editor.isActive("bulletList")}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          />
          <ToolButton
            icon={ListOrdered}
            label="Danh sách số"
            active={editor.isActive("orderedList")}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          />
          <span className="mx-1 h-5 w-px bg-border" />
          <ToolButton
            icon={Rows3}
            label="Thêm hàng vào bảng"
            disabled={!inTable}
            onClick={() => editor.chain().focus().addRowAfter().run()}
          />
          <ToolButton
            icon={Columns3}
            label="Thêm cột vào bảng"
            disabled={!inTable}
            onClick={() => editor.chain().focus().addColumnAfter().run()}
          />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto" style={{ fontFamily: "var(--font-serif)" }}>
        <EditorContent editor={editor} className="h-full" />
      </div>
    </div>
  );
}

/** Xem lại bài Essay đã viết trong khung (giáo viên chấm / bảng điểm) — chỉ đọc, lọc HTML qua schema. */
export function EssayAnswerView({ html }: { html: string }) {
  const editor = useEditor({
    extensions: ESSAY_ANSWER_EXTENSIONS,
    content: html,
    editable: false,
    immediatelyRender: false,
    editorProps: { attributes: { class: "prose prose-sm dark:prose-invert max-w-none" } },
  });
  useEffect(() => {
    if (editor && html !== editor.getHTML()) editor.commands.setContent(html, { emitUpdate: false });
  }, [editor, html]);
  return (
    <div data-testid="EssayAnswerView">
      <EditorContent editor={editor} />
    </div>
  );
}
