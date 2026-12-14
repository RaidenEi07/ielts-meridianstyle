"use client";

import type { Editor } from "@tiptap/core";
import { useRef, useState } from "react";
import { BASE_RICH_TEXT_EXTENSIONS, RichTextEditor } from "@/components/RichTextEditor";
import { SearchableSelect } from "@/components/SearchableSelect";
import { ApiError, questionBankApi } from "@/lib/api";
import { categoryOptionLabel } from "@/lib/categoryLabel";
import {
  orphanClozeSubAnswers,
  preprocessClozeStemForEditing,
  serializeClozeEditorState,
} from "@/lib/clozeStemTransform";
import { TYPE_META } from "@/lib/questionTypes";
import type {
  Audience,
  PassageSummary,
  QuestionCategoryNode,
  QuestionClozeSubAnswer,
  QuestionDetail,
  QuestionDragItem,
  QuestionDragZone,
  QuestionGridColumn,
  QuestionGridRow,
  QuestionMatchingPair,
  QuestionOption,
  QuestionTag,
} from "@/lib/types";
import { useToast } from "@/store/toast";
import { DragDropMarkerForm } from "./forms/DragDropMarkerForm";
import { DragDropTextForm } from "./forms/DragDropTextForm";
import { isBlankHtml } from "@/components/exam/EssayRichAnswer";
import { EssayForm } from "./forms/EssayForm";
import { GridMatchingForm } from "./forms/GridMatchingForm";
import { MatchingForm } from "./forms/MatchingForm";
import { OptionListForm } from "./forms/OptionListForm";
import { ShortAnswerForm } from "./forms/ShortAnswerForm";
import { TrueFalseForm } from "./forms/TrueFalseForm";
import { CategoryForm } from "./CategoryForm";
import { QuestionTypeGuide } from "./QuestionTypeGuide";
import { QuestionTypePicker } from "./QuestionTypePicker";

