"use client";

import { FormEvent, useRef, useState } from "react";
import { ChatSession, Project, User, GitHubRepo } from "@/lib/api";
import { CollectedUpload, collectUploadItems, formatBytes } from "@/lib/upload";
import {
  X,
  Plus,
  MessageSquare,
  Pencil,
  RotateCw,
  Trash2,
  Search,
  ChevronDown,
  GitBranch,
  Check,
  FolderOpen,
  FileUp,
  RefreshCw,
  Upload,
  HardDrive,
} from "lucide-react";

type ProjectSidebarProps = {
  filteredProjects: Project[];
  chatsByProject: Record<string, ChatSession[]>;
  selectedProjectId: string;
  selectedChatId: string;
  name: string;
  repoUrl: string;
  projectSearch: string;
  editingChatId: string;
  editingTitle: string;
  loadingProjects: boolean;
  isLoadingChats: boolean;
  busy: boolean;
  pendingAction: string;
  onCreateProject: (event: FormEvent<HTMLFormElement>) => void;
  onCreateChat: () => void;
  onDeleteProject: (projectId: string) => void;
  onReindexProject: (projectId: string) => void;
  onSyncProject: (projectId: string) => void;
  onImportLocal: (name: string, upload: CollectedUpload) => Promise<boolean>;
  onReuploadProject: (projectId: string, upload: CollectedUpload) => void;
  updatesByProject?: Record<string, boolean>;
  onDeleteChat: (chatId: string) => void;
  onRenameChat: (event: FormEvent<HTMLFormElement>, chatId: string) => void;
  onSelectProject: (project: Project) => void;
  onSelectChat: (chatId: string) => void;
  setName: (value: string) => void;
  setRepoUrl: (value: string) => void;
  setProjectSearch: (value: string) => void;
  setEditingChatId: (value: string) => void;
  setEditingTitle: (value: string) => void;
  currentUser?: User | null;
  githubRepos?: GitHubRepo[];
  loadingGithubRepos?: boolean;
  // Responsive sidebar toggles
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  collapsed?: boolean;
};

function statusStyle(status: string) {
  if (status === "indexed") return { dot: "bg-emerald-400", text: "text-emerald-400", label: "Indexed" };
  if (status.includes("failed") || status.includes("interrupted"))
    return { dot: "bg-rose-400", text: "text-rose-400", label: status.replace("_", " ") };
  return { dot: "bg-amber-400 animate-pulse", text: "text-amber-400", label: status.replace("_", " ") };
}

