"use client";

import { useDict } from "@/i18n/provider";

/**
 * Light or lamp. The label is driven by the `dark` class rather than React state, so it
 * is already correct on the first paint — the anti-flash script in the root layout sets
 * that class before hydration, and a state-driven label would flicker against it. Both
 * words are rendered and CSS shows one: which mode is on is not something React knows
 * while the server is writing the page.
 */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const dict = useDict();

  function toggle() {
    const root = document.documentElement;
    const next = root.classList.contains("dark") ? "light" : "dark";
    root.classList.toggle("dark", next === "dark");
    try {
      localStorage.setItem("dex-theme", next);
    } catch {
      // Private browsing: the choice simply does not outlive the session.
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      title={dict.shell.theme.switch}
      className={`flex w-full items-center gap-2 border-l-2 border-transparent py-1.5 pr-2 pl-2.5 text-left text-sm text-ink-soft transition-colors hover:border-paper-line hover:text-ink ${className}`}
    >
      <span aria-hidden="true" className="text-ink-soft dark:hidden">
        ◐
      </span>
      <span aria-hidden="true" className="hidden text-ink-soft dark:inline">
        ◑
      </span>
      <span className="dark:hidden">{dict.common.dark}</span>
      <span className="hidden dark:inline">{dict.common.light}</span>
    </button>
  );
}
