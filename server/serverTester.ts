import dns from "node:dns/promises";
import net from "node:net";

export interface ServerTestResult {
  ok: boolean;
  statusCode?: number;
  latencyMs: number;
  message: string;
  detectedModels?: string[];
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::1" || lower === "::") return true;
  if (lower.startsWith("fc") || lower.startsWith("fd")) return true;
  if (lower.startsWith("fe80")) return true;
  if (lower.startsWith("::ffff:")) {
    const mapped = lower.slice(7);
    if (net.isIPv4(mapped)) {
      return isPrivateOrReservedIpv4(mapped);
    }
  }
  return false;
}

function isBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateOrReservedIpv4(ip);
  if (net.isIPv6(ip)) return isPrivateOrReservedIpv6(ip);
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().trim();
  if (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower === "metadata.google.internal" ||
    lower === "metadata"
  ) {
    return true;
  }
  return false;
}

async function validateExternalEndpoint(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("فرمت آدرس Endpoint نامعتبر است (مثال: https://example.trycloudflare.com).");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("فقط آدرس‌های http و https پشتیبانی می‌شوند.");
  }

  if (!parsed.hostname || isBlockedHostname(parsed.hostname)) {
    throw new Error("تست اتصال از طریق سرور فقط برای آدرس‌های عمومی اینترنتی مجاز است.");
  }

  if (net.isIP(parsed.hostname)) {
    if (isBlockedIp(parsed.hostname)) {
      throw new Error("اتصال به آدرس‌های داخلی یا محلی از طریق سرور مجاز نیست.");
    }
    return parsed;
  }

  try {
    const addresses = await dns.lookup(parsed.hostname, { all: true });
    if (addresses.length === 0) {
      throw new Error("دامنه مورد نظر یافت نشد.");
    }
    for (const entry of addresses) {
      if (isBlockedIp(entry.address)) {
        throw new Error("آدرس مقصد به یک شبکه داخلی اشاره می‌کند و مجاز نیست.");
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes("مجاز نیست")) {
      throw err;
    }
    throw new Error("امکان شناسایی دامنه (DNS) وجود نداشت. آدرس تونل را بررسی کنید.");
  }

  return parsed;
}

function normalizeBaseUrl(url: URL): string {
  const cleanPath = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${cleanPath}`;
}

export async function testServerConnection(params: {
  providerType: string;
  endpoint?: string;
  category: "text" | "image";
}): Promise<ServerTestResult> {
  const startedAt = Date.now();

  if (params.providerType === "gemini") {
    const hasKey = Boolean(process.env.GEMINI_API_KEY?.trim());
    return {
      ok: hasKey,
      statusCode: hasKey ? 200 : 500,
      latencyMs: Math.max(1, Date.now() - startedAt),
      message: hasKey
        ? "سرویس داخلی Gemini آماده و متصل است."
        : "کلید GEMINI_API_KEY در سرور تنظیم نشده است.",
    };
  }

  const endpoint = (params.endpoint ?? "").trim();
  if (!endpoint) {
    return {
      ok: false,
      latencyMs: 0,
      message: "آدرس Endpoint سرور وارد نشده است.",
    };
  }

  let validatedUrl: URL;
  try {
    validatedUrl = await validateExternalEndpoint(endpoint);
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : "آدرس نامعتبر است.",
    };
  }

  const baseUrl = normalizeBaseUrl(validatedUrl);
  const probePaths: string[] =
    params.category === "image"
      ? ["/system_stats", "/sdapi/v1/sd-models", ""]
      : ["/api/tags", "/v1/models", ""];

  let lastErrorMessage = "ارتباط با سرور برقرار نشد.";
  let lastStatus: number | undefined;

  for (const probePath of probePaths) {
    const targetUrl = `${baseUrl}${probePath}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5500);

    try {
      const response = await fetch(targetUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          Accept: "application/json, text/plain, */*",
        },
      });
      clearTimeout(timeoutId);

      lastStatus = response.status;
      const latencyMs = Math.max(1, Date.now() - startedAt);

      if (response.ok) {
        let detectedModels: string[] | undefined;
        const contentType = response.headers.get("content-type") ?? "";
        if (contentType.includes("application/json")) {
          try {
            const json = (await response.json()) as {
              models?: Array<{ name?: string; model?: string }>;
              data?: Array<{ id?: string }>;
            };
            if (Array.isArray(json.models)) {
              detectedModels = json.models
                .map((m) => m.name || m.model || "")
                .filter((name) => name.length > 0)
                .slice(0, 8);
            } else if (Array.isArray(json.data)) {
              detectedModels = json.data
                .map((m) => m.id || "")
                .filter((name) => name.length > 0)
                .slice(0, 8);
            }
          } catch {
            // ignore JSON parsing issues on generic endpoints
          }
        }

        const modelsNote =
          detectedModels && detectedModels.length > 0
            ? ` (${detectedModels.length} مدل شناسایی شد)`
            : "";

        return {
          ok: true,
          statusCode: response.status,
          latencyMs,
          message: `اتصال موفق با سرور برقرار شد${modelsNote}.`,
          detectedModels,
        };
      }

      if (response.status >= 300 && response.status < 400) {
        return {
          ok: true,
          statusCode: response.status,
          latencyMs,
          message: `سرور پاسخ داد (کد ${response.status} تغییر مسیر).`,
        };
      }

      lastErrorMessage = `سرور کد خطای ${response.status} برگرداند.`;
    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof Error && error.name === "AbortError") {
        lastErrorMessage = "زمان انتظار اتصال به پایان رسید (Timeout).";
      } else {
        lastErrorMessage = "امکان برقراری ارتباط با آدرس واردشده وجود نداشت.";
      }
    }
  }

  return {
    ok: false,
    statusCode: lastStatus,
    latencyMs: Math.max(1, Date.now() - startedAt),
    message: lastErrorMessage,
  };
}
