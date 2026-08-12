'use client';

import { useCallback } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

type ParamDefaults = Record<string, string | number>;

/**
 * Syncs a set of filter/pagination params to the URL query string, so table state
 * (search, filter, page) survives refresh, back/forward, and is shareable via link.
 * A value matching its default is omitted from the URL to keep it clean.
 */
export function useQueryParamState<T extends ParamDefaults>(defaults: T) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const params = { ...defaults };
  for (const key of Object.keys(defaults)) {
    const raw = searchParams.get(key);
    if (raw === null) continue;
    params[key as keyof T] = (typeof defaults[key] === 'number' ? Number(raw) || defaults[key] : raw) as T[keyof T];
  }

  const setParams = useCallback(
    (updates: Partial<Record<keyof T, string | number | null>>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === defaults[key]) next.delete(key);
        else next.set(key, String(value));
      }
      const qs = next.toString();
      router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, searchParams, defaults]
  );

  return [params, setParams] as const;
}
