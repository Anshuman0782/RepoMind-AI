"use client";

import { AlertTriangle, CheckCircle2, Info, Loader2, RefreshCw, X } from "lucide-react";
import { Project, UploadProgress } from "@/lib/api";

type ProjectStatusBarProps = {
  project?: Project;
  hasUpdates: boolean;
  uploadProgress: UploadProgress | null;
  notice: string;
  busy: boolean;
  pendingAction: string;
  onSync: (projectId: string) => void;
  onReindex: (projectId: string) => void;
  onDismissNotice: () => void;
};

const PHASE_LABEL: Record<string, string> = {
  scanning: "Scanning files",
  embedding: "Building search index",
  syncing: "Updating changed files",
};

/** One slim line under the tabs: progress, failures, GitHub updates, notices. */
export function ProjectStatusBar({
  project,
  hasUpdates,
  uploadProgress,
  notice,
  busy,
  pendingAction,
  onSync,
  onReindex,
  onDismissNotice,
}: ProjectStatusBarProps) {
  if (!project) return null;
  const running = project.status === "importing" || project.status === "indexing";
  const failed = project.status.includes("failed") || project.status.includes("interrupted");

  if (uploadProgress && uploadProgress.uploadedFiles < uploadProgress.totalFiles) {
    const percent = Math.round((uploadProgress.uploadedFiles / Math.max(1, uploadProgress.totalFiles)) * 100);
    return (
      <Bar tone="info" icon={<Loader2 size={14} className="animate-spin" />}>
        <span className="min-w-0 flex-1">
          Uploading files… {uploadProgress.uploadedFiles.toLocaleString()} of {uploadProgress.totalFiles.toLocaleString()}
          <ProgressTrack percent={percent} />
        </span>
      </Bar>
    );
  }

  if (running) {
    const progress = project.index_progress;
    const percent = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : null;
    const label = progress?.phase ? PHASE_LABEL[progress.phase] ?? "Working" : project.status === "importing" ? "Importing" : "Indexing";
    return (
      <Bar tone="info" icon={<Loader2 size={14} className="animate-spin" />}>
        <span className="min-w-0 flex-1">
          <span className="font-medium text-ink">{label}</span>
          {percent !== null ? (
            <span className="text-textSecondary">
              {" "}· {progress!.done.toLocaleString()} / {progress!.total.toLocaleString()} ({percent}%)
            </span>
          ) : project.status_message ? (
            <span className="text-textSecondary"> · {project.status_message}</span>
          ) : null}
          <ProgressTrack percent={percent} />
        </span>
      </Bar>
    );
  }

  if (failed) {
    return (
      <Bar tone="error" icon={<AlertTriangle size={14} />}>
        <span className="min-w-0 flex-1 break-words">
          {project.status_message || "This project could not be indexed."}
        </span>
        {project.status.startsWith("index") && (
          <ActionButton onClick={() => onReindex(project.id)} disabled={busy}>
            Re-index
          </ActionButton>
        )}
      </Bar>
    );
  }

  if (notice) {
    return (
      <Bar tone="success" icon={<CheckCircle2 size={14} />}>
        <span className="min-w-0 flex-1 break-words">{notice}</span>
        <button
          type="button"
          onClick={onDismissNotice}
          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-textMuted hover:bg-surface3 hover:text-ink"
          title="Dismiss"
        >
          <X size={13} />
        </button>
      </Bar>
    );
  }

  if (hasUpdates && project.source !== "local") {
    return (
      <Bar tone="info" icon={<RefreshCw size={14} />}>
        <span className="min-w-0 flex-1">
          <span className="font-medium text-ink">New commits on GitHub.</span>
          <span className="text-textSecondary"> Sync to pull them and update the index.</span>
        </span>
        <ActionButton onClick={() => onSync(project.id)} disabled={busy}>
          {pendingAction === "sync" ? "Syncing…" : "Sync now"}
        </ActionButton>
      </Bar>
    );
  }

  if (project.status === "indexed" && project.status_message) {
    return (
      <Bar tone="muted" icon={<Info size={14} />}>
        <span className="min-w-0 flex-1 break-words">{project.status_message}</span>
      </Bar>
    );
  }

  return null;
}

function Bar({
  tone,
  icon,
  children,
}: {
  tone: "info" | "error" | "success" | "muted";
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  const tones = {
    info: "border-accent/30 bg-accent-dim text-accent-text",
    error: "border-rose-500/30 bg-rose-dim text-rose-400",
    success: "border-emerald-500/30 bg-emerald-dim text-emerald-400",
    muted: "border-line bg-surface2 text-textSecondary",
  } as const;
  return (
    <div className={`mt-3 flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm ${tones[tone]}`}>
      <span className="shrink-0">{icon}</span>
      {children}
    </div>
  );
}

function ProgressTrack({ percent }: { percent: number | null }) {
  return (
    <span className="mt-1.5 block h-1 w-full overflow-hidden rounded-full bg-surface3">
      <span
        className={`block h-full rounded-full bg-accent transition-all duration-500 ${percent === null ? "w-1/3 animate-pulse" : ""}`}
        style={percent === null ? undefined : { width: `${Math.max(2, percent)}%` }}
      />
    </span>
  );
}

function ActionButton({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="shrink-0 rounded-md bg-accent px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-accent-light disabled:opacity-50"
    >
      {children}
    </button>
  );
}
