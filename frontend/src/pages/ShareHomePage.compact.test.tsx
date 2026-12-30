import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchDirList, getFileProperties } from "@/api/api-file";
import ShareHomePage from "./ShareHomePage";
import { installViewport, makeFile, makeListing, renderPage } from "@/test/pageTestUtils";

vi.mock("@/api/api-file", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/api-file")>();
  return {
    ...actual,
    fetchDirList: vi.fn(),
    getFileProperties: vi.fn(),
  };
});

vi.mock("@/hooks/useAppHealth", () => ({
  useAppHealth: () => ({
    healthData: { service_name: "Test Drive", upload_chunk_size: 1024 },
    isWsConnected: true,
    isHealthConnected: true,
  }),
}));

vi.mock("@/components/custom/operationQueueProgress", () => ({
  OperationQueueProgress: () => <div role="status" aria-label="Operation queue">Operation queue</div>,
}));
vi.mock("@/components/custom/versionTag", () => ({ default: () => null }));
vi.mock("@/components/custom/videoPlayerModalGeneric", () => ({ default: () => null }));
vi.mock("@/components/custom/photoViewerModal", () => ({ default: () => null }));
vi.mock("@/components/custom/textViewerModal", () => ({ default: () => null }));
vi.mock("@/components/custom/pdfViewerModal", () => ({ default: () => null }));
vi.mock("@/components/custom/musicPreviewModal", () => ({ MusicPreviewModal: () => null }));
vi.mock("@/components/share/ShareModeToggle", () => ({
  ShareModeToggle: () => <button type="button">Share mode</button>,
}));
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

function withShareRoutes(element: ReactElement) {
  return (
    <Routes>
      <Route path="/share/:id/home/*" element={element} />
    </Routes>
  );
}

function renderShare(authority = "modify") {
  sessionStorage.setItem("share_authority", authority);
  return renderPage(withShareRoutes(<ShareHomePage />), ["/share/abc/home"]);
}

