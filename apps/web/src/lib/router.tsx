'use client';

import NextLink from 'next/link';
import { usePathname, useRouter, useParams as useNextParams, useSearchParams as useNextSearchParams } from 'next/navigation';
import type { ComponentProps, ReactNode } from 'react';

/** Drop-in shim matching the small react-router surface the ported pages use. */
export function Link({ to, children, ...rest }: Omit<ComponentProps<typeof NextLink>, 'href'> & { to: string; children?: ReactNode }) {
  return (
    <NextLink href={to} {...rest}>
      {children}
    </NextLink>
  );
}

export function useNavigate(): (url: string, opts?: { replace?: boolean }) => void {
  const router = useRouter();
  return (url: string, opts?: { replace?: boolean }) => {
    if (opts?.replace) router.replace(url);
    else router.push(url);
  };
}

export function useLocation(): { pathname: string } {
  return { pathname: usePathname() };
}

export function useParams<T extends Record<string, string> = Record<string, string>>(): T {
  return useNextParams() as unknown as T;
}

/** Returns a mutable URLSearchParams plus a setter mapped onto Next navigation. */
export function useSearchParams(): [URLSearchParams, (next: URLSearchParams, opts?: { replace?: boolean }) => void] {
  const search = useNextSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const params = new URLSearchParams(search.toString());
  const setParams = (next: URLSearchParams, opts?: { replace?: boolean }) => {
    const qs = next.toString();
    const url = qs ? `${pathname}?${qs}` : pathname;
    if (opts?.replace) router.replace(url);
    else router.push(url);
  };
  return [params, setParams];
}
