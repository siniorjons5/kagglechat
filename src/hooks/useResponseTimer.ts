import { useCallback, useEffect, useRef, useState } from "react";

export function formatSeconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(2)}s`;
}

export function formatMilliseconds(ms: number): string {
  return `${Math.round(Math.max(0, ms))}ms`;
}

/**
 * Estimates token count reasonably across mixed Persian/Arabic and Latin/code text.
 * Persian subword tokenizers average roughly ~2.4 characters per token,
 * while Latin/code averages roughly ~4 characters per token.
 */
export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;

  let persianChars = 0;
  let otherChars = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code >= 0x0600 && code <= 0x06ff) {
      persianChars += 1;
    } else if (code > 32) {
      otherChars += 1;
    }
  }

  return Math.max(1, Math.round(persianChars / 2.4 + otherChars / 4));
}

export function calculateTokensPerSec(
  tokenCount: number,
  durationMs: number
): number | undefined {
  if (tokenCount <= 0 || !Number.isFinite(durationMs) || durationMs < 50) {
    return undefined;
  }
  return tokenCount / (durationMs / 1000);
}

export function useResponseTimer() {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [hasRecorded, setHasRecorded] = useState(false);

  const startTimeRef = useRef<number | null>(null);
  const intervalRef = useRef<number | null>(null);

  const clearTicker = useCallback(() => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const start = useCallback(() => {
    clearTicker();
    startTimeRef.current = performance.now();
    setElapsedMs(0);
    setHasRecorded(true);
    setIsRunning(true);

    intervalRef.current = window.setInterval(() => {
      if (startTimeRef.current !== null) {
        setElapsedMs(performance.now() - startTimeRef.current);
      }
    }, 25);
  }, [clearTicker]);

  const stop = useCallback((): number => {
    clearTicker();
    const finalMs =
      startTimeRef.current !== null
        ? Math.max(0, performance.now() - startTimeRef.current)
        : 0;
    startTimeRef.current = null;
    setElapsedMs(finalMs);
    setIsRunning(false);
    return finalMs;
  }, [clearTicker]);

  const reset = useCallback(() => {
    clearTicker();
    startTimeRef.current = null;
    setElapsedMs(0);
    setIsRunning(false);
    setHasRecorded(false);
  }, [clearTicker]);

  useEffect(() => clearTicker, [clearTicker]);

  return {
    elapsedMs,
    formattedTime: formatSeconds(elapsedMs),
    isRunning,
    hasRecorded,
    start,
    stop,
    reset,
  };
}
