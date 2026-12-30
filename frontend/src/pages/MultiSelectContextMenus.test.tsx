import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  downloadFiles,
  fetchDirList,
  getFileProperties,
} from "@/api/api-file";
import HomePage from "./HomePage";
import ShareHomePage from "./ShareHomePage";
import { installViewport, makeFile, makeListing, renderPage } from "@/test/pageTestUtils";

vi.mock("@/api/api-file", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/api-file")>();
  return {
    ...actual,
    fetchDirList: vi.fn(),
    copyFiles: vi.fn(),
    moveFiles: vi.fn(),
    deleteFiles: vi.fn(),
    deletePermanentFiles: vi.fn(),
    renameFile: vi.fn(),
    createFolder: vi.fn(),
    getFileProperties: vi.fn(),
    downloadFiles: vi.fn(),
    checkDuplicates: vi.fn(),
    checkUploadDuplicates: vi.fn(),
    uploadFile: vi.fn(),
  };
});

vi.mock("@/hooks/useAppHealth", () => ({
  useAppHealth: () => ({
    healthData: { service_name: "Test Drive", upload_chunk_size: 1024 },
    isWsConnected: true,
    isHealthConnected: true,
  }),
}));

vi.mock("@/components/home/HomeSidebar", () => ({
  default: () => <aside aria-label="File sidebar">Sidebar</aside>,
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
vi.mock("virtual:pwa-register/react", () => ({
  useRegisterSW: () => ({ updateServiceWorker: vi.fn() }),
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

async function selectTwoRows() {
  await waitFor(() => {
    expect(document.getElementById("file-item-0")).toBeInTheDocument();
    expect(document.getElementById("file-item-1")).toBeInTheDocument();
  });
  const row0 = document.getElementById("file-item-0");
  const row1 = document.getElementById("file-item-1");
  if (!row0 || !row1) throw new Error("Expected two file rows");

  fireEvent.pointerDown(row0, { pointerType: "mouse", button: 0 });
  fireEvent.click(row0);
  fireEvent.pointerDown(row1, { pointerType: "mouse", button: 0 });
  fireEvent.click(row1, { ctrlKey: true });
  return row1;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem("preferences_viewMode", "grid");
  vi.mocked(fetchDirList).mockReset().mockResolvedValue(makeListing([
    makeFile("Alpha.txt"),
    makeFile("Beta.txt"),
  ], { share_root: "/Shared" }));
  vi.mocked(downloadFiles).mockReset();
  vi.mocked(getFileProperties).mockReset().mockResolvedValue({
    type: "file",
    name: "Alpha.txt",
    location: "/Alpha.txt",
    totalSizeBytes: 42,
    contains: { files: 2, folders: 0 },
    createdAt: null,
    modifiedAt: null,
    accessedAt: null,
  });
});

function renderTarget(isGuest: boolean): ReactElement {
  return isGuest ? withShareRoutes(<ShareHomePage />) : <HomePage />;
}

describe.each([
  ["owner", false],
  ["guest", true],
] as const)("%s multi-select row context menus", (_label, isGuest) => {
  function setup() {
    installViewport({ width: 1280 });
    if (isGuest) sessionStorage.setItem("share_authority", "modify");
    renderPage(renderTarget(isGuest), [isGuest ? "/share/abc/home" : "/home"]);
  }

  it("downloads all selected items from a multi-selection right-click", async () => {
    const user = userEvent.setup();
    setup();
    const row = await selectTwoRows();

    fireEvent.pointerDown(row, { pointerType: "mouse", button: 2 });
    fireEvent.contextMenu(row, { button: 2, clientX: 20, clientY: 20 });
    await user.click(await screen.findByRole("menuitem", { name: "Download selected" }));

    expect(downloadFiles).toHaveBeenCalledWith(["/Alpha.txt", "/Beta.txt"]);
  });

  it("fetches properties for all selected items from a multi-selection right-click", async () => {
    const user = userEvent.setup();
    setup();
    const row = await selectTwoRows();

    fireEvent.pointerDown(row, { pointerType: "mouse", button: 2 });
    fireEvent.contextMenu(row, { button: 2, clientX: 20, clientY: 20 });
    await user.click(await screen.findByRole("menuitem", { name: "Info" }));

    await waitFor(() => {
      expect(getFileProperties).toHaveBeenCalledWith(["/Alpha.txt", "/Beta.txt"]);
    });
  });
});
