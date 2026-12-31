import type { ChatSettings } from "../types/chat.ts";

export const APP_TITLE = "گفتگو";

export const STORAGE_KEYS = {
  messages: "farsi_chat_messages_v1",
  sessionId: "farsi_chat_session_v1",
  settings: "farsi_chat_settings_v1",
} as const;

export const DEFAULT_CHAT_SETTINGS: ChatSettings = {
  provider: "gemini",
  model: "gemini-helium",
  systemPrompt: "",
  enableWebSearch: false,
  localEndpoint: "",
};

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
