"use client";

import { FormEvent, RefObject, useState } from "react";
import {
  ArrowUp,
  BookOpen,
  Bug,
  Check,
  ChevronDown,
  Compass,
  Copy,
  CornerDownLeft,
  ExternalLink,
  FileText,
  FolderTree,
  Globe,
  X,
} from "lucide-react";
import { CommitAssistantPreview, CreatedCommit, EditChangeSet, Project } from "@/lib/api";
import { ChatMessage, WorkspaceMode } from "../types";
import { AnswerContent } from "./AnswerContent";

type ChatViewProps = {
  selectedProject: Project | undefined;
  selectedChat: { title: string } | undefined;
  selectedProjectId: string;
  currentMessages: ChatMessage[];
  pendingQuestion: string;
  pendingAction: string;
  message: string;
  responseLanguage: string;
  busy: boolean;
  isLoadingMessages: boolean;
  activeEditChangeSet: EditChangeSet | null;
  plannerChangeSetId: string;
  commitPreview: CommitAssistantPreview | null;
  createdCommit: CreatedCommit | null;
  messagesEndRef: RefObject<HTMLDivElement | null>;
  setMessage: (value: string) => void;
  setResponseLanguage: (value: string) => void;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  onChat: (event: FormEvent<HTMLFormElement>) => void;
  onApproveEdit: () => void;
  onRejectEdit: () => void;
  onApproveReview: () => void;
  onSkipReview: () => void;
  onCreateCommit: () => void;
  onConnectGitHub: () => void;
  onOpenFile: (path: string) => void;
};

