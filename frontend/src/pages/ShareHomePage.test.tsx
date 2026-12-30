import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation, useNavigate } from "react-router-dom";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteFiles,
  deletePermanentFiles,
  checkDuplicates,
  checkUploadDuplicates,
  downloadFiles,
  fetchDirList,
  getFileProperties,
  renameFile,
  uploadFile,
  type ItemsResponse,
} from "@/api/api-file";
import { toast } from "sonner";
import ShareHomePage from "./ShareHomePage";
import { deferred, installViewport, makeFile, makeListing, renderPage, touchClick } from "@/test/pageTestUtils";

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

function RouteAwareSharePage() {
  const location = useLocation();
  return (
    <>
      <output aria-label="Current route">{location.pathname}{location.search}</output>
      <ShareHomePage />
    </>
  );
}

function ShareSwitchHarness({ onSwitch, nextPath = "/share/other/home" }: { onSwitch: () => void; nextPath?: string }) {
  const navigate = useNavigate();
  return (
    <>
      <button
        type="button"
        onClick={() => {
          onSwitch();
          void navigate(nextPath);
        }}
      >
        Change share
      </button>
      <ShareHomePage />
    </>
  );
}

function withShareRoutes(element: ReactElement) {
  return (
    <Routes>
      <Route path="/share/:id/home/*" element={element} />
    </Routes>
  );
}

function renderShare(
  initialEntry = "/share/abc/home",
  { authority = "modify", probeRoute = false }: { authority?: string; probeRoute?: boolean } = {},
) {
  sessionStorage.setItem("share_authority", authority);
  return renderPage(withShareRoutes(probeRoute ? <RouteAwareSharePage /> : <ShareHomePage />), [initialEntry]);
}

async function enterMobileSelection(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "More options" }));
  await user.click(await screen.findByRole("menuitem", { name: "Select" }));
}

