import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { BrowserRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileInterface } from "@/api/api-file";
import VideoPlayerModalGeneric from "./videoPlayerModalGeneric";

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

type OnClose = (
  isDisqualified: boolean,
  oriPath: string,
  isNewName: boolean,
  newName: string,
  rotation: number
) => void;

function ModalHarness({ onClose }: { onClose: OnClose }) {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <VideoPlayerModalGeneric
      file={videoFile}
      isOpen={isOpen}
      onClose={(isDisqualified, oriPath, isNewName, newName, rotation) => {
        setIsOpen(false);
        onClose(isDisqualified, oriPath, isNewName, newName, rotation);
      }}
    />
  );
}

function renderModal(onClose: OnClose) {
  return render(
    <BrowserRouter>
      <PathProbe />
      <ModalHarness onClose={onClose} />
    </BrowserRouter>,
  );
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  setHistoryStack("/home", "/home/Documents");
});

describe("normal video modal Android back behavior", () => {
  it("closes the video modal on back without leaving the current directory", async () => {
    const onClose = vi.fn();
    renderModal(onClose);
    expect(screen.getByTestId("path")).toHaveTextContent("/home/Documents");

    const historyLengthBefore = window.history.length;
    act(() => { window.history.back(); });

    await waitFor(() => { expect(onClose).toHaveBeenCalledTimes(1); });
    expect(onClose).toHaveBeenCalledWith(false, videoFile.path, false, "", 0);
    expect(window.history.length).toBe(historyLengthBefore);
    expect(screen.getByTestId("path")).toHaveTextContent("/home/Documents");
  });

  it("pops its history guard when closed from the UI so the next back navigates up", async () => {
    const onClose = vi.fn();
    renderModal(onClose);
    const closeButton = screen.getByRole("button", { name: "Close video player" });

    fireEvent.click(closeButton);

    await waitFor(() => { expect(onClose).toHaveBeenCalledTimes(1); });
    await waitFor(() => {
      const state = window.history.state as Record<string, unknown> | null;
      expect(Object.keys(state ?? {}).some(key => key.startsWith("__gonetBackGuard_"))).toBe(false);
    });

    act(() => { window.history.back(); });
    await waitFor(() => { expect(screen.getByTestId("path")).toHaveTextContent("/home"); });
  });
});
