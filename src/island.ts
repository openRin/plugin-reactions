export interface ReactionsIslandProps {
  entryId: number;
  preset?: string;
  locale?: string;
  counts?: Record<string, number>;
}

interface ToggleResponsePayload {
  counts?: Record<string, number>;
  count?: number;
  active?: boolean;
}

const STORAGE_PREFIX = "rin:reactions:";

function readStoredActiveKeys(entryId: number): Set<string> {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${entryId}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === "string"));
  } catch {
    return new Set();
  }
}

function writeStoredActiveKeys(entryId: number, active: ReadonlySet<string>): void {
  try {
    const key = `${STORAGE_PREFIX}${entryId}`;
    if (active.size === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify([...active]));
    }
  } catch {
    // Ignore storage quota or privacy mode errors
  }
}

function setButtonCount(btn: HTMLButtonElement, count: number): void {
  const safe = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  const countEl = btn.querySelector<HTMLElement>("[data-rin-reaction-count]");
  if (!countEl) return;
  countEl.textContent = String(safe);
  countEl.hidden = safe <= 0;
}

function readButtonCount(btn: HTMLButtonElement): number {
  const countEl = btn.querySelector<HTMLElement>("[data-rin-reaction-count]");
  if (!countEl || countEl.hidden) return 0;
  const parsed = Number.parseInt(countEl.textContent ?? "0", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function setButtonActive(btn: HTMLButtonElement, active: boolean): void {
  btn.dataset.active = active ? "true" : "false";
  btn.setAttribute("aria-pressed", active ? "true" : "false");
}

function triggerPop(btn: HTMLButtonElement): void {
  btn.classList.remove("is-popping");
  // Force reflow so rapid re-clicks replay the pop animation
  void btn.offsetWidth;
  btn.classList.add("is-popping");
  const clear = () => btn.classList.remove("is-popping");
  btn.addEventListener("animationend", clear, { once: true });
  window.setTimeout(clear, 400);
}

export async function mountReactionsIsland(
  root: HTMLElement,
  props: ReactionsIslandProps,
): Promise<void> {
  const entryId = Number(props.entryId);
  if (!Number.isInteger(entryId) || entryId < 1) return;

  const container =
    root.closest<HTMLElement>("[data-rin-reactions]") ??
    document.querySelector<HTMLElement>(`[data-rin-reactions][data-entry-id="${entryId}"]`);
  if (!container || container.dataset.reactionsBound === "1") return;
  container.dataset.reactionsBound = "1";

  const activeKeys = readStoredActiveKeys(entryId);
  const buttons = Array.from(
    container.querySelectorAll<HTMLButtonElement>("[data-rin-reaction-btn]"),
  );

  for (const btn of buttons) {
    const key = btn.dataset.reactionKey ?? "";
    if (!key) continue;
    setButtonActive(btn, activeKeys.has(key));
    if (props.counts && Object.hasOwn(props.counts, key)) {
      setButtonCount(btn, Number(props.counts[key] ?? 0));
    }
  }

  const inFlight = new Set<string>();

  const applyCountsMap = (counts: Record<string, number>) => {
    for (const btn of buttons) {
      const key = btn.dataset.reactionKey ?? "";
      if (!key) continue;
      setButtonCount(btn, Number(counts[key] ?? 0));
    }
  };

  container.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    const btn = target?.closest<HTMLButtonElement>("[data-rin-reaction-btn]");
    if (!btn || !container.contains(btn)) return;

    const reactionKey = btn.dataset.reactionKey ?? "";
    if (!reactionKey || inFlight.has(reactionKey)) return;

    const prevActive = activeKeys.has(reactionKey);
    const prevCount = readButtonCount(btn);
    const nextAction: "add" | "remove" = prevActive ? "remove" : "add";
    const optimisticActive = nextAction === "add";
    const optimisticCount = Math.max(0, prevCount + (optimisticActive ? 1 : -1));

    inFlight.add(reactionKey);
    if (optimisticActive) activeKeys.add(reactionKey);
    else activeKeys.delete(reactionKey);
    setButtonActive(btn, optimisticActive);
    setButtonCount(btn, optimisticCount);
    writeStoredActiveKeys(entryId, activeKeys);
    triggerPop(btn);

    void fetch("/api/v1/reactions/toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entryId, reactionKey, action: nextAction }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as ToggleResponsePayload;
        if (data.counts && typeof data.counts === "object") {
          applyCountsMap(data.counts);
        } else if (typeof data.count === "number") {
          setButtonCount(btn, data.count);
        }
        if (typeof data.active === "boolean") {
          if (data.active) activeKeys.add(reactionKey);
          else activeKeys.delete(reactionKey);
          setButtonActive(btn, data.active);
          writeStoredActiveKeys(entryId, activeKeys);
        }
      })
      .catch(() => {
        if (prevActive) activeKeys.add(reactionKey);
        else activeKeys.delete(reactionKey);
        setButtonActive(btn, prevActive);
        setButtonCount(btn, prevCount);
        writeStoredActiveKeys(entryId, activeKeys);
      })
      .finally(() => {
        inFlight.delete(reactionKey);
      });
  });
}

export default mountReactionsIsland;
