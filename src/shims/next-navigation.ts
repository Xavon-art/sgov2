import { useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";

type NavigateOptions = { replace?: boolean; scroll?: boolean; state?: unknown };

/** Drop-in subset of `next/navigation` backed by React Router. */
export function useRouter() {
  const navigate = useNavigate();
  const location = useLocation();

  return useMemo(
    () => ({
      push: (href: string, options?: NavigateOptions) => navigate(href, options),
      replace: (href: string, options?: NavigateOptions) =>
        navigate(href, { ...options, replace: true }),
      refresh: () => {
        // Next's refresh re-requested server data. This app owns its data on
        // the client, so an in-place refresh intentionally does nothing.
      },
      back: () => navigate(-1),
      forward: () => navigate(1),
      prefetch: () => {},
      pathname: location.pathname,
      query: {},
    }),
    [location.pathname, navigate],
  );
}

export function usePathname(): string {
  return useLocation().pathname;
}

export function useSearchParams(): URLSearchParams {
  const { search } = useLocation();
  return useMemo(() => new URLSearchParams(search), [search]);
}

export function redirect(href: string): never {
  if (typeof window !== "undefined") {
    window.location.assign(href);
  }
  throw new Error(`Redirecting to ${href}`);
}

export function notFound(): never {
  throw new Error("Not found");
}
