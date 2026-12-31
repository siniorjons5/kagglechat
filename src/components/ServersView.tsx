import {
  CheckCircle2,
  Download,
  Globe,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { ServerFormInput } from "../hooks/useServers.ts";
import type {
  ActiveServerMap,
  ServerCategory,
  ServerProfile,
  ServerProviderType,
} from "../types/workspace.ts";
import {
  fetchKaggleWebSearch,
  resolveSearchBaseUrl,
} from "../utils/searchClient.ts";

interface ServersViewProps {
  servers: ServerProfile[];
  activeIds: ActiveServerMap;
  searchUrl: string;
  onChangeSearchUrl: (url: string) => void;
  onAdd: (input: ServerFormInput) => void;
  onUpdate: (id: string, input: ServerFormInput) => void;
  onDelete: (id: string) => void;
  onSetActive: (id: string, category: ServerCategory) => void;
  onTest: (id: string) => Promise<void>;
  onImportJson: (raw: string) => { ok: boolean; message: string };
}

const EMPTY_FORM: ServerFormInput = {
  name: "",
  endpoint: "",
  model: "",
  category: "text",
  providerType: "ollama",
};

const PROVIDER_LABELS: Record<ServerProviderType, string> = {
  gemini: "Gemini API (داخلی)",
  ollama: "Ollama / LLM",
  comfyui: "ComfyUI / FLUX",
  "openai-compatible": "OpenAI-Compatible",
};

export function ServersView({
  servers,
  activeIds,
  searchUrl,
  onChangeSearchUrl,
  onAdd,
  onUpdate,
  onDelete,
  onSetActive,
  onTest,
  onImportJson,
}: ServersViewProps) {
  const [filterCategory, setFilterCategory] = useState<"all" | ServerCategory>("all");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ServerFormInput>(EMPTY_FORM);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [isTestingSearch, setIsTestingSearch] = useState(false);
  const [searchTestResult, setSearchTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeTextServer = servers.find(
    (s) => s.id === activeIds.text && s.providerType !== "gemini"
  );
  const fallbackSearchBase = activeTextServer
    ? resolveSearchBaseUrl(activeTextServer.endpoint)
    : "";
  const effectiveSearchBase = resolveSearchBaseUrl(searchUrl) || fallbackSearchBase;

  const handleTestSearch = async () => {
    if (!effectiveSearchBase || isTestingSearch) {
      setSearchTestResult({
        ok: false,
        message: "ابتدا آدرس سرور جستجو (Search URL) یا یک سرور متنی فعال تنظیم کنید.",
      });
      return;
    }
    setIsTestingSearch(true);
    setSearchTestResult(null);
    const outcome = await fetchKaggleWebSearch({
      searchUrl: effectiveSearchBase,
      query: "today date",
      maxResults: 3,
    });
    setIsTestingSearch(false);
    if (outcome.ok) {
      setSearchTestResult({
        ok: true,
        message: `اتصال موفق (${outcome.results.length} نتیجه از سرور جستجو دریافت شد)`,
      });
    } else {
      setSearchTestResult({
        ok: false,
        message: outcome.error || "خطا در تست سرور جستجو.",
      });
    }
  };

  const openCreateForm = (defaultCategory: ServerCategory = "text") => {
    setEditingId(null);
    setForm({
      ...EMPTY_FORM,
      category: defaultCategory,
      providerType: defaultCategory === "image" ? "comfyui" : "ollama",
    });
    setIsFormOpen(true);
    setNotice(null);
  };

  const openEditForm = (server: ServerProfile) => {
    setEditingId(server.id);
    setForm({
      name: server.name,
      endpoint: server.endpoint,
      model: server.model,
      category: server.category,
      providerType: server.providerType,
    });
    setIsFormOpen(true);
    setNotice(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.endpoint.trim()) {
      setNotice({ ok: false, text: "نام سرور و آدرس Endpoint الزامی هستند." });
      return;
    }

    if (editingId) {
      onUpdate(editingId, form);
      setNotice({ ok: true, text: "تغییرات سرور با موفقیت ذخیره شد." });
    } else {
      onAdd(form);
      setNotice({ ok: true, text: "سرور جدید اضافه شد." });
    }
    setIsFormOpen(false);
    setEditingId(null);
  };

  const handleExport = () => {
    const payload = JSON.stringify({ servers }, null, 2);
    const blob = new Blob([payload], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "servers-backup.json";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    const res = onImportJson(text);
    setNotice({ ok: res.ok, text: res.message });
  };

  const textServers = servers.filter((s) => s.category === "text");
  const imageServers = servers.filter((s) => s.category === "image");

  const renderServerCard = (server: ServerProfile) => {
    const isActive = activeIds[server.category] === server.id;
    const isTesting = server.status === "testing";

    return (
      <div
        key={server.id}
        className={`flex flex-col justify-between gap-4 rounded-xl border p-4 transition-colors duration-150 ${
          isActive
            ? "border-teal-400/40 bg-[#141a1d]"
            : "border-white/[0.08] bg-[#12151a] hover:border-white/[0.15]"
        }`}
      >
        <div className="min-w-0 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="truncate text-[15px] font-semibold text-[#f1f5f9]">
                  {server.name}
                </h3>
                {isActive ? (
                  <span className="shrink-0 text-[11px] font-medium text-teal-300">
                    · فعال
                  </span>
                ) : null}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#8b93a1]">
                <span>{PROVIDER_LABELS[server.providerType]}</span>
                {(server.activeModel || server.model) ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span dir="ltr" className="font-mono text-[#cbd5e1]">
                      {server.activeModel || server.model}
                    </span>
                  </>
                ) : null}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {!server.isBuiltIn ? (
                <>
                  <button
                    type="button"
                    onClick={() => openEditForm(server)}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#8b93a1] transition-colors hover:bg-white/[0.06] hover:text-[#f1f5f9]"
                    aria-label="ویرایش سرور"
                    title="ویرایش"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(server.id)}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#8b93a1] transition-colors hover:bg-rose-500/10 hover:text-rose-300"
                    aria-label="حذف سرور"
                    title="حذف"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </>
              ) : null}
            </div>
          </div>

          <div
            dir="ltr"
            className="truncate rounded-lg border border-white/[0.06] bg-[#0b0d10] px-3 py-2 font-mono text-xs text-[#9aa1ad]"
            title={server.endpoint}
          >
            {server.endpoint}
          </div>

          <div className="flex min-h-[20px] items-start justify-between gap-2 text-xs">
            <div className="flex min-w-0 items-start gap-1.5">
              {server.status === "testing" ? (
                <>
                  <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-teal-300" aria-hidden="true" />
                  <span className="text-teal-300">در حال تست...</span>
                </>
              ) : server.status === "online" ? (
                <>
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                  <span className="whitespace-pre-wrap break-words leading-5 text-emerald-300">
                    {server.lastMessage || "متصل"}
                  </span>
                </>
              ) : server.status === "error" ? (
                <>
                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
                  <span
                    dir="auto"
                    className="whitespace-pre-wrap break-all leading-5 text-rose-300"
                  >
                    {server.lastMessage || "خطا در اتصال"}
                  </span>
                </>
              ) : (
                <span className="text-[#6b7280]">هنوز تست نشده</span>
              )}
            </div>

            {typeof server.lastLatencyMs === "number" ? (
              <span dir="ltr" className="mt-0.5 shrink-0 font-mono text-[11px] tabular-nums text-[#8b93a1]">
                {server.lastLatencyMs}ms
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
          <button
            type="button"
            disabled={isTesting}
            onClick={() => void onTest(server.id)}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] bg-[#181c23] px-3 text-xs font-medium text-[#e2e8f0] transition-colors hover:border-white/[0.2] hover:bg-[#1f242e] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3 w-3 ${isTesting ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>تست اتصال</span>
          </button>

          <button
            type="button"
            disabled={isActive}
            onClick={() => onSetActive(server.id, server.category)}
            className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors ${
              isActive
                ? "cursor-default bg-teal-500/15 text-teal-200 border border-teal-400/30"
                : "cursor-pointer border border-white/[0.1] bg-transparent text-[#cbd5e1] hover:border-teal-400/40 hover:bg-teal-500/10 hover:text-teal-200"
            }`}
          >
            <span>{isActive ? "سرور فعال" : "انتخاب به‌عنوان فعال"}</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="chat-scroll min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto w-full max-w-5xl space-y-6">
        <div className="flex flex-col justify-between gap-4 border-b border-white/[0.08] pb-5 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[#f1f5f9] sm:text-2xl">
              سرورها و اکانت‌ها
            </h1>
            <p className="mt-1.5 text-sm text-[#8b93a1]">
              مدیریت و تست اتصال سرورهای متنی (Ollama / LLM) و تولید تصویر (FLUX / ComfyUI) روی مرورگر شما.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] bg-[#14171c] px-3 text-xs font-medium text-[#cbd5e1] transition-colors hover:border-white/[0.2] hover:text-white"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>بازیابی JSON</span>
            </button>
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] bg-[#14171c] px-3 text-xs font-medium text-[#cbd5e1] transition-colors hover:border-white/[0.2] hover:text-white"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>خروجی JSON</span>
            </button>
            <button
              type="button"
              onClick={() => openCreateForm("text")}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#f1f5f9] px-3.5 text-xs font-semibold text-[#0c0e11] transition-colors hover:bg-white"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>افزودن سرور</span>
            </button>
          </div>
        </div>

        {notice ? (
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
              notice.ok
                ? "border-emerald-500/25 bg-emerald-950/25 text-emerald-200"
                : "border-rose-500/25 bg-rose-950/25 text-rose-200"
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="cursor-pointer opacity-70 hover:opacity-100"
              aria-label="بستن پیام"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {isFormOpen ? (
          <form
            onSubmit={handleSubmit}
            className="rounded-xl border border-white/[0.12] bg-[#13161c] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#f1f5f9]">
                {editingId ? "ویرایش سرور" : "افزودن سرور / اکانت جدید"}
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
                <span>نام دلخواه / اکانت</span>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="مثلاً: اکانت ۱ - متنی"
                  className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0d10] px-3 text-sm text-[#f1f5f9] placeholder:text-[#5c6472] focus:border-teal-400/50 focus:outline-none"
                />
              </label>

              <label className="space-y-1.5 text-xs text-[#cbd5e1]">
                <span>دسته‌بندی کاربرد</span>
                <select
                  value={form.category}
                  onChange={(e) => {
                    const cat = e.target.value as ServerCategory;
                    setForm((p) => ({
                      ...p,
                      category: cat,
                      providerType: cat === "image" ? "comfyui" : "ollama",
                    }));
                  }}
                  className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0d10] px-3 text-sm text-[#f1f5f9] focus:border-teal-400/50 focus:outline-none"
                >
                  <option value="text">سرور متنی (Text / Ollama / LLM)</option>
                  <option value="image">سرور تولید تصویر (FLUX / ComfyUI)</option>
                </select>
              </label>

              <label className="space-y-1.5 text-xs text-[#cbd5e1] sm:col-span-2">
                <span>آدرس Endpoint / تونل</span>
                <input
                  dir="ltr"
                  type="url"
                  value={form.endpoint}
                  onChange={(e) => setForm((p) => ({ ...p, endpoint: e.target.value }))}
                  placeholder="https://your-tunnel.trycloudflare.com"
                  className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0d10] px-3 font-mono text-sm text-[#f1f5f9] placeholder:text-[#5c6472] focus:border-teal-400/50 focus:outline-none"
                />
              </label>

              <label className="space-y-1.5 text-xs text-[#cbd5e1]">
                <span>نام مدل فعال</span>
                <input
                  dir="ltr"
                  type="text"
                  value={form.model}
                  onChange={(e) => setForm((p) => ({ ...p, model: e.target.value }))}
                  placeholder={form.category === "image" ? "FLUX.1-dev" : "qwen3:8b"}
                  className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0d10] px-3 font-mono text-sm text-[#f1f5f9] placeholder:text-[#5c6472] focus:border-teal-400/50 focus:outline-none"
                />
              </label>

              <label className="space-y-1.5 text-xs text-[#cbd5e1]">
                <span>نوع پروتکل</span>
                <select
                  value={form.providerType}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      providerType: e.target.value as ServerProviderType,
                    }))
                  }
                  className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0d10] px-3 text-sm text-[#f1f5f9] focus:border-teal-400/50 focus:outline-none"
                >
                  <option value="ollama">Ollama</option>
                  <option value="openai-compatible">OpenAI-Compatible API</option>
                  <option value="comfyui">ComfyUI / FLUX</option>
                </select>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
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
                {editingId ? "ذخیره تغییرات" : "ثبت سرور"}
              </button>
            </div>
          </form>
        ) : null}

        <div className="inline-flex items-center gap-1 rounded-lg bg-[#14171c] p-1 border border-white/[0.06]">
          {(
            [
              { id: "all", label: `همه (${servers.length})` },
              { id: "text", label: `متنی (${textServers.length})` },
              { id: "image", label: `تصویری (${imageServers.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterCategory(tab.id)}
              className={`cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                filterCategory === tab.id
                  ? "bg-[#222730] text-[#f1f5f9]"
                  : "text-[#8b93a1] hover:text-[#e2e8f0]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {(filterCategory === "all" || filterCategory === "text") && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-medium text-[#e2e8f0]">
                <MessageSquare className="h-4 w-4 text-[#8b93a1]" aria-hidden="true" />
                <h2>سرورهای متنی (Text / Ollama / LLM)</h2>
              </div>
              <button
                type="button"
                onClick={() => openCreateForm("text")}
                className="cursor-pointer text-xs text-teal-300 hover:text-teal-200"
              >
                + افزودن متنی
              </button>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {textServers.map(renderServerCard)}
            </div>
          </section>
        )}

        {(filterCategory === "all" || filterCategory === "image") && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-medium text-[#e2e8f0]">
                <ImageIcon className="h-4 w-4 text-[#8b93a1]" aria-hidden="true" />
                <h2>سرورهای تولید تصویر (Image / FLUX / ComfyUI)</h2>
              </div>
              <button
                type="button"
                onClick={() => openCreateForm("image")}
                className="cursor-pointer text-xs text-teal-300 hover:text-teal-200"
              >
                + افزودن تصویری
              </button>
            </div>
            {imageServers.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {imageServers.map(renderServerCard)}
              </div>
            ) : (
              <div className="rounded-xl border border-white/[0.08] bg-[#12151a] p-6 text-center text-sm text-[#8b93a1]">
                هنوز سرور تصویری ثبت نشده است.
              </div>
            )}
          </section>
        )}
        {/* Web Search Server (Kaggle DuckDuckGo /search) */}
        <section className="space-y-3 rounded-xl border border-white/[0.08] bg-[#12151a] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-[#e2e8f0]">
              <Globe className="h-4 w-4 text-teal-300" aria-hidden="true" />
              <h2>سرور جستجوی وب برای Ollama / کگل (Search URL)</h2>
            </div>
            <button
              type="button"
              onClick={() => void handleTestSearch()}
              disabled={isTestingSearch}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] bg-[#181c23] px-3 text-xs font-medium text-[#e2e8f0] transition-colors hover:border-white/[0.2] hover:bg-[#1f242e] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3 w-3 ${isTestingSearch ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>تست جستجو</span>
            </button>
          </div>

          <p className="text-xs leading-6 text-[#8b93a1]">
            لینک دوم <span dir="ltr" className="font-mono">trycloudflare.com</span> ساخته‌شده روی کگل برای{" "}
            <span dir="ltr" className="font-mono">/search</span> را وارد کنید (در{" "}
            <span dir="ltr" className="font-mono">localStorage</span> ذخیره می‌شود). اگر این فیلد خالی
            بماند، به‌صورت خودکار از همان آدرس سرور متنی فعال استفاده می‌شود.
          </p>

          <input
            dir="ltr"
            type="url"
            value={searchUrl}
            onChange={(e) => {
              onChangeSearchUrl(e.target.value);
              setSearchTestResult(null);
            }}
            placeholder={
              fallbackSearchBase
                ? `پیش‌فرض خودکار: ${fallbackSearchBase}`
                : "https://your-search-tunnel.trycloudflare.com"
            }
            aria-label="آدرس سرور جستجو (Search URL)"
            className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0d10] px-3 font-mono text-xs text-[#f1f5f9] placeholder:text-[#5c6472] focus:border-teal-400/50 focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
            {effectiveSearchBase ? (
              <span
                dir="ltr"
                className="max-w-full truncate rounded-md bg-white/[0.04] px-2 py-0.5 font-mono text-[10.5px] text-[#9aa1ad]"
              >
                GET {effectiveSearchBase}/search?q=...&amp;max_results=5&amp;timelimit=...
                {searchUrl.trim() ? "" : " (از سرور اصلی)"}
                {/ngrok/i.test(effectiveSearchBase) ? " (+ngrok header)" : ""}
              </span>
            ) : (
              <span className="text-[#6b7280]">
                هنوز آدرس سرور جستجو وارد نشده است.
              </span>
            )}

            {searchTestResult ? (
              <span
                className={`inline-flex items-center gap-1.5 ${
                  searchTestResult.ok ? "text-emerald-300" : "text-rose-300"
                }`}
              >
                {searchTestResult.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{searchTestResult.message}</span>
              </span>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
