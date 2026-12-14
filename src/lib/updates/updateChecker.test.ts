import assert from "node:assert/strict";
import test from "node:test";
import { compareSemver, pickPlatformAsset } from "./updateChecker";

test("compareSemver orders semantic versions and prereleases accurately", () => {
  assert.ok(compareSemver("1.1.0", "1.0.0") > 0);
  assert.ok(compareSemver("v1.0.10", "v1.0.2") > 0);
  assert.equal(compareSemver("v1.0.0", "1.0.0"), 0);
  assert.ok(compareSemver("1.0.0", "1.0.0-beta.1") > 0);
  assert.ok(compareSemver("0.9.9", "1.0.0") < 0);
});

test("pickPlatformAsset matches macOS, Windows and Linux installers", () => {
  const assets = [
    { name: "VoxCut-1.1.0-arm64.dmg", browser_download_url: "https://example.com/mac-arm64.dmg" },
    { name: "VoxCut-1.1.0-x64.dmg", browser_download_url: "https://example.com/mac-x64.dmg" },
    { name: "VoxCut-Setup-1.1.0.exe", browser_download_url: "https://example.com/win.exe" },
    { name: "VoxCut-1.1.0-x86_64.AppImage", browser_download_url: "https://example.com/linux.AppImage" },
  ];

  assert.equal(
    pickPlatformAsset(assets, "darwin", "arm64")?.name,
    "VoxCut-1.1.0-arm64.dmg"
  );
  assert.equal(
    pickPlatformAsset(assets, "darwin", "x64")?.name,
    "VoxCut-1.1.0-x64.dmg"
  );
  assert.equal(
    pickPlatformAsset(assets, "win32", "x64")?.name,
    "VoxCut-Setup-1.1.0.exe"
  );
  assert.equal(
    pickPlatformAsset(assets, "linux", "x64")?.name,
    "VoxCut-1.1.0-x86_64.AppImage"
  );
});
