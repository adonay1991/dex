"use client";

import type { DecisionStatus } from "@dex/core";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useDict } from "@/i18n/provider";

interface Result {
  id: string;
  ref: string;
  title: string;
  status: DecisionStatus;
  decisionType: string;
  via: string | null;
  href: string;
}

interface Command {
  label: string;
  href: string;
}

/** ⌘K: "where is that thing about X?" across decisions, events and evidence. */
export function CommandPalette({ ws, commands }: { ws: string; commands: Command[] }) {
  const dict = useDict();
  const { palette } = dict.shell;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // showModal()/close() give the native focus trap and the ::backdrop — React only
  // mirrors `open` onto them, it never toggles visibility by itself.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
    else {
      setQ("");
      setResults([]);
      setActive(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open || q.trim().length < 2) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/${ws}/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as { results: Result[] };
          setResults(data.results);
          setActive(0);
        }
      } catch {
        // aborted or offline — leave the previous results
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, open, ws]);

  const filteredCommands = q.startsWith(">")
    ? commands.filter((c) => c.label.toLowerCase().includes(q.slice(1).trim().toLowerCase()))
    : q.trim().length < 2
      ? commands
      : [];
  const items: Array<{ key: string; docket?: string; label: string; hint?: string; href: string }> =
    [
      ...filteredCommands.map((c) => ({ key: `cmd:${c.href}`, label: c.label, href: c.href })),
      ...results.map((r) => ({
        key: r.id,
        docket: r.ref,
        label: r.title,
        hint: r.via ? palette.foundVia(r.via) : dict.status[r.status],
        href: r.href,
      })),
    ];

  // The single place `open` is set back to false from inside the dialog: routes both a
  // programmatic pick and the native Escape (cancel -> close) through the same close().
  function go(href: string) {
    dialogRef.current?.close();
    router.push(href);
  }

  return (
    // Stays mounted — a <dialog> with no `open` attribute is UA-hidden — so showModal()/
    // close() always have a live node to drive. The native ::backdrop replaces the old
    // manual scrim, and it stays plain black in both modes: a semantic ink inverts in the
    // dark and would wash the page out instead of sinking it. Clicking outside the
    // dialog's own box is the mouse escape (MDN's light-dismiss pattern for <dialog>).
    // biome-ignore lint/a11y/useKeyWithClickEvents: outside-click light-dismiss only; Escape is handled natively via the dialog's cancel/close.
    <dialog
      ref={dialogRef}
      aria-label={palette.label}
      onClose={() => setOpen(false)}
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const outside =
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom;
        if (outside) dialogRef.current?.close();
      }}
      className="fixed top-[12vh] bottom-auto left-1/2 m-0 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-[3px] border border-paper-line bg-paper p-0 text-ink shadow-2xl backdrop:bg-black/40"
    >
      <input
        ref={inputRef}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, items.length - 1));
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          }
          if (e.key === "Enter") {
            e.preventDefault();
            const item = items[active];
            if (item) go(item.href);
          }
        }}
        placeholder={palette.placeholder}
        className="w-full border-b border-paper-line bg-transparent px-4 py-3 text-sm outline-none placeholder:text-ink-soft"
      />
      <ul className="max-h-80 overflow-y-auto">
        {items.length === 0 ? (
          <li className="px-4 py-6 text-center">
            <span className="margin-note text-ink-soft">
              {q.trim().length < 2 ? palette.typeToSearch : palette.noMatches}
            </span>
          </li>
        ) : (
          items.map((item, i) => (
            <li key={item.key}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => go(item.href)}
                className={`flex w-full items-baseline gap-3 px-4 py-2 text-left text-sm ${
                  i === active ? "bg-paper-edge" : ""
                }`}
              >
                {item.docket ? (
                  <span className="shrink-0 font-mono text-docket text-ink-soft">
                    {item.docket}
                  </span>
                ) : null}
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.hint ? (
                  <span className="margin-note text-ink-soft shrink-0">{item.hint}</span>
                ) : null}
              </button>
            </li>
          ))
        )}
      </ul>
    </dialog>
  );
}
