import { fireEvent, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import type { FileInterface, ItemsResponse } from "@/api/api-file";
import { ThemeProvider } from "@/components/theme-provider";
import { PreferencesProvider } from "@/context/PreferencesContext";
import { OperationProgressProvider } from "@/context/OperationProgressContext";

type MediaListener = (event: MediaQueryListEvent) => void;

export interface ViewportOptions {
  width?: number;
  coarse?: boolean;
}

/** Responsive matchMedia mock whose width/pointer state can change during a test. */
export function installViewport({ width = 1280, coarse = false }: ViewportOptions = {}) {
  let currentWidth = width;
  let isCoarse = coarse;
  const listeners = new Map<string, Set<MediaListener>>();

  const matches = (query: string) => {
    const minWidth = /min-width:\s*(\d+(?:\.\d+)?)px/.exec(query);
    const maxWidth = /max-width:\s*(\d+(?:\.\d+)?)px/.exec(query);
    if (minWidth || maxWidth) {
      const minOk = !minWidth || currentWidth >= Number(minWidth[1]);
      const maxOk = !maxWidth || currentWidth <= Number(maxWidth[1]);
      return minOk && maxOk;
    }
    if (query.includes("coarse")) return isCoarse;
    if (query.includes("prefers-color-scheme: dark")) return false;
    return false;
  };

  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: currentWidth });
  Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: vi.fn() });

  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
    get matches() { return matches(query); },
    media: query,
    addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
      if (type !== "change") return;
      const queryListeners = listeners.get(query) ?? new Set<MediaListener>();
      queryListeners.add(listener as MediaListener);
      listeners.set(query, queryListeners);
    },
    removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
      if (type !== "change") return;
      listeners.get(query)?.delete(listener as MediaListener);
    },
  } as MediaQueryList)));

  return {
    setViewport(next: ViewportOptions) {
      currentWidth = next.width ?? currentWidth;
      isCoarse = next.coarse ?? isCoarse;
      Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: currentWidth });
      for (const [query, queryListeners] of listeners) {
        const event = { matches: matches(query), media: query } as MediaQueryListEvent;
        for (const listener of queryListeners) listener(event);
      }
      window.dispatchEvent(new Event("resize"));
    },
  };
}

/** Simulates a touch tap so per-event modality resolves to "touch". */
export function touchClick(element: Element) {
  const touch = { identifier: 1, clientX: 0, clientY: 0 };
  fireEvent.pointerDown(element, { pointerType: "touch", button: 0 });
  fireEvent.touchStart(element, { touches: [touch], changedTouches: [touch] });
  fireEvent.touchEnd(element, { touches: [], changedTouches: [touch] });
  fireEvent.pointerUp(element, { pointerType: "touch", button: 0 });
  fireEvent.click(element);
}

export function makeFile(
  name: string,
  type: "file" | "dir" = "file",
  overrides: Partial<FileInterface> = {},
): FileInterface {
  return {
    name,
    type,
    size: type === "dir" ? 0 : 42,
    modified: "2026-12-29T10:00:00Z",
    url: "",
    path: `/${name}`,
    ...(type === "dir" ? { item_count: 0 } : {}),
    ...overrides,
  };
}

export function makeListing(
  items: FileInterface[],
  overrides: Partial<ItemsResponse> = {},
): ItemsResponse {
  return {
    path: "/",
    items,
    count: items.length,
    folder_count: items.filter(item => item.type === "dir").length,
    file_count: items.filter(item => item.type === "file").length,
    is_single_file: false,
    is_recycle_bin: false,
    share_root: "/Shared",
    ...overrides,
  };
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function renderPage(page: ReactElement, initialEntries = ["/home"]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <ThemeProvider defaultTheme="light" storageKey="page-test-theme">
        <PreferencesProvider>
          <OperationProgressProvider>{page}</OperationProgressProvider>
        </PreferencesProvider>
      </ThemeProvider>
    </MemoryRouter>,
  );
}
