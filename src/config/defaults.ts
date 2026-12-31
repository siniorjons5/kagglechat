import type {
  ChatSettings,
  ContextWindowLimit,
  PerChatSettings,
  ResponseLengthId,
  TonePresetId,
} from "../types/chat.ts";
import type { CodeSnippet, ServerProfile } from "../types/workspace.ts";

export const APP_TITLE = "گفتگو";

export const STORAGE_KEYS = {
  messages: "farsi_chat_messages_v1",
  sessionId: "farsi_chat_session_v1",
  settings: "farsi_chat_settings_v1",
  perChatSettings: "farsi_chat_per_chat_settings_v1",
  globalMemory: "farsi_chat_global_memory_v1",
  servers: "farsi_chat_servers_v1",
  activeServers: "farsi_chat_active_servers_v1",
  snippets: "farsi_chat_snippets_v1",
  whisperUrl: "farsi_chat_whisper_url_v1",
  searchUrl: "farsi_chat_search_url_v1",
} as const;

export const DEFAULT_CHAT_SETTINGS: ChatSettings = {
  provider: "gemini",
  model: "gemini-helium",
  systemPrompt: "",
  enableWebSearch: false,
  localEndpoint: "",
};

export const DEFAULT_PER_CHAT_SETTINGS: PerChatSettings = {
  maxOutputTokens: 0,
  responseLength: "medium",
  useWebSearch: false,
  enableThinking: false,
  tonePreset: "professional",
  customToneInstruction: "",
  perChatMemory: "",
  contextWindowLimit: 20,
  maxContextTokens: 0,
  modelContextTokens: 8192,
  maxInputTokens: 0,
  externalStreamMode: "non-stream",
  disableGlobalMemory: false,
  temperature: 0.7,
};

export interface ResponseLengthOption {
  id: ResponseLengthId;
  label: string;
  description: string;
  instruction: string;
}

export const RESPONSE_LENGTH_PRESETS: ResponseLengthOption[] = [
  {
    id: "very-short",
    label: "خیلی کوتاه",
    description: "۱ تا ۲ جمله مستقیم",
    instruction:
      "پاسخ را بسیار کوتاه، مستقیم و در ۱ تا ۲ جمله (بدون مقدمه‌چینی و توضیحات اضافی) بنویس.",
  },
  {
    id: "short",
    label: "کوتاه",
    description: "یک پاراگراف یا چند نکته",
    instruction:
      "پاسخ را کوتاه و خلاصه (در یک پاراگراف کوتاه یا حداکثر ۳ تا ۴ نکته کلیدی) بنویس.",
  },
  {
    id: "medium",
    label: "متوسط",
    description: "متعادل و کاربردی",
    instruction:
      "پاسخ را با طول متعادل، کامل، روشن و بدون زیاده‌گویی ارائه بده.",
  },
  {
    id: "long",
    label: "طولانی",
    description: "جامع با جزئیات و مثال",
    instruction:
      "پاسخ را مفصل، جامع و با جزئیات کامل و مثال‌های روشن توضیح بده.",
  },
  {
    id: "very-long",
    label: "خیلی طولانی",
    description: "عمیق، همه‌جانبه و کامل",
    instruction:
      "پاسخ را بسیار کامل، عمیق و همه‌جانبه همراه با ساختار منظم، تحلیل دقیق و مثال‌های متنوع بنویس.",
  },
];

export const MODEL_CONTEXT_OPTIONS: Array<{
  value: number;
  label: string;
}> = [
  { value: 0, label: "پیش‌فرض مدل" },
  { value: 4096, label: "4K" },
  { value: 8192, label: "8K" },
  { value: 16384, label: "16K" },
  { value: 32768, label: "32K" },
  { value: 65536, label: "64K" },
];

export interface TonePresetOption {
  id: TonePresetId;
  label: string;
  description: string;
  instruction: string;
}

