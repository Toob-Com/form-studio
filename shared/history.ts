export interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
  lastMergeKey: string | null;
  lastTimestamp: number;
}

export interface PushOptions {
  mergeKey?: string;
  timestamp?: number;
  coalesceWindowMs?: number;
  maxHistory?: number;
}

const DEFAULT_MAX_HISTORY = 50;
const DEFAULT_COALESCE_WINDOW_MS = 800;

export function createHistoryState<T>(initialPresent: T): HistoryState<T> {
  return {
    past: [],
    present: initialPresent,
    future: [],
    lastMergeKey: null,
    lastTimestamp: 0,
  };
}

export function pushHistoryState<T>(
  state: HistoryState<T>,
  nextPresent: T,
  options: PushOptions = {}
): HistoryState<T> {
  if (Object.is(state.present, nextPresent)) {
    return state;
  }

  const now = options.timestamp ?? Date.now();
  const windowMs = options.coalesceWindowMs ?? DEFAULT_COALESCE_WINDOW_MS;
  const maxHistory = options.maxHistory ?? DEFAULT_MAX_HISTORY;

  const canCoalesce =
    Boolean(options.mergeKey) &&
    options.mergeKey === state.lastMergeKey &&
    state.past.length > 0 &&
    now - state.lastTimestamp <= windowMs;

  if (canCoalesce) {
    return {
      past: state.past,
      present: nextPresent,
      future: [],
      lastMergeKey: options.mergeKey ?? null,
      lastTimestamp: now,
    };
  }

  const nextPast = [...state.past, state.present];
  const trimmedPast =
    nextPast.length > maxHistory
      ? nextPast.slice(nextPast.length - maxHistory)
      : nextPast;

  return {
    past: trimmedPast,
    present: nextPresent,
    future: [],
    lastMergeKey: options.mergeKey ?? null,
    lastTimestamp: now,
  };
}

export function undoHistoryState<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  const nextPast = state.past.slice(0, -1);
  return {
    past: nextPast,
    present: previous,
    future: [state.present, ...state.future],
    lastMergeKey: null,
    lastTimestamp: 0,
  };
}

export function redoHistoryState<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  const nextFuture = state.future.slice(1);
  return {
    past: [...state.past, state.present],
    present: next,
    future: nextFuture,
    lastMergeKey: null,
    lastTimestamp: 0,
  };
}

export function resetHistoryState<T>(initialPresent: T): HistoryState<T> {
  return createHistoryState(initialPresent);
}
