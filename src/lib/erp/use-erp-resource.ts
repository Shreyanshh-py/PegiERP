"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export function useErpResource<T>(
  url: string | null,
  onLoaded?: (data: T) => void
) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(Boolean(url));
  const [error, setError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  const onLoadedRef = useRef(onLoaded);
  useEffect(() => {
    onLoadedRef.current = onLoaded;
  }, [onLoaded]);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;

    fetch(url)
      .then(async (res) => {
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setError(
            (json as { error?: string }).error ?? "Unable to load data."
          );
          setLoading(false);
          return;
        }
        setData(json as T);
        setError(null);
        setLoading(false);
        onLoadedRef.current?.(json as T);
      })
      .catch(() => {
        if (!cancelled) {
          setError("Network error while loading data.");
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [url, reloadSeq]);

  const reload = useCallback(() => {
    setLoading(true);
    setReloadSeq((n) => n + 1);
  }, []);

  return { data, loading, error, setError, reload };
}
