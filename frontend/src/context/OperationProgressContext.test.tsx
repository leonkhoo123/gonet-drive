import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OperationProgressProvider, useOperationProgress } from "./OperationProgressContext";
import type { OperationMessage } from "../api/wsClient";

const { sendMock, emitMock } = vi.hoisted(() => ({
  sendMock: vi.fn(),
  emitMock: vi.fn(),
}));

vi.mock("../api/wsClient", () => ({
  wsClient: {
    subscribe: (cb: (msg: OperationMessage) => void) => {
      emitMock.mockImplementation(cb);
      return () => undefined;
    },
    send: sendMock,
  },
}));

let addOp: ReturnType<typeof useOperationProgress>["addOrUpdateOperation"];

function Probe() {
  const { operations, addOrUpdateOperation } = useOperationProgress();
  addOp = addOrUpdateOperation;
  return <div data-testid="ops">{Object.keys(operations).join(",")}</div>;
}

const pendingOp = (overrides: Partial<OperationMessage>): OperationMessage => ({
  opId: "op",
  opType: "upload",
  opStatus: "queued",
  opName: "op",
  ...overrides,
});

describe("OperationProgressContext reconnect resync", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sendMock.mockClear();
    emitMock.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps client-driven uploads on reconnect but drops unconfirmed server ops", () => {
    render(
      <OperationProgressProvider>
        <Probe />
      </OperationProgressProvider>,
    );

    act(() => {
      addOp(pendingOp({ opId: "upload-queued", opType: "upload", opStatus: "queued" }));
      addOp(pendingOp({ opId: "upload-progress", opType: "upload", opStatus: "in-progress" }));
      addOp(pendingOp({ opId: "upload-waiting", opType: "upload", opStatus: "waiting" }));
      addOp(pendingOp({ opId: "upload-done", opType: "upload", opStatus: "completed" }));
      addOp(pendingOp({ opId: "copy-queued", opType: "copy", opStatus: "queued" }));
    });

    expect(screen.getByTestId("ops").textContent).toBe(
      "upload-queued,upload-progress,upload-waiting,upload-done,copy-queued",
    );

    act(() => {
      window.dispatchEvent(new Event("ws-reconnected"));
    });

    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledWith({ type: "check_progress", opId: "copy-queued" });

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(screen.getByTestId("ops").textContent).toBe(
      "upload-queued,upload-progress,upload-waiting,upload-done",
    );
  });

  it("does not start a resync timer when only uploads are pending", () => {
    render(
      <OperationProgressProvider>
        <Probe />
      </OperationProgressProvider>,
    );

    act(() => {
      addOp(pendingOp({ opId: "upload-queued", opType: "upload", opStatus: "queued" }));
    });

    act(() => {
      window.dispatchEvent(new Event("ws-reconnected"));
    });

    expect(sendMock).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(screen.getByTestId("ops").textContent).toBe("upload-queued");
  });

  it("restarts the resync timer on a second reconnect instead of pruning with a stale one", () => {
    render(
      <OperationProgressProvider>
        <Probe />
      </OperationProgressProvider>,
    );

    act(() => {
      addOp(pendingOp({ opId: "copy-a", opType: "copy", opStatus: "queued" }));
      window.dispatchEvent(new Event("ws-reconnected"));
    });

    act(() => {
      vi.advanceTimersByTime(3000);
      addOp(pendingOp({ opId: "copy-b", opType: "copy", opStatus: "queued" }));
      window.dispatchEvent(new Event("ws-reconnected"));
    });

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    expect(screen.getByTestId("ops").textContent).toBe("copy-a,copy-b");

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.getByTestId("ops").textContent).toBe("");
  });
});