function shortRepo(url: string) {
  if (url.startsWith("local://")) return "Uploaded from this computer";
  return url.replace(/^https?:\/\/(www\.)?github\.com\//, "").replace(/\.git$/, "");
}

function statusLabel(project: Project, fallback: string) {
  const progress = project.index_progress;
  if ((project.status === "indexing" || project.status === "importing") && progress && progress.total > 0) {
    return `${project.status === "importing" ? "Importing" : "Indexing"} ${Math.round((progress.done / progress.total) * 100)}%`;
  }
  return fallback;
}

/** Lets an <input type="file"> pick whole folders (not in React's typings). */
function folderPicker(element: HTMLInputElement | null) {
  element?.setAttribute("webkitdirectory", "");
  element?.setAttribute("directory", "");
}

export function ProjectSidebar({
  filteredProjects,
  chatsByProject,
  selectedProjectId,
  selectedChatId,
  name,
  repoUrl,
  projectSearch,
  editingChatId,
  editingTitle,
  loadingProjects,
  isLoadingChats,
  busy,
  pendingAction,
  onCreateProject,
  onCreateChat,
  onDeleteProject,
  onReindexProject,
  onSyncProject,
  onImportLocal,
  onReuploadProject,
  updatesByProject = {},
  onDeleteChat,
  onRenameChat,
  onSelectProject,
  onSelectChat,
  setName,
  setRepoUrl,
  setProjectSearch,
  setEditingChatId,
  setEditingTitle,
  currentUser,
  githubRepos,
  loadingGithubRepos,
  mobileOpen = false,
  onCloseMobile,
  collapsed = false,
}: ProjectSidebarProps) {
  // The import form starts open only when there is nothing to show yet.
  const [importOpen, setImportOpen] = useState(false);
  const showImport = importOpen || (!loadingProjects && filteredProjects.length === 0 && !projectSearch);
  const [importMode, setImportMode] = useState<"github" | "local">("github");
  const [localName, setLocalName] = useState("");
  const [localUpload, setLocalUpload] = useState<CollectedUpload | null>(null);
  const [reuploadProjectId, setReuploadProjectId] = useState("");
  const reuploadInputRef = useRef<HTMLInputElement>(null);

  function pickLocal(files: FileList | null) {
    if (!files || files.length === 0) return;
    const collected = collectUploadItems(files);
    setLocalUpload(collected);
    if (!localName.trim() && collected.rootName) setLocalName(collected.rootName);
  }

  async function submitLocal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!localUpload || localUpload.items.length === 0) return;
    const started = await onImportLocal(localName.trim() || localUpload.rootName || "Local project", localUpload);
    if (started) {
      setLocalUpload(null);
      setLocalName("");
    }
  }

  return (
    <>
      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[300px] flex-col overflow-hidden border-r border-line bg-brand-sidebar transition-all duration-300 ease-in-out lg:static lg:h-full lg:max-h-full lg:min-h-0 ${
          mobileOpen
            ? "translate-x-0"
            : collapsed
            ? "-translate-x-full lg:w-0 lg:border-r-0"
            : "-translate-x-full lg:translate-x-0"
        }`}
      >
        {/* Brand */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
          <div className="flex items-center gap-2.5">
            <img src="/logo.jpg" alt="RepoMind logo" className="h-8 w-8 rounded-lg object-cover" />
            <div className="leading-tight">
              <h1 className="text-[15px] font-semibold text-ink">RepoMind AI</h1>
              <p className="text-[11px] text-textMuted">Repo-aware coding agent</p>
            </div>
          </div>
          {onCloseMobile && (
            <button
              type="button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-textSecondary hover:bg-surface2 hover:text-ink lg:hidden"
              onClick={onCloseMobile}
              title="Close sidebar"
            >
              <X size={16} />
            </button>
          )}
        </div>

        {/* Import repository */}
        <div className="shrink-0 border-b border-line p-3">
          <button
            type="button"
            className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition ${
              showImport ? "text-ink" : "bg-accent text-white hover:bg-accent-light"
            }`}
            onClick={() => setImportOpen(!showImport)}
            aria-expanded={showImport}
          >
            <span className="flex items-center gap-2">
              <Plus size={16} />
              Import project
            </span>
            <ChevronDown size={15} className={`transition-transform ${showImport ? "rotate-180" : ""}`} />
          </button>

          {showImport && (
            <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-surface2 p-1 text-xs font-medium">
              {(["github", "local"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setImportMode(mode)}
                  className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 transition ${
                    importMode === mode ? "bg-panel text-ink shadow-sm" : "text-textSecondary hover:text-ink"
                  }`}
                  aria-pressed={importMode === mode}
                >
                  {mode === "github" ? <GitBranch size={13} /> : <HardDrive size={13} />}
                  {mode === "github" ? "GitHub" : "From computer"}
                </button>
              ))}
            </div>
          )}

          {showImport && importMode === "local" && (
            <form className="mt-3 space-y-3 px-1 pb-1" onSubmit={submitLocal}>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-dashed border-line-strong px-2 py-3 text-center text-xs text-textSecondary transition hover:border-accent hover:text-ink">
                  <FolderOpen size={18} className="text-accent-text" />
                  Choose folder
                  <input
                    ref={folderPicker}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(event) => {
                      pickLocal(event.target.files);
                      event.target.value = "";
                    }}
                  />
                </label>
                <label className="flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-dashed border-line-strong px-2 py-3 text-center text-xs text-textSecondary transition hover:border-accent hover:text-ink">
                  <FileUp size={18} className="text-accent-text" />
                  Files or .zip
                  <input
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(event) => {
                      pickLocal(event.target.files);
                      event.target.value = "";
                    }}
                  />
                </label>
              </div>

              {localUpload ? (
                <div className="rounded-lg bg-surface2 px-3 py-2 text-xs text-textSecondary">
                  <span className="font-medium text-ink">
                    {localUpload.items.length.toLocaleString()} file{localUpload.items.length === 1 ? "" : "s"}
                  </span>{" "}
                  · {formatBytes(localUpload.totalBytes)}
                  {localUpload.skipped > 0 ? (
                    <span className="block text-textMuted">
                      {localUpload.skipped.toLocaleString()} skipped (node_modules, build output, binaries, files over 5 MB)
                    </span>
                  ) : null}
                </div>
              ) : (
                <p className="text-xs text-textMuted">
                  Pick a code folder, some files, or a .zip. Dependency and build folders are skipped automatically.
                </p>
              )}

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-textSecondary">Display name</span>
                <input
                  className="w-full rounded-lg px-3 py-2 text-sm"
                  placeholder="My project"
                  value={localName}
                  onChange={(event) => setLocalName(event.target.value)}
                />
              </label>
              <button
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent py-2 text-sm font-semibold text-white transition hover:bg-accent-light disabled:opacity-50"
                disabled={busy || !localUpload || localUpload.items.length === 0}
              >
                {pendingAction === "import-local" ? (
                  <>
                    <RotateCw size={14} className="animate-spin" /> Uploading…
                  </>
                ) : (
                  <>
                    <Upload size={14} /> Upload & index
                  </>
                )}
              </button>
            </form>
          )}

          {showImport && importMode === "github" && (
            <form className="mt-3 space-y-3 px-1 pb-1" onSubmit={onCreateProject}>
              {currentUser?.has_github && githubRepos && githubRepos.length > 0 ? (
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-textSecondary">From your GitHub</span>
                  <select
                    className="w-full cursor-pointer rounded-lg px-3 py-2 text-sm"
                    onChange={(event) => {
                      const selectedVal = event.target.value;
                      const selectedRepo = githubRepos.find((r) => r.clone_url === selectedVal);
                      if (selectedRepo) {
                        setRepoUrl(selectedRepo.clone_url);
                        setName(selectedRepo.name);
                      } else {
                        setRepoUrl("");
                        setName("");
                      }
                    }}
                    defaultValue=""
                  >
                    <option value="">Choose a repository…</option>
                    {githubRepos.map((repo) => (
                      <option key={repo.clone_url} value={repo.clone_url}>
                        {repo.full_name}
                        {repo.private ? " (private)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              ) : loadingGithubRepos ? (
                <div className="flex items-center gap-2 text-xs text-textMuted">
                  <RotateCw size={12} className="animate-spin" />
                  Loading your repositories…
                </div>
              ) : null}

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-textSecondary">Repository URL</span>
                <input
                  className="w-full rounded-lg px-3 py-2 text-sm"
                  placeholder="https://github.com/owner/repo"
                  value={repoUrl}
                  onChange={(event) => setRepoUrl(event.target.value)}
                  required
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-textSecondary">Display name</span>
                <input
                  className="w-full rounded-lg px-3 py-2 text-sm"
                  placeholder="My project"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                />
              </label>
              <button
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent py-2 text-sm font-semibold text-white transition hover:bg-accent-light disabled:opacity-50"
                disabled={busy}
              >
                {pendingAction === "import" ? (
                  <>
                    <RotateCw size={14} className="animate-spin" /> Cloning & indexing…
                  </>
                ) : (
                  "Clone & index"
                )}
              </button>
            </form>
          )}
        </div>

        {/* Projects */}
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between px-4 pb-2 pt-4">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-textMuted">Projects</h2>
            {filteredProjects.length > 0 && (
              <span className="rounded-full bg-surface2 px-2 py-0.5 text-[11px] font-medium text-textSecondary">
                {filteredProjects.length}
              </span>
            )}
          </div>

          <div className="relative px-3">
            <Search size={14} className="pointer-events-none absolute left-6 top-1/2 -translate-y-1/2 text-textMuted" />
            <input
              className="w-full rounded-lg py-1.5 pl-8 pr-3 text-sm"
              placeholder="Filter projects"
              value={projectSearch}
              onChange={(event) => setProjectSearch(event.target.value)}
            />
          </div>

          <div className="mt-3 flex-1 space-y-1 overflow-y-auto px-2 pb-4">
            {loadingProjects ? (
              <div className="space-y-2 px-1">
                <div className="h-14 animate-pulse rounded-lg bg-surface2" />
                <div className="h-14 animate-pulse rounded-lg bg-surface2" />
              </div>
            ) : null}

            {filteredProjects.map((project) => {
              const isSelected = selectedProjectId === project.id;
              const status = statusStyle(project.status);
              const isBusyProject = project.status === "importing" || project.status === "indexing";
              const isLocal = project.source === "local";
              const hasUpdates = Boolean(updatesByProject[project.id]) && !isBusyProject;
              const chats = chatsByProject[project.id] ?? [];
              return (
                <div key={project.id}>
                  {/* Project row */}
                  <div
                    className={`group/project relative rounded-lg transition ${
                      isSelected ? "bg-surface2" : "hover:bg-surface2/60"
                    }`}
                  >
                    {isSelected && <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-accent" />}
                    <button
                      type="button"
                      className="w-full min-w-0 px-3 py-2.5 pr-24 text-left"
                      onClick={() => {
                        onSelectProject(project);
                        if (onCloseMobile) onCloseMobile();
                      }}
                    >
                      <div className="flex items-center gap-2">
                        {isLocal ? (
                          <HardDrive size={14} className={`shrink-0 ${isSelected ? "text-accent" : "text-textMuted"}`} />
                        ) : (
                          <GitBranch size={14} className={`shrink-0 ${isSelected ? "text-accent" : "text-textMuted"}`} />
                        )}
                        <span className="truncate text-sm font-medium text-ink">{project.name}</span>
                        {hasUpdates ? (
                          <span
                            className="ml-auto h-2 w-2 shrink-0 rounded-full bg-accent"
                            title="New commits on GitHub"
                          />
                        ) : null}
                      </div>
                      <div className="mt-1 flex items-center gap-2 pl-[22px] text-xs">
                        <span className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap capitalize ${status.text}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
                          {statusLabel(project, status.label)}
                        </span>
                        <span className="truncate text-textMuted">{shortRepo(project.repo_url)}</span>
                      </div>
                    </button>

                    {/* Row actions */}
                    <div className="absolute right-2 top-2 flex items-center gap-0.5 opacity-100 transition-opacity focus-within:opacity-100 lg:opacity-0 lg:group-hover/project:opacity-100">
                      {isLocal ? (
                        <button
                          type="button"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-textSecondary transition hover:bg-surface3 hover:text-ink disabled:opacity-40"
                          onClick={() => {
                            setReuploadProjectId(project.id);
                            reuploadInputRef.current?.click();
                          }}
                          disabled={busy || isBusyProject}
                          title="Upload a newer copy of the folder"
                        >
                          <Upload size={13} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition hover:bg-surface3 hover:text-ink disabled:opacity-40 ${
                            hasUpdates ? "text-accent-text" : "text-textSecondary"
                          }`}
                          onClick={() => onSyncProject(project.id)}
                          disabled={busy || isBusyProject}
                          title={hasUpdates ? "New commits on GitHub: sync now" : "Sync with GitHub"}
                        >
                          <RefreshCw size={13} className={pendingAction === "sync" && isSelected ? "animate-spin" : ""} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-textSecondary transition hover:bg-surface3 hover:text-ink disabled:opacity-40"
                        onClick={() => onReindexProject(project.id)}
                        disabled={busy || isBusyProject}
                        title="Re-index from scratch"
                      >
                        <RotateCw size={13} className={pendingAction === "reindex-project" ? "animate-spin" : ""} />
                      </button>
                      <button
                        type="button"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-textSecondary transition hover:bg-rose-dim hover:text-rose-400 disabled:opacity-40"
                        onClick={() => onDeleteProject(project.id)}
                        disabled={busy}
                        title="Delete project"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Chats of the selected project */}
                  {isSelected && (
                    <div className="mb-2 ml-[22px] mt-1 space-y-0.5 border-l border-line pl-2">
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm font-medium text-accent transition hover:bg-accent-dim disabled:opacity-50"
                        onClick={onCreateChat}
                        disabled={busy}
                      >
                        <Plus size={14} />
                        {pendingAction === "new-chat" ? "Creating chat…" : "New chat"}
                      </button>

                      {isLoadingChats ? (
                        <div className="px-2 py-1.5 text-xs text-textMuted">Loading chats…</div>
                      ) : null}

                      {!isLoadingChats && chats.length === 0 ? (
                        <div className="px-2 py-1.5 text-xs text-textMuted">No chats yet.</div>
                      ) : null}

                      {chats.map((chat) => {
                        const isActiveChat = selectedChatId === chat.id;
                        return (
                          <div
                            key={chat.id}
                            className={`group flex items-center gap-0.5 rounded-md transition ${
                              isActiveChat ? "bg-accent-dim" : "hover:bg-surface2"
                            }`}
                          >
                            {editingChatId === chat.id ? (
                              <form
                                className="flex min-w-0 flex-1 items-center gap-1 p-1"
                                onSubmit={(event) => onRenameChat(event, chat.id)}
                              >
                                <input
                                  className="min-w-0 flex-1 rounded-md px-2 py-1 text-sm"
                                  value={editingTitle}
                                  onChange={(event) => setEditingTitle(event.target.value)}
                                  autoFocus
                                />
                                <button
                                  type="submit"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-accent text-white hover:bg-accent-light"
                                  disabled={busy}
                                  title="Save"
                                >
                                  <Check size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-textSecondary hover:bg-surface3 hover:text-ink"
                                  onClick={() => {
                                    setEditingChatId("");
                                    setEditingTitle("");
                                  }}
                                  title="Cancel"
                                >
                                  <X size={13} />
                                </button>
                              </form>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className={`flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm ${
                                    isActiveChat ? "font-medium text-ink" : "text-textSecondary hover:text-ink"
                                  }`}
                                  onClick={() => {
                                    onSelectChat(chat.id);
                                    if (onCloseMobile) onCloseMobile();
                                  }}
                                >
                                  <MessageSquare size={13} className={`shrink-0 ${isActiveChat ? "text-accent" : "text-textMuted"}`} />
                                  <span className="truncate">{chat.title}</span>
                                </button>
                                <button
                                  type="button"
                                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-textMuted opacity-100 transition hover:bg-surface3 hover:text-ink lg:opacity-0 lg:group-hover:opacity-100"
                                  onClick={() => {
                                    setEditingChatId(chat.id);
                                    setEditingTitle(chat.title);
                                  }}
                                  title="Rename chat"
                                >
                                  <Pencil size={12} />
                                </button>
                                <button
                                  type="button"
                                  className="mr-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-textMuted opacity-100 transition hover:bg-rose-dim hover:text-rose-400 lg:opacity-0 lg:group-hover:opacity-100"
                                  onClick={() => onDeleteChat(chat.id)}
                                  title="Delete chat"
                                  disabled={busy}
                                >
                                  <Trash2 size={12} />
                                </button>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            {!loadingProjects && filteredProjects.length === 0 ? (
              <div className="mx-1 rounded-lg border border-dashed border-line px-4 py-6 text-center">
                <p className="text-sm font-medium text-textSecondary">
                  {projectSearch ? "No matching projects" : "No projects yet"}
                </p>
                <p className="mt-1 text-xs text-textMuted">
                  {projectSearch ? "Try a different filter." : "Import a GitHub repository or a folder from your computer above."}
                </p>
              </div>
            ) : null}
          </div>

          {/* Shared picker for re-uploading a local project */}
          <input
            ref={(element) => {
              reuploadInputRef.current = element;
              folderPicker(element);
            }}
            type="file"
            multiple
            className="hidden"
            onChange={(event) => {
              const files = event.target.files;
              if (files && files.length > 0 && reuploadProjectId) {
                onReuploadProject(reuploadProjectId, collectUploadItems(files));
              }
              event.target.value = "";
              setReuploadProjectId("");
            }}
          />
        </div>
      </aside>
    </>
  );
}
