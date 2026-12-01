"use client";

// The page's main heading. Focus moves to it each time the page is shown
// (Requirement 27.3), so keyboard and screen-reader users start at the top.
//
// Under cacheComponents, Next.js hides the previous page with <Activity>
// instead of unmounting it. Effects are cleaned up on hide and run again on
// show, so this effect runs on first mount and on every re-show.
import { useEffect, useRef, type ReactNode } from "react";

interface PageHeadingProps {
  children: ReactNode;
  className?: string;
}

export default function PageHeading({ children, className }: PageHeadingProps) {
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  return (
    <h1
      ref={ref}
      id="page-heading"
      tabIndex={-1}
      className={className ?? "text-4xl text-[var(--cc-sunrise)] sm:text-5xl"}
    >
      {children}
    </h1>
  );
}