export const TONE_PRESETS: TonePresetOption[] = [
  {
    id: "professional",
    label: "حرفه‌ای و رسمی",
    description: "ادبی، ساختاریافته و مناسب امور کاری",
    instruction:
      "با لحنی حرفه‌ای، رسمی، دقیق و ساختاریافته به زبان فارسی معیار پاسخ بده. از قالب‌بندی تمیز Markdown استفاده کن.",
  },
  {
    id: "friendly",
    label: "صمیمی و محاوره‌ای",
    description: "روان، گرم و نزدیک به گفتگوی روزمره",
    instruction:
      "با لحنی صمیمی، روان، محاوره‌ای و قابل‌فهم پاسخ بده تا گفتگو طبیعی و دوستانه باشد.",
  },
  {
    id: "concise",
    label: "کوتاه، سریع و مستقیم",
    description: "خلاصه و بدون مقدمه‌چینی اضافی",
    instruction:
      "بسیار کوتاه، مستقیم و بدون مقدمه‌چینی پاسخ بده. فقط نکات کلیدی و پاسخ نهایی را بنویس.",
  },
  {
    id: "technical",
    label: "فنی و دقیق",
    description: "مناسب برنامه‌نویسی، معماری و مهندسی",
    instruction:
      "با لحنی فنی، دقیق و مهندسی پاسخ بده. اصطلاحات تخصصی را درست به‌کار ببر و در صورت نیاز کد، فرمول یا تحلیل فنی دقیق ارائه کن.",
  },
  {
    id: "educational",
    label: "آموزشی و قدم‌به‌قدم",
    description: "ساده‌سازی شده با مثال و ترتیب گام‌ها",
    instruction:
      "به‌صورت آموزشی و قدم‌به‌قدم توضیح بده. مفاهیم پیچیده را ساده کن و برای هر مرحله مثال روشن بیاور.",
  },
];

export const CONTEXT_WINDOW_OPTIONS: Array<{
  value: ContextWindowLimit;
  label: string;
}> = [
  { value: 5, label: "۵ پیام آخر" },
  { value: 10, label: "۱۰ پیام آخر" },
  { value: 20, label: "۲۰ پیام آخر" },
  { value: 50, label: "۵۰ پیام آخر" },
  { value: "all", label: "همه پیام‌ها" },
];

export const GLOBAL_MEMORY_EXAMPLES: string[] = [
  "همیشه پاسخ‌ها را به زبان فارسی روان و با اصطلاحات فنی انگلیسی در پرانتز بنویس.",
  "من توسعه‌دهنده وب هستم؛ در پاسخ‌های برنامه‌نویسی از TypeScript و مثال‌های عملی استفاده کن.",
  "از مقدمه‌چینی طولانی پرهیز کن و اگر کد می‌نویسی کامل و آماده اجرا باشد.",
];

export interface StarterPrompt {
  title: string;
  prompt: string;
}

export const STARTER_PROMPTS: StarterPrompt[] = [
  {
    title: "برنامه‌ریزی و ایده‌پردازی",
    prompt: "یک برنامه روزانه ساده و کاربردی برای یادگیری برنامه‌نویسی وب در روزی ۲ ساعت پیشنهاد بده.",
  },
  {
    title: "نگارش و ویرایش متن",
    prompt: "یک ایمیل رسمی و کوتاه برای هماهنگی جلسه کاری با مدیر تیم فنی بنویس.",
  },
  {
    title: "کدنویسی و رفع خطا",
    prompt: "تفاوت async/await و Promise در جاوااسکریپت را با یک مثال کوتاه توضیح بده.",
  },
  {
    title: "خلاصه‌سازی و تحلیل",
    prompt: "مزایا و معایب استفاده از سرور لوکال مثل Ollama در مقایسه با مدل‌های ابری چیست؟",
  },
];

export const DEFAULT_SERVERS: ServerProfile[] = [
  {
    id: "builtin-gemini",
    name: "سرویس داخلی Gemini",
    endpoint: "https://generativelanguage.googleapis.com",
    model: "gemini-helium",
    category: "text",
    providerType: "gemini",
    status: "online",
    lastMessage: "متصل از طریق سرور برنامه",
    isBuiltIn: true,
  },
  {
    id: "sample-ollama-text",
    name: "اکانت ۱ - متنی (نمونه)",
    endpoint: "https://your-text-tunnel.trycloudflare.com",
    model: "qwen3:8b",
    category: "text",
    providerType: "ollama",
    status: "idle",
  },
  {
    id: "sample-flux-image",
    name: "اکانت ۱ - تصویر (نمونه)",
    endpoint: "https://your-image-tunnel.trycloudflare.com",
    model: "FLUX.1-dev",
    category: "image",
    providerType: "comfyui",
    status: "idle",
  },
];

