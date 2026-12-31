import { useCallback, useEffect, useState } from "react";
import { STORAGE_KEYS } from "../config/defaults.ts";
import type { GlobalMemoryItem } from "../types/chat.ts";

function createMemoryId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function loadGlobalMemory(): GlobalMemoryItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.globalMemory);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as GlobalMemoryItem[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) =>
        item &&
        typeof item.id === "string" &&
        typeof item.content === "string" &&
        typeof item.enabled === "boolean"
    );
  } catch {
    return [];
  }
}

export function useGlobalMemory() {
  const [items, setItems] = useState<GlobalMemoryItem[]>(() =>
    loadGlobalMemory()
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.globalMemory,
        JSON.stringify(items)
      );
    } catch {
      // ignore storage quota errors
    }
  }, [items]);

  const addItem = useCallback((content: string) => {
    const trimmed = content.trim();
    if (!trimmed) return;
    const now = Date.now();
    const next: GlobalMemoryItem = {
      id: createMemoryId(),
      content: trimmed,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
    setItems((prev) => [next, ...prev]);
  }, []);

  const updateItem = useCallback((id: string, content: string) => {
    const trimmed = content.trim();
    if (!trimmed) return;
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, content: trimmed, updatedAt: Date.now() } : item
      )
    );
  }, []);

  const toggleItem = useCallback((id: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, enabled: !item.enabled, updatedAt: Date.now() }
          : item
      )
    );
  }, []);

  const deleteItem = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  return {
    items,
    addItem,
    updateItem,
    toggleItem,
    deleteItem,
  };
}