function getDesktopFileLabel(name: string) {
  const row = document.getElementById("file-item-0");
  if (!row) throw new Error("Expected a desktop file row");
  return within(row).getByText(name);
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem("preferences_viewMode", "grid");
  vi.mocked(fetchDirList).mockReset().mockResolvedValue(makeListing([], { share_root: "/Shared" }));
  vi.mocked(deleteFiles).mockReset().mockResolvedValue(undefined);
  vi.mocked(deletePermanentFiles).mockReset().mockResolvedValue(undefined);
  vi.mocked(downloadFiles).mockReset();
  vi.mocked(uploadFile).mockReset().mockResolvedValue(undefined);
  vi.mocked(checkDuplicates).mockReset().mockResolvedValue({ hasDuplicates: false, duplicates: [] });
  vi.mocked(checkUploadDuplicates).mockReset().mockResolvedValue({ hasDuplicates: false, duplicates: [] });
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

describe("ShareHomePage loading and chrome states", () => {
  it.each([375, 1280])("keeps nested Back and the ordinary share label while loading and failing at %ipx", async (width) => {
    installViewport({ width });
    const listing = deferred<ItemsResponse>();
    vi.mocked(fetchDirList).mockImplementation(() => listing.promise);
    renderShare("/share/abc/home/nested");

    const getShareHomeLabel = () => width === 375
      ? screen.getByRole("button", { name: "Share Home" })
      : screen.getByText("Share Home");
    expect(await (width === 375
      ? screen.findByRole("button", { name: "Share Home" })
      : screen.findByText("Share Home"))).toBeVisible();
    expect(screen.getByRole("button", { name: width === 375 ? "Back to parent share folder" : "Back" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "File Sharing" })).not.toBeInTheDocument();

    listing.reject(new Error("offline"));
    expect(await screen.findByText("Failed to load directory.")).toBeVisible();
    expect(getShareHomeLabel()).toBeVisible();
    expect(screen.getByRole("button", { name: width === 375 ? "Back to parent share folder" : "Back" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "File Sharing" })).not.toBeInTheDocument();
  });

  it("uses File Sharing and removes nested Back only for a known single-file share", async () => {
    installViewport({ width: 1280 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([makeFile("Report.pdf", "file", { media_type: "pdf" })], {
      path: "/nested",
      is_single_file: true,
      share_root: "/Report.pdf",
    }));

    renderShare("/share/abc/home/nested");
    expect(await screen.findByRole("button", { name: "File Sharing" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
  });
});

describe("ShareHomePage upload authority and refresh races", () => {
  it("retains an initiated mobile upload through refresh, revalidates it, and resets the input", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([], { share_root: "/Shared" }));
    renderShare();

    await user.click(await screen.findByRole("button", { name: "Create or upload files" }));
    await user.click(screen.getByRole("menuitem", { name: "Upload File" }));

    const refresh = deferred<ItemsResponse>();
    vi.mocked(fetchDirList).mockImplementationOnce(() => refresh.promise);
    fireEvent.keyDown(window, { key: "F5" });
    expect(screen.queryByRole("button", { name: "Create or upload files" })).not.toBeInTheDocument();

    const file = new File(["hello"], "hello.txt", { type: "text/plain", lastModified: 1234 });
    const input = screen.getByLabelText<HTMLInputElement>("Upload files to share");
    fireEvent.change(input, { target: { files: [file] } });
    expect(input.value).toBe("");
    expect(uploadFile).not.toHaveBeenCalled();

    refresh.resolve(makeListing([makeFile("existing.txt")], { share_root: "/Shared" }));
    await waitFor(() => { expect(uploadFile).toHaveBeenCalledTimes(1); }, { timeout: 2000 });
    expect(vi.mocked(uploadFile).mock.calls[0][0]).toBe("/");
    expect(vi.mocked(uploadFile).mock.calls[0][1]).toBe(file);
    expect(await screen.findByRole("button", { name: "Create or upload files" })).toBeVisible();
  });

  it("rejects a new unauthorized file selection and still resets the input", async () => {
    installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([makeFile("Visible.txt")], { share_root: "/Shared" }));
    renderShare("/share/abc/home", { authority: "view" });
    expect(await screen.findByText("Visible.txt")).toBeVisible();

    const input = screen.getByLabelText<HTMLInputElement>("Upload files to share");
    fireEvent.change(input, { target: { files: [new File(["x"], "blocked.txt")] } });

    expect(uploadFile).not.toHaveBeenCalled();
    expect(input.value).toBe("");
    expect(toast.error).toHaveBeenCalled();
  });

  it("rejects new upload selections inside an actual bin-rooted share", async () => {
    installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([makeFile("deleted.txt")], {
      is_recycle_bin: true,
      share_root: "/.cloud_delete",
    }));
    renderShare("/share/abc/home", { authority: "modify" });
    expect(await screen.findByText("deleted.txt")).toBeVisible();

    const input = screen.getByLabelText<HTMLInputElement>("Upload files to share");
    fireEvent.change(input, { target: { files: [new File(["x"], "blocked.txt")] } });

    expect(uploadFile).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Create or upload files" })).not.toBeInTheDocument();
  });

  it("does not replay a retained upload after the share ID changes", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    let activeShare = "abc";
    vi.mocked(fetchDirList).mockImplementation(() => Promise.resolve(
      makeListing([], { share_root: activeShare === "abc" ? "/Shared" : "/Other" }),
    ));
    sessionStorage.setItem("share_authority", "modify");
    renderPage(
      withShareRoutes(<ShareSwitchHarness onSwitch={() => { activeShare = "other"; }} />),
      ["/share/abc/home"],
    );

    await user.click(await screen.findByRole("button", { name: "Create or upload files" }));
    await user.click(screen.getByRole("menuitem", { name: "Upload File" }));
    const refresh = deferred<ItemsResponse>();
    vi.mocked(fetchDirList).mockImplementationOnce(() => refresh.promise);
    fireEvent.keyDown(window, { key: "F5" });

    const input = screen.getByLabelText("Upload files to share");
    fireEvent.change(input, { target: { files: [new File(["x"], "never.txt")] } });
    await user.click(screen.getByRole("button", { name: "Change share" }));
    refresh.resolve(makeListing([], { share_root: "/Shared" }));

    await screen.findByRole("button", { name: "Create or upload files" });
    await new Promise(resolve => setTimeout(resolve, 400));
    expect(uploadFile).not.toHaveBeenCalled();
  });
});

