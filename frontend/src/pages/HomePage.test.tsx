import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMe } from "@/api/api-auth";
import {
  copyFiles,
  deletePermanentFiles,
  downloadFiles,
  fetchDirList,
  getFileProperties,
  uploadFile,
  type ItemsResponse,
} from "@/api/api-file";
import { usePreferences } from "@/context/PreferencesContext";
import HomePage from "./HomePage";
import {
  deferred,
  installViewport,
  makeFile,
  makeListing,
  renderPage,
  touchClick,
} from "@/test/pageTestUtils";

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

vi.mock("@/api/api-auth", () => ({
  getMe: vi.fn(() => Promise.resolve({ role: "admin" })),
  logout: vi.fn(() => Promise.resolve()),
}));

vi.mock("@/hooks/useAppHealth", () => ({
  useAppHealth: () => ({
    healthData: { service_name: "Test Drive", upload_chunk_size: 1024 },
    isWsConnected: true,
    isHealthConnected: true,
  }),
}));

vi.mock("@/hooks/usePinnedFolders", () => ({
  usePinnedFolders: () => ({
    pinnedFolders: [],
    isEditMode: false,
    pinnedPaths: new Set<string>(),
    pin: vi.fn(),
    unpin: vi.fn(),
    reorder: vi.fn(),
    toggleEditMode: vi.fn(),
  }),
}));

vi.mock("@/components/home/HomeSidebar", () => ({
  default: ({ isOpen }: { isOpen: boolean }) => (
    <aside aria-label="File sidebar">{isOpen ? "Sidebar open" : "Sidebar closed"}</aside>
  ),
}));

vi.mock("@/components/custom/operationQueueProgress", () => ({
  OperationQueueProgress: () => <div role="status" aria-label="Operation queue">Operation queue</div>,
}));

vi.mock("@/components/custom/versionTag", () => ({ default: () => null }));
vi.mock("virtual:pwa-register/react", () => ({
  useRegisterSW: () => ({ updateServiceWorker: vi.fn() }),
}));
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

function VisibilityHomePage() {
  const { setShowHidden } = usePreferences();
  return (
    <>
      <button type="button" onClick={() => { setShowHidden(false); }}>Turn hidden off</button>
      <HomePage />
    </>
  );
}

