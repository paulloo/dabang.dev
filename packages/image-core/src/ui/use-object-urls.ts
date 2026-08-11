import { useCallback, useEffect, useRef } from "react";

export type ObjectUrlRegistry = {
  /** Creates an object URL and takes ownership of revoking it. */
  create: (source: Blob) => string;
  /** Revokes a URL early. Safe to call with a URL this registry never issued. */
  revoke: (url: string | null | undefined) => void;
};

/**
 * Owns the lifetime of object URLs for a component.
 *
 * Every image plugin previously hand-rolled this: a `useRef` mirror of the queue
 * plus an unmount-only effect that walked it revoking `sourceUrl` and
 * `result.url`. That pattern leaks whenever a code path forgets one of the two
 * URLs, which is exactly the kind of thing that should live in one place.
 */
export function useObjectUrls(): ObjectUrlRegistry {
  const issued = useRef<Set<string>>(new Set());

  const create = useCallback((source: Blob): string => {
    const url = URL.createObjectURL(source);
    issued.current.add(url);
    return url;
  }, []);

  const revoke = useCallback((url: string | null | undefined): void => {
    if (!url) return;
    if (!issued.current.delete(url)) return;
    URL.revokeObjectURL(url);
  }, []);

  useEffect(() => {
    const owned = issued.current;
    return () => {
      for (const url of owned) URL.revokeObjectURL(url);
      owned.clear();
    };
  }, []);

  return { create, revoke };
}