describe("ShareHomePage guest paths and recycle-bin UI", () => {
  it("navigates into a legitimate recycle_bin folder literally and goes Back correctly", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    const root = makeListing([makeFile("recycle_bin", "dir")], { share_root: "/Shared" });
    const child = makeListing([makeFile("child.txt")], { path: "/recycle_bin", share_root: "/Shared" });
    vi.mocked(fetchDirList).mockImplementation((path) => Promise.resolve(path === "/recycle_bin" ? child : root));

    renderShare("/share/abc/home", { authority: "view", probeRoute: true });
    expect(await screen.findByText("recycle_bin")).toBeVisible();
    touchClick(screen.getByRole("button", { name: "Open folder recycle_bin" }));

    expect(await screen.findByText("child.txt")).toBeVisible();
    expect(screen.getByRole("status", { name: "Current route" })).toHaveTextContent("/share/abc/home/recycle_bin");
    expect(screen.getByRole("button", { name: "recycle_bin" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Recycle Bin" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back to parent share folder" }));
    expect(await screen.findByText("recycle_bin")).toBeVisible();
    expect(screen.getByRole("status", { name: "Current route" })).toHaveTextContent("/share/abc/home/");
  });

  it("prunes guest mobile selection to the successful visible listing and preserves explicit zero", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    localStorage.setItem("preferences_showHidden", "true");
    let currentListing = makeListing([makeFile("Visible.txt"), makeFile(".hidden")], { share_root: "/Shared" });
    vi.mocked(fetchDirList).mockImplementation(() => Promise.resolve(currentListing));
    renderShare("/share/abc/home", { authority: "view" });

    expect(await screen.findByText(".hidden")).toBeVisible();
    await enterMobileSelection(user);
    expect(screen.getByText("0 selected")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Select .hidden" }));
    await user.click(screen.getByRole("button", { name: "Select Visible.txt" }));
    expect(screen.getByText("2 selected")).toBeVisible();

    currentListing = makeListing([makeFile("Visible.txt")], { share_root: "/Shared" });
    fireEvent.keyDown(window, { key: "F5" });
    await waitFor(() => { expect(screen.getByText("1 selected")).toBeVisible(); });

    await user.click(screen.getByRole("button", { name: "Deselect all visible items" }));
    expect(screen.getByText("0 selected")).toBeVisible();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Select all visible items" }));
    expect(screen.getByText("1 selected")).toBeVisible();
  });

  it("clears guest clipboard when a share ID changes, including a bin-rooted destination", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    let activeShare = "abc";
    vi.mocked(fetchDirList).mockImplementation(() => Promise.resolve(
      activeShare === "abc"
        ? makeListing([makeFile("Visible.txt")], { share_root: "/Shared" })
        : makeListing([makeFile("deleted.txt")], { is_recycle_bin: true, share_root: "/.cloud_delete" }),
    ));
    sessionStorage.setItem("share_authority", "modify");
    renderPage(
      withShareRoutes(<ShareSwitchHarness onSwitch={() => { activeShare = "bin"; }} />),
      ["/share/abc/home"],
    );

    expect(await screen.findByText("Visible.txt")).toBeVisible();
    await enterMobileSelection(user);
    await user.click(screen.getByRole("button", { name: "Select Visible.txt" }));
    await user.click(screen.getByRole("button", { name: "Copy selected items" }));
    expect(screen.getByText("1 item(s) copied")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Change share" }));
    expect(await screen.findByText("deleted.txt")).toBeVisible();
    expect(screen.getByRole("button", { name: "Recycle Bin", current: "page" })).toBeVisible();
    expect(screen.queryByText("1 item(s) copied")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Paste" })).not.toBeInTheDocument();
  });

  it("never pastes share A clipboard paths into ordinary modify share B", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    let activeShare = "abc";
    vi.mocked(fetchDirList).mockImplementation(() => Promise.resolve(
      activeShare === "abc"
        ? makeListing([makeFile("Visible.txt")], { share_root: "/Shared" })
        : makeListing([makeFile("Other.txt")], { share_root: "/Other" }),
    ));
    sessionStorage.setItem("share_authority", "modify");
    renderPage(
      withShareRoutes(<ShareSwitchHarness onSwitch={() => { activeShare = "other"; }} />),
      ["/share/abc/home"],
    );

    expect(await screen.findByText("Visible.txt")).toBeVisible();
    await enterMobileSelection(user);
    await user.click(screen.getByRole("button", { name: "Select Visible.txt" }));
    await user.click(screen.getByRole("button", { name: "Copy selected items" }));

    await user.click(screen.getByRole("button", { name: "Change share" }));
    expect(await screen.findByText("Other.txt")).toBeVisible();
    expect(screen.queryByText("1 item(s) copied")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Paste" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.queryByRole("menuitem", { name: /Paste/ })).not.toBeInTheDocument();
  });

  it("closes and invalidates an open Delete dialog when the share ID changes", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    let activeShare = "abc";
    vi.mocked(fetchDirList).mockImplementation(() => Promise.resolve(
      activeShare === "abc"
        ? makeListing([makeFile("Visible.txt")], { share_root: "/Shared" })
        : makeListing([makeFile("Other.txt")], { share_root: "/Other" }),
    ));
    sessionStorage.setItem("share_authority", "modify");
    renderPage(
      withShareRoutes(<ShareSwitchHarness onSwitch={() => { activeShare = "other"; }} />),
      ["/share/abc/home"],
    );

    expect(await screen.findByText("Visible.txt")).toBeVisible();
    await enterMobileSelection(user);
    await user.click(screen.getByRole("button", { name: "Select Visible.txt" }));
    await user.click(screen.getByRole("button", { name: "Delete selected items" }));
    expect(await screen.findByRole("dialog")).toBeVisible();

    fireEvent.click(screen.getByText("Change share"));
    expect(await screen.findByText("Other.txt")).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(deleteFiles).not.toHaveBeenCalled();
  });

  it("denies a literal .cloud_delete route in an ordinary share without management actions", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockImplementation((path) => Promise.resolve(
      makeListing([makeFile("Visible.txt")], { path, share_root: "/Shared", is_recycle_bin: false }),
    ));

    renderShare("/share/abc/home/.cloud_delete", { authority: "modify", probeRoute: true });
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByText("Access denied")).toBeVisible();
    expect(screen.getByText(/Protected recycle bin paths are not available/)).toBeVisible();
    expect(screen.queryByText("Visible.txt")).not.toBeInTheDocument();
    expect(screen.queryByText("Recycle Bin")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create or upload files" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.queryByRole("menuitem", { name: "Select" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Create Folder" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Upload File" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Download All" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Folder info" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: "Back to parent share folder" }));
    expect(await screen.findByText("Visible.txt")).toBeVisible();
    expect(await screen.findByRole("button", { name: "Create or upload files" })).toBeVisible();
    expect(deleteFiles).not.toHaveBeenCalled();
    expect(deletePermanentFiles).not.toHaveBeenCalled();
    expect(renameFile).not.toHaveBeenCalled();
  });

  it("denies an ordinary desktop listing that contains a .cloud_delete entry", async () => {
    installViewport({ width: 1280 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([makeFile(".cloud_delete", "dir"), makeFile("Visible.txt")], {
      share_root: "/Shared",
      is_recycle_bin: false,
    }));
    renderShare("/share/abc/home", { authority: "modify" });

    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByText("Access denied")).toBeVisible();
    expect(screen.queryByText("Visible.txt")).not.toBeInTheDocument();
    expect(screen.queryByText(".cloud_delete")).not.toBeInTheDocument();
    expect(screen.queryByText("Recycle Bin")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Select All" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
    expect(deleteFiles).not.toHaveBeenCalled();
    expect(deletePermanentFiles).not.toHaveBeenCalled();
    expect(downloadFiles).not.toHaveBeenCalled();
  });

  it("denies an ordinary literal .cloud_delete route after switching away from a bin share", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    let activeShare = "abc";
    vi.mocked(fetchDirList).mockImplementation((path) => Promise.resolve(
      activeShare === "abc"
        ? makeListing([makeFile("deleted.txt")], { is_recycle_bin: true, share_root: "/.cloud_delete" })
        : makeListing([makeFile("Visible.txt")], { path, share_root: "/Shared", is_recycle_bin: false }),
    ));
    sessionStorage.setItem("share_authority", "modify");
    renderPage(
      withShareRoutes(
        <ShareSwitchHarness
          onSwitch={() => { activeShare = "other"; }}
          nextPath="/share/other/home/.cloud_delete"
        />,
      ),
      ["/share/abc/home"],
    );

    expect(await screen.findByText("deleted.txt")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Change share" }));
    expect(await screen.findByText("Access denied")).toBeVisible();
    expect(screen.queryByText("Visible.txt")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Recycle Bin", current: "page" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create or upload files" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete selected items" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete selected items permanently" })).not.toBeInTheDocument();
  });

  it("keeps a legitimate recycle_bin folder fully manageable in an ordinary share", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    const root = makeListing([makeFile("recycle_bin", "dir")], { share_root: "/Shared", is_recycle_bin: false });
    const child = makeListing([makeFile("child.txt")], { path: "/recycle_bin", share_root: "/Shared", is_recycle_bin: false });
    vi.mocked(fetchDirList).mockImplementation((path) => Promise.resolve(path === "/recycle_bin" ? child : root));

    renderShare("/share/abc/home", { authority: "modify" });
    expect(await screen.findByText("recycle_bin")).toBeVisible();
    touchClick(screen.getByRole("button", { name: "Open folder recycle_bin" }));
    expect(await screen.findByText("child.txt")).toBeVisible();
    expect(screen.queryByText("Access denied")).not.toBeInTheDocument();
    expect(screen.queryByText("Recycle Bin")).not.toBeInTheDocument();

    await enterMobileSelection(user);
    await user.click(screen.getByRole("button", { name: "Select child.txt" }));
    expect(screen.getByRole("button", { name: "Cut selected items" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Copy selected items" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Download selected items" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Delete selected items" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Delete selected items permanently" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete selected items" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => { expect(deleteFiles).toHaveBeenCalledWith(["/recycle_bin/child.txt"]); });
    expect(deletePermanentFiles).not.toHaveBeenCalled();
  });

  it("supports relative children and modify-bin permanent deletion in a genuine bin share", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    const root = makeListing([makeFile("deleted-folder", "dir")], {
      is_recycle_bin: true,
      share_root: "/.cloud_delete",
    });
    const child = makeListing([makeFile("deleted.txt")], {
      path: "/deleted-folder",
      is_recycle_bin: true,
      share_root: "/.cloud_delete",
    });
    vi.mocked(fetchDirList).mockImplementation((path) => Promise.resolve(path === "/deleted-folder" ? child : root));

    renderShare("/share/abc/home/.cloud_delete?share_bin=1", { authority: "modify", probeRoute: true });
    expect(await screen.findByText("deleted-folder")).toBeVisible();
    expect(screen.getByRole("button", { name: "Recycle Bin", current: "page" })).toBeVisible();
    expect(screen.queryByText("Access denied")).not.toBeInTheDocument();

    touchClick(screen.getByRole("button", { name: "Open folder deleted-folder" }));
    expect(await screen.findByText("deleted.txt")).toBeVisible();
    expect(screen.getByRole("status", { name: "Current route" })).toHaveTextContent("/share/abc/home/.cloud_delete/deleted-folder?share_bin=1");

    await enterMobileSelection(user);
    await user.click(screen.getByRole("button", { name: "Select deleted.txt" }));
    await user.click(screen.getByRole("button", { name: "Delete selected items permanently" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/permanently delete/)).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => { expect(deletePermanentFiles).toHaveBeenCalledWith(["/deleted-folder/deleted.txt"]); });
    expect(deleteFiles).not.toHaveBeenCalled();
  });

  it("identifies an actual bin share, restricts its UI, and uses relative permanent Delete paths", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([makeFile("deleted.txt")], {
      is_recycle_bin: true,
      share_root: "/.cloud_delete",
    }));

    renderShare("/share/abc/home", { authority: "modify", probeRoute: true });
    expect(await screen.findByText("deleted.txt")).toBeVisible();
    await waitFor(() => {
      expect(screen.getByRole("status", { name: "Current route" })).toHaveTextContent("/share/abc/home/.cloud_delete?share_bin=1");
    });
    expect(screen.getByRole("button", { name: "Recycle Bin", current: "page" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Back to parent share folder" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create or upload files" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.queryByRole("menuitem", { name: "Create Folder" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Upload File" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Download All" })).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Escape}");

    await enterMobileSelection(user);
    await user.click(screen.getByRole("button", { name: "Select deleted.txt" }));
    expect(screen.queryByRole("button", { name: "Cut selected items" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy selected items" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download selected items" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete selected items permanently" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Delete selected items permanently" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/permanently delete/)).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => { expect(deletePermanentFiles).toHaveBeenCalledWith(["/deleted.txt"]); });
    expect(deleteFiles).not.toHaveBeenCalled();
  });
});

