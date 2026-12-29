import { describe, expect, it } from "vitest";
import type { ItemsResponse } from "@/api/api-file";
import {
  getShareDesktopAuthority,
  getShareEffectiveAuthority,
  isShareRecycleBin,
} from "./shareAccess";

const directoryShare: ItemsResponse = { path: "/", items: [], is_single_file: false };
const singleFileShare: ItemsResponse = { path: "/", items: [], is_single_file: true };

describe("share access safety", () => {
  it("fails closed while loading or after a listing error", () => {
    expect(getShareEffectiveAuthority("modify", undefined)).toBe("view");
    expect(getShareEffectiveAuthority("modify", directoryShare)).toBe("modify");
    expect(getShareEffectiveAuthority("modify", directoryShare, true)).toBe("view");
    expect(getShareEffectiveAuthority("modify", directoryShare, false, true)).toBe("view");
    expect(getShareEffectiveAuthority("view", directoryShare)).toBe("view");
    expect(getShareEffectiveAuthority("modify", { path: "/", items: [] })).toBe("view");
  });

  it("keeps confirmed desktop authority during refresh without trusting unknown shares", () => {
    expect(getShareDesktopAuthority("modify", directoryShare)).toBe("modify");
    expect(getShareDesktopAuthority("modify", undefined, false, true)).toBe("modify");
    expect(getShareDesktopAuthority("modify", undefined, false, false)).toBe("view");
    expect(getShareDesktopAuthority("modify", directoryShare, true, true)).toBe("view");
    expect(getShareDesktopAuthority("modify", singleFileShare, false, true)).toBe("view");
  });

  it("never grants modification for single-file shares", () => {
    expect(getShareEffectiveAuthority("modify", singleFileShare)).toBe("view");
  });

  it("identifies bin shares from API authority, never from a literal guest route", () => {
    expect(isShareRecycleBin(undefined, "/.cloud_delete")).toBe(true);
    expect(isShareRecycleBin(undefined, "/.cloud_delete/subdir")).toBe(true);
    expect(isShareRecycleBin(directoryShare, "/Shared documents")).toBe(false);
    expect(isShareRecycleBin({ ...directoryShare, is_recycle_bin: true }, "/Shared documents")).toBe(false);
    expect(isShareRecycleBin({ ...directoryShare, is_recycle_bin: true }, "")).toBe(true);
  });
});