// Chỉ tách ở dấu phẩy CÓ khoảng trắng theo sau (", ") — dấu phẩy đứng liền
// số như "20,000" (phân cách hàng nghìn) không bị tách oan thành "20" và
// "000" khi dùng cho đáp án Short Answer. Người nhập nhiều đáp án/tag cần
// gõ dấu cách sau mỗi dấu phẩy.
function splitCsv(s: string): string[] {
  return s
    .split(/,\s+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function withSortOrder<T extends { sortOrder: number }>(arr: T[]): T[] {
  return arr.map((item, idx) => ({ ...item, sortOrder: idx }));
}

function splitPassageParagraphs(html: string | null | undefined): string[] {
  if (!html) return [];
  const matches = html.match(/<p[^>]*>[\s\S]*?<\/p>/gi) ?? [];
  return matches.map((p) => p.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}

export function QuestionForm({
  mode,
  initial,
  categories,
  passages,
  tags,
  token,
  onSaved,
  onCategoriesChanged,
  allowedTypes,
  lockAudience,
  initialCategoryId,
  initialPassageId,
}: {
  mode: "create" | "edit";
  initial?: QuestionDetail;
  categories: QuestionCategoryNode[];
  passages: PassageSummary[];
  tags: QuestionTag[];
  token: string;
  onSaved: (q: QuestionDetail) => void;
  onCategoriesChanged: () => void;
  allowedTypes?: string[];
  lockAudience?: Audience;
  /** Danh mục/passage gợi ý sẵn khi tạo câu hỏi MỚI trực tiếp trong 1 quiz cụ
   * thể (vd đang soạn ngay trong quiz "Reading 1" thì khỏi phải tự chọn lại
   * đúng danh mục/passage đó) — bỏ qua hoàn toàn ở chế độ sửa câu đã có. */
  initialCategoryId?: number;
  initialPassageId?: number;
}) {
  const [step, setStep] = useState<"pick" | "form">(mode === "edit" ? "form" : "pick");
  const [name, setName] = useState(initial?.name ?? "");
  const [categoryId, setCategoryId] = useState<number | "">(
    initial?.categoryId ?? initialCategoryId ?? categories[0]?.id ?? "",
  );
  // `categories` luôn nạp SAU lần render đầu (effect riêng ở trang cha), nên
  // initializer ở trên luôn chụp đúng lúc mảng còn rỗng đối với câu hỏi MỚI.
  // Điều chỉnh state ngay trong lúc render (mẫu "adjusting state on prop
  // change" của React, KHÔNG dùng useEffect) để tự chọn danh mục đầu tiên
  // ngay khi danh sách về — nhưng CHỈ khi chưa ai chọn gì (categoryId rỗng),
  // để không đè lựa chọn thật của giáo viên.
  const [categoriesSeen, setCategoriesSeen] = useState(categories);
  if (categories !== categoriesSeen) {
    setCategoriesSeen(categories);
    if (categoryId === "" && categories.length > 0) {
      setCategoryId(initialCategoryId ?? categories[0].id);
    }
  }
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [type, setType] = useState(initial?.type ?? "MULTIPLE_CHOICE");
  // Câu Cloze cũ lưu marker {n} thô trong stem — "dịch" thành chip tương tác
  // NGAY từ initializer (không phải effect sau mount), vì RichTextEditor chỉ
  // đọc `value` lúc dựng editor, không tự đồng bộ lại nếu đổi sau đó.
  const [stem, setStem] = useState(() =>
    initial && initial.type === "CLOZE"
      ? preprocessClozeStemForEditing(initial.stem ?? "", initial.clozeSubAnswers ?? [])
      : (initial?.stem ?? ""),
  );
  const clozeEditorRef = useRef<Editor | null>(null);
  // Đáp án Cloze cũ không có ô trống tương ứng trong nội dung — lưu lại sẽ mất, nên báo trước (chỉ tính 1 lần lúc mở).
  const [clozeOrphans] = useState(() =>
    initial && initial.type === "CLOZE"
      ? orphanClozeSubAnswers(initial.stem ?? "", initial.clozeSubAnswers ?? [])
      : [],
  );
  const [passageId, setPassageId] = useState<number | "">(
    initial?.passageId ?? initialPassageId ?? "",
  );
  const [answerParagraphIndex, setAnswerParagraphIndex] = useState<number | "">(
    initial?.answerParagraphIndex ?? "",
  );
  // Trang quiz cho đổi "Gán vào trang" thì passage gợi ý (`initialPassageId`) đổi theo. Cập nhật ô Passage tại chỗ
  // (cùng mẫu "adjusting state on prop change" như `categories` ở trên) thay vì bắt form dựng lại bằng `key` ở bên
  // ngoài — dựng lại là mất sạch phần đang soạn (nội dung, đáp án đã tick...) chỉ vì đổi Part. Giáo viên đã tự chọn
  // passage thì giữ nguyên lựa chọn của họ.
  const [passageTouched, setPassageTouched] = useState(false);
  const [suggestedPassageSeen, setSuggestedPassageSeen] = useState(initialPassageId);
  if (mode === "create" && initialPassageId !== suggestedPassageSeen) {
    setSuggestedPassageSeen(initialPassageId);
    if (!passageTouched) {
      setPassageId(initialPassageId ?? "");
      setAnswerParagraphIndex("");
    }
  }
  const [explanation, setExplanation] = useState(initial?.explanation ?? "");
  const [defaultMark, setDefaultMark] = useState(String(initial?.defaultMark ?? "1"));
  const [tagsSelected, setTagsSelected] = useState<string[]>(initial?.tags ?? []);
  const [newTagsRaw, setNewTagsRaw] = useState("");

  const initSettings = initial?.settings as Record<string, unknown> | null | undefined;

  const [options, setOptions] = useState<QuestionOption[]>(initial?.options ?? []);
  const [matchingPairs, setMatchingPairs] = useState<QuestionMatchingPair[]>(
    initial?.matchingPairs ?? [],
  );
  const [shortAnswerAccepted, setShortAnswerAccepted] = useState(
    Array.isArray(initSettings?.acceptedAnswers)
      ? (initSettings!.acceptedAnswers as string[]).join(", ")
      : "",
  );
  const [caseSensitive, setCaseSensitive] = useState(Boolean(initSettings?.caseSensitive));
  // Câu MỚI mặc định 1-đáp-án-đúng (khớp đa số MCQ IELTS thật) — chỉ câu nào
  // giáo viên chủ động tick "cho phép chọn nhiều" mới là ngoại lệ. Câu ĐÃ CÓ
  // vẫn đọc đúng giá trị đã lưu (không âm thầm đổi hành vi câu cũ).
  const [singleAnswer, setSingleAnswer] = useState(
    initial ? Boolean(initSettings?.singleAnswer) : true,
  );
  const [essayWordLimit, setEssayWordLimit] = useState(
    initSettings?.wordLimit != null ? String(initSettings.wordLimit) : "",
  );
  const [essayTimeLimit, setEssayTimeLimit] = useState(
    initSettings?.timeLimit != null ? String(initSettings.timeLimit) : "",
  );
  const [essayResponseTemplate, setEssayResponseTemplate] = useState(
    typeof initSettings?.responseTemplate === "string" ? initSettings.responseTemplate : "",
  );
  // Mặc định bật: chỉ khi đã lưu examTask=false mới là khung gõ tự do trong Part.
  const [essayExamTask, setEssayExamTask] = useState(initSettings?.examTask !== false);
  const [essayRubric, setEssayRubric] = useState<string[]>(
    Array.isArray(initSettings?.rubric) ? (initSettings!.rubric as string[]) : [],
  );
  const [dragDropTemplate, setDragDropTemplate] = useState(
    typeof initSettings?.template === "string" ? initSettings.template : "",
  );
  const [dragDropTemplateHeading, setDragDropTemplateHeading] = useState(
    typeof initSettings?.templateHeading === "string" ? initSettings.templateHeading : "",
  );
  const [dragDropBankHeading, setDragDropBankHeading] = useState(
    typeof initSettings?.bankHeading === "string" ? initSettings.bankHeading : "",
  );
  const [backgroundImageUrl, setBackgroundImageUrl] = useState(
    typeof initSettings?.backgroundImageUrl === "string" ? initSettings.backgroundImageUrl : "",
  );
  const [dragItems, setDragItems] = useState<QuestionDragItem[]>(initial?.dragItems ?? []);
  const [dragZones, setDragZones] = useState<QuestionDragZone[]>(initial?.dragZones ?? []);
  // Không còn form riêng chỉnh danh sách này — đáp án Cloze giờ nhập ngay
  // trong chip nội tuyến (xem `clozeEditorRef`), đây chỉ còn là giá trị dự
  // phòng hiếm khi dùng tới (xem `save()`).
  const clozeSubAnswers: QuestionClozeSubAnswer[] = initial?.clozeSubAnswers ?? [];
  const [gridColumns, setGridColumns] = useState<QuestionGridColumn[]>(
    initial?.gridColumns ?? [],
  );
  const [gridRows, setGridRows] = useState<QuestionGridRow[]>(initial?.gridRows ?? []);
  const [gridKeyTableHeading, setGridKeyTableHeading] = useState(
    typeof initSettings?.keyTableHeading === "string" ? initSettings.keyTableHeading : "",
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  function buildSettings(): unknown {
    switch (type) {
      case "MULTIPLE_CHOICE":
        return { singleAnswer };
      case "SHORT_ANSWER":
        return { acceptedAnswers: splitCsv(shortAnswerAccepted), caseSensitive };
      case "ESSAY":
        return {
          wordLimit: essayWordLimit ? Number(essayWordLimit) : undefined,
          timeLimit: essayTimeLimit ? Number(essayTimeLimit) : undefined,
          rubric: essayRubric.filter((r) => r.trim().length > 0),
          responseTemplate: isBlankHtml(essayResponseTemplate) ? undefined : essayResponseTemplate,
          examTask: essayExamTask ? undefined : false,
        };
      case "DRAG_DROP_TEXT":
        return {
          template: dragDropTemplate,
          templateHeading: dragDropTemplateHeading || undefined,
          bankHeading: dragDropBankHeading || undefined,
        };
      case "DRAG_DROP_MARKER":
        return { backgroundImageUrl };
      case "GRID_MATCHING":
        return { keyTableHeading: gridKeyTableHeading || undefined };
      default:
        return undefined;
    }
  }

  const selectedPassage = passages.find((p) => p.id === passageId);
  const passageParagraphs = splitPassageParagraphs(selectedPassage?.content);

  function toggleTag(name: string) {
    setTagsSelected((prev) =>
      prev.includes(name) ? prev.filter((t) => t !== name) : [...prev, name],
    );
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (categoryId === "") {
      const msg = "Vui lòng chọn danh mục trước khi lưu";
      setError(msg);
      toast.error(msg);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      // Cloze: đọc thẳng cây JSON của editor sống lúc lưu (không dùng state
      // `stem` thô) — mỗi chip `clozeBlank` gặp theo thứ tự tài liệu được
      // chuyển lại thành text {n} + 1 dòng clozeSubAnswers khớp, nên số thứ
      // tự luôn đúng theo đúng vị trí hiện tại trong bài, không thể lệch.
      let finalStem = stem;
      let finalClozeSubAnswers = clozeSubAnswers;
      if (type === "CLOZE" && clozeEditorRef.current) {
        const result = serializeClozeEditorState(
          clozeEditorRef.current.getJSON(),
          BASE_RICH_TEXT_EXTENSIONS,
        );
        finalStem = result.stem;
        finalClozeSubAnswers = result.clozeSubAnswers;
      }
      const req = {
        categoryId: Number(categoryId),
        type,
        name,
        stem: finalStem || undefined,
        passageId: passageId ? Number(passageId) : undefined,
        answerParagraphIndex: passageId && answerParagraphIndex ? Number(answerParagraphIndex) : undefined,
        explanation: explanation || undefined,
        defaultMark: defaultMark ? Number(defaultMark) : undefined,
        settings: buildSettings(),
        tags: [...tagsSelected, ...splitCsv(newTagsRaw)],
        options:
          type === "MULTIPLE_CHOICE" || type === "TRUE_FALSE_NOT_GIVEN"
            ? withSortOrder(options)
            : undefined,
        matchingPairs: type === "MATCHING" ? withSortOrder(matchingPairs) : undefined,
        dragItems:
          type === "DRAG_DROP_TEXT" || type === "DRAG_DROP_MARKER"
            ? withSortOrder(dragItems)
            : undefined,
        dragZones: type === "DRAG_DROP_MARKER" ? withSortOrder(dragZones) : undefined,
        clozeSubAnswers: type === "CLOZE" ? withSortOrder(finalClozeSubAnswers) : undefined,
        gridColumns: type === "GRID_MATCHING" ? withSortOrder(gridColumns) : undefined,
        gridRows: type === "GRID_MATCHING" ? withSortOrder(gridRows) : undefined,
      };
      const saved =
        mode === "create"
          ? await questionBankApi.createQuestion(token, req)
          : await questionBankApi.updateQuestion(token, initial!.id, req);
      onSaved(saved);
      toast.success(mode === "create" ? "Đã tạo câu hỏi" : "Đã lưu câu hỏi");
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Lưu câu hỏi thất bại";
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  if (step === "pick") {
    return (
      <QuestionTypePicker
        allowedTypes={allowedTypes}
        onSelect={(t) => {
          setType(t);
          // Đúng/Sai/Không thể nói luôn cần đúng 1 bộ 3 đáp án — điền sẵn bộ
          // chuẩn "TRUE/FALSE/NOT GIVEN" ngay khi chọn loại này, để người mới
          // không phải tự đoán cần điền gì (vẫn đổi được bộ khác trong form).
          if (t === "TRUE_FALSE_NOT_GIVEN" && options.length === 0) {
            setOptions([
              { id: null, content: "TRUE", correct: false, feedback: null, sortOrder: 0 },
              { id: null, content: "FALSE", correct: false, feedback: null, sortOrder: 1 },
              { id: null, content: "NOT GIVEN", correct: false, feedback: null, sortOrder: 2 },
            ]);
          }
          setStep("form");
        }}
      />
    );
  }

  const meta = TYPE_META[type] ?? { label: type, cls: "bg-soft text-muted" };

  return (
    <div className="grid animate-fade-slide-in gap-6 lg:grid-cols-[1fr_320px]">
      <form onSubmit={save} className="space-y-6">
        <div className="flex items-center gap-3">
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${meta.cls}`}>
            {meta.label}
          </span>
          {mode === "create" && (
            <button
              type="button"
              onClick={() => setStep("pick")}
              className="btn-edit"
            >
              ← Đổi loại câu hỏi
            </button>
          )}
          {mode === "edit" && (
            <span className="text-xs text-muted">Không thể đổi loại sau khi đã tạo câu hỏi.</span>
          )}
        </div>

        <section className="rounded-card border border-border bg-surface p-6">
          <h2 className="mb-4 text-lg font-semibold">Thông tin chung</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-xs font-medium text-muted">Tên câu hỏi</span>
              <input value={name} onChange={(e) => setName(e.target.value)} className="input" required />
            </label>

            <div className="block">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-xs font-medium text-muted">Danh mục</span>
                {!creatingCategory && (
                  <button
                    type="button"
                    onClick={() => setCreatingCategory(true)}
                    className="btn-edit"
                  >
                    + Tạo danh mục mới
                  </button>
                )}
              </div>
              <SearchableSelect
                value={categoryId}
                onChange={setCategoryId}
                placeholder="Tìm danh mục…"
                options={categories.map((c) => ({
                  value: c.id,
                  label: categoryOptionLabel(c, categories),
                }))}
              />
              {creatingCategory && (
                <div className="mt-2">
                  <CategoryForm
                    token={token}
                    categories={categories}
                    lockAudience={lockAudience}
                    onCancel={() => setCreatingCategory(false)}
                    onSaved={(c) => {
                      setCategoryId(c.id);
                      setCreatingCategory(false);
                      onCategoriesChanged();
                    }}
                  />
                </div>
              )}
            </div>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-muted">Passage (tùy chọn)</span>
              <SearchableSelect
                value={passageId}
                onChange={(v) => {
                  setPassageId(v);
                  setAnswerParagraphIndex("");
                  setPassageTouched(true);
                }}
                allowClear
                clearLabel="— Không gắn passage —"
                placeholder="Tìm passage…"
                options={passages.map((p) => ({ value: p.id, label: `${p.title} (${p.kind})` }))}
              />
            </label>

            {passageId && passageParagraphs.length > 0 && (
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-muted">
                  Đoạn chứa đáp án (tùy chọn)
                </span>
                <SearchableSelect
                  value={answerParagraphIndex}
                  onChange={setAnswerParagraphIndex}
                  allowClear
                  clearLabel="— Không chỉ định —"
                  placeholder="Chọn đoạn…"
                  options={passageParagraphs.map((text, idx) => ({
                    value: idx + 1,
                    label: `Đoạn ${idx + 1}: ${text.slice(0, 60)}${text.length > 60 ? "…" : ""}`,
                  }))}
                />
              </label>
            )}

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-muted">
                Điểm mặc định (khi gắn câu này vào quiz MỚI)
              </span>
              <input
                type="number"
                min={0}
                step={1}
                value={defaultMark}
                onChange={(e) => setDefaultMark(e.target.value)}
                className="input"
              />
              <span className="mt-1 block text-xs text-faint">
                Chỉ áp dụng cho lần gắn mới — không đổi điểm câu này đang có sẵn ở các quiz đã gắn
                từ trước (sửa điểm quiz nào thì vào đúng quiz đó, ô &ldquo;điểm&rdquo; cạnh câu
                hỏi trong danh sách).
              </span>
            </label>

            <label className="block sm:col-span-2">
              <span className="mb-1 block text-xs font-medium text-muted">
                Nội dung câu hỏi (stem)
                {type === "CLOZE" && " — bấm \"Chèn ô trống\" ở thanh công cụ để đánh dấu chỗ trống"}
              </span>
              <RichTextEditor
                value={stem}
                onChange={setStem}
                token={token}
                enableClozeBlanks={type === "CLOZE"}
                onEditorReady={(editor) => {
                  clozeEditorRef.current = editor;
                }}
              />
            </label>

            <label className="block sm:col-span-2">
              <span className="mb-1 block text-xs font-medium text-muted">
                Giải thích đáp án (tùy chọn, hiển thị cho học sinh sau khi nộp bài)
              </span>
              <RichTextEditor value={explanation} onChange={setExplanation} token={token} />
            </label>

            <div className="sm:col-span-2">
              <span className="mb-1 block text-xs font-medium text-muted">Tag</span>
              <div className="mb-2 flex flex-wrap gap-2">
                {tags.map((t) => (
                  <label
                    key={t.id}
                    className={`cursor-pointer rounded-full border px-3 py-1 text-xs ${
                      tagsSelected.includes(t.name)
                        ? "border-primary bg-primary-soft text-primary"
                        : "border-border text-muted"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={tagsSelected.includes(t.name)}
                      onChange={() => toggleTag(t.name)}
                      className="hidden"
                    />
                    {t.name}
                  </label>
                ))}
              </div>
              <input
                value={newTagsRaw}
                onChange={(e) => setNewTagsRaw(e.target.value)}
                placeholder="Tag mới, cách nhau bởi dấu phẩy"
                className="input text-sm"
              />
            </div>
          </div>
        </section>

        <section className="rounded-card border border-border bg-surface p-6">
          <h2 className="mb-4 text-lg font-semibold">Nội dung theo loại câu hỏi</h2>
          {type === "MULTIPLE_CHOICE" && (
            <OptionListForm
              value={options}
              onChange={setOptions}
              singleAnswer={singleAnswer}
              onSingleAnswerChange={setSingleAnswer}
            />
          )}
          {type === "TRUE_FALSE_NOT_GIVEN" && (
            <TrueFalseForm value={options} onChange={setOptions} />
          )}
          {type === "MATCHING" && (
            <MatchingForm
              value={matchingPairs}
              onChange={setMatchingPairs}
              showImages={lockAudience === "KIDS"}
              token={token}
            />
          )}
          {type === "SHORT_ANSWER" && (
            <ShortAnswerForm
              acceptedAnswers={shortAnswerAccepted}
              onAcceptedAnswersChange={setShortAnswerAccepted}
              caseSensitive={caseSensitive}
              onCaseSensitiveChange={setCaseSensitive}
            />
          )}
          {type === "ESSAY" && (
            <EssayForm
              wordLimit={essayWordLimit}
              onWordLimitChange={setEssayWordLimit}
              timeLimit={essayTimeLimit}
              onTimeLimitChange={setEssayTimeLimit}
              rubric={essayRubric}
              onRubricChange={setEssayRubric}
              responseTemplate={essayResponseTemplate}
              onResponseTemplateChange={setEssayResponseTemplate}
              examTask={essayExamTask}
              onExamTaskChange={setEssayExamTask}
              token={token}
            />
          )}
          {type === "DRAG_DROP_TEXT" && (
            <DragDropTextForm
              template={dragDropTemplate}
              onTemplateChange={setDragDropTemplate}
              templateHeading={dragDropTemplateHeading}
              onTemplateHeadingChange={setDragDropTemplateHeading}
              bankHeading={dragDropBankHeading}
              onBankHeadingChange={setDragDropBankHeading}
              items={dragItems}
              onItemsChange={setDragItems}
              token={token}
            />
          )}
          {type === "DRAG_DROP_MARKER" && (
            <DragDropMarkerForm
              backgroundImageUrl={backgroundImageUrl}
              onBackgroundImageUrlChange={setBackgroundImageUrl}
              items={dragItems}
              onItemsChange={setDragItems}
              zones={dragZones}
              onZonesChange={setDragZones}
            />
          )}
          {type === "CLOZE" && clozeOrphans.length > 0 && (
            <div
              data-testid="cloze-orphan-warning"
              className="rounded-lg border border-red/40 bg-red/5 px-3 py-2 text-sm text-red"
            >
              <p className="font-semibold">
                Có {clozeOrphans.length} đáp án không có ô trống tương ứng trong nội dung — nếu lưu bây giờ, các đáp án
                này sẽ bị bỏ:
              </p>
              <ul className="mt-1 list-disc pl-5">
                {clozeOrphans.map((c) => (
                  <li key={c.subIndex}>
                    Ô {c.subIndex}:{" "}
                    {(Array.isArray(c.acceptedAnswers) ? c.acceptedAnswers.join(" / ") : String(c.acceptedAnswers ?? "")) ||
                      "(trống)"}
                  </li>
                ))}
              </ul>
              <p className="mt-1">Bấm &ldquo;Chèn ô trống&rdquo; đúng chỗ và nhập lại đáp án trước khi lưu.</p>
            </div>
          )}
          {type === "CLOZE" && (
            <p className="text-xs text-muted">
              Đáp án các ô trống được nhập ngay trong ô &ldquo;Nội dung câu hỏi&rdquo; ở trên — bấm vào 1
              ô trống để sửa lại đáp án.
            </p>
          )}
          {type === "GRID_MATCHING" && (
            <GridMatchingForm
              columns={gridColumns}
              onColumnsChange={setGridColumns}
              rows={gridRows}
              onRowsChange={setGridRows}
              keyTableHeading={gridKeyTableHeading}
              onKeyTableHeadingChange={setGridKeyTableHeading}
            />
          )}
        </section>

        {error && <p className="text-sm text-red">{error}</p>}
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-primary-fill px-5 py-2 text-sm font-semibold text-white disabled:opacity-60"
          >
            {saving ? "Đang lưu…" : mode === "create" ? "Tạo câu hỏi" : "Lưu thay đổi"}
          </button>
        </div>
      </form>

      <aside className="lg:sticky lg:top-8 lg:self-start">
        <QuestionTypeGuide type={type} />
      </aside>
    </div>
  );
}
