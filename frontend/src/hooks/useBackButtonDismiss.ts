import { useEffect, useId, useRef } from "react";

const GUARD_KEY_PREFIX = "__gonetBackGuard_";
const activeGuardIds = new Set<string>();
const skippedStaleGuardIds = new Set<string>();
let globalListenerAttached = false;

function readHistoryState(state: unknown): Record<string, unknown> | null {
  return state && typeof state === "object" ? (state as Record<string, unknown>) : null;
}

function getTopGuardId(state: Record<string, unknown> | null): string | null {
  if (!state) return null;
  let topId: string | null = null;
  for (const key of Object.keys(state)) {
    if (!key.startsWith(GUARD_KEY_PREFIX)) continue;
    const value = state[key];
    if (typeof value === "string") topId = value;
  }
  return topId;
}

function handleGlobalPopState(event: PopStateEvent) {
  const state = readHistoryState(event.state);
  const topGuardId = getTopGuardId(state);
  if (!topGuardId || activeGuardIds.has(topGuardId)) return;
  if (!skippedStaleGuardIds.has(topGuardId)) {
    skippedStaleGuardIds.add(topGuardId);
    window.history.back();
  } else {
    skippedStaleGuardIds.delete(topGuardId);
    window.history.forward();
  }
}

function ensureGlobalListener() {
  if (globalListenerAttached || typeof window === "undefined") return;
  window.addEventListener("popstate", handleGlobalPopState);
  globalListenerAttached = true;
}

export function useBackButtonDismiss(active: boolean, onDismiss: () => void) {
  const reactId = useId();
  const markerKey = `${GUARD_KEY_PREFIX}${reactId}`;
  const instanceId = useRef(`${reactId}_${Math.random().toString(36).slice(2)}`).current;
  const onDismissRef = useRef(onDismiss);
  const cleanupTimerRef = useRef<number | null>(null);
  const dismissedByBackRef = useRef(false);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    if (!active) return;
    ensureGlobalListener();
    dismissedByBackRef.current = false;
    if (cleanupTimerRef.current !== null) {
      window.clearTimeout(cleanupTimerRef.current);
      cleanupTimerRef.current = null;
    }

    const currentState = readHistoryState(window.history.state) ?? {};
    if (currentState[markerKey] !== instanceId) {
      window.history.pushState({ ...currentState, [markerKey]: instanceId }, "");
    }
    activeGuardIds.add(instanceId);

    const handlePopState = (event: PopStateEvent) => {
      const state = readHistoryState(event.state);
      if (state?.[markerKey] !== instanceId) {
        dismissedByBackRef.current = true;
        onDismissRef.current();
      }
    };
    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("popstate", handlePopState);
      activeGuardIds.delete(instanceId);
      if (dismissedByBackRef.current) {
        dismissedByBackRef.current = false;
        return;
      }
      cleanupTimerRef.current = window.setTimeout(() => {
        cleanupTimerRef.current = null;
        const state = readHistoryState(window.history.state);
        if (state?.[markerKey] === instanceId && getTopGuardId(state) === instanceId) {
          window.history.back();
        }
      }, 0);
    };
  }, [active, markerKey, instanceId]);
}
