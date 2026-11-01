/**
 * Demo store: loads the seed on first run, persists every mutation to
 * localStorage, and notifies subscribers so React re-renders. All demo
 * mutations go through `updateDemo` — pages never touch localStorage
 * directly and never keep their own copy of demo data.
 */
import { DEMO_STORAGE_KEY } from "./config";
import { buildSeedState, type DemoState } from "./seed";

let state: DemoState | null = null;
const listeners = new Set<() => void>();

function load(): DemoState {
  if (state) return state;
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DemoState;
      if (parsed && parsed.version === 1 && Array.isArray(parsed.projects)) {
        state = parsed;
        return state;
      }
    }
  } catch {
    // Corrupt storage: fall through to a fresh seed.
  }
  state = buildSeedState();
  persist();
  return state;
}

function persist() {
  try {
    if (state) localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or unavailable: demo still works in memory for the session.
  }
}

export function getDemoState(): DemoState {
  return load();
}

/** Mutate a deep copy, persist it, and notify subscribers. Returns the new state. */
export function updateDemo(mutator: (draft: DemoState) => void): DemoState {
  const draft = JSON.parse(JSON.stringify(load())) as DemoState;
  mutator(draft);
  state = draft;
  persist();
  listeners.forEach((fn) => fn());
  return draft;
}

export function subscribeDemo(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Clears persisted demo changes and reseeds. Used by the Demo banner's Reset button. */
export function resetDemo() {
  try {
    localStorage.removeItem(DEMO_STORAGE_KEY);
  } catch { /* ignore */ }
  state = null;
  load();
  listeners.forEach((fn) => fn());
}

/** Next fresh id for created demo records. */
export function nextDemoId(draft: DemoState): number {
  const id = draft.nextId;
  draft.nextId = id + 1;
  return id;
}
