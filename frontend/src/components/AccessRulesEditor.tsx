"use client";

import { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { ApiError, classApi, quizApi } from "@/lib/api";
import type {
  AccessCondition,
  AccessMatch,
  AccessRules,
  AccessUserField,
  AccessUserOp,
  QuizSummary,
} from "@/lib/types";
import { useToast } from "@/store/toast";

/**
 * Điều kiện mở/khóa buổi học hoặc bài quiz (giống "Restrict access" của Moodle): thời gian mở/đóng, điểm bài
 * khác, đã làm xong bài khác, email / tên đăng nhập / họ tên / lớp của học viên — kết hợp "tất cả" hoặc "một
 * trong", thêm 1 cấp nhóm để ghép kiểu (A và B) hoặc C. Giáo viên / quản trị luôn vào được.
 */

const FIELD_LABEL: Record<AccessUserField, string> = {
  EMAIL: "Email",
  USERNAME: "Tên đăng nhập",
  FULL_NAME: "Họ tên",
  CLASS: "Lớp",
};
const OP_LABEL: Record<AccessUserOp, string> = {
  CONTAINS: "chứa",
  NOT_CONTAINS: "không chứa",
  EQUALS: "là",
  NOT_EQUALS: "không phải",
  STARTS_WITH: "bắt đầu bằng",
  ENDS_WITH: "kết thúc bằng",
};

const EMPTY: AccessRules = { match: "ALL", hideWhenLocked: false, conditions: [] };

/** ISO (UTC) → giá trị cho <input type="datetime-local"> theo giờ máy người dùng. */
function toLocalInput(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(v: string): string {
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "(chưa chọn)";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Mô tả ngắn 1 điều kiện (hiện ở dạng thu gọn). */
export function describeCondition(c: AccessCondition, quizTitle: (id: number) => string): string {
  switch (c.type) {
    case "DATE_FROM":
      return `Mở từ ${fmtDate(c.at)}`;
    case "DATE_UNTIL":
      return `Đóng lúc ${fmtDate(c.at)}`;
    case "QUIZ_DONE":
      return `Đã làm xong bài “${quizTitle(c.quizId)}”`;
    case "SCORE": {
      const u = c.unit === "PERCENT" ? "%" : " điểm";
      const parts = [c.min ? `từ ${c.min}${u}` : null, c.max ? `dưới ${c.max}${u}` : null].filter(Boolean);
      return `Điểm bài “${quizTitle(c.quizId)}” ${parts.join(" và ")}`;
    }
    case "USER":
      return `${FIELD_LABEL[c.field]} ${OP_LABEL[c.op]} “${c.value}”`;
    case "GROUP":
      return `(${c.conditions.map((x) => describeCondition(x, quizTitle)).join(c.match === "ANY" ? " hoặc " : " và ")})`;
  }
}

function newCondition(type: AccessCondition["type"]): AccessCondition {
  switch (type) {
    case "DATE_FROM":
    case "DATE_UNTIL":
      return { type, at: "" };
    case "SCORE":
      return { type, quizId: 0, min: "", max: "", unit: "POINTS" };
    case "QUIZ_DONE":
      return { type, quizId: 0 };
    case "USER":
      return { type, field: "EMAIL", op: "CONTAINS", value: "" };
    case "GROUP":
      return { type, match: "ANY", conditions: [] };
  }
}

/** Kiểm tra phía trình duyệt cho thông báo dễ hiểu (server vẫn kiểm tra lại). */
function validate(conds: AccessCondition[]): string | null {
  for (const c of conds) {
    if ((c.type === "DATE_FROM" || c.type === "DATE_UNTIL") && !c.at) return "Chưa chọn thời gian";
    if ((c.type === "SCORE" || c.type === "QUIZ_DONE") && !c.quizId) return "Chưa chọn bài quiz";
    if (c.type === "SCORE" && !c.min && !c.max) return "Điều kiện điểm cần điểm tối thiểu hoặc “dưới”";
    if (c.type === "USER" && !c.value.trim()) return "Chưa nhập giá trị so sánh";
    if (c.type === "GROUP") {
      if (c.conditions.length === 0) return "Nhóm điều kiện đang trống";
      const inner = validate(c.conditions);
      if (inner) return inner;
    }
  }
  return null;
}

export function AccessRulesEditor({
  token,
  courseId,
  value,
  excludeQuizId,
  kind,
  onSave,
}: {
  token: string;
  courseId: number;
  value: AccessRules | null | undefined;
  /** Bài đang đặt điều kiện — không cho chọn chính nó trong điều kiện điểm. */
  excludeQuizId?: number;
  kind: "section" | "quiz";
  onSave: (rules: AccessRules) => Promise<void>;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<AccessRules>(value ?? EMPTY);
  const [quizzes, setQuizzes] = useState<QuizSummary[] | null>(null);
  const [classNames, setClassNames] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasRules = !!value && value.conditions.length > 0;
  const needQuizzes = editing || (value?.conditions ?? []).some(function uses(c): boolean {
    return c.type === "SCORE" || c.type === "QUIZ_DONE" || (c.type === "GROUP" && c.conditions.some(uses));
  });

  useEffect(() => {
    if (!needQuizzes || quizzes) return;
    quizApi
      .courseQuizzes(courseId, token)
      .then(setQuizzes)
      .catch(() => setQuizzes([]));
  }, [needQuizzes, quizzes, courseId, token]);

  useEffect(() => {
    if (!editing) return;
    classApi
      .list(token)
      .then((cs) => setClassNames(cs.map((c) => c.name)))
      .catch(() => setClassNames([]));
  }, [editing, token]);

  const quizTitle = (id: number) => quizzes?.find((q) => q.id === id)?.title ?? `#${id}`;

  function startEdit() {
    setDraft(value ? structuredClone(value) : EMPTY);
    setError(null);
    setEditing(true);
  }

  async function save(rules: AccessRules) {
    const problem = validate(rules.conditions);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(rules);
      toast.success(rules.conditions.length ? "Đã lưu điều kiện mở bài" : "Đã bỏ mọi điều kiện");
      setEditing(false);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Lưu điều kiện thất bại";
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  const what = kind === "section" ? "buổi học này" : "bài này";

  if (!editing) {
    return (
      <div data-testid="AccessRulesEditor" className="rounded-lg border border-border px-3 py-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Lock className="h-4 w-4 text-muted" aria-hidden />
          <span className="font-medium">Điều kiện mở {kind === "section" ? "buổi học" : "bài"}:</span>
          {hasRules ? (
            <span className="text-muted">
              học viên phải thỏa {value!.match === "ANY" ? "một trong" : "tất cả"} {value!.conditions.length} điều
              kiện{value!.hideWhenLocked ? " · ẩn hẳn khi chưa đủ điều kiện" : " · hiện mờ kèm lý do khi chưa đủ"}
            </span>
          ) : (
            <span className="text-muted">không giới hạn</span>
          )}
          <button type="button" onClick={startEdit} className="btn-edit ml-auto" data-testid="access-rules-edit">
            {hasRules ? "Sửa điều kiện" : "Thêm điều kiện"}
          </button>
        </div>
        {hasRules && (
          <ul className="mt-1.5 list-disc space-y-0.5 pl-9 text-xs text-muted" data-testid="access-rules-summary">
            {value!.conditions.map((c, i) => (
              <li key={i}>{describeCondition(c, quizTitle)}</li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div data-testid="AccessRulesEditor" className="space-y-3 rounded-lg border border-primary/40 bg-soft/40 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Lock className="h-4 w-4 text-muted" aria-hidden />
        <span>Học viên được vào {what} khi thỏa</span>
        <MatchSelect value={draft.match} onChange={(m) => setDraft({ ...draft, match: m })} testid="access-rules-match" />
        <span>các điều kiện dưới đây.</span>
      </div>

      <ConditionList
        conditions={draft.conditions}
        onChange={(conditions) => setDraft({ ...draft, conditions })}
        quizzes={quizzes}
        excludeQuizId={excludeQuizId}
        classNames={classNames}
        allowGroup
        match={draft.match}
      />

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={!!draft.hideWhenLocked}
          onChange={(e) => setDraft({ ...draft, hideWhenLocked: e.target.checked })}
          data-testid="access-rules-hide"
        />
        Ẩn hẳn với học viên khi chưa đủ điều kiện (bỏ trống = vẫn hiện, mờ đi, kèm lý do bị khóa)
      </label>
      <p className="text-xs text-muted">
        Giáo viên và quản trị viên luôn vào được. Bài có giờ đóng: lượt đang làm sẽ tự nộp đúng giờ đóng.
        {kind === "section" && " Khóa buổi học thì mọi bài quiz, video, tài liệu trong buổi cũng khóa theo."}
      </p>

      {error && <p className="text-xs text-red">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={() => save(draft)}
          className="rounded-lg bg-primary-fill px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-60"
          data-testid="access-rules-save"
        >
          {saving ? "Đang lưu…" : "Lưu điều kiện"}
        </button>
        <button type="button" onClick={() => setEditing(false)} className="btn-edit-muted">
          Hủy
        </button>
        {hasRules && (
          <button
            type="button"
            disabled={saving}
            onClick={() => save({ ...EMPTY })}
            className="btn-edit-danger ml-auto"
            data-testid="access-rules-clear"
          >
            Bỏ mọi điều kiện
          </button>
        )}
      </div>
    </div>
  );
}

function MatchSelect({
  value,
  onChange,
  testid,
}: {
  value: AccessMatch;
  onChange: (m: AccessMatch) => void;
  testid?: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as AccessMatch)}
      className="input w-auto py-1 text-sm"
      data-testid={testid}
    >
      <option value="ALL">tất cả</option>
      <option value="ANY">một trong</option>
    </select>
  );
}

function ConditionList({
  conditions,
  onChange,
  quizzes,
  excludeQuizId,
  classNames,
  allowGroup,
  match,
}: {
  conditions: AccessCondition[];
  onChange: (c: AccessCondition[]) => void;
  quizzes: QuizSummary[] | null;
  excludeQuizId?: number;
  classNames: string[];
  allowGroup: boolean;
  match: AccessMatch;
}) {
  const set = (i: number, c: AccessCondition) => onChange(conditions.map((x, j) => (j === i ? c : x)));
  const remove = (i: number) => onChange(conditions.filter((_, j) => j !== i));
  const add = (type: AccessCondition["type"]) => onChange([...conditions, newCondition(type)]);

  return (
    <div className="space-y-2">
      {conditions.length === 0 && <p className="text-xs text-muted">Chưa có điều kiện nào.</p>}
      {conditions.map((c, i) => (
        <div key={i}>
          {i > 0 && (
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-faint">
              {match === "ANY" ? "hoặc" : "và"}
            </p>
          )}
          <div
            className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface px-2 py-1.5"
            data-testid={`access-condition-${i}`}
          >
            <ConditionFields
              cond={c}
              onChange={(nc) => set(i, nc)}
              quizzes={quizzes}
              excludeQuizId={excludeQuizId}
              classNames={classNames}
            />
            <button type="button" onClick={() => remove(i)} className="btn-edit-danger ml-auto">
              Xóa
            </button>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-1.5" data-testid="access-condition-add">
        <button type="button" className="btn-edit" onClick={() => add("DATE_FROM")}>
          + Thời gian mở
        </button>
        <button type="button" className="btn-edit" onClick={() => add("DATE_UNTIL")}>
          + Thời gian đóng
        </button>
        <button type="button" className="btn-edit" onClick={() => add("SCORE")}>
          + Điểm bài khác
        </button>
        <button type="button" className="btn-edit" onClick={() => add("QUIZ_DONE")}>
          + Đã làm xong bài
        </button>
        <button type="button" className="btn-edit" onClick={() => add("USER")}>
          + Email / tên / lớp
        </button>
        {allowGroup && (
          <button type="button" className="btn-edit-muted" onClick={() => add("GROUP")}>
            + Nhóm điều kiện
          </button>
        )}
      </div>
    </div>
  );
}

function QuizPicker({
  value,
  onChange,
  quizzes,
  excludeQuizId,
}: {
  value: number;
  onChange: (id: number) => void;
  quizzes: QuizSummary[] | null;
  excludeQuizId?: number;
}) {
  return (
    <select
      value={value || ""}
      onChange={(e) => onChange(Number(e.target.value))}
      className="input w-auto max-w-[18rem] py-1 text-sm"
    >
      <option value="">{quizzes === null ? "Đang tải…" : "— chọn bài —"}</option>
      {(quizzes ?? [])
        .filter((q) => q.id !== excludeQuizId)
        .map((q) => (
          <option key={q.id} value={q.id}>
            {q.title}
            {q.status !== "PUBLISHED" ? " (nháp)" : ""}
          </option>
        ))}
    </select>
  );
}

function ConditionFields({
  cond,
  onChange,
  quizzes,
  excludeQuizId,
  classNames,
}: {
  cond: AccessCondition;
  onChange: (c: AccessCondition) => void;
  quizzes: QuizSummary[] | null;
  excludeQuizId?: number;
  classNames: string[];
}) {
  switch (cond.type) {
    case "DATE_FROM":
    case "DATE_UNTIL":
      return (
        <>
          <span className="font-medium">{cond.type === "DATE_FROM" ? "Mở từ" : "Đóng lúc"}</span>
          <input
            type="datetime-local"
            value={toLocalInput(cond.at)}
            onChange={(e) => onChange({ ...cond, at: fromLocalInput(e.target.value) })}
            className="input w-auto py-1 text-sm"
          />
        </>
      );
    case "QUIZ_DONE":
      return (
        <>
          <span className="font-medium">Đã nộp bài</span>
          <QuizPicker
            value={cond.quizId}
            onChange={(id) => onChange({ ...cond, quizId: id })}
            quizzes={quizzes}
            excludeQuizId={excludeQuizId}
          />
        </>
      );
    case "SCORE":
      return (
        <>
          <span className="font-medium">Điểm cao nhất bài</span>
          <QuizPicker
            value={cond.quizId}
            onChange={(id) => onChange({ ...cond, quizId: id })}
            quizzes={quizzes}
            excludeQuizId={excludeQuizId}
          />
          <span>từ</span>
          <input
            inputMode="decimal"
            value={cond.min ?? ""}
            onChange={(e) => onChange({ ...cond, min: e.target.value.replace(",", ".") })}
            placeholder="vd 6"
            className="input w-16 py-1 text-sm"
          />
          <span>dưới</span>
          <input
            inputMode="decimal"
            value={cond.max ?? ""}
            onChange={(e) => onChange({ ...cond, max: e.target.value.replace(",", ".") })}
            placeholder="bỏ trống"
            className="input w-20 py-1 text-sm"
          />
          <select
            value={cond.unit}
            onChange={(e) => onChange({ ...cond, unit: e.target.value as "POINTS" | "PERCENT" })}
            className="input w-auto py-1 text-sm"
          >
            <option value="POINTS">điểm</option>
            <option value="PERCENT">%</option>
          </select>
        </>
      );
    case "USER":
      return (
        <>
          <select
            value={cond.field}
            onChange={(e) => onChange({ ...cond, field: e.target.value as AccessUserField })}
            className="input w-auto py-1 text-sm"
          >
            {(Object.keys(FIELD_LABEL) as AccessUserField[]).map((f) => (
              <option key={f} value={f}>
                {FIELD_LABEL[f]}
              </option>
            ))}
          </select>
          <select
            value={cond.op}
            onChange={(e) => onChange({ ...cond, op: e.target.value as AccessUserOp })}
            className="input w-auto py-1 text-sm"
          >
            {(Object.keys(OP_LABEL) as AccessUserOp[]).map((o) => (
              <option key={o} value={o}>
                {OP_LABEL[o]}
              </option>
            ))}
          </select>
          <input
            value={cond.value}
            onChange={(e) => onChange({ ...cond, value: e.target.value })}
            placeholder={cond.field === "EMAIL" ? "vd @sunshineschool.edu.vn" : cond.field === "CLASS" ? "tên lớp" : ""}
            list={cond.field === "CLASS" ? "access-class-names" : undefined}
            className="input w-56 py-1 text-sm"
          />
          {cond.field === "CLASS" && (
            <datalist id="access-class-names">
              {classNames.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          )}
        </>
      );
    case "GROUP":
      return (
        <div className="w-full space-y-2" data-testid="access-condition-group">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Nhóm: thỏa</span>
            <MatchSelect value={cond.match} onChange={(m) => onChange({ ...cond, match: m })} />
            <span>các điều kiện trong nhóm</span>
          </div>
          <div className="border-l-2 border-border pl-3">
            <ConditionList
              conditions={cond.conditions}
              onChange={(conditions) => onChange({ ...cond, conditions })}
              quizzes={quizzes}
              excludeQuizId={excludeQuizId}
              classNames={classNames}
              allowGroup={false}
              match={cond.match}
            />
          </div>
        </div>
      );
  }
}
