import type { UploadItem } from "./api";

// Kept in step with backend/app/services/file_scanner.py so we never upload
// what the server would throw away anyway.
const IGNORED_DIRS = new Set([
  ".git", ".hg", ".svn", "node_modules", "bower_components", ".venv", "venv", "__pycache__",
  "dist", "build", "out", ".next", ".nuxt", ".svelte-kit", ".turbo", ".cache", ".parcel-cache",
  "coverage", "htmlcov", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".tox", "site-packages",
  ".idea", ".vscode", ".gradle", "target", "Pods", "DerivedData", ".terraform", "vendor",
]);

const SKIPPED_EXTENSIONS = new Set([
  "exe", "dll", "so", "dylib", "bin", "o", "obj", "class", "jar", "war", "pyc", "pyo",
  "mp4", "mov", "avi", "mkv", "webm", "mp3", "wav", "flac", "ogg",
  "7z", "rar", "tar", "gz", "tgz", "bz2", "xz", "iso", "dmg", "msi",
  "psd", "ai", "sketch", "fig",
]);

export const MAX_UPLOAD_FILE_BYTES = 5 * 1024 * 1024;

export type CollectedUpload = {
  items: UploadItem[];
  skipped: number;
  totalBytes: number;
  rootName: string;
};

/** Relative path the browser gives a picked file (folder picks keep their folders). */
function relativePath(file: File): string {
  const withPath = file as File & { webkitRelativePath?: string };
  return (withPath.webkitRelativePath || file.name).replace(/\\/g, "/");
}

/** Filters picked files down to source code worth uploading. */
export function collectUploadItems(files: FileList | File[]): CollectedUpload {
  const list = Array.from(files);
  const items: UploadItem[] = [];
  let skipped = 0;
  let totalBytes = 0;
  let rootName = "";

  // A single .zip goes up as-is; the server unpacks it.
  if (list.length === 1 && list[0].name.toLowerCase().endsWith(".zip")) {
    const zip = list[0];
    return {
      items: [{ file: zip, path: zip.name }],
      skipped: 0,
      totalBytes: zip.size,
      rootName: zip.name.replace(/\.zip$/i, ""),
    };
  }

  for (const file of list) {
    const path = relativePath(file);
    const parts = path.split("/").filter(Boolean);
    if (!rootName && parts.length > 1) rootName = parts[0];
    const extension = parts[parts.length - 1]?.split(".").pop()?.toLowerCase() ?? "";
    const inIgnoredDir = parts.slice(0, -1).some((part) => IGNORED_DIRS.has(part));
    if (inIgnoredDir || SKIPPED_EXTENSIONS.has(extension) || file.size > MAX_UPLOAD_FILE_BYTES) {
      skipped += 1;
      continue;
    }
    items.push({ file, path });
    totalBytes += file.size;
  }

  if (!rootName && list.length > 0) {
    rootName = list[0].name.replace(/\.[^.]+$/, "");
  }
  return { items, skipped, totalBytes, rootName };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