describe("ShareHomePage authority, keyboard, and breakpoint behavior", () => {
  it("keeps confirmed desktop controls during refresh but fails mobile authority closed during resize", async () => {
    const user = userEvent.setup();
    const viewport = installViewport({ width: 1280 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([makeFile("Visible.txt")], { share_root: "/Shared" }));
    renderShare();

    await waitFor(() => { expect(document.getElementById("file-item-0")).toBeInTheDocument(); });
    const fileLabel = getDesktopFileLabel("Visible.txt");
    expect(screen.getByRole("button", { name: "New" })).toBeEnabled();
    expect(screen.getByRole("status", { name: "Operation queue" })).toBeVisible();

    const refresh = deferred<ItemsResponse>();
    vi.mocked(fetchDirList).mockImplementationOnce(() => refresh.promise);
    const refreshButton = screen.getAllByRole("button", { name: "Refresh" }).find(button => button.getAttribute("title") === "Refresh");
    if (!refreshButton) throw new Error("Expected the desktop Refresh button");
    await user.click(refreshButton);

    expect(screen.getByRole("button", { name: "New" })).toBeEnabled();
    fireEvent.contextMenu(fileLabel, { button: 2, clientX: 20, clientY: 20 });
    expect(await screen.findByRole("menuitem", { name: "Cut" })).toBeVisible();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("status", { name: "Operation queue" })).toBeVisible();

    viewport.setViewport({ width: 375, coarse: false });
    expect(await screen.findByRole("banner")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Create or upload files" })).not.toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Operation queue" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.queryByRole("menuitem", { name: "Create Folder" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");

    refresh.resolve(makeListing([makeFile("Visible.txt")], { share_root: "/Shared" }));
    expect(await screen.findByRole("button", { name: "Create or upload files" })).toBeVisible();
    expect(screen.getByRole("status", { name: "Operation queue" })).toBeVisible();
  });

  it("blocks view-only keyboard Delete while keeping desktop Download and Info available", async () => {
    const user = userEvent.setup();
    installViewport({ width: 1280 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([makeFile("Visible.txt")], { share_root: "/Shared" }));
    renderShare("/share/abc/home", { authority: "view" });

    await waitFor(() => { expect(document.getElementById("file-item-0")).toBeInTheDocument(); });
    const fileLabel = getDesktopFileLabel("Visible.txt");
    fireEvent.click(fileLabel);
    fireEvent.keyDown(window, { key: "Delete" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(deleteFiles).not.toHaveBeenCalled();
    expect(deletePermanentFiles).not.toHaveBeenCalled();

    fireEvent.pointerDown(fileLabel, { pointerType: "mouse", button: 2 });
    fireEvent.contextMenu(fileLabel, { button: 2, clientX: 20, clientY: 20 });
    expect(await screen.findByRole("menuitem", { name: "Download" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Info" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: "Delete" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Rename" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Download" }));
    expect(downloadFiles).toHaveBeenCalledWith(["/Visible.txt"]);

    fireEvent.pointerDown(fileLabel, { pointerType: "mouse", button: 2 });
    fireEvent.contextMenu(fileLabel, { button: 2, clientX: 20, clientY: 20 });
    await user.click(await screen.findByRole("menuitem", { name: "Info" }));
    await waitFor(() => { expect(getFileProperties).toHaveBeenCalledWith(["/Visible.txt"]); });
  });

  it("keeps single-file mobile Download and Info-only selection and blocks Delete", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([makeFile("Report.pdf", "file", { media_type: "pdf" })], {
      is_single_file: true,
      share_root: "/Report.pdf",
    }));
    renderShare("/share/abc/home", { authority: "view" });
    expect(await screen.findByText("File Sharing")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.getByRole("menuitem", { name: "Download file" })).toBeEnabled();
    expect(screen.getByRole("menuitem", { name: "Folder info" })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("menuitem", { name: "Download file" }));
    expect(downloadFiles).toHaveBeenCalledWith(["/"]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await enterMobileSelection(user);
    await user.click(screen.getByRole("button", { name: "Select Report.pdf" }));
    expect(screen.getByRole("button", { name: "Download selected items" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Delete selected items" })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Delete" });
    expect(deleteFiles).not.toHaveBeenCalled();
    expect(deletePermanentFiles).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "More selected item actions" }));
    expect(screen.getByRole("menuitem", { name: "Info" })).toBeEnabled();
    expect(screen.queryByRole("menuitem", { name: "Rename" })).not.toBeInTheDocument();
  });
});
