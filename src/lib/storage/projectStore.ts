import fs from "node:fs/promises";
import path from "node:path";
import type { ProjectData } from "@/types/project";

export function getDataRoot(): string {
  const envDir = process.env.VOXCUT_DATA_DIR?.trim();
  return envDir ? path.resolve(envDir) : path.join(process.cwd(), "data");
}

export function getProjectsRoot(): string {
  return path.join(getDataRoot(), "projects");
}

function sanitizeId(id: string): string {
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(id)) {
    throw new Error("Identifiant de projet invalide.");
  }
  return id;
}

export function getProjectDir(projectId: string): string {
  return path.join(getProjectsRoot(), sanitizeId(projectId));
}

export function getCapturesDir(projectId: string): string {
  return path.join(getProjectDir(projectId), "captures");
}

export function getRendersDir(projectId: string): string {
  return path.join(getProjectDir(projectId), "renders");
}

export function getAudioDir(projectId: string): string {
  return path.join(getProjectDir(projectId), "audio");
}

export function getProjectJsonPath(projectId: string): string {
  return path.join(getProjectDir(projectId), "project.json");
}

export function buildCaptureAssetUrl(projectId: string, filename: string): string {
  return `/api/assets/${encodeURIComponent(projectId)}/captures/${encodeURIComponent(filename)}`;
}

export function buildRenderAssetUrl(projectId: string, filename: string): string {
  return `/api/assets/${encodeURIComponent(projectId)}/renders/${encodeURIComponent(filename)}`;
}

export function buildAudioAssetUrl(projectId: string, filename: string): string {
  return `/api/assets/${encodeURIComponent(projectId)}/audio/${encodeURIComponent(filename)}`;
}

// Per-project write lock to prevent concurrent JSON clobbering while parallel workers update word statuses
const writeLocks = new Map<string, Promise<unknown>>();

async function withProjectLock<T>(
  projectId: string,
  fn: () => Promise<T>
): Promise<T> {
  const previous = writeLocks.get(projectId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  writeLocks.set(projectId, chained);

  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (writeLocks.get(projectId) === chained) {
      writeLocks.delete(projectId);
    }
  }
}

export async function saveProject(project: ProjectData): Promise<ProjectData> {
  return withProjectLock(project.id, async () => {
    const dir = getProjectDir(project.id);
    await fs.mkdir(dir, { recursive: true });
    const updated: ProjectData = {
      ...project,
      updatedAt: new Date().toISOString(),
    };
    const jsonPath = getProjectJsonPath(project.id);
    const tmpPath = `${jsonPath}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(updated, null, 2), "utf-8");
    await fs.rename(tmpPath, jsonPath);
    return updated;
  });
}

export async function loadProject(projectId: string): Promise<ProjectData | null> {
  try {
    const raw = await fs.readFile(getProjectJsonPath(projectId), "utf-8");
    return JSON.parse(raw) as ProjectData;
  } catch {
    return null;
  }
}

export async function mutateProject(
  projectId: string,
  mutator: (project: ProjectData) => ProjectData | void
): Promise<ProjectData | null> {
  return withProjectLock(projectId, async () => {
    const existing = await loadProject(projectId);
    if (!existing) return null;
    const maybeNext = mutator(existing);
    const next: ProjectData = {
      ...(maybeNext ?? existing),
      updatedAt: new Date().toISOString(),
    };
    const jsonPath = getProjectJsonPath(projectId);
    const tmpPath = `${jsonPath}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(next, null, 2), "utf-8");
    await fs.rename(tmpPath, jsonPath);
    return next;
  });
}

export async function deleteProject(projectId: string): Promise<boolean> {
  return withProjectLock(projectId, async () => {
    const projectsRoot = getProjectsRoot();
    const dir = getProjectDir(projectId);
    const resolved = path.resolve(dir);
    if (!resolved.startsWith(path.resolve(projectsRoot) + path.sep)) {
      throw new Error("Chemin de projet invalide.");
    }
    try {
      await fs.access(resolved);
    } catch {
      return false;
    }
    await fs.rm(resolved, { recursive: true, force: true });
    return true;
  });
}

export async function listRecentProjects(limit = 12): Promise<ProjectData[]> {
  try {
    const projectsRoot = getProjectsRoot();
    await fs.mkdir(projectsRoot, { recursive: true });
    const entries = await fs.readdir(projectsRoot, { withFileTypes: true });
    const dirs = entries.filter((e) => e.isDirectory());

    // Stat project.json mtime first so we only read/parse the newest `limit` projects
    const withMtime = await Promise.all(
      dirs.map(async (entry) => {
        try {
          const stat = await fs.stat(getProjectJsonPath(entry.name));
          return { name: entry.name, mtimeMs: stat.mtimeMs };
        } catch {
          return null;
        }
      })
    );

    const topDirs = withMtime
      .filter((x): x is { name: string; mtimeMs: number } => x !== null)
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, limit);

    const loaded = await Promise.all(topDirs.map((d) => loadProject(d.name)));
    return loaded
      .filter((p): p is ProjectData => p !== null)
      .sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
  } catch {
    return [];
  }
}
