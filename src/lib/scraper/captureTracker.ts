const globalForCaptures = globalThis as typeof globalThis & {
  __voxcutActiveCaptureCounts?: Map<string, number>;
};

const activeCaptureCounts =
  globalForCaptures.__voxcutActiveCaptureCounts ??
  (globalForCaptures.__voxcutActiveCaptureCounts = new Map<string, number>());

export function isCaptureActiveInProcess(projectId: string): boolean {
  return (activeCaptureCounts.get(projectId) ?? 0) > 0;
}

export function trackProjectCapture<T>(
  projectId: string,
  task: Promise<T>
): Promise<T> {
  activeCaptureCounts.set(
    projectId,
    (activeCaptureCounts.get(projectId) ?? 0) + 1
  );

  return task.finally(() => {
    const next = (activeCaptureCounts.get(projectId) ?? 1) - 1;
    if (next <= 0) {
      activeCaptureCounts.delete(projectId);
    } else {
      activeCaptureCounts.set(projectId, next);
    }
  });
}
