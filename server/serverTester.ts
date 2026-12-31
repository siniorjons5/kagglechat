import dns from "node:dns/promises";
import net from "node:net";

export interface ServerTestResult {
  ok: boolean;
  baseUrl?: string;
  statusCode?: number;
  latencyMs: number;
  activeModel?: string;
  message: string;
  detectedModels?: string[];
}

const KNOWN_ENDPOINT_SUFFIXES = [
  "/v1/chat/completions",
  "/api/chat",
  "/api/tags",
  "/v1/models",
  "/health",
  "/chat",
];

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
  return (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower === "metadata.google.internal" ||
    lower === "metadata"
  );
}

function normalizeRawBaseUrl(rawUrl: string): string {
  let value = rawUrl.trim();
  if (!value) return "";
  if (!/^https?:\/\//i.test(value)) {
    value = `https://${value}`;
  }
  value = value.replace(/\/+$/, "");

  let stripped = true;
  while (stripped) {
    stripped = false;
    const lower = value.toLowerCase();
    for (const suffix of KNOWN_ENDPOINT_SUFFIXES) {
      if (lower.endsWith(suffix)) {
        value = value.slice(0, value.length - suffix.length).replace(/\/+$/, "");
        stripped = true;
        break;
      }
    }
  }
  return value;
}

async function validateExternalEndpoint(rawUrl: string): Promise<string> {
  const normalized = normalizeRawBaseUrl(rawUrl);
  let parsed: URL;
  try {
    parsed = new URL(normalized);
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
    return normalized;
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

  return normalized;
}

function buildHeaders(url: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json, text/plain, */*",
  };
  if (url.toLowerCase().includes("ngrok")) {
    headers["ngrok-skip-browser-warning"] = "true";
  }
  return headers;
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
      activeModel: hasKey ? "gemini-helium" : undefined,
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

  let baseUrl: string;
  try {
    baseUrl = await validateExternalEndpoint(endpoint);
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : "آدرس نامعتبر است.",
    };
  }

  const probePaths = ["/health", "/v1/models", "/api/tags"];
  let activeModel: string | undefined;
  const modelSet = new Set<string>();
  let anyOk = false;
  let lastStatus: number | undefined;
  const errors: string[] = [];

  for (const probePath of probePaths) {
    const targetUrl = `${baseUrl}${probePath}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5500);

    try {
      const response = await fetch(targetUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: buildHeaders(targetUrl),
      });
      clearTimeout(timeoutId);
      lastStatus = response.status;

      const rawText = await response.text().catch(() => "");
      if (response.ok) {
        anyOk = true;
        try {
          const json = JSON.parse(rawText) as {
            model?: unknown;
            data?: Array<{ id?: unknown }>;
            models?: Array<{ name?: unknown; model?: unknown }>;
          };
          if (probePath === "/health" && typeof json.model === "string" && json.model.trim()) {
            activeModel = json.model.trim();
            modelSet.add(activeModel);
          } else if (probePath === "/v1/models" && Array.isArray(json.data)) {
            for (const item of json.data) {
              if (item && typeof item.id === "string" && item.id.trim()) {
                modelSet.add(item.id.trim());
              }
            }
            const firstId = json.data[0]?.id;
            if (!activeModel && typeof firstId === "string" && firstId.trim()) {
              activeModel = firstId.trim();
            }
          } else if (probePath === "/api/tags" && Array.isArray(json.models)) {
            for (const item of json.models) {
              const name =
                typeof item?.name === "string"
                  ? item.name.trim()
                  : typeof item?.model === "string"
                    ? item.model.trim()
                    : "";
              if (name) modelSet.add(name);
            }
            const firstName = json.models[0]?.name;
            if (!activeModel && typeof firstName === "string" && firstName.trim()) {
              activeModel = firstName.trim();
            }
          }
        } catch {
          // non-JSON 200 response
        }
      } else {
        const snippet = rawText.replace(/\s+/g, " ").trim().slice(0, 160);
        errors.push(`${probePath}: HTTP ${response.status}${snippet ? ` - ${snippet}` : ""}`);
      }
    } catch (error) {
      clearTimeout(timeoutId);
      const msg =
        error instanceof Error
          ? error.name === "AbortError"
            ? "Timeout"
            : error.message
          : String(error);
      errors.push(`${probePath}: ${msg}`);
    }
  }

  const latencyMs = Math.max(1, Date.now() - startedAt);
  const detectedModels = Array.from(modelSet);

  if (anyOk) {
    return {
      ok: true,
      baseUrl,
      statusCode: lastStatus,
      latencyMs,
      activeModel,
      detectedModels: detectedModels.length > 0 ? detectedModels : undefined,
      message: activeModel
        ? `اتصال موفق (${latencyMs}ms) · مدل فعال: ${activeModel}`
        : `اتصال موفق (${latencyMs}ms)`,
    };
  }

  return {
    ok: false,
    baseUrl,
    statusCode: lastStatus,
    latencyMs,
    message: `خطا در اتصال به ${baseUrl} | ${errors.join(" || ")}`,
  };
}
