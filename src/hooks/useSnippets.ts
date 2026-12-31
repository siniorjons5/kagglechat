import { useCallback, useEffect, useState } from "react";
import { DEFAULT_SNIPPETS, STORAGE_KEYS } from "../config/defaults.ts";
import type { CodeSnippet } from "../types/workspace.ts";

function createSnippetId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `snp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function loadSnippets(): CodeSnippet[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.snippets);
    if (!raw) return DEFAULT_SNIPPETS;
    const parsed = JSON.parse(raw) as CodeSnippet[];
    if (!Array.isArray(parsed)) return DEFAULT_SNIPPETS;
    return parsed.filter(
      (s) =>
        s &&
        typeof s.id === "string" &&
        typeof s.modelName === "string" &&
        typeof s.code === "string"
    );
  } catch {
    return DEFAULT_SNIPPETS;
  }
}

export interface SnippetFormInput {
  modelName: string;
  tag: string;
  code: string;
}

export function useSnippets() {
  const [snippets, setSnippets] = useState<CodeSnippet[]>(() => loadSnippets());

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.snippets, JSON.stringify(snippets));
    } catch {
      // ignore quota errors
    }
  }, [snippets]);

  const addSnippet = useCallback((input: SnippetFormInput) => {
    const next: CodeSnippet = {
      id: createSnippetId(),
      modelName: input.modelName.trim(),
      tag: input.tag.trim(),
      code: input.code,
      updatedAt: Date.now(),
    };
    setSnippets((prev) => [next, ...prev]);
    return next;
  }, []);

  const updateSnippet = useCallback((id: string, input: SnippetFormInput) => {
    setSnippets((prev) =>
      prev.map((snippet) =>
        snippet.id === id
          ? {
              ...snippet,
              modelName: input.modelName.trim(),
              tag: input.tag.trim(),
              code: input.code,
              updatedAt: Date.now(),
            }
          : snippet
      )
    );
  }, []);

  const deleteSnippet = useCallback((id: string) => {
    setSnippets((prev) => prev.filter((s) => s.id !== id));
  }, []);

  return {
    snippets,
    addSnippet,
    updateSnippet,
    deleteSnippet,
  };
}