async function enterMobileSelection(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "More options" }));
  await user.click(await screen.findByRole("menuitem", { name: "Select" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getMe).mockResolvedValue({ username: "admin", role: "admin" });
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem("preferences_viewMode", "grid");
  vi.mocked(fetchDirList).mockReset().mockResolvedValue(makeListing([]));
  vi.mocked(copyFiles).mockReset().mockResolvedValue(undefined);
  vi.mocked(deletePermanentFiles).mockReset().mockResolvedValue(undefined);
  vi.mocked(downloadFiles).mockReset();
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
  vi.mocked(uploadFile).mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("HomePage mobile behavior", () => {
  it("prunes stale hidden selections and keeps explicit deselect-all at zero", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    localStorage.setItem("preferences_showHidden", "true");
    let currentListing = makeListing([makeFile("Visible.txt"), makeFile(".hidden")]);
    vi.mocked(fetchDirList).mockImplementation(() => Promise.resolve(currentListing));

    renderPage(<HomePage />);
    expect(await screen.findByText("Visible.txt")).toBeVisible();
    expect(screen.getByText(".hidden")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Select Visible.txt" })).not.toBeInTheDocument();

    await enterMobileSelection(user);
    expect(screen.getByText("0 selected")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Select all visible items" }));
    expect(screen.getByText("2 selected")).toBeVisible();

    currentListing = makeListing([makeFile("Visible.txt")]);
    fireEvent.keyDown(window, { key: "F5" });
    await waitFor(() => { expect(screen.getByText("1 selected")).toBeVisible(); });
    expect(screen.queryByText(".hidden")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Deselect all visible items" }));
    expect(screen.getByText("0 selected")).toBeVisible();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Select all visible items" }));
    expect(screen.getByText("1 selected")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Deselect all visible items" }));
    expect(screen.getByText("0 selected")).toBeVisible();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
  }, 15000);

  it("removes hidden selections when Show Hidden Files is turned off", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    localStorage.setItem("preferences_showHidden", "true");
    vi.mocked(fetchDirList).mockImplementation((_path, showHidden) => Promise.resolve(
      makeListing(showHidden ? [makeFile("Visible.txt"), makeFile(".hidden")] : [makeFile("Visible.txt")]),
    ));

    renderPage(<VisibilityHomePage />);
    expect(await screen.findByText(".hidden")).toBeVisible();
    await enterMobileSelection(user);
    await user.click(screen.getByRole("button", { name: "Select .hidden" }));
    expect(screen.getByText("1 selected")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Turn hidden off" }));
    await waitFor(() => {
      expect(screen.getByText("0 selected")).toBeVisible();
      expect(screen.queryByText(".hidden")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
  });

  it("preserves selection during loading and a failed refresh", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    localStorage.setItem("preferences_showHidden", "true");
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([makeFile("Visible.txt"), makeFile(".hidden")]));

    renderPage(<HomePage />);
    expect(await screen.findByText("Visible.txt")).toBeVisible();
    await enterMobileSelection(user);
    await user.click(screen.getByRole("button", { name: "Select all visible items" }));
    expect(screen.getByText("2 selected")).toBeVisible();

    const refresh = deferred<ItemsResponse>();
    vi.mocked(fetchDirList).mockImplementationOnce(() => refresh.promise);
    fireEvent.keyDown(window, { key: "F5" });
    expect(screen.getByText("2 selected")).toBeVisible();

    refresh.reject(new Error("offline"));
    expect(await screen.findByText("Failed to load directory.")).toBeVisible();
    expect(screen.getByText("2 selected")).toBeVisible();
  });

  it("guards actual recycle-bin actions and keeps owner permanent Delete", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    const normalListing = makeListing([makeFile("Visible.txt"), makeFile(".cloud_delete", "dir")]);
    const binListing = makeListing([makeFile("deleted.txt")], { path: "/.cloud_delete", is_recycle_bin: true, share_root: undefined });
    vi.mocked(fetchDirList).mockImplementation((path) => Promise.resolve(
      path === "/.cloud_delete" ? binListing : normalListing,
    ));

    renderPage(<HomePage />);
    expect(await screen.findByText("Visible.txt")).toBeVisible();
    await enterMobileSelection(user);
    await user.click(screen.getByRole("button", { name: "Select Visible.txt" }));
    await user.click(screen.getByRole("button", { name: "Copy selected items" }));
    expect(screen.getByText("1 item(s) copied")).toBeVisible();
    expect(screen.queryByRole("status", { name: "Operation queue" })).not.toBeInTheDocument();

    touchClick(screen.getByRole("button", { name: /^Open folder Recycle Bin/ }));
    expect(await screen.findByText("deleted.txt")).toBeVisible();
    expect(screen.getByRole("button", { name: "Recycle Bin", current: "page" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Create or upload files" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Paste" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.queryByRole("menuitem", { name: "Create Folder" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Upload File" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Upload Folder" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "List view" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: /Sort by/ })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Paste (1)" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: "Download All" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("menuitem", { name: "Share this folder" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");

    await enterMobileSelection(user);
    await user.click(screen.getByRole("button", { name: "Select deleted.txt" }));
    expect(screen.queryByRole("button", { name: "Cut selected items" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy selected items" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download selected items" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete selected items permanently" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Delete selected items permanently" }));
    const deleteDialog = await screen.findByRole("dialog");
    await user.click(within(deleteDialog).getByRole("button", { name: /delete/i }));
    await waitFor(() => {
      expect(deletePermanentFiles).toHaveBeenCalledWith(["/.cloud_delete/deleted.txt"]);
    });
    expect(downloadFiles).not.toHaveBeenCalled();
  }, 10000);

  it("toggles between grid and list view from the mobile More menu", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([makeFile("Visible.txt")]));

    renderPage(<HomePage />);
    expect(await screen.findByText("Visible.txt")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "More options" }));
    await user.click(await screen.findByRole("menuitem", { name: "List view" }));
    await waitFor(() => { expect(localStorage.getItem("preferences_viewMode")).toBe("list"); });

    await user.click(screen.getByRole("button", { name: "More options" }));
    await user.click(await screen.findByRole("menuitem", { name: "Grid view" }));
    await waitFor(() => { expect(localStorage.getItem("preferences_viewMode")).toBe("grid"); });
  });

  it("shows global app actions only in the root Home Settings gear and keeps nested folder menus contextual", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockImplementation((path) => Promise.resolve(
      path === "/Reports"
        ? makeListing([makeFile("Visible.txt")], { path: "/Reports" })
        : makeListing([makeFile("Reports", "dir")], { path: "/" }),
    ));

    renderPage(<HomePage />);
    expect(await screen.findByRole("button", { name: "Open folder Reports" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "More options" }));
    for (const name of ["Select", "List view", "Refresh", "Folder info"]) {
      expect(screen.getByRole("menuitem", { name })).toBeVisible();
    }
    for (const name of [/^Theme:/, "Devices", /Hidden Files/, "Manage Cloud", "Video Integrity Check", "Reload App", "Log Out", "Share this folder"]) {
      expect(screen.queryByRole("menuitem", { name })).not.toBeInTheDocument();
    }
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: "Settings" }));
    for (const name of [/^Theme:/, "Devices", /Hidden Files/, "Manage Cloud", "Video Integrity Check", "Reload App", "Log Out"]) {
      expect(await screen.findByRole("menuitem", { name })).toBeVisible();
    }
    await user.keyboard("{Escape}");

    touchClick(screen.getByRole("button", { name: "Open folder Reports" }));
    expect(await screen.findByText("Visible.txt")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Settings" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.getByRole("menuitem", { name: "Select" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Share this folder" })).toBeVisible();
    for (const name of [/^Theme:/, /Hidden Files/, "Devices", "Manage Cloud", "Video Integrity Check", "Reload App", "Log Out"]) {
      expect(screen.queryByRole("menuitem", { name })).not.toBeInTheDocument();
    }
  });

  it("preserves the mobile scroll position when opening search", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([makeFile("Visible.txt")]));

    renderPage(<HomePage />);
    expect(await screen.findByText("Visible.txt")).toBeVisible();
    const scroller = document.querySelector<HTMLElement>("[data-file-list-scroller]");
    expect(scroller).not.toBeNull();
    if (!scroller) throw new Error("Expected file list scroller");
    scroller.scrollTop = 120;
    fireEvent.scroll(scroller);
    await waitFor(() => { expect(screen.getByRole("banner")).toHaveAttribute("data-scrolled", "true"); });

    await user.click(screen.getByRole("button", { name: "Search this folder" }));
    expect(within(screen.getByRole("banner")).getByPlaceholderText("Search this folder...")).toBeVisible();
    expect(scroller.scrollTop).toBe(120);
    expect(screen.getByRole("banner")).toHaveAttribute("data-scrolled", "true");
    expect(document.querySelector("[data-mobile-file-browser-header] .mobile-top-fade")).toHaveClass("opacity-100");
  });

  it("preserves mobile grid scroll position and card layout when entering selection mode", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([
      makeFile("Visible.txt"),
      makeFile("Other.txt"),
    ]));

    renderPage(<HomePage />);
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

    await enterMobileSelection(user);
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

  it("uses Back instead of the sidebar control on nested mobile folders", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockImplementation((path) => Promise.resolve(
      path === "/Reports"
        ? makeListing([makeFile("Visible.txt")], { path: "/Reports" })
        : makeListing([makeFile("Reports", "dir")], { path: "/" }),
    ));

    renderPage(<HomePage />, ["/home/Reports"]);
    expect(await screen.findByText("Visible.txt")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Open sidebar" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back to parent folder" })).toBeVisible();
    expect(document.querySelector("[data-mobile-server-name]")).toBeNull();
    expect(screen.queryByText("Test Drive")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back to parent folder" }));
    expect(await screen.findByText("Reports")).toBeVisible();
    expect(screen.getByRole("button", { name: "Open sidebar" })).toBeVisible();
    expect(screen.getByText("Test Drive")).toBeVisible();
    expect(document.querySelector("[data-mobile-server-name]")).toHaveTextContent("Test Drive");
  });
});