export function ChatView({
  selectedProject,
  selectedChat,
  selectedProjectId,
  currentMessages,
  pendingQuestion,
  pendingAction,
  message,
  responseLanguage,
  busy,
  isLoadingMessages,
  activeEditChangeSet,
  plannerChangeSetId,
  commitPreview,
  createdCommit,
  messagesEndRef,
  setMessage,
  setResponseLanguage,
  setWorkspaceMode,
  onChat,
  onApproveEdit,
  onRejectEdit,
  onApproveReview,
  onSkipReview,
  onCreateCommit,
  onConnectGitHub,
  onOpenFile,
}: ChatViewProps) {
  const projectStatus = selectedProject?.status ?? "";
  const isProjectBusy = projectStatus === "importing" || projectStatus === "indexing";
  const isProjectFailed = projectStatus.endsWith("_failed") || projectStatus.endsWith("_interrupted");
  const canAsk = Boolean(selectedProjectId) && !isProjectBusy && !isProjectFailed;
  const placeholder = !selectedProject
    ? "Select a project in the sidebar first..."
    : isProjectBusy
      ? "Please wait, indexing this repository..."
      : isProjectFailed
        ? "Fix or re-index this repository to unlock chat..."
        : "Ask anything about the codebase (e.g. 'Where is auth handled?')...";

  return (
    <>
      <div className="-mx-3 min-h-0 flex-1 overflow-y-auto px-3 sm:-mx-6 sm:px-6">
        <div className="mx-auto w-full max-w-3xl py-6 sm:py-8">
          {isLoadingMessages ? (
            <div className="space-y-8">
              <div className="ml-auto h-10 w-2/5 animate-pulse rounded-2xl bg-surface2" />
              <div className="flex gap-3">
                <div className="h-8 w-8 shrink-0 animate-pulse rounded-lg bg-surface2" />
                <div className="flex-1 space-y-2.5">
                  <div className="h-3 w-24 animate-pulse rounded bg-surface2" />
                  <div className="h-4 w-full animate-pulse rounded bg-surface2" />
                  <div className="h-4 w-5/6 animate-pulse rounded bg-surface2" />
                  <div className="h-4 w-2/3 animate-pulse rounded bg-surface2" />
                </div>
              </div>
            </div>
          ) : currentMessages.length > 0 || pendingQuestion ? (
            <div className="space-y-10">
              {currentMessages.map((item) => (
                <article key={item.id} className="space-y-4">
                  <UserMessage text={item.question} time={item.createdAt} />

                  <AssistantMessage agent={item.routedAgent} time={item.createdAt}>
                    <div className="text-[15px] leading-relaxed">
                      <AnswerContent answer={item.answer} onOpenFile={onOpenFile} />
                    </div>

                    {item.actionChangeSetId && activeEditChangeSet?.id === item.actionChangeSetId ? (
                      <AgentActionPanel
                        changeSet={activeEditChangeSet}
                        isPlannerChangeSet={plannerChangeSetId === item.actionChangeSetId}
                        busy={busy}
                        pendingAction={pendingAction}
                        onApproveEdit={onApproveEdit}
                        onRejectEdit={onRejectEdit}
                        onApproveReview={onApproveReview}
                        onSkipReview={onSkipReview}
                        commitPreview={commitPreview}
                        createdCommit={createdCommit}
                        onCreateCommit={onCreateCommit}
                        onOpenPlanner={() => setWorkspaceMode("planner")}
                      />
                    ) : null}

                    {!item.actionChangeSetId && item.needsWriteAccess ? (
                      <WriteAccessPanel busy={busy} onConnectGitHub={onConnectGitHub} />
                    ) : null}

                    {!item.actionChangeSetId &&
                    item.agentStatus === "redirect_required" &&
                    item.suggestedWorkspaceMode === "editor" ? (
                      <EditorRedirectPanel path={item.suggestedPath} busy={busy} onOpenEditor={() => setWorkspaceMode("editor")} />
                    ) : null}

                    {!item.actionChangeSetId &&
                    item.agentStatus === "redirect_required" &&
                    item.suggestedWorkspaceMode === "architecture" ? (
                      <ArchitectureRedirectPanel busy={busy} onOpenArchitecture={() => setWorkspaceMode("architecture")} />
                    ) : null}

                    {item.sources.length > 0 ? <Sources id={item.id} sources={item.sources} onOpenFile={onOpenFile} /> : null}

                    <MessageActions
                      answer={item.answer}
                      canReuse={canAsk && !busy}
                      onReuse={() => setMessage(item.question)}
                    />
                  </AssistantMessage>
                </article>
              ))}

              {/* Waiting for an answer */}
              {pendingQuestion ? (
                <article className="space-y-4">
                  <UserMessage text={pendingQuestion} time="just now" />
                  <AssistantMessage>
                    <div className="flex items-center gap-3 rounded-xl border border-line bg-panel px-4 py-3 text-sm text-textSecondary">
                      <span className="flex gap-1" aria-hidden>
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-accent [animation-delay:-0.3s]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-accent [animation-delay:-0.15s]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-accent" />
                      </span>
                      Searching the code and writing an answer…
                    </div>
                  </AssistantMessage>
                </article>
              ) : null}
              <div ref={messagesEndRef} />
            </div>
          ) : (
            /* Empty state */
            <div className="flex min-h-[55vh] flex-col justify-center">
              <div className="flex items-center gap-3">
                <img src="/logo.jpg" alt="" className="h-10 w-10 rounded-xl object-cover" />
                <div className="min-w-0">
                  <p className="truncate text-xs text-textMuted">{selectedProject ? selectedProject.name : "RepoMind"}</p>
                  <h3 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                    {selectedProject
                      ? selectedChat
                        ? "What would you like to know?"
                        : "Start a new chat"
                      : "Bring in a repository to begin"}
                  </h3>
                </div>
              </div>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-textSecondary">
                {selectedProject
                  ? selectedChat
                    ? "Ask in plain language. Every answer points to the files and lines it is based on, and any code change is shown as a diff for you to approve first."
                    : "Click “New chat” under the project in the sidebar."
                  : "Import a GitHub repository or a local folder from the sidebar, then ask questions about its code."}
              </p>
              {selectedProject && selectedChat && canAsk ? (
                <div className="mt-7 grid gap-2.5 sm:grid-cols-2">
                  {SUGGESTIONS.map((suggestion) => {
                    const Icon = suggestion.icon;
                    return (
                      <button
                        key={suggestion.text}
                        type="button"
                        className="group flex items-start gap-3 rounded-xl border border-line bg-panel p-3.5 text-left transition hover:border-line-strong hover:bg-surface2"
                        onClick={() => setMessage(suggestion.text)}
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface2 text-textSecondary transition group-hover:bg-accent-dim group-hover:text-accent-text">
                          <Icon size={16} />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-ink">{suggestion.text}</span>
                          <span className="mt-0.5 block text-xs leading-snug text-textMuted">{suggestion.hint}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* Composer */}
      <form className="mx-auto w-full max-w-3xl shrink-0 pb-2 pt-2" onSubmit={onChat}>
        <div
          className={`rounded-2xl border bg-panel shadow-[0_1px_2px_rgba(0,0,0,0.12)] transition focus-within:border-accent/70 focus-within:shadow-[0_0_0_3px_var(--color-accent-dim)] ${
            canAsk ? "border-line-strong" : "border-line opacity-80"
          }`}
        >
          <textarea
            className="field-bare block max-h-60 min-h-[56px] w-full resize-none px-4 pt-3.5 text-[15px] leading-relaxed"
            rows={2}
            placeholder={placeholder}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            disabled={!canAsk || busy}
            required
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5">
            <label
              className="flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs text-textSecondary transition hover:border-line-strong hover:text-ink"
              title="Language for the answer"
            >
              <Globe size={13} className="text-textMuted" />
              <select
                className="field-bare cursor-pointer text-xs"
                value={responseLanguage}
                onChange={(event) => setResponseLanguage(event.target.value)}
              >
                <option value="auto">Auto language</option>
                <option value="en">English</option>
                <option value="hi">Hindi</option>
                <option value="bn">Bengali</option>
                <option value="ta">Tamil</option>
                <option value="te">Telugu</option>
                <option value="mr">Marathi</option>
                <option value="gu">Gujarati</option>
                <option value="es">Spanish</option>
                <option value="fr">French</option>
                <option value="de">German</option>
                <option value="pt">Portuguese</option>
                <option value="ar">Arabic</option>
                <option value="zh">Chinese</option>
                <option value="ja">Japanese</option>
                <option value="ko">Korean</option>
              </select>
            </label>
            <div className="flex items-center gap-3">
              <span className="hidden text-[11px] text-textMuted sm:inline">
                {isProjectBusy ? (
                  "Indexing…"
                ) : isProjectFailed ? (
                  "Re-index needed"
                ) : (
                  <>
                    <Kbd>Enter</Kbd> to send · <Kbd>Shift</Kbd> + <Kbd>Enter</Kbd> for a new line
                  </>
                )}
              </span>
              <button
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-white transition hover:bg-accent-light disabled:cursor-not-allowed disabled:bg-surface3 disabled:text-textMuted"
                disabled={busy || !canAsk || !message.trim()}
                type="submit"
                title="Send (Enter)"
                aria-label="Send"
              >
                {pendingAction === "ask" ? (
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                ) : (
                  <ArrowUp size={17} />
                )}
              </button>
            </div>
          </div>
        </div>
        <p className="mt-2 text-center text-[11px] text-textMuted">
          {isProjectBusy
            ? "Indexing this repository. Chat unlocks when it finishes."
            : isProjectFailed
              ? "Indexing failed. Use the re-index button on the project in the sidebar."
              : "Answers come from the indexed code. Check important ones against the cited files."}
        </p>
      </form>
    </>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded border border-line bg-surface2 px-1 py-px font-mono text-[10px] text-textSecondary">{children}</kbd>
  );
}

function UserMessage({ text, time }: { text: string; time: string }) {
  return (
    <div className="flex flex-col items-end">
      <div className="max-w-[85%] rounded-2xl rounded-br-md border border-accent/25 bg-accent-dim px-4 py-2.5">
        <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink">{text}</p>
      </div>
      <p className="mt-1 pr-1 text-[11px] text-textMuted">You · {time}</p>
    </div>
  );
}

function AssistantMessage({
  agent,
  time,
  children,
}: {
  agent?: string | null;
  time?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-3">
      <img src="/logo.jpg" alt="" className="mt-0.5 h-8 w-8 shrink-0 rounded-lg object-cover" />
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="font-semibold text-ink">RepoMind</span>
          {agent ? (
            <span className="rounded-md bg-surface2 px-1.5 py-0.5 text-[11px] capitalize text-textSecondary">
              {agent.replace(/_/g, " ")}
            </span>
          ) : null}
          {time ? <span className="text-textMuted">{time}</span> : null}
        </div>
        {children}
      </div>
    </div>
  );
}

function MessageActions({ answer, canReuse, onReuse }: { answer: string; canReuse: boolean; onReuse: () => void }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(answer);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="mt-3 flex items-center gap-1 text-xs text-textMuted">
      <button
        type="button"
        onClick={copy}
        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 transition hover:bg-surface2 hover:text-ink"
        title="Copy the answer as Markdown"
      >
        {copied ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
        {copied ? "Copied" : "Copy"}
      </button>
      <button
        type="button"
        onClick={onReuse}
        disabled={!canReuse}
        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 transition hover:bg-surface2 hover:text-ink disabled:pointer-events-none disabled:opacity-40"
        title="Put this question back in the box to edit or ask again"
      >
        <CornerDownLeft size={13} />
        Edit question
      </button>
    </div>
  );
}

type Source = ChatMessage["sources"][number];

function Sources({ id, sources, onOpenFile }: { id: string; sources: Source[]; onOpenFile: (path: string) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const shown = sources[open ?? -1];
  return (
    <div className="mt-5 overflow-hidden rounded-xl border border-line">
      <div className="flex items-center justify-between border-b border-line bg-brand-sidebar px-3.5 py-2">
        <span className="flex items-center gap-1.5 text-xs font-medium text-textSecondary">
          <FileText size={13} />
          Based on {sources.length} code excerpt{sources.length === 1 ? "" : "s"}
        </span>
        <span className="text-[11px] text-textMuted">Click one to preview</span>
      </div>
      <ul className="divide-y divide-line">
        {sources.map((source, index) => {
          const parts = source.file_path.split("/");
          const name = parts.pop();
          const folder = parts.join("/");
          const isOpen = open === index;
          return (
            <li key={`${id}:${source.file_path}:${source.start_line}:${index}`}>
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : index)}
                className={`flex w-full items-center gap-3 px-3.5 py-2 text-left transition ${isOpen ? "bg-surface2" : "hover:bg-surface2/60"}`}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-surface2 font-mono text-[10px] text-textMuted">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-xs">
                  <span className="text-ink">{name}</span>
                  {folder ? <span className="text-textMuted"> · {folder}</span> : null}
                </span>
                <span className="shrink-0 font-mono text-[11px] text-textMuted">
                  lines {source.start_line}–{source.end_line}
                </span>
                <ChevronDown size={14} className={`shrink-0 text-textMuted transition ${isOpen ? "rotate-180" : ""}`} />
              </button>
              {isOpen && shown ? (
                <div className="border-t border-line bg-brand-sidebar">
                  <pre className="max-h-72 overflow-auto py-2 font-mono text-xs leading-5">
                    {shown.content.split("\n").map((line, lineIndex) => (
                      <div key={lineIndex} className="flex px-3.5">
                        <span className="mr-4 w-8 shrink-0 select-none text-right text-textMuted">
                          {shown.start_line + lineIndex}
                        </span>
                        <span className="whitespace-pre-wrap break-words text-textSecondary">{line || " "}</span>
                      </div>
                    ))}
                  </pre>
                  <div className="flex justify-end border-t border-line px-3 py-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenFile(shown.file_path)}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-textSecondary transition hover:bg-surface3 hover:text-ink"
                    >
                      <ExternalLink size={12} />
                      Open file
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const SUGGESTIONS = [
  { text: "Give me an overview of this repo", hint: "What it does and how it is put together", icon: BookOpen },
  { text: "Where is the main entry point?", hint: "Find where the app starts running", icon: Compass },
  { text: "How is the project structured?", hint: "Folders, modules and how they connect", icon: FolderTree },
  { text: "Find possible bugs", hint: "Look for mistakes and risky code", icon: Bug },
];

type WriteAccessPanelProps = {
  busy: boolean;
  onConnectGitHub: () => void;
};

function WriteAccessPanel({ busy, onConnectGitHub }: WriteAccessPanelProps) {
  return (
    <div className="mt-5 rounded-md border border-line border-l-2 border-l-amber-500 bg-panel p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-ink">GitHub write access needed</p>
          <p className="mt-1 text-xs leading-relaxed text-textSecondary">
            To apply edits to this repository, connect your GitHub account with write access.
          </p>
        </div>
        <button
          type="button"
          className="inline-flex items-center justify-center gap-2 rounded-md border border-line-strong px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface2 transition disabled:opacity-50"
          onClick={onConnectGitHub}
          disabled={busy}
        >
          <ExternalLink size={14} />
          Connect GitHub
        </button>
      </div>
    </div>
  );
}

type ArchitectureRedirectPanelProps = {
  busy: boolean;
  onOpenArchitecture: () => void;
};

function ArchitectureRedirectPanel({ busy, onOpenArchitecture }: ArchitectureRedirectPanelProps) {
  return (
    <div className="mt-5 rounded-md border border-line border-l-2 border-l-accent bg-panel p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-ink">The project map is ready</p>
          <p className="mt-1 text-xs leading-relaxed text-textSecondary">
            See how the folders, modules and dependencies fit together.
          </p>
        </div>
        <button
          type="button"
          className="inline-flex items-center justify-center gap-2 rounded-md border border-line-strong px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface2 transition disabled:opacity-50"
          onClick={onOpenArchitecture}
          disabled={busy}
        >
          <ExternalLink size={14} />
          Open map
        </button>
      </div>
    </div>
  );
}

type EditorRedirectPanelProps = {
  path?: string | null;
  busy: boolean;
  onOpenEditor: () => void;
};

function EditorRedirectPanel({ path, busy, onOpenEditor }: EditorRedirectPanelProps) {
  return (
    <div className="mt-5 rounded-md border border-line bg-panel p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-ink">Edit this in the editor</p>
          <p className="mt-1 text-xs leading-relaxed text-textSecondary">
            {path
              ? `Open ${path} in the editor to make the change yourself.`
              : "Open the editor to pick a file and change it yourself."}
          </p>
        </div>
        <button
          type="button"
          className="inline-flex items-center justify-center gap-2 rounded-md border border-line-strong px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface2 transition disabled:opacity-50"
          onClick={onOpenEditor}
          disabled={busy}
        >
          <ExternalLink size={14} />
          Open editor
        </button>
      </div>
    </div>
  );
}

type AgentActionPanelProps = {
  changeSet: EditChangeSet;
  isPlannerChangeSet: boolean;
  busy: boolean;
  pendingAction: string;
  onApproveEdit: () => void;
  onRejectEdit: () => void;
  onApproveReview: () => void;
  onSkipReview: () => void;
  commitPreview: CommitAssistantPreview | null;
  createdCommit: CreatedCommit | null;
  onCreateCommit: () => void;
  onOpenPlanner: () => void;
};

function AgentActionPanel({
  changeSet,
  isPlannerChangeSet,
  busy,
  pendingAction,
  onApproveEdit,
  onRejectEdit,
  onApproveReview,
  onSkipReview,
  commitPreview,
  createdCommit,
  onCreateCommit,
  onOpenPlanner,
}: AgentActionPanelProps) {
  return (
    <div className="mt-5 space-y-4 rounded-md border border-line border-l-2 border-l-accent bg-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-ink">Proposed changes</p>
          <p className="text-xs text-textSecondary">
            Nothing is written until you approve. Check the diff first.
          </p>
        </div>
        <span className="font-mono text-[11px] text-textMuted">
          {changeSet.status.replace("_", " ")}
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {changeSet.files.map((file) => (
          <span
            key={file}
            className="rounded border border-line px-1.5 py-0.5 font-mono text-[11px] text-textSecondary"
          >
            {file}
          </span>
        ))}
      </div>

      <details className="overflow-hidden rounded-md border border-line">
        <summary className="cursor-pointer px-3 py-1.5 text-xs text-textSecondary hover:text-ink transition">
          Show diff
        </summary>
        <pre className="max-h-80 overflow-auto border-t border-line bg-brand-sidebar p-3 font-mono text-[11px] leading-relaxed text-textPrimary">
          <code>{changeSet.diff || "No changes registered in the diff."}</code>
        </pre>
      </details>

      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          className="inline-flex items-center justify-center gap-1.5 rounded-md border border-line-strong px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface2 transition disabled:opacity-50"
          onClick={onOpenPlanner}
          disabled={busy}
        >
          <ExternalLink size={13} />
          Open in Planner
        </button>

        {changeSet.status === "pending" && (
          <>
            <button
              type="button"
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-light transition disabled:opacity-50"
              onClick={onApproveEdit}
              disabled={busy || !isPlannerChangeSet}
            >
              <Check size={13} />
              {pendingAction === "planner-automation" ? "Applying…" : "Apply changes"}
            </button>
            <button
              type="button"
              className="inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-dim transition disabled:opacity-50"
              onClick={onRejectEdit}
              disabled={busy}
            >
              <X size={13} />
              {pendingAction === "edit-reject" ? "Discarding…" : "Discard"}
            </button>
          </>
        )}

        {changeSet.status === "applied" && (
          <>
            <button
              type="button"
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-light transition disabled:opacity-50"
              onClick={onApproveReview}
              disabled={busy || !isPlannerChangeSet}
            >
              <Check size={13} />
              {pendingAction === "planner-review" ? "Reviewing…" : "Review changes"}
            </button>
            <button
              type="button"
              className="rounded-md px-3 py-1.5 text-xs font-medium text-textSecondary hover:bg-surface2 hover:text-ink transition disabled:opacity-50"
              onClick={onSkipReview}
              disabled={busy}
            >
              Skip review
            </button>
          </>
        )}
      </div>

      {changeSet.status === "applied" && commitPreview?.has_changes && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
            <div>
              <p className="text-xs font-medium text-ink">Commit message</p>
              <p className="text-[10px] text-textMuted">
                Pushes changes directly to GitHub remote repository.
              </p>
            </div>
            {createdCommit && (
              <span className="font-mono text-[11px] text-emerald-500">
                Pushed {createdCommit.commit_hash.slice(0, 7)}
              </span>
            )}
          </div>
          <div className="rounded border border-line bg-brand-sidebar p-2 font-mono text-[11px] leading-relaxed text-textPrimary whitespace-pre-wrap">
            {commitPreview.commit_message || "No commit message drafted."}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-light transition disabled:opacity-50"
              onClick={onCreateCommit}
              disabled={busy || Boolean(createdCommit) || !commitPreview.commit_message.trim()}
            >
              {pendingAction === "create-commit" ? "Pushing…" : createdCommit ? "Pushed" : "Commit and push"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

