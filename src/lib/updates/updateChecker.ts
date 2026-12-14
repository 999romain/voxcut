import pkg from "../../../package.json";

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseName: string | null;
  releaseUrl: string | null;
  downloadUrl: string | null;
  publishedAt: string | null;
  notes: string | null;
  checkedAt: string;
}

const DEFAULT_REPO = "999romain/voxcut";
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

const globalForUpdates = globalThis as typeof globalThis & {
  __voxcutUpdateCache?: {
    expiresAt: number;
    result: UpdateCheckResult;
  };
};

function parseSemver(raw: string): {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
} | null {
  const cleaned = raw.trim().replace(/^v/i, "");
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(cleaned);
  if (!match) return null;
  return {
    major: parseInt(match[1], 10),
    minor: parseInt(match[2], 10),
    patch: parseInt(match[3], 10),
    prerelease: match[4] ?? null,
  };
}

/**
 * Returns > 0 if version `a` is newer than `b`, < 0 if older, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;

  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;

  // Release beats prerelease of the same version
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease && pb.prerelease) {
    return pa.prerelease.localeCompare(pb.prerelease, undefined, {
      numeric: true,
    });
  }
  return 0;
}

export function pickPlatformAsset(
  assets: GitHubReleaseAsset[],
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): GitHubReleaseAsset | null {
  if (!assets || assets.length === 0) return null;
  const lower = assets.map((a) => ({ asset: a, name: a.name.toLowerCase() }));

  if (platform === "darwin") {
    const dmgs = lower.filter((x) => x.name.endsWith(".dmg"));
    const archMatch =
      arch === "arm64"
        ? dmgs.find((x) => x.name.includes("arm64") || x.name.includes("apple"))
        : dmgs.find((x) => x.name.includes("x64") || x.name.includes("intel"));
    return (archMatch ?? dmgs[0])?.asset ?? null;
  }

  if (platform === "win32") {
    const exe =
      lower.find((x) => x.name.endsWith(".exe") && x.name.includes("setup")) ??
      lower.find((x) => x.name.endsWith(".exe"));
    return exe?.asset ?? null;
  }

  const appImage =
    lower.find((x) => x.name.endsWith(".appimage")) ??
    lower.find((x) => x.name.endsWith(".deb"));
  return appImage?.asset ?? null;
}

export function getCurrentAppVersion(): string {
  return (process.env.VOXCUT_APP_VERSION || pkg.version || "1.0.0").replace(
    /^v/i,
    ""
  );
}

export async function checkForGitHubUpdate(opts?: {
  force?: boolean;
}): Promise<UpdateCheckResult> {
  const currentVersion = getCurrentAppVersion();
  const now = Date.now();

  if (
    !opts?.force &&
    globalForUpdates.__voxcutUpdateCache &&
    globalForUpdates.__voxcutUpdateCache.expiresAt > now
  ) {
    return globalForUpdates.__voxcutUpdateCache.result;
  }

  const repo = (process.env.VOXCUT_GITHUB_REPO || DEFAULT_REPO).trim();
  const fallback: UpdateCheckResult = {
    currentVersion,
    latestVersion: null,
    updateAvailable: false,
    releaseName: null,
    releaseUrl: `https://github.com/${repo}/releases`,
    downloadUrl: null,
    publishedAt: null,
    notes: null,
    checkedAt: new Date().toISOString(),
  };

  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/releases/latest`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": `VoxCut/${currentVersion}`,
        },
        signal: AbortSignal.timeout(4500),
      }
    );

    if (!res.ok) {
      return fallback;
    }

    const data = (await res.json()) as {
      tag_name?: string;
      name?: string;
      html_url?: string;
      published_at?: string;
      body?: string;
      draft?: boolean;
      prerelease?: boolean;
      assets?: GitHubReleaseAsset[];
    };

    if (data.draft || !data.tag_name) {
      return fallback;
    }

    const latestVersion = data.tag_name.replace(/^v/i, "");
    const updateAvailable = compareSemver(latestVersion, currentVersion) > 0;
    const matchedAsset = pickPlatformAsset(data.assets ?? []);

    const result: UpdateCheckResult = {
      currentVersion,
      latestVersion,
      updateAvailable,
      releaseName: data.name || `VoxCut v${latestVersion}`,
      releaseUrl: data.html_url || fallback.releaseUrl,
      downloadUrl: matchedAsset?.browser_download_url || data.html_url || null,
      publishedAt: data.published_at || null,
      notes: data.body ? data.body.slice(0, 600) : null,
      checkedAt: new Date().toISOString(),
    };

    globalForUpdates.__voxcutUpdateCache = {
      expiresAt: now + CACHE_TTL_MS,
      result,
    };

    return result;
  } catch {
    return fallback;
  }
}