export const DEFAULT_SNIPPETS: CodeSnippet[] = [
  {
    id: "snippet-ollama-qwen",
    modelName: "Qwen3-8B",
    tag: "Ollama + T4 x2 · Cloudflare Tunnel",
    code: `!curl -fsSL https://ollama.com/install.sh | sh
!wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O /usr/local/bin/cloudflared
!chmod +x /usr/local/bin/cloudflared

import subprocess, time, re

ollama = subprocess.Popen(["ollama", "serve"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(3)

!ollama pull qwen3:8b

tunnel = subprocess.Popen(
    ["cloudflared", "tunnel", "--url", "http://localhost:11434"],
    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True
)
for line in tunnel.stdout:
    match = re.search(r"https://[a-z0-9-]+\\.trycloudflare\\.com", line)
    if match:
        print("Public Ollama URL:", match.group(0))
        break`,
    updatedAt: Date.now() - 3600_000,
  },
  {
    id: "snippet-comfy-flux",
    modelName: "FLUX.1-dev",
    tag: "ComfyUI + T4 · Cloudflare Tunnel",
    code: `%cd /kaggle/working
!git clone https://github.com/comfyanonymous/ComfyUI.git
%cd ComfyUI
!pip install -q -r requirements.txt
!wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O /usr/local/bin/cloudflared
!chmod +x /usr/local/bin/cloudflared

import subprocess, re, time

comfy = subprocess.Popen(["python", "main.py", "--listen", "127.0.0.1", "--port", "8188"])
time.sleep(5)

tunnel = subprocess.Popen(
    ["cloudflared", "tunnel", "--url", "http://127.0.0.1:8188"],
    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True
)
for line in tunnel.stdout:
    match = re.search(r"https://[a-z0-9-]+\\.trycloudflare\\.com", line)
    if match:
        print("Public ComfyUI URL:", match.group(0))
        break`,
    updatedAt: Date.now() - 7200_000,
  },
];

export interface PromptPresetOption {
  id: string;
  labelFa: string;
  valueEn: string;
}

export const IMAGE_STYLE_PRESETS: PromptPresetOption[] = [
  { id: "cinematic", labelFa: "سینمایی", valueEn: "cinematic film still, anamorphic lens" },
  { id: "photorealistic", labelFa: "واقع‌گرایانه", valueEn: "ultra photorealistic photography, natural textures" },
  { id: "3d", labelFa: "سه‌بعدی", valueEn: "stylized 3D render, physically based rendering" },
  { id: "digital-art", labelFa: "هنر دیجیتال", valueEn: "detailed digital illustration, painterly brushwork" },
  { id: "minimal", labelFa: "مینیمال", valueEn: "minimalist editorial composition, clean negative space" },
  { id: "architectural", labelFa: "معماری", valueEn: "architectural digest photography, crisp geometric lines" },
];

export const IMAGE_ASPECT_PRESETS: PromptPresetOption[] = [
  { id: "1:1", labelFa: "1:1 مربعی", valueEn: "aspect ratio 1:1" },
  { id: "16:9", labelFa: "16:9 عریض", valueEn: "aspect ratio 16:9, wide framing" },
  { id: "9:16", labelFa: "9:16 عمودی", valueEn: "aspect ratio 9:16, vertical portrait framing" },
  { id: "4:3", labelFa: "4:3 کلاسیک", valueEn: "aspect ratio 4:3" },
  { id: "3:2", labelFa: "3:2 عکاسی", valueEn: "aspect ratio 3:2" },
  { id: "2:3", labelFa: "2:3 پوستر", valueEn: "aspect ratio 2:3, tall composition" },
];

export const IMAGE_LIGHTING_PRESETS: PromptPresetOption[] = [
  { id: "golden-hour", labelFa: "ساعت طلایی", valueEn: "warm golden hour sunlight, long soft shadows" },
  { id: "studio", labelFa: "استودیویی", valueEn: "softbox studio lighting, crisp rim light" },
  { id: "dramatic", labelFa: "نور دراماتیک", valueEn: "dramatic chiaroscuro lighting, high contrast shadows" },
  { id: "neon", labelFa: "نئون و شب", valueEn: "moody night lighting with subtle neon reflections" },
  { id: "natural", labelFa: "طبیعی نرم", valueEn: "soft diffused natural window light, balanced exposure" },
];

export const IMAGE_QUALITY_PRESETS: PromptPresetOption[] = [
  { id: "high-detail", labelFa: "جزئیات بالا", valueEn: "intricate details, sharp focus, realistic depth of field" },
  { id: "8k", labelFa: "کیفیت 8K", valueEn: "8k resolution, ultra detailed textures, crisp clarity" },
  { id: "raw-35mm", labelFa: "دوربین ۳۵mm RAW", valueEn: "shot on 35mm film camera, f/1.8 lens, natural grain, RAW photo" },
  { id: "octane", labelFa: "رندر Octane", valueEn: "Octane render, Unreal Engine 5 quality, global illumination" },
];
