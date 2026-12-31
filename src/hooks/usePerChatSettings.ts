import { useCallback, useEffect, useState } from "react";
import { DEFAULT_PER_CHAT_SETTINGS, STORAGE_KEYS } from "../config/defaults.ts";
import type { PerChatSettings } from "../types/chat.ts";

type PerChatSettingsMap = Record<string, PerChatSettings>;

function loadSettingsMap(): PerChatSettingsMap {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.perChatSettings);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PerChatSettingsMap;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed;
  } catch {
    return {};
  }
}

export function usePerChatSettings(chatId: string) {
  const [settingsMap, setSettingsMap] = useState<PerChatSettingsMap>(() =>
    loadSettingsMap()
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.perChatSettings,
        JSON.stringify(settingsMap)
      );
    } catch {
      // ignore storage quota errors
    }
  }, [settingsMap]);

  const currentSettings: PerChatSettings = {
    ...DEFAULT_PER_CHAT_SETTINGS,
    ...(settingsMap[chatId] ?? {}),
  };

  const updateCurrentSettings = useCallback(
    (patch: Partial<PerChatSettings>) => {
      setSettingsMap((prev) => {
        const base: PerChatSettings = {
          ...DEFAULT_PER_CHAT_SETTINGS,
          ...(prev[chatId] ?? {}),
        };
        return {
          ...prev,
          [chatId]: {
            ...base,
            ...patch,
          },
        };
      });
    },
    [chatId]
  );

  const resetCurrentSettings = useCallback(() => {
    setSettingsMap((prev) => {
      const next = { ...prev };
      delete next[chatId];
      return next;
    });
  }, [chatId]);

  const toggleWebSearch = useCallback(() => {
    setSettingsMap((prev) => {
      const base: PerChatSettings = {
        ...DEFAULT_PER_CHAT_SETTINGS,
        ...(prev[chatId] ?? {}),
      };
      return {
        ...prev,
        [chatId]: {
          ...base,
          useWebSearch: !base.useWebSearch,
        },
      };
    });
  }, [chatId]);

  return {
    currentSettings,
    updateCurrentSettings,
    resetCurrentSettings,
    toggleWebSearch,
  };
}
