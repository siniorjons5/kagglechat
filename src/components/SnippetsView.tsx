import { Check, Copy, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import type { SnippetFormInput } from "../hooks/useSnippets.ts";
import type { CodeSnippet } from "../types/workspace.ts";

interface SnippetsViewProps {
  snippets: CodeSnippet[];
  onAdd: (input: SnippetFormInput) => void;
  onUpdate: (id: string, input: SnippetFormInput) => void;
  onDelete: (id: string) => void;
}

const EMPTY_FORM: SnippetFormInput = {
  modelName: "",
  tag: "",
  code: "",
};

export function SnippetsView({
  snippets,
  onAdd,
  onUpdate,
  onDelete,
}: SnippetsViewProps) {
  const [query, setQuery] = useState("");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SnippetFormInput>(EMPTY_FORM);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredSnippets = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return snippets;
    return snippets.filter(
      (s) =>
        s.modelName.toLowerCase().includes(q) ||
        s.tag.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q)
    );
  }, [snippets, query]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setIsFormOpen(true);
  };

  const openEdit = (snippet: CodeSnippet) => {
    setEditingId(snippet.id);
    setForm({
      modelName: snippet.modelName,
      tag: snippet.tag,
      code: snippet.code,
    });
    setIsFormOpen(true);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!form.modelName.trim() || !form.code.trim()) return;
    if (editingId) {
      onUpdate(editingId, form);
    } else {
      onAdd(form);
    }
    setIsFormOpen(false);
    setEditingId(null);
  };

  const handleCopy = async (snippet: CodeSnippet) => {
    try {
      await navigator.clipboard.writeText(snippet.code);
      setCopiedId(snippet.id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === snippet.id ? null : current));
      }, 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="chat-scroll min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto w-full max-w-5xl space-y-6">
        <div className="flex flex-col justify-between gap-4 border-b border-white/[0.08] pb-5 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[#f1f5f9] sm:text-2xl">
              کدهای پایتون
            </h1>
            <p className="mt-1.5 text-sm text-[#8b93a1]">
              آرشیو اسکریپت‌های آماده و تست‌شده برای راه‌اندازی مدل‌ها روی Kaggle و سرورهای ابری.
            </p>
          </div>

          <button
            type="button"
            onClick={openCreate}
            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 self-start whitespace-nowrap rounded-lg bg-[#f1f5f9] px-3.5 text-xs font-semibold text-[#0c0e11] transition-colors hover:bg-white sm:self-auto"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>افزودن کد جدید</span>
          </button>
        </div>

        <div className="relative max-w-md">
          <Search
            className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6b7280]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جستجو بر اساس نام مدل یا تگ..."
            className="h-10 w-full rounded-lg border border-white/[0.08] bg-[#12151a] pe-3 ps-9 text-sm text-[#f1f5f9] placeholder:text-[#6b7280] focus:border-white/[0.2] focus:outline-none"
          />
        </div>

        {isFormOpen ? (
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-xl border border-white/[0.12] bg-[#13161c] p-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#f1f5f9]">
                {editingId ? "ویرایش اسکریپت پایتون" : "ذخیره اسکریپت پایتون جدید"}
              </h2>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="cursor-pointer rounded-md p-1 text-[#8b93a1] hover:bg-white/[0.06] hover:text-white"
                aria-label="بستن فرم"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs text-[#cbd5e1]">
                <span>نام هوش مصنوعی / مدل</span>
                <input
                  type="text"
                  value={form.modelName}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, modelName: e.target.value }))
                  }
                  placeholder="مثلاً: Qwen3-8B"
                  className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0d10] px-3 text-sm text-[#f1f5f9] placeholder:text-[#5c6472] focus:border-teal-400/50 focus:outline-none"
                />
              </label>

              <label className="space-y-1.5 text-xs text-[#cbd5e1]">
                <span>توضیح کوتاه / تگ</span>
                <input
                  type="text"
                  value={form.tag}
                  onChange={(e) => setForm((p) => ({ ...p, tag: e.target.value }))}
                  placeholder="مثلاً: Ollama + T4 x2"
                  className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0d10] px-3 text-sm text-[#f1f5f9] placeholder:text-[#5c6472] focus:border-teal-400/50 focus:outline-none"
                />
              </label>
            </div>

            <label className="block space-y-1.5 text-xs text-[#cbd5e1]">
              <span>متن کد پایتون</span>
              <textarea
                dir="ltr"
                rows={9}
                value={form.code}
                onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
                placeholder="# Paste your Kaggle / Python script here..."
                className="chat-scroll w-full rounded-lg border border-white/[0.1] bg-[#0a0c0f] p-3 font-mono text-[13px] leading-6 text-[#e2e8f0] placeholder:text-[#525a68] focus:border-teal-400/50 focus:outline-none"
              />
            </label>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="h-9 cursor-pointer rounded-lg border border-white/[0.1] px-4 text-xs font-medium text-[#cbd5e1] hover:bg-white/[0.05]"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="h-9 cursor-pointer rounded-lg bg-[#f1f5f9] px-4 text-xs font-semibold text-[#0c0e11] hover:bg-white"
              >
                {editingId ? "ذخیره تغییرات" : "افزودن به آرشیو"}
              </button>
            </div>
          </form>
        ) : null}

        {filteredSnippets.length > 0 ? (
          <div className="grid grid-cols-1 gap-4">
            {filteredSnippets.map((snippet) => {
              const isCopied = copiedId === snippet.id;
              return (
                <article
                  key={snippet.id}
                  className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#12151a]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <h3 className="text-[15px] font-semibold text-[#f1f5f9]">
                          {snippet.modelName}
                        </h3>
                        {snippet.tag ? (
                          <>
                            <span className="text-[#4b5563]" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-xs text-[#9aa1ad]">
                              {snippet.tag}
                            </span>
                          </>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopy(snippet)}
                        className={`inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors ${
                          isCopied
                            ? "border-teal-400/40 bg-teal-500/15 text-teal-200"
                            : "border-white/[0.1] bg-[#181c23] text-[#e2e8f0] hover:border-white/[0.2] hover:bg-[#1f242e]"
                        }`}
                      >
                        {isCopied ? (
                          <>
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>کپی شد!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>کپی سریع کد</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => openEdit(snippet)}
                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#8b93a1] transition-colors hover:bg-white/[0.06] hover:text-white"
                        aria-label="ویرایش کد"
                        title="ویرایش"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(snippet.id)}
                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#8b93a1] transition-colors hover:bg-rose-500/10 hover:text-rose-300"
                        aria-label="حذف کد"
                        title="حذف"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <pre
                    dir="ltr"
                    className="chat-scroll max-h-[300px] overflow-auto bg-[#0a0c0f] p-4 font-mono text-[13px] leading-6 text-[#dce3ec]"
                  >
                    <code>{snippet.code}</code>
                  </pre>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-white/[0.08] bg-[#12151a] p-8 text-center text-sm text-[#8b93a1]">
            کد پایتونی مطابق جستجوی شما پیدا نشد.
          </div>
        )}
      </div>
    </div>
  );
}
