"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

interface Result {
  id: string;
  ref: string;
  title: string;
  status: string;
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
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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
        hint: r.via ? `evidence · ${r.via}` : r.status,
        href: r.href,
      })),
    ];

  if (!open) return null;

  return (
    // Escape closes it (window listener above); the backdrop button is the mouse escape.
    // The scrim stays plain black in both modes: a semantic ink inverts in the dark and
    // would wash the page out instead of sinking it.
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[12vh]">
      <button
        type="button"
        aria-label="Close search"
        className="absolute inset-0 cursor-default"
        onClick={() => setOpen(false)}
      />
      <dialog
        open
        aria-label="Search the archive"
        className="relative w-full max-w-lg overflow-hidden rounded-[3px] border border-paper-line bg-paper p-0 text-ink shadow-2xl"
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
              if (item) {
                setOpen(false);
                router.push(item.href);
              }
            }
          }}
          placeholder="Search decisions, events, evidence — “>” for commands"
          className="w-full border-b border-paper-line bg-transparent px-4 py-3 text-sm outline-none placeholder:text-ink-soft"
        />
        <ul className="max-h-80 overflow-y-auto">
          {items.length === 0 ? (
            <li className="px-4 py-6 text-center">
              <span className="margin-note text-ink-soft">
                {q.trim().length < 2 ? "Type to search" : "No matches"}
              </span>
            </li>
          ) : (
            items.map((item, i) => (
              <li key={item.key}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => {
                    setOpen(false);
                    router.push(item.href);
                  }}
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
    </div>
  );
}
