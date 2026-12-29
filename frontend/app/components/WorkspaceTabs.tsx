"use client";

import { WorkspaceMode } from "../types";
import { MessageSquare, FolderOpen, Network, Compass, ClipboardList, FileCode2, Eye, GitCommit, ShieldCheck } from "lucide-react";

const TABS: { mode: WorkspaceMode; label: string; icon: any; hint: string }[] = [
  { mode: "chat", label: "Chat", icon: MessageSquare, hint: "Ask questions about the code" },
  { mode: "files", label: "Files", icon: FolderOpen, hint: "Browse and search files" },
  { mode: "architecture", label: "Map", icon: Network, hint: "Visual map of the project" },
  { mode: "navigator", label: "Navigator", icon: Compass, hint: "Investigate bugs and flows" },
  { mode: "planner", label: "Planner", icon: ClipboardList, hint: "Plan multi-file changes" },
  { mode: "editor", label: "Editor", icon: FileCode2, hint: "Edit files with a diff preview" },
  { mode: "review", label: "Review", icon: Eye, hint: "AI code review" },
  { mode: "security", label: "Security", icon: ShieldCheck, hint: "Vulnerabilities, secrets and risky dependencies" },
  { mode: "commit", label: "Commit", icon: GitCommit, hint: "Draft and push commits" },
];

type WorkspaceTabsProps = {
  workspaceMode: WorkspaceMode;
  selectedProjectId: string;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
};

export function WorkspaceTabs({ workspaceMode, selectedProjectId, setWorkspaceMode }: WorkspaceTabsProps) {
  return (
    <nav
      className="scrollbar-none flex w-full items-stretch gap-1 overflow-x-auto px-3 sm:px-5"
      aria-label="Workspace tools"
    >
      {TABS.map((tab) => {
        const isActive = workspaceMode === tab.mode;
        const isDisabled = tab.mode !== "chat" && !selectedProjectId;
        const Icon = tab.icon;
        return (
          <button
            key={tab.mode}
            type="button"
            aria-current={isActive ? "page" : undefined}
            title={isDisabled ? "Select a project first" : tab.hint}
            className={`relative flex shrink-0 items-center gap-2 whitespace-nowrap px-3 py-3 text-sm font-medium transition-colors ${
              isActive
                ? "text-ink"
                : isDisabled
                ? "cursor-not-allowed text-textMuted opacity-50"
                : "text-textSecondary hover:text-ink"
            }`}
            onClick={() => setWorkspaceMode(tab.mode)}
            disabled={isDisabled}
          >
            <Icon size={16} className={isActive ? "text-accent" : ""} />
            <span>{tab.label}</span>
            <span
              className={`absolute inset-x-2 -bottom-px h-0.5 rounded-full transition-colors ${
                isActive ? "bg-accent" : "bg-transparent"
              }`}
            />
          </button>
        );
      })}
    </nav>
  );
}