describe("HomePage compact and modality behavior", () => {
  it("uses desktop chrome with mobile rows and selection circles at compact width", async () => {
    const user = userEvent.setup();
    installViewport({ width: 800 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([
      makeFile("Documents", "dir", { item_count: 24 }),
    ]));

    renderPage(<HomePage />);
    expect(await screen.findByText("Documents")).toBeVisible();
    expect(screen.getByText("24 items")).toBeVisible();
    expect(screen.getByRole("button", { name: "More actions" })).toBeVisible();
    expect(document.querySelector("[data-mobile-file-browser-header]")).toBeNull();
    expect(screen.queryByRole("banner")).not.toBeInTheDocument();

    await user.click(screen.getByTitle("Select All"));
    expect(screen.getByRole("button", { name: "Deselect Documents" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Copy selected items" })).not.toBeInTheDocument();

    await user.click(screen.getByTitle("Select All"));
    expect(screen.queryByRole("button", { name: "Deselect Documents" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select Documents" })).toBeVisible();

    fireEvent.keyDown(window, { key: "a", ctrlKey: true });
    expect(await screen.findByRole("button", { name: "Deselect Documents" })).toBeVisible();
    fireEvent.keyDown(window, { key: "a", ctrlKey: true });
    expect(screen.queryByRole("button", { name: "Deselect Documents" })).not.toBeInTheDocument();
  });

  it("selects only search-visible items with compact Select All", async () => {
    const user = userEvent.setup();
    installViewport({ width: 800 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([
      makeFile("Visible.txt"),
      makeFile("Other.txt"),
    ]));

    renderPage(<HomePage />);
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

  it("selects on mouse click and opens on touch tap at mobile width", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockImplementation((path) => Promise.resolve(
      path === "/Reports"
        ? makeListing([makeFile("Visible.txt")], { path: "/Reports" })
        : makeListing([makeFile("Reports", "dir")], { path: "/" }),
    ));

    renderPage(<HomePage />);
    const reportsRow = await screen.findByRole("button", { name: "Open folder Reports" });

    await user.click(reportsRow);
    expect(screen.getByRole("button", { name: "Deselect Reports" })).toBeVisible();
    expect(screen.queryByText("Visible.txt")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    touchClick(screen.getByRole("button", { name: "Open folder Reports" }));
    expect(await screen.findByText("Visible.txt")).toBeVisible();
  });

  it("opens a folder on mouse double-click at mobile width", async () => {
    installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockImplementation((path) => Promise.resolve(
      path === "/Reports"
        ? makeListing([makeFile("Visible.txt")], { path: "/Reports" })
        : makeListing([makeFile("Reports", "dir")], { path: "/" }),
    ));

    renderPage(<HomePage />);
    const reportsRow = await screen.findByRole("button", { name: "Open folder Reports" });
    fireEvent.pointerDown(reportsRow, { pointerType: "mouse", button: 0 });
    fireEvent.doubleClick(reportsRow);
    expect(await screen.findByText("Visible.txt")).toBeVisible();
  });

  it("wires desktop More actions selection Info and Share", async () => {
    const user = userEvent.setup();
    installViewport({ width: 1280 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([
      makeFile("Reports", "file"),
    ], { path: "/Reports" }));

    renderPage(<HomePage />, ["/home/Reports"]);
    await waitFor(() => { expect(document.getElementById("file-item-0")).toBeInTheDocument(); });
    const row = document.getElementById("file-item-0");
    if (!row) throw new Error("Expected file row");
    fireEvent.pointerDown(row, { pointerType: "mouse", button: 0 });
    fireEvent.click(within(row).getByText("Reports"));

    await user.click(screen.getByRole("button", { name: "More actions" }));
    expect(await screen.findByRole("menuitem", { name: "Info" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Share" })).toBeVisible();
    await user.click(screen.getByRole("menuitem", { name: "Share" }));
    expect(await screen.findByText("Share Reports")).toBeVisible();
  });
});

describe("HomePage desktop behavior and breakpoint transitions", () => {
  it("keeps mobile overlays out of desktop and restores mobile chrome state on return", async () => {
    const user = userEvent.setup();
    const viewport = installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([makeFile("Visible.txt")]));

    renderPage(<HomePage />);
    expect(await screen.findByText("Visible.txt")).toBeVisible();
    expect(screen.getByRole("status", { name: "Operation queue" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Open sidebar" })).toBeVisible();
    expect(screen.getByText("Test Drive")).toBeVisible();
    expect(document.querySelector("[data-mobile-server-name]")).toHaveTextContent("Test Drive");

    const scroller = document.querySelector<HTMLElement>("[data-file-list-scroller]");
    expect(scroller).not.toBeNull();
    if (scroller) {
      scroller.scrollTop = 100;
      fireEvent.scroll(scroller);
    }
    await waitFor(() => { expect(screen.getByRole("banner")).toHaveAttribute("data-scrolled", "true"); });
    expect(screen.queryByText("Test Drive")).not.toBeInTheDocument();

    await enterMobileSelection(user);
    expect(screen.queryByRole("status", { name: "Operation queue" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Select Visible.txt" }));
    await user.click(screen.getByRole("button", { name: "Copy selected items" }));
    expect(screen.getByText("1 item(s) copied")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Create or upload files" })).not.toBeInTheDocument();

    viewport.setViewport({ width: 1280, coarse: false });
    expect(await screen.findByRole("status", { name: "Operation queue" })).toBeVisible();
    expect(screen.getByText("Sidebar open")).toBeVisible();
    expect(screen.queryByRole("banner")).not.toBeInTheDocument();
    expect(screen.queryByText("1 item(s) copied")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create or upload files" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Paste" })).toBeEnabled();

    fireEvent.contextMenu(screen.getByText("Visible.txt"), { button: 2, clientX: 20, clientY: 20 });
    expect(await screen.findByRole("menuitem", { name: "Info" })).toBeVisible();
    await user.keyboard("{Escape}");

    viewport.setViewport({ width: 375, coarse: false });
    expect(await screen.findByRole("banner")).toHaveAttribute("data-scrolled", "false");
    expect(screen.getByText("1 item(s) copied")).toBeVisible();
    expect(screen.queryByRole("status", { name: "Operation queue" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear clipboard" }));
    expect(screen.queryByText("1 item(s) copied")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create or upload files" })).toBeVisible();
    expect(screen.getByRole("status", { name: "Operation queue" })).toBeVisible();
  });

  it("uses the visible mobile folder-share action and keeps desktop file sharing view-only", async () => {
    const user = userEvent.setup();
    const viewport = installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([makeFile("Reports")], { path: "/Reports" }));

    renderPage(<HomePage />, ["/home/Reports"]);
    expect(await screen.findByRole("button", { name: "Open file Reports" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "More options" }));
    await user.click(screen.getByRole("menuitem", { name: "Share this folder" }));

    expect(await screen.findByText("Share Reports")).toBeVisible();
    const modifyOption = screen.getByRole("option", { name: "Allow Modification" });
    expect(modifyOption.closest("select")).toBeEnabled();
    expect(screen.queryByText("Single files are always shared as view-only.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    viewport.setViewport({ width: 1280, coarse: false });
    await waitFor(() => { expect(document.getElementById("file-item-0")).toBeInTheDocument(); });
    const fileRow = document.getElementById("file-item-0");
    if (!fileRow) throw new Error("Expected the Reports file row");
    const fileLabel = within(fileRow).getByText("Reports");
    fireEvent.contextMenu(fileLabel, { button: 2, clientX: 20, clientY: 20 });
    await user.click(await screen.findByRole("menuitem", { name: "Share" }));
    expect(await screen.findByText("Single files are always shared as view-only.")).toBeVisible();
    expect(screen.getByRole("option", { name: "Allow Modification" }).closest("select")).toBeDisabled();
  });
});

describe("HomePage settings gear and admin menu", () => {
  const adminRoutes = (
    <Routes>
      <Route path="/home/*" element={<HomePage />} />
      <Route path="/admin" element={<div>Admin route</div>} />
    </Routes>
  );

  const openGear = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole("button", { name: "Settings" }));
  };

  async function expectLegacySettings(admin: boolean) {
    const expected = ["Theme: Light", "Show Hidden Files", "Devices", ...(admin ? ["Manage Cloud", "Video Integrity Check"] : []), "Reload App", "Log Out"];
    await waitFor(() => {
      expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(expected);
    });
  }

  async function expectAdminWiring(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole("menuitem", { name: "Video Integrity Check" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Video Integrity Check")).toBeVisible();
    await user.keyboard("{Escape}");
    await openGear(user);
    await user.click(await screen.findByRole("menuitem", { name: "Manage Cloud" }));
    expect(await screen.findByText("Admin route")).toBeVisible();
  }

  it("shows all legacy settings on the desktop gear and wires admin actions", async () => {
    const user = userEvent.setup();
    installViewport({ width: 1280 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([]));
    renderPage(adminRoutes);
    await openGear(user);
    await expectLegacySettings(true);
    await expectAdminWiring(user);
  });

  it("shows all legacy settings on the mobile home root gear and wires admin actions", async () => {
    const user = userEvent.setup();
    installViewport({ width: 375 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([]));
    renderPage(adminRoutes);
    await openGear(user);
    await expectLegacySettings(true);
    await expectAdminWiring(user);
  });

  it("keeps the desktop gear on nested paths but hides the mobile gear", async () => {
    const user = userEvent.setup();
    const viewport = installViewport({ width: 1280 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([], { path: "/Reports" }));
    renderPage(adminRoutes, ["/home/Reports"]);
    await openGear(user);
    await expectLegacySettings(true);
    await user.keyboard("{Escape}");
    viewport.setViewport({ width: 375, coarse: false });
    expect(await screen.findByRole("button", { name: "Back to parent folder" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Settings" })).not.toBeInTheDocument();
  });

  it("shows non-admin legacy items without admin items for non-admins on desktop and mobile home root", async () => {
    const user = userEvent.setup();
    vi.mocked(getMe).mockResolvedValue({ username: "user", role: "user" });
    const viewport = installViewport({ width: 1280 });
    vi.mocked(fetchDirList).mockResolvedValue(makeListing([]));
    renderPage(adminRoutes);
    await openGear(user);
    await expectLegacySettings(false);
    await user.keyboard("{Escape}");
    viewport.setViewport({ width: 375, coarse: false });
    expect(await screen.findByRole("button", { name: "Open sidebar" })).toBeVisible();
    await openGear(user);
    await expectLegacySettings(false);
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.queryByRole("menuitem", { name: "Manage Cloud" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Video Integrity Check" })).not.toBeInTheDocument();
  });
});
