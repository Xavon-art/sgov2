import { Link as RouterLink, type LinkProps } from "react-router-dom";
import { forwardRef } from "react";

type NextLinkProps = Omit<LinkProps, "to"> & {
  href: LinkProps["to"];
  /** Accepted for source compatibility with Next's Link; routing is client-side either way. */
  prefetch?: boolean | null;
  scroll?: boolean;
};

/** Drop-in replacement for `next/link` backed by React Router. */
const Link = forwardRef<HTMLAnchorElement, NextLinkProps>(function Link(
  { href, prefetch: _prefetch, scroll: _scroll, ...props },
  ref,
) {
  return <RouterLink ref={ref} to={href} {...props} />;
});

export default Link;
