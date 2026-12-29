import { describe, expect, it } from "vitest";
import {
  formatFolderItemCount,
  getGuestBreadcrumbSegments,
  getGuestParentPath,
  getOwnerBreadcrumbSegments,
  isOwnerRecycleBinRoot,
  isVirtualRecycleBinPath,
  joinFilePath,
  toGuestDisplayPath,
  toGuestRequestPath,
} from "./paths";

describe("getGuestParentPath", () => {
  it.each(["/", "", "///"])("has no parent at the share root (%j)", (path) => {
    expect(getGuestParentPath(path)).toBeNull();
  });

  it.each<{ currentPath: string; expected: string }>([
    { currentPath: "/SharedFolder", expected: "/" },
    { currentPath: "/SharedFolder/Photos", expected: "/SharedFolder" },
    { currentPath: "/SharedFolder/Photos/Trips", expected: "/SharedFolder/Photos" },
    { currentPath: "Photos/Trips/", expected: "/Photos" },
    { currentPath: "//SharedFolder//Photos/", expected: "/SharedFolder" },
  ])("pops one relative segment from $currentPath", ({ currentPath, expected }) => {
    expect(getGuestParentPath(currentPath)).toBe(expected);
  });

  it("never navigates for a single-file share", () => {
    expect(getGuestParentPath("/SharedFolder/Report.pdf", true)).toBeNull();
    expect(getGuestParentPath("/SharedFolder", true)).toBeNull();
  });

  it("treats a displayed share-root name as a relative child, not a URL ancestor", () => {
    // The API's share_root may be "/SharedFolder", but currentPath is already
    // relative to it. A real child named SharedFolder must still have a parent.
    expect(getGuestParentPath("/SharedFolder")).toBe("/");
  });

  it("does not traverse outside the virtual root", () => {
    expect(getGuestParentPath("/SharedFolder/../OtherFolder")).toBe("/");
    expect(getGuestParentPath("/SharedFolder/../../OtherFolder")).toBe("/");
  });

  it("keeps a literal recycle_bin child navigable", () => {
    expect(getGuestParentPath("/recycle_bin")).toBe("/");
    expect(getGuestParentPath("/recycle_bin/child")).toBe("/recycle_bin");
  });

  it("keeps guest parents literal while relative bin-share paths stay inside the share", () => {
    expect(getGuestParentPath("/.cloud_delete")).toBe("/");
    expect(getGuestParentPath("/deleted")).toBe("/");
    expect(getGuestParentPath("/deleted/child")).toBe("/deleted");
    expect(getGuestParentPath("/deleted/../../other")).toBe("/");
  });
});

describe("guest breadcrumbs", () => {
  it("excludes the relative share root", () => {
    expect(getGuestBreadcrumbSegments("/")).toEqual([]);
    expect(getGuestBreadcrumbSegments("///")).toEqual([]);
  });

  it("builds descendant paths from the already-relative current path", () => {
    expect(getGuestBreadcrumbSegments("/Documents/2026/Reports")).toEqual([
      { label: "Documents", path: "/Documents", isCurrent: false, isHidden: false },
      { label: "2026", path: "/Documents/2026", isCurrent: false, isHidden: false },
      { label: "Reports", path: "/Documents/2026/Reports", isCurrent: true, isHidden: false },
    ]);
  });

  it("retains the first relative child even when its name matches the displayed share root", () => {
    expect(getGuestBreadcrumbSegments("/SharedFolder")).toEqual([
      { label: "SharedFolder", path: "/SharedFolder", isCurrent: true, isHidden: false },
    ]);
  });

  it("marks hidden descendants and normalizes redundant separators", () => {
    expect(getGuestBreadcrumbSegments("//Documents/./.private/")).toEqual([
      { label: "Documents", path: "/Documents", isCurrent: false, isHidden: false },
      { label: ".private", path: "/Documents/.private", isCurrent: true, isHidden: true },
    ]);
  });

  it("keeps filesystem labels verbatim rather than treating them as URL or query text", () => {
    expect(getGuestBreadcrumbSegments("/Summer #1/A?B")).toEqual([
      { label: "Summer #1", path: "/Summer #1", isCurrent: false, isHidden: false },
      { label: "A?B", path: "/Summer #1/A?B", isCurrent: true, isHidden: false },
    ]);
  });

  it("shows a legitimate recycle_bin folder without relabeling it as the system bin", () => {
    expect(getGuestBreadcrumbSegments("/recycle_bin/child")).toEqual([
      { label: "recycle_bin", path: "/recycle_bin", isCurrent: false, isHidden: false },
      { label: "child", path: "/recycle_bin/child", isCurrent: true, isHidden: false },
    ]);
  });

  it("keeps literal .cloud_delete labels separate from relative actual-bin children", () => {
    expect(getGuestBreadcrumbSegments("/.cloud_delete")).toEqual([
      { label: ".cloud_delete", path: "/.cloud_delete", isCurrent: true, isHidden: true },
    ]);
    expect(getGuestBreadcrumbSegments("/deleted")).toEqual([
      { label: "deleted", path: "/deleted", isCurrent: true, isHidden: false },
    ]);
  });
});

