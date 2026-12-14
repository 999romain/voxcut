import { existsSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

/**
 * Discovers a usable Chromium-based browser installed on macOS, Windows, or Linux
 * so packaged desktop apps don't need to duplicate a 350 MB browser binary when
 * Chrome, Edge, Brave, or Playwright Chromium is already available.
 */
export function findSystemChromiumExecutable(): string | undefined {
  const envPath = process.env.VOXCUT_CHROME_PATH?.trim();
  if (envPath && existsSync(envPath)) {
    return envPath;
  }

  const candidates: string[] = [];

  if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Arc.app/Contents/MacOS/Arc"
    );
  } else if (process.platform === "win32") {
    const programFiles = process.env.PROGRAMFILES || "C:\\Program Files";
    const programFilesX86 =
      process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)";
    const localAppData = process.env.LOCALAPPDATA || "";

    candidates.push(
      path.join(programFiles, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"),
      localAppData
        ? path.join(localAppData, "Google", "Chrome", "Application", "chrome.exe")
        : "",
      path.join(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe"),
      path.join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
      path.join(
        programFiles,
        "BraveSoftware",
        "Brave-Browser",
        "Application",
        "brave.exe"
      ),
      localAppData
        ? path.join(
            localAppData,
            "BraveSoftware",
            "Brave-Browser",
            "Application",
            "brave.exe"
          )
        : ""
    );
  } else {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/microsoft-edge",
      "/usr/bin/brave-browser",
      "/snap/bin/chromium"
    );
  }

  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

/**
 * Resolves the best executable for Playwright web scraping:
 *  1. VOXCUT_CHROME_PATH override
 *  2. Playwright's managed Chromium (if installed locally)
 *  3. System Chrome / Edge / Brave / Chromium
 */
export function resolvePlaywrightBrowserExecutable(): string | undefined {
  const envPath = process.env.VOXCUT_CHROME_PATH?.trim();
  if (envPath && existsSync(envPath)) {
    return envPath;
  }

  try {
    const pwExec = chromium.executablePath();
    if (pwExec && existsSync(pwExec)) {
      return pwExec;
    }
  } catch {
    // Playwright managed browser not installed; fall back to system Chromium
  }

  return findSystemChromiumExecutable();
}

/**
 * Resolves the best headless browser for Remotion MP4 frame rendering:
 *  1. Remotion's bundled chrome-headless-shell
 *  2. Playwright's managed Chromium
 *  3. System Chrome / Edge / Brave / Chromium
 */
export function resolveRemotionBrowserExecutable(): {
  browserExecutable?: string;
  chromeMode: "headless-shell" | "chrome-for-testing";
} {
  const platformVariants: Array<{ folder: string; binary: string }> =
    process.platform === "darwin"
      ? process.arch === "arm64"
        ? [{ folder: "mac-arm64", binary: "chrome-headless-shell" }]
        : [{ folder: "mac-x64", binary: "chrome-headless-shell" }]
      : process.platform === "win32"
        ? [
            { folder: "win64", binary: "chrome-headless-shell.exe" },
            { folder: "win32", binary: "chrome-headless-shell.exe" },
          ]
        : [
            { folder: "linux64", binary: "chrome-headless-shell" },
            { folder: "linux-arm64", binary: "chrome-headless-shell" },
          ];

  for (const variant of platformVariants) {
    const remotionHeadless = path.join(
      process.cwd(),
      "node_modules",
      ".remotion",
      "chrome-headless-shell",
      variant.folder,
      `chrome-headless-shell-${variant.folder}`,
      variant.binary
    );
    if (existsSync(remotionHeadless)) {
      return {
        browserExecutable: remotionHeadless,
        chromeMode: "headless-shell",
      };
    }
  }

  const pwOrSystem = resolvePlaywrightBrowserExecutable();
  if (pwOrSystem) {
    return {
      browserExecutable: pwOrSystem,
      chromeMode: "chrome-for-testing",
    };
  }

  return { chromeMode: "headless-shell" };
}
