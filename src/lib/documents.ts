export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const UPLOAD_CHUNK_BYTES = 2 * 1024 * 1024;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sanitizeFileName(fileName: string): string {
  const base = fileName
    .replace(/[\\/]/g, "-")
    // Control characters are never legal in a stored file name.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/^\.+/, "")
    .trim();
  return base.length > 128 ? base.slice(0, 128) : base;
}

export function buildTaskRequirementStoragePath(args: {
  organizationId: string;
  taskId: string;
  requirementId: string;
  version: number;
  fileName: string;
}): string {
  const { organizationId, taskId, requirementId, version, fileName } = args;
  return `${organizationId}/tasks/${taskId}/reqs/v${version}/${requirementId}/${fileName}`;
}

export function buildTaskAssignmentStoragePath(args: {
  organizationId: string;
  taskId: string;
  unitId: string;
  version: number;
  fileName: string;
}): string {
  const { organizationId, taskId, unitId, version, fileName } = args;
  return `${organizationId}/tasks/${taskId}/response/v${version}/${unitId}/${fileName}`;
}
