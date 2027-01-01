import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { BrowserRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileInterface } from "@/api/api-file";
import { LongPressPreviewModal } from "./LongPressPreviewModal";

const videoFile: FileInterface = {
  name: "clip.mp4",
  type: "file",
  size: 1024,
  modified: "2026-12-29T10:00:00Z",
  url: "http://localhost/video/play/clip.mp4",
  path: "/Documents/clip.mp4",
  media_type: "video",
};

function PathProbe() {
  const location = useLocation();
  return <output data-testid="path">{location.pathname}</output>;
}

function setHistoryStack(...paths: string[]) {
  window.history.replaceState(null, "", paths[0]);
  for (const path of paths.slice(1)) {
    window.history.pushState(null, "", path);
  }
}

function ModalHarness({ onClose }: { onClose: () => void }) {
  const [file, setFile] = useState<FileInterface | null>(videoFile);
  return (
    <LongPressPreviewModal
      file={file}
      onClose={() => {
        setFile(null);
        onClose();
      }}
    />
  );
}

function renderModal(onClose: () => void) {
  return render(
    <BrowserRouter>
      <PathProbe />
      <ModalHarness onClose={onClose} />
    </BrowserRouter>,
  );
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  setHistoryStack("/home", "/home/Documents");
});

describe("long-press preview modal Android back behavior", () => {
  it("closes the preview modal on back without leaving the current directory", async () => {
    const onClose = vi.fn();
    renderModal(onClose);
    expect(screen.getByTestId("path")).toHaveTextContent("/home/Documents");

    const historyLengthBefore = window.history.length;
    act(() => { window.history.back(); });

    await waitFor(() => { expect(onClose).toHaveBeenCalledTimes(1); });
    expect(window.history.length).toBe(historyLengthBefore);
    expect(screen.getByTestId("path")).toHaveTextContent("/home/Documents");
  });

  it("pops its history guard when closed from the UI so the next back navigates up", async () => {
    const onClose = vi.fn();
    renderModal(onClose);

    fireEvent.click(screen.getByRole("button", { name: "Close preview" }));

    await waitFor(() => { expect(onClose).toHaveBeenCalledTimes(1); });
    await waitFor(() => {
      const state = window.history.state as Record<string, unknown> | null;
      expect(Object.keys(state ?? {}).some(key => key.startsWith("__gonetBackGuard_"))).toBe(false);
    });

    act(() => { window.history.back(); });
    await waitFor(() => { expect(screen.getByTestId("path")).toHaveTextContent("/home"); });
  });
});
