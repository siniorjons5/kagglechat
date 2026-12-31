import { useCallback, useEffect, useRef, useState } from "react";

export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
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
    }, 50);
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
