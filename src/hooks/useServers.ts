import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_SERVERS, STORAGE_KEYS } from "../config/defaults.ts";
import type {
  ActiveServerMap,
  ServerCategory,
  ServerProfile,
  ServerProviderType,
} from "../types/workspace.ts";
import {
  normalizeBaseUrl,
  testExternalServerDirect,
} from "../utils/endpointClient.ts";

function createServerId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `srv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function loadServers(): ServerProfile[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.servers);
    if (!raw) return DEFAULT_SERVERS;
    const parsed = JSON.parse(raw) as ServerProfile[];
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_SERVERS;
    return parsed
      .filter((s) => s && typeof s.id === "string" && typeof s.name === "string")
      .map((s) => ({
        ...s,
        status: s.status === "testing" ? "idle" : s.status || "idle",
      }));
  } catch {
    return DEFAULT_SERVERS;
  }
}

function loadActiveServers(servers: ServerProfile[]): ActiveServerMap {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.activeServers);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ActiveServerMap>;
      const validText = servers.some((s) => s.id === parsed.text && s.category === "text")
        ? parsed.text ?? null
        : servers.find((s) => s.category === "text")?.id ?? null;
      const validImage = servers.some((s) => s.id === parsed.image && s.category === "image")
        ? parsed.image ?? null
        : servers.find((s) => s.category === "image")?.id ?? null;
      return { text: validText, image: validImage };
    }
  } catch {
    // fallback below
  }
  return {
    text: servers.find((s) => s.category === "text")?.id ?? null,
    image: servers.find((s) => s.category === "image")?.id ?? null,
  };
}

export interface ServerFormInput {
  name: string;
  endpoint: string;
  model: string;
  category: ServerCategory;
  providerType: ServerProviderType;
}

export function useServers() {
  const [servers, setServers] = useState<ServerProfile[]>(() => loadServers());
  const [activeIds, setActiveIds] = useState<ActiveServerMap>(() =>
    loadActiveServers(loadServers())
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.servers, JSON.stringify(servers));
    } catch {
      // ignore quota errors
    }
  }, [servers]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.activeServers,
        JSON.stringify(activeIds)
      );
    } catch {
      // ignore quota errors
    }
  }, [activeIds]);

  const activeTextServer = useMemo(
    () => servers.find((s) => s.id === activeIds.text && s.category === "text") ?? null,
    [servers, activeIds.text]
  );

  const activeImageServer = useMemo(
    () => servers.find((s) => s.id === activeIds.image && s.category === "image") ?? null,
    [servers, activeIds.image]
  );

  const addServer = useCallback((input: ServerFormInput) => {
    const cleanEndpoint =
      input.providerType === "gemini"
        ? input.endpoint.trim()
        : normalizeBaseUrl(input.endpoint);
    const cleanModel = input.model.trim();
    const next: ServerProfile = {
      id: createServerId(),
      name: input.name.trim(),
      endpoint: cleanEndpoint,
      model: cleanModel,
      activeModel: cleanModel || undefined,
      category: input.category,
      providerType: input.providerType,
      status: "idle",
    };
    setServers((prev) => [...prev, next]);
    setActiveIds((prev) => ({
      ...prev,
      [next.category]: prev[next.category] ?? next.id,
    }));
    return next;
  }, []);

  const updateServer = useCallback((id: string, input: ServerFormInput) => {
    const cleanEndpoint =
      input.providerType === "gemini"
        ? input.endpoint.trim()
        : normalizeBaseUrl(input.endpoint);
    const cleanModel = input.model.trim();
    setServers((prev) =>
      prev.map((server) =>
        server.id === id
          ? {
              ...server,
              name: input.name.trim(),
              endpoint: cleanEndpoint,
              model: cleanModel,
              activeModel: cleanModel || undefined,
              category: input.category,
              providerType: input.providerType,
              status: "idle",
              lastMessage: undefined,
              lastLatencyMs: undefined,
              detectedModels: undefined,
            }
          : server
      )
    );
  }, []);

  const deleteServer = useCallback((id: string) => {
    setServers((prev) => {
      const target = prev.find((s) => s.id === id);
      if (!target || target.isBuiltIn) return prev;
      const remaining = prev.filter((s) => s.id !== id);
      setActiveIds((currentActive) => ({
        text:
          currentActive.text === id
            ? remaining.find((s) => s.category === "text")?.id ?? null
            : currentActive.text,
        image:
          currentActive.image === id
            ? remaining.find((s) => s.category === "image")?.id ?? null
            : currentActive.image,
      }));
      return remaining;
    });
  }, []);

  const setActiveServer = useCallback((id: string, category: ServerCategory) => {
    setActiveIds((prev) => ({
      ...prev,
      [category]: id,
    }));
  }, []);

  const testConnection = useCallback(
    async (id: string) => {
      const server = servers.find((s) => s.id === id);
      if (!server) return;

      setServers((prev) =>
        prev.map((s) =>
          s.id === id
            ? { ...s, status: "testing", lastMessage: "در حال تست اتصال..." }
            : s
        )
      );

      // External Ollama / OpenAI-compatible / ComfyUI servers are probed directly
      // so standalone Electron (.exe on file://) and browser sessions both work
      // without requiring a local backend proxy.
      if (server.providerType !== "gemini") {
        try {
          const result = await testExternalServerDirect({
            endpoint: server.endpoint,
            category: server.category,
            providerType: server.providerType,
          });

          setServers((prev) =>
            prev.map((s) =>
              s.id === id
                ? {
                    ...s,
                    endpoint: result.baseUrl || s.endpoint,
                    providerType:
                      (result.detectedProviderType === "ollama" ||
                        result.detectedProviderType === "openai-compatible") &&
                      (s.providerType === "ollama" ||
                        s.providerType === "openai-compatible")
                        ? result.detectedProviderType
                        : s.providerType,
                    model: result.activeModel || s.model,
                    activeModel: result.activeModel || s.activeModel || s.model || undefined,
                    status: result.ok ? "online" : "error",
                    lastLatencyMs: result.latencyMs,
                    lastCheckedAt: Date.now(),
                    lastMessage: result.message,
                    detectedModels: result.detectedModels,
                  }
                : s
            )
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          setServers((prev) =>
            prev.map((s) =>
              s.id === id
                ? {
                    ...s,
                    status: "error",
                    lastCheckedAt: Date.now(),
                    lastMessage: `خطا در تست اتصال: ${message}`,
                  }
                : s
            )
          );
        }
        return;
      }

      if (window.location.protocol === "file:") {
        setServers((prev) =>
          prev.map((s) =>
            s.id === id
              ? {
                  ...s,
                  status: "error",
                  lastCheckedAt: Date.now(),
                  lastMessage:
                    "سرویس داخلی Gemini نیازمند سرور بک‌اند Node.js است. در نسخه ویندوز (.exe)، سرور Ollama / OpenAI خود را اضافه و فعال کنید.",
                }
              : s
          )
        );
        return;
      }

      try {
        const response = await fetch("/api/servers/test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            providerType: server.providerType,
            endpoint: server.endpoint,
            category: server.category,
          }),
        });
        const rawText = await response.text();
        let data: {
          ok?: boolean;
          latencyMs?: number;
          message?: string;
          activeModel?: string;
          detectedModels?: string[];
        } = {};
        try {
          data = rawText ? JSON.parse(rawText) : {};
        } catch {
          data = {
            ok: false,
            message: `HTTP ${response.status}: ${rawText.slice(0, 300)}`,
          };
        }

        setServers((prev) =>
          prev.map((s) =>
            s.id === id
              ? {
                  ...s,
                  model: data.activeModel || s.model,
                  activeModel: data.activeModel || s.activeModel || s.model || undefined,
                  status: response.ok && data.ok ? "online" : "error",
                  lastLatencyMs: data.latencyMs,
                  lastCheckedAt: Date.now(),
                  lastMessage:
                    data.message ||
                    (response.ok && data.ok
                      ? "متصل"
                      : `HTTP ${response.status} ${response.statusText}`),
                  detectedModels: data.detectedModels,
                }
              : s
          )
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setServers((prev) =>
          prev.map((s) =>
            s.id === id
              ? {
                  ...s,
                  status: "error",
                  lastCheckedAt: Date.now(),
                  lastMessage: `خطا در ارسال درخواست تست اتصال: ${message}`,
                }
              : s
          )
        );
      }
    },
    [servers]
  );

  const importServersJson = useCallback((rawJson: string): { ok: boolean; message: string } => {
    try {
      const parsed = JSON.parse(rawJson) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object" && Array.isArray((parsed as { servers?: unknown }).servers)
          ? (parsed as { servers: unknown[] }).servers
          : null;

      if (!list) {
        return { ok: false, message: "ساختار فایل JSON نامعتبر است." };
      }

      const validItems: ServerProfile[] = list
        .filter(
          (item): item is Partial<ServerProfile> =>
            Boolean(item) &&
            typeof item === "object" &&
            typeof (item as ServerProfile).name === "string" &&
            typeof (item as ServerProfile).endpoint === "string"
        )
        .map((item) => ({
          id: typeof item.id === "string" && item.id ? item.id : createServerId(),
          name: item.name!.trim(),
          endpoint: item.endpoint!.trim(),
          model: typeof item.model === "string" ? item.model.trim() : "",
          category: item.category === "image" ? "image" : "text",
          providerType:
            item.providerType === "gemini" ||
            item.providerType === "comfyui" ||
            item.providerType === "openai-compatible"
              ? item.providerType
              : "ollama",
          status: "idle",
          isBuiltIn: Boolean(item.isBuiltIn),
        }));

      if (validItems.length === 0) {
        return { ok: false, message: "هیچ سرور معتبری در فایل یافت نشد." };
      }

      setServers(validItems);
      setActiveIds({
        text: validItems.find((s) => s.category === "text")?.id ?? null,
        image: validItems.find((s) => s.category === "image")?.id ?? null,
      });
      return { ok: true, message: `${validItems.length} سرور با موفقیت بازیابی شد.` };
    } catch {
      return { ok: false, message: "خواندن فایل JSON با خطا مواجه شد." };
    }
  }, []);

  const updateDetectedServerMeta = useCallback(
    (
      id: string,
      info: { model: string; providerType?: ServerProviderType }
    ) => {
      const cleanModel = info.model.trim();
      if (!cleanModel) return;
      setServers((prev) =>
        prev.map((s) =>
          s.id === id
            ? {
                ...s,
                model: s.model.trim() || cleanModel,
                activeModel: cleanModel,
                providerType:
                  (info.providerType === "ollama" ||
                    info.providerType === "openai-compatible") &&
                  (s.providerType === "ollama" ||
                    s.providerType === "openai-compatible")
                    ? info.providerType
                    : s.providerType,
                status: "online",
                lastCheckedAt: Date.now(),
              }
            : s
        )
      );
    },
    []
  );

  return {
    servers,
    activeIds,
    activeTextServer,
    activeImageServer,
    addServer,
    updateServer,
    deleteServer,
    setActiveServer,
    testConnection,
    updateDetectedServerMeta,
    importServersJson,
  };
}