function getFileLabel(name: string) {
  const row = document.getElementById("file-item-0");
  if (!row) throw new Error("Expected a file row");
  return within(row).getByText(name);
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem("preferences_viewMode", "grid");
  vi.mocked(fetchDirList).mockReset().mockResolvedValue(makeListing([], { share_root: "/Shared" }));
  vi.mocked(getFileProperties).mockReset().mockResolvedValue({
    type: "file",
    name: "Visible.txt",
    location: "/Visible.txt",
    totalSizeBytes: 42,
    contains: { files: 1, folders: 0 },
    createdAt: null,
    modifiedAt: null,
    accessedAt: null,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ShareHomePage compact and toolbar behavior", () => {
  it("uses desktop chrome with mobile rows and selection circles at compact width", async () => {
    installViewport({ width: 800 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([
      makeFile("Documents", "dir", { item_count: 24 }),
    ], { share_root: "/Shared" }));

    renderShare();
    expect(await screen.findByText("Documents")).toBeVisible();
    expect(screen.getByText("24 items")).toBeVisible();
    expect(screen.getByRole("button", { name: "More actions" })).toBeVisible();
    expect(document.querySelector("[data-mobile-file-browser-header]")).toBeNull();
    expect(screen.queryByRole("banner")).not.toBeInTheDocument();

    const label = getFileLabel("Documents");
    fireEvent.pointerDown(label, { pointerType: "mouse", button: 0 });
    fireEvent.click(label);
    expect(await screen.findByRole("button", { name: "Deselect Documents" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Copy selected items" })).not.toBeInTheDocument();
  });

  it("wires compact More actions Info for a selected share item without Share", async () => {
    const user = userEvent.setup();
    installViewport({ width: 800 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([
      makeFile("Visible.txt"),
    ], { share_root: "/Shared" }));
    renderShare("view");

    await waitFor(() => { expect(document.getElementById("file-item-0")).toBeInTheDocument(); });
    const label = getFileLabel("Visible.txt");
    fireEvent.pointerDown(label, { pointerType: "mouse", button: 0 });
    fireEvent.click(label);

    await user.click(screen.getByRole("button", { name: "More actions" }));
    expect(screen.queryByRole("menuitem", { name: "Share" })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("menuitem", { name: "Info" }));
    await waitFor(() => { expect(getFileProperties).toHaveBeenCalledWith(["/Visible.txt"]); });
  });

  it("preserves guest mobile grid scroll position and card layout when entering selection mode", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([
      makeFile("Visible.txt"),
      makeFile("Other.txt"),
    ], { share_root: "/Shared" }));

    renderShare();
    expect(await screen.findByText("Visible.txt")).toBeVisible();
    const scroller = document.querySelector<HTMLElement>("[data-file-list-scroller]");
    expect(scroller).not.toBeNull();
    if (!scroller) throw new Error("Expected file list scroller");
    scroller.scrollTop = 120;
    fireEvent.scroll(scroller);
    await waitFor(() => { expect(screen.getByRole("banner")).toHaveAttribute("data-scrolled", "true"); });

    const rowBefore = document.getElementById("file-item-0");
    expect(rowBefore).not.toBeNull();
    if (!rowBefore) throw new Error("Expected first grid card");
    const previewWrapperBefore = rowBefore.querySelector<HTMLElement>("[data-file-preview-wrapper]");
    expect(previewWrapperBefore).not.toBeNull();
    if (!previewWrapperBefore) throw new Error("Expected first grid preview wrapper");
    const rowClassBefore = rowBefore.className;
    const previewWrapperClassBefore = previewWrapperBefore.className;

    const expectGridLayoutStable = () => {
      const row = document.getElementById("file-item-0");
      expect(row).not.toBeNull();
      expect(row?.className).toBe(rowClassBefore);
      expect(row).not.toHaveClass("mt-9");
      const previewWrapper = row?.querySelector<HTMLElement>("[data-file-preview-wrapper]");
      expect(previewWrapper).not.toBeNull();
      expect(previewWrapper?.className).toBe(previewWrapperClassBefore);
      expect(previewWrapper).not.toHaveClass("mt-9");
    };

    expectGridLayoutStable();

    await user.click(screen.getByRole("button", { name: "More options" }));
    await user.click(await screen.findByRole("menuitem", { name: "Select" }));
    expect(screen.getByRole("button", { name: "Select Visible.txt" })).toBeVisible();
    expect(scroller.scrollTop).toBe(120);
    expect(screen.getByRole("banner")).toHaveAttribute("data-scrolled", "true");
    expectGridLayoutStable();

    await user.click(screen.getByRole("button", { name: "Activate file Visible.txt" }));
    expect(screen.getByRole("button", { name: "Deselect Visible.txt" })).toBeVisible();
    expect(scroller.scrollTop).toBe(120);
    expectGridLayoutStable();

    await user.click(screen.getByRole("button", { name: "Deselect Visible.txt" }));
    expect(screen.queryByRole("button", { name: "Deselect Visible.txt" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Select Visible.txt" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open file Visible.txt" })).toBeVisible();
    expect(scroller.scrollTop).toBe(120);
    expectGridLayoutStable();
  });

  it("toggles compact Select All into explicit selection mode and back to zero", async () => {
    const user = userEvent.setup();
    installViewport({ width: 800 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([
      makeFile("Documents", "dir", { item_count: 1 }),
      makeFile("Visible.txt"),
    ], { share_root: "/Shared" }));
    renderShare("view");

    expect(await screen.findByText("Documents")).toBeVisible();
    await user.click(screen.getByTitle("Select All"));
    expect(screen.getByRole("button", { name: "Deselect Documents" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Deselect Visible.txt" })).toBeVisible();

    await user.click(screen.getByTitle("Select All"));
    expect(screen.queryByRole("button", { name: "Deselect Documents" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Deselect Visible.txt" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select Documents" })).toBeVisible();
  });

  it("selects only search-visible share items with compact Select All", async () => {
    const user = userEvent.setup();
    installViewport({ width: 800 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([
      makeFile("Visible.txt"),
      makeFile("Other.txt"),
    ], { share_root: "/Shared" }));
    renderShare("view");

    expect(await screen.findByText("Visible.txt")).toBeVisible();
    await user.click(screen.getByTitle("Search this folder (/)"));
    await user.type(screen.getByPlaceholderText("Search this folder..."), "Visible");
    await waitFor(() => { expect(screen.queryByText("Other.txt")).not.toBeInTheDocument(); });

    await user.click(screen.getByTitle("Select All"));
    expect(screen.getByRole("button", { name: "Deselect Visible.txt" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Info" }));
    await waitFor(() => { expect(getFileProperties).toHaveBeenCalledWith(["/Visible.txt"]); });
  });
});