describe("owner breadcrumbs", () => {
  it("excludes the root", () => {
    expect(getOwnerBreadcrumbSegments("/")).toEqual([]);
    expect(getOwnerBreadcrumbSegments("")).toEqual([]);
  });

  it("builds absolute virtual paths and marks only the last segment as current", () => {
    expect(getOwnerBreadcrumbSegments("/Projects/Photos/.cache")).toEqual([
      { label: "Projects", path: "/Projects", isCurrent: false, isHidden: false },
      { label: "Photos", path: "/Projects/Photos", isCurrent: false, isHidden: false },
      { label: ".cache", path: "/Projects/Photos/.cache", isCurrent: true, isHidden: true },
    ]);
  });

  it("labels the recycle bin while keeping its actual virtual path", () => {
    expect(getOwnerBreadcrumbSegments("/.cloud_delete/Deleted folder")).toEqual([
      { label: "Recycle Bin", path: "/.cloud_delete", isCurrent: false, isHidden: true },
      { label: "Deleted folder", path: "/.cloud_delete/Deleted folder", isCurrent: true, isHidden: false },
    ]);
    expect(getOwnerBreadcrumbSegments("/.cloud_delete")).toEqual([
      { label: "Recycle Bin", path: "/.cloud_delete", isCurrent: true, isHidden: true },
    ]);
  });
});

describe("isOwnerRecycleBinRoot", () => {
  it("only allows Empty Recycle Bin at the actual bin root", () => {
    expect(isOwnerRecycleBinRoot("/.cloud_delete")).toBe(true);
    expect(isOwnerRecycleBinRoot("/.cloud_delete/subdir")).toBe(false);
    expect(isOwnerRecycleBinRoot("/")).toBe(false);
  });
});

describe("guest operation paths", () => {
  it("distinguishes literal recycle_bin from the virtual system bin", () => {
    expect(isVirtualRecycleBinPath("/recycle_bin")).toBe(false);
    expect(isVirtualRecycleBinPath("/recycle_bin/child")).toBe(false);
    expect(isVirtualRecycleBinPath("/.cloud_delete")).toBe(true);
    expect(isVirtualRecycleBinPath("/.cloud_delete/child")).toBe(true);
    expect(isVirtualRecycleBinPath("/.cloud_deleteish")).toBe(false);
  });

  it("joins literal names without URL-decoding them", () => {
    expect(joinFilePath("/", "report%2F #1.txt")).toBe("/report%2F #1.txt");
    expect(joinFilePath("/recycle_bin", "child")).toBe("/recycle_bin/child");
    expect(joinFilePath("/.cloud_delete", "deleted.txt")).toBe("/.cloud_delete/deleted.txt");
  });

  it("keeps API and display paths literal even when a bin share flag is supplied", () => {
    expect(toGuestRequestPath("/.cloud_delete")).toBe("/.cloud_delete");
    expect(toGuestRequestPath("/.cloud_delete/deleted.txt")).toBe("/.cloud_delete/deleted.txt");
    expect(toGuestRequestPath("/deleted.txt")).toBe("/deleted.txt");
    expect(toGuestRequestPath("/recycle_bin/deleted.txt")).toBe("/recycle_bin/deleted.txt");
    expect(toGuestDisplayPath("/")).toBe("/");
    expect(toGuestDisplayPath("/deleted")).toBe("/deleted");
    expect(toGuestDisplayPath("/recycle_bin")).toBe("/recycle_bin");
    expect(toGuestDisplayPath("/.cloud_delete/deleted")).toBe("/.cloud_delete/deleted");
  });
});

describe("formatFolderItemCount", () => {
  it.each<[number, string]>([
    [0, "0 items"],
    [1, "1 item"],
    [24, "24 items"],
  ])("formats %i as %s", (count, expected) => {
    expect(formatFolderItemCount(count)).toBe(expected);
  });

  it.each([undefined, Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5])(
    "does not replace an unavailable/invalid count (%s) with zero",
    (count) => {
      expect(formatFolderItemCount(count)).toBe("Unavailable");
    },
  );
});
