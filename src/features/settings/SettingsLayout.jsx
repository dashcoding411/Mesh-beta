import { useMemo, useState } from "react";
import { ChevronRight, X, SunMoon, Type, Waves, PlayCircle, Keyboard, Contrast, Search as SearchIcon } from "lucide-react";

import { highlightParts, searchSettings } from "@/lib/settingsSearch";
import { OPTIONS as LOOKS, setAppearance, useAppearance } from "@/lib/appearance";
import Segmented from "@/components/ui/Segmented";

// Search box with live results. Arrow keys move, Enter opens, Escape clears.
export function SettingsSearch({ query, onQuery, onOpen, staff }) {
  const [active, setActive] = useState(0);
  const results = useMemo(() => searchSettings(query, { staff }), [query, staff]);
  const listId = "settings-results";
  const pick = (i) => { const item = results[i]; if (item) onOpen(item); };
  const onKey = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(results.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); pick(active); }
    else if (e.key === "Escape" && query) { e.preventDefault(); e.stopPropagation(); onQuery(""); }
  };
  const show = !!query.trim();
  return (
    <div>
      <div className="relative">
        <SearchIcon size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
        <input type="search" value={query} onChange={(e) => { onQuery(e.target.value); setActive(0); }} onKeyDown={onKey}
          placeholder="Search settings" aria-label="Search settings" autoComplete="off" spellCheck={false}
          role="combobox" aria-expanded={show} aria-controls={listId} aria-activedescendant={show && results[active] ? `sr-${results[active].id}` : undefined}
          className="min-h-12 w-full rounded-control border border-field bg-surface px-10 text-input text-fg placeholder:text-fg-subtle focus:border-accent-text focus:outline-none [&::-webkit-search-cancel-button]:hidden" />
        {query && (
          <button type="button" onClick={() => onQuery("")} aria-label="Clear search"
            className="press absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-fg-subtle hover:bg-surface-2 hover:text-fg">
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {show && (
        <div className="mt-3">
          <p className="sr-only" aria-live="polite">{results.length ? `${results.length} ${results.length === 1 ? "result" : "results"}` : "No results"}</p>
          {results.length ? (
            <ul id={listId} role="listbox" aria-label="Matching settings" className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
              {results.map((r, i) => (
                <li key={r.id} id={`sr-${r.id}`} role="option" aria-selected={i === active}>
                  <button type="button" onClick={() => pick(i)} onMouseEnter={() => setActive(i)} tabIndex={-1}
                    className={`flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors ${i === active ? "bg-surface-2" : ""}`}>
                    <span className="min-w-0 flex-1">
                      <span className="block text-callout font-medium text-fg">
                        {highlightParts(r.label, query).map((p, k) => (p.match ? <mark key={k} className="rounded-[3px] bg-accent-soft px-0.5 text-fg">{p.text}</mark> : <span key={k}>{p.text}</span>))}
                      </span>
                      <span className="mt-0.5 block truncate text-caption text-fg-subtle">{r.group} · {r.desc}</span>
                    </span>
                    <ChevronRight size={18} className="shrink-0 text-fg-subtle" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-card border border-line bg-surface px-4 py-6 text-center">
              <p className="text-callout font-medium">Nothing matches "{query.trim()}"</p>
              <p className="mt-1 text-caption text-fg-muted">Try a word like password, dark mode, block or screen time.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function Group({ title, children }) {
  return (
    <section aria-labelledby={`g-${title}`}>
      <h2 id={`g-${title}`} className="mb-2 px-1 text-label font-semibold uppercase tracking-wider text-fg-subtle">{title}</h2>
      <div className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">{children}</div>
    </section>
  );
}

export function Row({ id, icon: Icon, label, value, meta, help, action, onClick, danger = false }) {
  const body = (
    <>
      <Icon size={20} className={`mt-0.5 shrink-0 ${danger ? "text-danger-text" : "text-fg-muted"}`} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className={`flex items-center gap-2 text-callout font-medium ${danger ? "text-danger-text" : "text-fg"}`}>{label}{meta}</span>
        <span className="mt-0.5 block break-words text-caption text-fg-subtle">{value}</span>
        {help && <span className="mt-1 block text-caption text-fg-muted">{help}</span>}
      </span>
    </>
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} id={id ? `set-${id}` : undefined}
        className="press flex min-h-14 w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2">
        {body}
        <ChevronRight size={18} className="mt-0.5 shrink-0 self-center text-fg-subtle" aria-hidden="true" />
      </button>
    );
  }
  return (
    <div id={id ? `set-${id}` : undefined} className="flex min-h-14 items-start gap-3 px-4 py-3">
      {body}
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}

// Per-device appearance settings.
export function AppearanceGroup() {
  const look = useAppearance();
  const rows = [
    { key: "theme", icon: SunMoon, label: "Theme" },
    { key: "text", icon: Type, label: "Text size" },
    { key: "contrast", icon: Contrast, label: "Contrast" },
    { key: "motion", icon: Waves, label: "Motion" },
    { key: "autoplay", icon: PlayCircle, label: "Videos in feeds" },
  ];
  return (
    <Group title="Appearance and accessibility">
      {rows.map(({ key, icon: Icon, label }) => (
        <div key={key} id={`set-look-${key}`} className="px-4 py-3">
          <div className="flex items-start gap-3">
            <Icon size={20} className="mt-0.5 shrink-0 text-fg-muted" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span id={`look-${key}`} className="block text-callout font-medium text-fg">{label}</span>
            </span>
          </div>
          <Segmented className="mt-3" labelledBy={`look-${key}`} options={LOOKS[key]} value={look[key]}
            onChange={(v) => setAppearance({ [key]: v })} />
        </div>
      ))}
      {/* Shortcuts need a keyboard, so not on phones. */}
      <div className="hidden md:block">
        <Row icon={Keyboard} label="Keyboard shortcuts" value="Press ? anywhere"
          onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "?" }))} />
      </div>
    </Group>
  );
}
