import { Brain, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { GLOBAL_MEMORY_EXAMPLES } from "../config/defaults.ts";
import type { GlobalMemoryItem } from "../types/chat.ts";

interface GlobalMemoryViewProps {
  items: GlobalMemoryItem[];
  onAdd: (content: string) => void;
  onUpdate: (id: string, content: string) => void;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
}

export function GlobalMemoryView({
  items,
  onAdd,
  onUpdate,
  onToggle,
  onDelete,
}: GlobalMemoryViewProps) {
  const [newContent, setNewContent] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");

  const activeCount = items.filter((item) => item.enabled).length;

  const handleAdd = (e: FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) return;
    onAdd(newContent);
    setNewContent("");
  };

  const startEdit = (item: GlobalMemoryItem) => {
    setEditingId(item.id);
    setEditingText(item.content);
  };

  const saveEdit = (id: string) => {
    if (!editingText.trim()) return;
    onUpdate(id, editingText);
    setEditingId(null);
    setEditingText("");
  };

  return (
    <div className="chat-scroll min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto w-full max-w-4xl space-y-6">
        <div className="flex flex-col justify-between gap-3 border-b border-white/[0.08] pb-5 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[#f1f5f9] sm:text-2xl">
              حافظه کلی (Global Memory)
            </h1>
            <p className="mt-1.5 text-sm text-[#8b93a1]">
              حقایق، ترجیحات دائمی و قوانین پاسخ‌دهی خود را ثبت کنید تا به‌صورت خودکار در تمام چت‌های فعال تزریق شوند.
            </p>
          </div>
          <span className="shrink-0 text-xs text-[#9aa1ad] tabular-nums">
            {activeCount} آیتم فعال از {items.length}
          </span>
        </div>

        <form
          onSubmit={handleAdd}
          className="space-y-3 rounded-xl border border-white/[0.08] bg-[#12151a] p-4"
        >
          <label className="block space-y-2">
            <span className="text-xs font-medium text-[#cbd5e1]">
              افزودن یادداشت جدید به حافظه کلی
            </span>
            <textarea
              rows={2}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="مثلاً: نام من علی است، توسعه‌دهنده فول‌استک هستم و ترجیح می‌دهم مثال‌ها با TypeScript نوشته شوند."
              className="chat-scroll w-full rounded-xl border border-white/[0.1] bg-[#0b0d10] p-3 text-sm leading-7 text-[#f1f5f9] placeholder:text-[#5c6472] focus:border-teal-400/50 focus:outline-none"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {GLOBAL_MEMORY_EXAMPLES.map((example, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setNewContent(example)}
                  className="cursor-pointer rounded-lg border border-white/[0.07] bg-[#171b22] px-2.5 py-1 text-[11px] text-[#9aa1ad] transition-colors hover:border-white/[0.18] hover:text-[#e2e8f0]"
                >
                  + نمونه {idx + 1}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={!newContent.trim()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#f1f5f9] px-4 text-xs font-semibold text-[#0c0e11] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>افزودن به حافظه</span>
            </button>
          </div>
        </form>

        {items.length > 0 ? (
          <div className="space-y-3">
            {items.map((item) => {
              const isEditing = editingId === item.id;
              return (
                <div
                  key={item.id}
                  className={`flex items-start gap-3 rounded-xl border p-4 transition-colors ${
                    item.enabled
                      ? "border-teal-400/25 bg-[#12171b]"
                      : "border-white/[0.07] bg-[#111419] opacity-75"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={() => onToggle(item.id)}
                    aria-label="فعال‌سازی در چت‌ها"
                    className="mt-1.5 h-4 w-4 shrink-0 cursor-pointer accent-teal-400"
                  />

                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <textarea
                          rows={2}
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          className="w-full rounded-lg border border-white/[0.12] bg-[#0b0d10] p-2.5 text-sm leading-6 text-[#f1f5f9] focus:border-teal-400/50 focus:outline-none"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => saveEdit(item.id)}
                            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-[#f1f5f9] px-3 text-xs font-semibold text-[#0c0e11]"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>ذخیره</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-white/[0.1] px-3 text-xs text-[#cbd5e1]"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>انصراف</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap break-words text-sm leading-7 text-[#e2e8f0]">
                        {item.content}
                      </p>
                    )}
                  </div>

                  {!isEditing ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => startEdit(item)}
                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#8b93a1] hover:bg-white/[0.06] hover:text-white"
                        aria-label="ویرایش حافظه"
                        title="ویرایش"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(item.id)}
                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#8b93a1] hover:bg-rose-500/10 hover:text-rose-300"
                        aria-label="حذف حافظه"
                        title="حذف"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-[#12151a] px-6 py-12 text-center">
            <Brain className="mb-3 h-7 w-7 text-[#5c6472]" aria-hidden="true" />
            <p className="text-sm font-medium text-[#cbd5e1]">
              هنوز موردی در حافظه کلی ثبت نشده است
            </p>
            <p className="mt-1.5 max-w-md text-xs leading-6 text-[#7a8290]">
              می‌توانید نام، تخصص، زبان ترجیحی یا سبک پاسخ‌گویی دلخواه خود را اضافه کنید تا همیشه در ابتدای دستورالعمل مدل قرار گیرد.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
