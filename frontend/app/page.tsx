"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import {
  CodeSearchResult,
  ChatSession,
  CommitAssistantPreview,
  CreatedCommit,
  EditChangeSet,
  FileEditOperation,
  FileContent,
  FileEntry,
  Project,
  applyEditChangeSet,
  createCommit,
  createChangePlan,
  createChatSession,
  createEditChangeSet,
  createProject,
  deleteChatSession,
  deleteProject,
  getProjectGitDiff,
  investigateCodebase,
  listChatMessages,
  listChatSessions,
  listProjectFiles,
  listProjects,
  readProjectFile,
  rejectEditChangeSet,
  reindexProject,
  previewCommitAssistant,
  renameChatSession,
  rollbackEditChangeSet,
  searchProjectCode,
  sendMessage,
  reviewCodeChanges,
  startGitHubProjectAuth,
  User,
  getProfile,
  githubLoginUser,
  linkGitHubUser,
  GitHubRepo,
  listGitHubRepos,
  SyncConflictError,
  UploadProgress,
  checkProjectUpdates,
  createLocalProject,
  startLocalReupload,
  syncProject,
  uploadLocalFiles,
} from "@/lib/api";
import type { CollectedUpload } from "@/lib/upload";
import { Sun, Moon, ChevronUp, ChevronDown, PanelLeftClose, PanelLeft, Loader2, Settings } from "lucide-react";

import { ChatView } from "./components/ChatView";
import { ArchitectureView } from "./components/ArchitectureView";
import { CommitView } from "./components/CommitView";
import { EditorView } from "./components/EditorView";
import { FilesView } from "./components/FilesView";
import { NavigatorView } from "./components/NavigatorView";
import { PlannerView } from "./components/PlannerView";
import { ProjectSidebar } from "./components/ProjectSidebar";
import { ProjectStatusBar } from "./components/ProjectStatusBar";
import { ReviewView } from "./components/ReviewView";
import { SecurityView } from "./components/SecurityView";
import { WorkspaceTabs } from "./components/WorkspaceTabs";
import AuthView from "./components/AuthView";
import SettingsModal from "./components/SettingsModal";
import { ChatMessage, WorkspaceMode } from "./types";
import { isDocumentationRequest, titleFromQuestion, toChatMessage } from "./utils";

const GithubIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg
    viewBox="0 0 24 24"
    width="14"
    height="14"
    stroke="currentColor"
    strokeWidth="2.5"
    fill="none"
    strokeLinecap="round"
    strokeLinejoin="round"
    {...props}
  >
    <path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22" />
  </svg>
);

export default function Home() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [selectedChatId, setSelectedChatId] = useState("");
  const [name, setName] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [message, setMessage] = useState("");
  const [responseLanguage, setResponseLanguage] = useState("auto");
  const [chatsByProject, setChatsByProject] = useState<Record<string, ChatSession[]>>({});
  const [messagesByChat, setMessagesByChat] = useState<Record<string, ChatMessage[]>>({});
  const [projectSearch, setProjectSearch] = useState("");
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("chat");
  const [investigationMode, setInvestigationMode] = useState<"navigator" | "bug">("navigator");
  const [investigationPrompt, setInvestigationPrompt] = useState("");
  const [plannerPrompt, setPlannerPrompt] = useState("");
  const [reviewPrompt, setReviewPrompt] = useState("");
  const [commitContext, setCommitContext] = useState("");
  const [commitPreview, setCommitPreview] = useState<CommitAssistantPreview | null>(null);
  const [createdCommit, setCreatedCommit] = useState<CreatedCommit | null>(null);
  const [editAction, setEditAction] = useState<FileEditOperation["action"]>("edit");
  const [editFilePath, setEditFilePath] = useState("");
  const [editContent, setEditContent] = useState("");
  const [activeEditChangeSet, setActiveEditChangeSet] = useState<EditChangeSet | null>(null);
  const [plannerChangeSetId, setPlannerChangeSetId] = useState("");
  const [plannerAutomationPrompt, setPlannerAutomationPrompt] = useState("");
  const [plannerAutomationChatId, setPlannerAutomationChatId] = useState("");
  const [plannerAutomationStatus, setPlannerAutomationStatus] = useState("");
  const [reviewSuggestionFiles, setReviewSuggestionFiles] = useState<string[]>([]);
  const [reviewSuggestionChangeSetId, setReviewSuggestionChangeSetId] = useState("");
  const [filesByProject, setFilesByProject] = useState<Record<string, FileEntry[]>>({});
  const [selectedFilePath, setSelectedFilePath] = useState("");
  const [fileContentsByKey, setFileContentsByKey] = useState<Record<string, FileContent>>({});
  const [fileFilter, setFileFilter] = useState("");
  const [codeSearch, setCodeSearch] = useState("");
  const [searchResults, setSearchResults] = useState<CodeSearchResult[]>([]);
  const [gitDiff, setGitDiff] = useState("");
  const [editingChatId, setEditingChatId] = useState("");
  const [editingTitle, setEditingTitle] = useState("");
  const [pendingAction, setPendingAction] = useState("");
  const [pendingQuestion, setPendingQuestion] = useState("");
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingChatsProjectId, setLoadingChatsProjectId] = useState("");
  const [loadingMessagesChatId, setLoadingMessagesChatId] = useState("");
  const [loadingFilesProjectId, setLoadingFilesProjectId] = useState("");
  const [loadingFilePath, setLoadingFilePath] = useState("");
  const [loadingEditFilePath, setLoadingEditFilePath] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null);
  const [updatesByProject, setUpdatesByProject] = useState<Record<string, boolean>>({});
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [githubRepos, setGithubRepos] = useState<GitHubRepo[]>([]);
  const [loadingGithubRepos, setLoadingGithubRepos] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const projectsRef = useRef<Project[]>([]);
  projectsRef.current = projects;

  const selectedProject = projects.find((project) => project.id === selectedProjectId);
  const isActualWriteEnabled = selectedProject?.access_mode === "write_enabled" || !!currentUser?.has_github;
  const selectedProjectCanWrite = isActualWriteEnabled;
  const projectChats = selectedProjectId ? chatsByProject[selectedProjectId] ?? [] : [];
  const selectedChat = projectChats.find((chat) => chat.id === selectedChatId);
  const currentMessages = selectedChatId ? messagesByChat[selectedChatId] ?? [] : [];
  const projectFiles = selectedProjectId ? filesByProject[selectedProjectId] ?? [] : [];
  const selectedFileKey = selectedProjectId && selectedFilePath ? `${selectedProjectId}:${selectedFilePath}` : "";
  const selectedFileContent = selectedFileKey ? fileContentsByKey[selectedFileKey] : undefined;
  const busy = pendingAction !== "";
  const isLoadingChats = loadingChatsProjectId === selectedProjectId;
  const isLoadingMessages = Boolean(selectedChatId) && loadingMessagesChatId === selectedChatId;
  const filteredProjects = projects.filter((project) => {
    const term = projectSearch.trim().toLowerCase();
    if (!term) {
      return true;
    }
    return (
      project.name.toLowerCase().includes(term) ||
      project.repo_url.toLowerCase().includes(term)
    );
  });
  const filteredFiles = projectFiles.filter((file) => {
    const term = fileFilter.trim().toLowerCase();
    return !term || file.path.toLowerCase().includes(term);
  });

  const loadProjectsList = () => {
    setLoadingProjects(true);
    listProjects()
      .then((items) => {
        setProjects(items);
        if (items[0]) {
          setSelectedProjectId(items[0].id);
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load projects");
      })
      .finally(() => {
        setLoadingProjects(false);
      });
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const urlParams = new URLSearchParams(window.location.search);
    const code = urlParams.get('code');
    const token = localStorage.getItem("repomind_token");

    if (code) {
      window.history.replaceState({}, document.title, window.location.pathname);
      
      if (token) {
        setPendingAction("link-github");
        linkGitHubUser(code)
          .then((updatedUser) => {
            setCurrentUser(updatedUser);
            loadProjectsList();
          })
          .catch((err) => {
            setError(err instanceof Error ? err.message : "GitHub link failed");
          })
          .finally(() => {
            setPendingAction("");
          });
      } else {
        setCheckingAuth(true);
        githubLoginUser(code)
          .then((res) => {
            setCurrentUser(res.user);
          })
          .catch((err) => {
            setError(err instanceof Error ? err.message : "GitHub login failed");
          })
          .finally(() => {
            setCheckingAuth(false);
          });
      }
    } else if (token) {
      setCheckingAuth(true);
      getProfile()
        .then((user) => {
          setCurrentUser(user);
        })
        .catch((err) => {
          console.error("Token verification failed", err);
          localStorage.removeItem("repomind_token");
        })
        .finally(() => {
          setCheckingAuth(false);
        });
    } else {
      setCheckingAuth(false);
    }
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    loadProjectsList();
  }, [currentUser]);

  useEffect(() => {
    if (currentUser?.has_github) {
      setLoadingGithubRepos(true);
      listGitHubRepos()
        .then((repos) => {
          setGithubRepos(repos);
        })
        .catch((err) => {
          console.error("Failed to load GitHub repos", err);
        })
        .finally(() => {
          setLoadingGithubRepos(false);
        });
    } else {
      setGithubRepos([]);
    }
  }, [currentUser]);

  function handleLogout() {
    localStorage.removeItem("repomind_token");
    setCurrentUser(null);
    setProjects([]);
    setSelectedProjectId("");
    setSelectedChatId("");
    setChatsByProject({});
    setMessagesByChat({});
  }

  function handleLinkGitHub() {
    const clientId = process.env.NEXT_PUBLIC_GITHUB_CLIENT_ID || 'Ov23liakfpajpVfVMrhG';
    window.location.href = `https://github.com/login/oauth/authorize?client_id=${clientId}&scope=repo,user:email`;
  }

  useEffect(() => {
    if (!selectedProjectId || chatsByProject[selectedProjectId]) {
      return;
    }

    setLoadingChatsProjectId(selectedProjectId);
    listChatSessions(selectedProjectId)
      .then((items) => {
        setChatsByProject((current) => ({
          ...current,
          [selectedProjectId]: items,
        }));
        setSelectedChatId(items[0]?.id || "");
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load chats");
      })
      .finally(() => {
        setLoadingChatsProjectId("");
      });
  }, [chatsByProject, selectedProjectId]);

  useEffect(() => {
    if (!selectedChatId || messagesByChat[selectedChatId] || !selectedProjectId) {
      return;
    }

    setLoadingMessagesChatId(selectedChatId);
    listChatMessages(selectedProjectId, selectedChatId)
      .then((items) => {
        setMessagesByChat((current) => ({
          ...current,
          [selectedChatId]: items.map(toChatMessage),
        }));
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load chat history");
      })
      .finally(() => {
        setLoadingMessagesChatId("");
      });
  }, [messagesByChat, selectedChatId, selectedProjectId]);

  useEffect(() => {
    if (!selectedProjectId || filesByProject[selectedProjectId]) {
      return;
    }

    setLoadingFilesProjectId(selectedProjectId);
    listProjectFiles(selectedProjectId)
      .then((items) => {
        setFilesByProject((current) => ({
          ...current,
          [selectedProjectId]: items,
        }));
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load files");
      })
      .finally(() => {
        setLoadingFilesProjectId("");
      });
  }, [filesByProject, selectedProjectId]);

  // Poll while any project is importing/indexing so progress and status stay live.
  const runningProjectIds = projects
    .filter((project) => project.status === "importing" || project.status === "indexing")
    .map((project) => project.id)
    .join(",");

  useEffect(() => {
    if (!runningProjectIds) {
      return;
    }

    const timer = window.setInterval(() => {
      listProjects()
        .then((items) => {
          const previous = projectsRef.current;
          const finished = items
            .filter((item) => {
              const before = previous.find((project) => project.id === item.id);
              return before && before.status !== item.status;
            })
            .map((item) => item.id);
          setProjects(items);
          if (finished.length > 0) {
            // The project's own status message ("Updated 7 changed files") replaces
            // any "updating…" notice once the work is done.
            setNotice("");
            forgetProjectFiles(finished);
            setUpdatesByProject((current) => {
              const next = { ...current };
              for (const id of finished) delete next[id];
              return next;
            });
          }
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : "Failed to refresh project status");
        });
    }, 2500);

    return () => window.clearInterval(timer);
  }, [runningProjectIds]);

  // Quietly ask GitHub whether the selected project has new commits (on select,
  // then every 5 minutes). Failures are ignored: this is only a hint.
  const selectedProjectSyncable =
    selectedProject && selectedProject.source !== "local" && selectedProject.status === "indexed"
      ? selectedProject.id
      : "";

  useEffect(() => {
    if (!selectedProjectSyncable) {
      return;
    }
    let cancelled = false;
    const check = () =>
      checkProjectUpdates(selectedProjectSyncable)
        .then((result) => {
          if (!cancelled) {
            setUpdatesByProject((current) => ({ ...current, [selectedProjectSyncable]: result.has_updates }));
          }
        })
        .catch(() => undefined);
    check();
    const timer = window.setInterval(check, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selectedProjectSyncable]);

  function forgetProjectFiles(projectIds: string[]) {
    setFilesByProject((current) => {
      const next = { ...current };
      for (const id of projectIds) delete next[id];
      return next;
    });
    setFileContentsByKey((current) => {
      const next: Record<string, FileContent> = {};
      for (const [key, value] of Object.entries(current)) {
        if (!projectIds.some((id) => key.startsWith(`${id}:`))) {
          next[key] = value;
        }
      }
      return next;
    });
  }

  function replaceProject(updated: Project) {
    setProjects((current) => current.map((item) => (item.id === updated.id ? updated : item)));
  }

  async function handleImportLocal(projectName: string, upload: CollectedUpload): Promise<boolean> {
    if (upload.items.length === 0) {
      setError("No usable code files were selected.");
      return false;
    }
    setPendingAction("import-local");
    setError("");
    setNotice("");
    let createdId = "";
    try {
      const project = await createLocalProject(projectName);
      createdId = project.id;
      setProjects((current) => [project, ...current]);
      setSelectedProjectId(project.id);
      setSelectedChatId("");
      setSelectedFilePath("");
      setChatsByProject((current) => ({ ...current, [project.id]: [] }));
      setUploadProgress({ uploadedFiles: 0, totalFiles: upload.items.length, skipped: 0 });
      const finished = await uploadLocalFiles(project.id, upload.items, setUploadProgress);
      replaceProject(finished);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
      if (createdId) {
        // Show the failure on the half-created project instead of leaving it "importing".
        listProjects().then(setProjects).catch(() => undefined);
      }
      return false;
    } finally {
      setUploadProgress(null);
      setPendingAction("");
    }
  }

  async function handleReuploadProject(projectId: string, upload: CollectedUpload) {
    const project = projects.find((item) => item.id === projectId);
    if (upload.items.length === 0) {
      setError("No usable code files were selected.");
      return;
    }
    const confirmed = window.confirm(
      `Replace the files of "${project?.name ?? "this project"}" with the ${upload.items.length.toLocaleString()} selected files? ` +
        "Only the files that changed are re-indexed.",
    );
    if (!confirmed) {
      return;
    }
    setPendingAction("reupload");
    setError("");
    setNotice("");
    setSelectedProjectId(projectId);
    try {
      replaceProject(await startLocalReupload(projectId));
      setUploadProgress({ uploadedFiles: 0, totalFiles: upload.items.length, skipped: 0 });
      replaceProject(await uploadLocalFiles(projectId, upload.items, setUploadProgress));
      forgetProjectFiles([projectId]);
      setSelectedFilePath("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
      listProjects().then(setProjects).catch(() => undefined);
    } finally {
      setUploadProgress(null);
      setPendingAction("");
    }
  }

  async function handleSyncProject(projectId: string) {
    setPendingAction("sync");
    setError("");
    setNotice("");
    setSelectedProjectId(projectId);
    try {
      let result;
      try {
        result = await syncProject(projectId);
      } catch (err) {
        if (!(err instanceof SyncConflictError)) throw err;
        const discard = window.confirm(`${err.message}\n\nDiscard the local changes and sync anyway?`);
        if (!discard) return;
        result = await syncProject(projectId, true);
      }
      replaceProject(result.project);
      setUpdatesByProject((current) => ({ ...current, [projectId]: false }));
      setNotice(result.message);
      if (result.status === "updated") {
        forgetProjectFiles([projectId]);
        setSelectedFilePath("");
        setGitDiff("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setPendingAction("");
    }
  }

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [currentMessages.length, pendingQuestion, selectedChatId]);

  async function handleCreateProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPendingAction("import");
    setError("");
    try {
      const project = await createProject(name, repoUrl);
      setProjects((current) => [project, ...current]);
      setSelectedProjectId(project.id);
      setSelectedChatId("");
      setSelectedFilePath("");
      setChatsByProject((current) => ({ ...current, [project.id]: [] }));
      setName("");
      setRepoUrl("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project");
    } finally {
      setPendingAction("");
    }
  }

  async function handleCreateChat() {
    if (!selectedProjectId) {
      setError("Create or select a project first.");
      return;
    }

    setPendingAction("new-chat");
    setError("");
    try {
      const chat = await createChatSession(selectedProjectId);
      setChatsByProject((current) => ({
        ...current,
        [selectedProjectId]: [chat, ...(current[selectedProjectId] ?? [])],
      }));
      setMessagesByChat((current) => ({ ...current, [chat.id]: [] }));
      setSelectedChatId(chat.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create chat");
    } finally {
      setPendingAction("");
    }
  }

  async function handleRenameChat(event: FormEvent<HTMLFormElement>, chatId: string) {
    event.preventDefault();
    if (!selectedProjectId) {
      return;
    }

    const title = editingTitle.trim();
    if (!title) {
      setError("Chat title cannot be empty.");
      return;
    }

    setPendingAction("rename");
    setError("");
    try {
      const updatedChat = await renameChatSession(selectedProjectId, chatId, title);
      setChatsByProject((current) => ({
        ...current,
        [selectedProjectId]: (current[selectedProjectId] ?? []).map((chat) =>
          chat.id === chatId ? updatedChat : chat,
        ),
      }));
      setEditingChatId("");
      setEditingTitle("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rename chat");
    } finally {
      setPendingAction("");
    }
  }

  async function handleDeleteChat(chatId: string) {
    if (!selectedProjectId) {
      return;
    }

    const confirmed = window.confirm(
      "Delete this chat and all of its messages from the database?",
    );
    if (!confirmed) {
      return;
    }

    setPendingAction("delete");
    setError("");
    try {
      await deleteChatSession(selectedProjectId, chatId);
      const remainingChats = projectChats.filter((chat) => chat.id !== chatId);
      setChatsByProject((current) => {
        return {
          ...current,
          [selectedProjectId]: remainingChats,
        };
      });
      if (selectedChatId === chatId) {
        setSelectedChatId(remainingChats[0]?.id ?? "");
      }
      setMessagesByChat((current) => {
        const next = { ...current };
        delete next[chatId];
        return next;
      });
      if (editingChatId === chatId) {
        setEditingChatId("");
        setEditingTitle("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete chat");
    } finally {
      setPendingAction("");
    }
  }

  async function handleDeleteProject(projectId: string) {
    const project = projects.find((item) => item.id === projectId);
    const confirmed = window.confirm(
      `Delete ${project?.name ?? "this project"} and all of its chats from the database?`,
    );
    if (!confirmed) {
      return;
    }

    setPendingAction("delete-project");
    setError("");
    try {
      await deleteProject(projectId);
      const deletedChatIds = (chatsByProject[projectId] ?? []).map((chat) => chat.id);
      const remainingProjects = projects.filter((item) => item.id !== projectId);

      setProjects(remainingProjects);
      setChatsByProject((current) => {
        const next = { ...current };
        delete next[projectId];
        return next;
      });
      setFilesByProject((current) => {
        const next = { ...current };
        delete next[projectId];
        return next;
      });
      setMessagesByChat((current) => {
        const next = { ...current };
        for (const chatId of deletedChatIds) {
          delete next[chatId];
        }
        return next;
      });

      if (selectedProjectId === projectId) {
        const nextProject = remainingProjects[0];
        setSelectedProjectId(nextProject?.id ?? "");
        setSelectedChatId(nextProject ? chatsByProject[nextProject.id]?.[0]?.id ?? "" : "");
        setSelectedFilePath("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete project");
    } finally {
      setPendingAction("");
    }
  }

  async function handleReindexProject(projectId: string) {
    const project = projects.find((item) => item.id === projectId);
    const confirmed = window.confirm(
      `Re-index ${project?.name ?? "this project"} from scratch? This rebuilds the whole search index and can take a few minutes for big projects.`,
    );
    if (!confirmed) {
      return;
    }

    setPendingAction("reindex-project");
    setError("");
    try {
      setProjects((current) =>
        current.map((item) => (item.id === projectId ? { ...item, status: "indexing" } : item)),
      );
      const updatedProject = await reindexProject(projectId);
      replaceProject(updatedProject);
      forgetProjectFiles([projectId]);
      if (selectedProjectId === projectId) {
        setSelectedFilePath("");
        setSearchResults([]);
        setGitDiff("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to re-index project");
      setProjects((current) =>
        current.map((item) => (item.id === projectId ? { ...item, status: project?.status ?? item.status } : item)),
      );
    } finally {
      setPendingAction("");
    }
  }

  async function handleOpenFile(path: string) {
    if (!selectedProjectId) {
      return;
    }

    setSelectedFilePath(path);
    setWorkspaceMode("files");
    setError("");
    const fileKey = `${selectedProjectId}:${path}`;
    if (fileContentsByKey[fileKey]) {
      return;
    }

    setLoadingFilePath(path);
    try {
      const content = await readProjectFile(selectedProjectId, path);
      setFileContentsByKey((current) => ({
        ...current,
        [fileKey]: content,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to read file");
    } finally {
      setLoadingFilePath("");
    }
  }

  async function handleSearchCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProjectId || !codeSearch.trim()) {
      return;
    }

    setPendingAction("search-code");
    setError("");
    setGitDiff("");
    try {
      const results = await searchProjectCode(selectedProjectId, codeSearch);
      setSearchResults(results);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to search code");
    } finally {
      setPendingAction("");
    }
  }

  async function handleReadGitDiff() {
    if (!selectedProjectId) {
      return;
    }

    setPendingAction("git-diff");
    setError("");
    setSearchResults([]);
    try {
      const diff = await getProjectGitDiff(selectedProjectId);
      setGitDiff(diff || "No uncommitted changes.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to read git diff");
    } finally {
      setPendingAction("");
    }
  }

  function clearCachedFile(path: string) {
    if (!selectedProjectId) {
      return;
    }
    const fileKey = `${selectedProjectId}:${path}`;
    setFileContentsByKey((current) => {
      const next = { ...current };
      delete next[fileKey];
      return next;
    });
    setFilesByProject((current) => {
      const next = { ...current };
      delete next[selectedProjectId];
      return next;
    });
  }

  async function loadEditorFileContent(path = editFilePath, forceEdit = false) {
    if (!selectedProjectId || (!forceEdit && editAction !== "edit")) {
      return;
    }

    const trimmedPath = path.trim();
    if (!trimmedPath) {
      return;
    }

    setLoadingEditFilePath(trimmedPath);
    setError("");
    try {
      const fileKey = `${selectedProjectId}:${trimmedPath}`;
      const cachedContent = fileContentsByKey[fileKey];
      if (cachedContent) {
        setEditContent(cachedContent.content);
        return;
      }

      const content = await readProjectFile(selectedProjectId, trimmedPath);
      setEditContent(content.content);
      setFileContentsByKey((current) => ({
        ...current,
        [fileKey]: content,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load file content");
    } finally {
      setLoadingEditFilePath("");
    }
  }

  async function handleCreateEditPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProjectId) {
      setError("Create or select a project first.");
      return;
    }

    const path = editFilePath.trim();
    if (!path) {
      setError("Choose a file path before creating a preview.");
      return;
    }

    const operation: FileEditOperation =
      editAction === "delete"
        ? { action: editAction, path }
        : { action: editAction, path, content: editContent };

    setPendingAction("edit-preview");
    setError("");
    setActiveEditChangeSet(null);
    setPlannerChangeSetId("");
    setPlannerAutomationPrompt("");
    setPlannerAutomationChatId("");
    setPlannerAutomationStatus("");
    setCommitPreview(null);
    setCreatedCommit(null);
    setReviewSuggestionFiles([]);
    setReviewSuggestionChangeSetId("");
    try {
      const changeSet = await createEditChangeSet(selectedProjectId, [operation]);
      setActiveEditChangeSet(changeSet);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create edit preview");
    } finally {
      setPendingAction("");
    }
  }

  async function handleApplyEditChangeSet() {
    if (!selectedProjectId || !activeEditChangeSet) {
      return;
    }

    setPendingAction("edit-apply");
    setError("");
    try {
      const updated = await applyEditChangeSet(selectedProjectId, activeEditChangeSet.id);
      setActiveEditChangeSet(updated);
      setReviewSuggestionFiles(updated.files);
      setReviewSuggestionChangeSetId(updated.id);
      updated.files.forEach(clearCachedFile);
      const diff = await getProjectGitDiff(selectedProjectId);
      setGitDiff(diff || "No uncommitted changes.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply edit");
    } finally {
      setPendingAction("");
    }
  }

  async function handleRejectEditChangeSet() {
    if (!selectedProjectId || !activeEditChangeSet) {
      return;
    }

    setPendingAction("edit-reject");
    setError("");
    try {
      const updated = await rejectEditChangeSet(selectedProjectId, activeEditChangeSet.id);
      setActiveEditChangeSet(updated);
      setReviewSuggestionFiles([]);
      setReviewSuggestionChangeSetId("");
      setPlannerChangeSetId("");
      setPlannerAutomationPrompt("");
      setPlannerAutomationChatId("");
      setPlannerAutomationStatus("");
      setCommitPreview(null);
      setCreatedCommit(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reject edit");
    } finally {
      setPendingAction("");
    }
  }

  async function handleRollbackEditChangeSet() {
    if (!selectedProjectId || !activeEditChangeSet) {
      return;
    }

    setPendingAction("edit-rollback");
    setError("");
    try {
      const updated = await rollbackEditChangeSet(selectedProjectId, activeEditChangeSet.id);
      setActiveEditChangeSet(updated);
      setReviewSuggestionFiles([]);
      setReviewSuggestionChangeSetId("");
      setPlannerChangeSetId("");
      setPlannerAutomationPrompt("");
      setPlannerAutomationChatId("");
      setPlannerAutomationStatus("");
      setCommitPreview(null);
      setCreatedCommit(null);
      updated.files.forEach(clearCachedFile);
      const diff = await getProjectGitDiff(selectedProjectId);
      setGitDiff(diff || "No uncommitted changes.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rollback edit");
    } finally {
      setPendingAction("");
    }
  }

  async function handleInvestigation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProjectId) {
      setError("Create or select a project first.");
      return;
    }

    const submittedPrompt = investigationPrompt.trim();
    if (!submittedPrompt) {
      return;
    }

    setPendingAction("investigate");
    setPendingQuestion(submittedPrompt);
    setError("");
    setInvestigationPrompt("");
    try {
      let activeChatId = selectedChatId;
      if (!activeChatId) {
        const chat = await createChatSession(selectedProjectId);
        activeChatId = chat.id;
        setSelectedChatId(chat.id);
        setChatsByProject((current) => ({
          ...current,
          [selectedProjectId]: [chat, ...(current[selectedProjectId] ?? [])],
        }));
      }

      const hadMessages = (messagesByChat[activeChatId] ?? []).length > 0;
      const response = await investigateCodebase(
        selectedProjectId,
        activeChatId,
        submittedPrompt,
        investigationMode,
        responseLanguage,
      );
      const prefix = investigationMode === "bug" ? "Bug investigation" : "Repo navigator";
      const chatMessage: ChatMessage = {
        id: crypto.randomUUID(),
        question: `${prefix}: ${submittedPrompt}`,
        answer: response.answer,
        sources: response.sources,
        createdAt: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      setMessagesByChat((current) => ({
        ...current,
        [activeChatId]: [...(current[activeChatId] ?? []), chatMessage],
      }));
      if (!hadMessages) {
        setChatsByProject((current) => ({
          ...current,
          [selectedProjectId]: (current[selectedProjectId] ?? []).map((chat) =>
            chat.id === activeChatId
              ? {
                  ...chat,
                  title: titleFromQuestion(submittedPrompt),
                  updated_at: new Date().toISOString(),
                }
              : chat,
          ),
        }));
      }
      setWorkspaceMode("chat");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to investigate codebase");
      setInvestigationPrompt(submittedPrompt);
    } finally {
      setPendingAction("");
      setPendingQuestion("");
    }
  }

  async function handleChangePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProjectId) {
      setError("Create or select a project first.");
      return;
    }

    const submittedPrompt = plannerPrompt.trim();
    if (!submittedPrompt) {
      return;
    }

    setPendingAction("plan-change");
    setPendingQuestion(submittedPrompt);
    setError("");
    setPlannerPrompt("");
    try {
      let activeChatId = selectedChatId;
      if (!activeChatId) {
        const chat = await createChatSession(selectedProjectId);
        activeChatId = chat.id;
        setSelectedChatId(chat.id);
        setChatsByProject((current) => ({
          ...current,
          [selectedProjectId]: [chat, ...(current[selectedProjectId] ?? [])],
        }));
      }

      const hadMessages = (messagesByChat[activeChatId] ?? []).length > 0;
      const response = await createChangePlan(
        selectedProjectId,
        activeChatId,
        submittedPrompt,
        responseLanguage,
      );
      const plannerLabel = isDocumentationRequest(submittedPrompt) ? "Documentation agent" : "Change planner";
      const chatMessage: ChatMessage = {
        id: crypto.randomUUID(),
        question: `${plannerLabel}: ${submittedPrompt}`,
        answer: response.answer,
        sources: response.sources,
        createdAt: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      setMessagesByChat((current) => ({
        ...current,
        [activeChatId]: [...(current[activeChatId] ?? []), chatMessage],
      }));
      if (response.proposed_operations?.length) {
        try {
          const changeSet = await createEditChangeSet(selectedProjectId, response.proposed_operations);
          setActiveEditChangeSet(changeSet);
          setPlannerChangeSetId(changeSet.id);
          setPlannerAutomationPrompt(submittedPrompt);
          setPlannerAutomationChatId(activeChatId);
          setPlannerAutomationStatus("Editor Agent prepared a diff preview. Approve the edit, then Commit Assistant will draft commit and PR copy before Review Agent.");
          setCommitContext(submittedPrompt);
          setCommitPreview(null);
          setCreatedCommit(null);
          const firstOperation = response.proposed_operations[0];
          setEditAction(firstOperation.action);
          setEditFilePath(firstOperation.path);
          setEditContent(firstOperation.content ?? "");
        } catch (previewError) {
          setPlannerAutomationStatus("");
          setError(previewError instanceof Error ? previewError.message : "Planner could not prepare an edit preview");
        }
      } else {
        setPlannerChangeSetId("");
        setPlannerAutomationPrompt("");
        setPlannerAutomationChatId("");
        setPlannerAutomationStatus("");
        setCommitPreview(null);
        setCreatedCommit(null);
      }
      if (!hadMessages) {
        setChatsByProject((current) => ({
          ...current,
          [selectedProjectId]: (current[selectedProjectId] ?? []).map((chat) =>
            chat.id === activeChatId
              ? {
                  ...chat,
                  title: titleFromQuestion(submittedPrompt),
                  updated_at: new Date().toISOString(),
                }
              : chat,
          ),
        }));
      }
      setWorkspaceMode(response.proposed_operations?.length ? "planner" : "chat");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create change plan");
      setPlannerPrompt(submittedPrompt);
    } finally {
      setPendingAction("");
      setPendingQuestion("");
    }
  }

  async function runCodeReview(submittedPrompt: string, changeSetId?: string, chatIdOverride?: string) {
    if (!selectedProjectId) {
      setError("Create or select a project first.");
      return;
    }

    const reviewLabel = submittedPrompt || "Current diff";

    setPendingAction("code-review");
    setPendingQuestion(`Code review: ${reviewLabel}`);
    setError("");
    setReviewPrompt("");
    try {
      let activeChatId = chatIdOverride || selectedChatId;
      if (!activeChatId) {
        const chat = await createChatSession(selectedProjectId);
        activeChatId = chat.id;
        setSelectedChatId(chat.id);
        setChatsByProject((current) => ({
          ...current,
          [selectedProjectId]: [chat, ...(current[selectedProjectId] ?? [])],
        }));
      }

      const hadMessages = (messagesByChat[activeChatId] ?? []).length > 0;
      const response = await reviewCodeChanges(
        selectedProjectId,
        activeChatId,
        submittedPrompt,
        changeSetId,
        responseLanguage,
      );
      const chatMessage: ChatMessage = {
        id: crypto.randomUUID(),
        question: `Code review: ${reviewLabel}`,
        answer: response.answer,
        sources: response.sources,
        createdAt: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      setMessagesByChat((current) => ({
        ...current,
        [activeChatId]: [...(current[activeChatId] ?? []), chatMessage],
      }));
      if (!hadMessages) {
        setChatsByProject((current) => ({
          ...current,
          [selectedProjectId]: (current[selectedProjectId] ?? []).map((chat) =>
            chat.id === activeChatId
              ? {
                  ...chat,
                  title: titleFromQuestion(reviewLabel),
                  updated_at: new Date().toISOString(),
                }
              : chat,
          ),
        }));
      }
      setWorkspaceMode("chat");
      setReviewSuggestionFiles([]);
      setReviewSuggestionChangeSetId("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to review code changes");
      setReviewPrompt(submittedPrompt);
    } finally {
      setPendingAction("");
      setPendingQuestion("");
    }
  }

  async function handleCodeReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runCodeReview(reviewPrompt.trim());
  }

  async function handlePreviewCommit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProjectId) {
      setError("Create or select a project first.");
      return;
    }

    setPendingAction("commit-preview");
    setError("");
    setCreatedCommit(null);
    try {
      const preview = await previewCommitAssistant(selectedProjectId, commitContext.trim());
      setCommitPreview(preview);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to draft commit details");
    } finally {
      setPendingAction("");
    }
  }

  async function handleCreateCommit() {
    if (!selectedProjectId || !commitPreview) {
      return;
    }

    const messageToCommit = commitPreview.commit_message.trim();
    if (!messageToCommit) {
      setError("Commit message cannot be empty.");
      return;
    }

    const confirmed = window.confirm(
      "Commit all current repository changes and push this commit to GitHub?",
    );
    if (!confirmed) {
      return;
    }

    setPendingAction("create-commit");
    setError("");
    try {
      const commit = await createCommit(selectedProjectId, messageToCommit);
      setCreatedCommit(commit);
      setCommitPreview((current) => (current ? { ...current, diff: "" } : current));
      if (activeEditChangeSet?.id === plannerChangeSetId) {
        setPlannerAutomationStatus(`Commit pushed to ${commit.remote}/${commit.branch}. Review Agent is still available for a final check.`);
      }
      setGitDiff("No uncommitted changes.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create commit");
    } finally {
      setPendingAction("");
    }
  }

  function updateCommitPreviewField<K extends keyof CommitAssistantPreview>(
    key: K,
    value: CommitAssistantPreview[K],
  ) {
    setCommitPreview((current) => (current ? { ...current, [key]: value } : current));
  }

  async function handleSuggestedCodeReview() {
    const fileList = reviewSuggestionFiles.join(", ");
    const prompt = fileList
      ? `Review the just-applied edit change set. Focus on these files: ${fileList}`
      : "Review the just-applied edit change set.";
    await runCodeReview(prompt, reviewSuggestionChangeSetId);
  }

  async function handleApprovePlannerAutomation() {
    if (!selectedProjectId || !activeEditChangeSet || activeEditChangeSet.id !== plannerChangeSetId) {
      return;
    }

    setPendingAction("planner-automation");
    setError("");
    setPlannerAutomationStatus("Editor Agent is applying the approved change...");
    setCommitPreview(null);
    setCreatedCommit(null);
    try {
      const updated = await applyEditChangeSet(selectedProjectId, activeEditChangeSet.id);
      setActiveEditChangeSet(updated);
      updated.files.forEach(clearCachedFile);
      const diff = await getProjectGitDiff(selectedProjectId);
      setGitDiff(diff || "No uncommitted changes.");
      setPlannerAutomationStatus("Edit applied. Commit Assistant is drafting commit and PR copy...");
      const commitDraft = await previewCommitAssistant(
        selectedProjectId,
        plannerAutomationPrompt || "Planner-approved edit",
      );
      setCommitPreview(commitDraft);
      setPlannerAutomationStatus(
        commitDraft.has_changes
          ? "Commit Assistant drafted commit and PR copy. GitHub push and Review Agent both require your approval."
          : "Edit applied, but Commit Assistant did not find an uncommitted diff. Review Agent is ready after approval.",
      );
      setReviewSuggestionFiles(updated.files);
      setReviewSuggestionChangeSetId(updated.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Planner automation failed");
    } finally {
      setPendingAction("");
      setPendingQuestion("");
    }
  }

  async function handleApprovePlannerReview() {
    if (!activeEditChangeSet || activeEditChangeSet.id !== plannerChangeSetId) {
      return;
    }

    setPendingAction("planner-review");
    setError("");
    try {
      const fileList = activeEditChangeSet.files.join(", ");
      setPlannerAutomationStatus("Review Agent is checking the applied change...");
      await runCodeReview(
        fileList
          ? `Review the Planner-approved change. Focus on these files: ${fileList}`
          : "Review the Planner-approved change.",
        activeEditChangeSet.id,
        plannerAutomationChatId,
      );
      setPlannerAutomationStatus("Planner finished the edit and review flow.");
      setPlannerChangeSetId("");
      setPlannerAutomationPrompt("");
      setPlannerAutomationChatId("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Review Agent failed");
    } finally {
      setPendingAction("");
      setPendingQuestion("");
    }
  }

  async function handleConnectGitHub() {
    if (!selectedProjectId) {
      setError("Please select a project first.");
      return;
    }

    setPendingAction("connect-github");
    setError("");
    try {
      const auth = await startGitHubProjectAuth(selectedProjectId);
      window.location.href = auth.auth_url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to initiate GitHub connection");
    } finally {
      setPendingAction("");
    }
  }

  async function handleChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProjectId) {
      setError("Create or select a project first.");
      return;
    }

    const submittedQuestion = message.trim();
    if (!submittedQuestion) {
      return;
    }

    setPendingAction("ask");
    setPendingQuestion(submittedQuestion);
    setError("");
    setMessage("");
    try {
      let activeChatId = selectedChatId;
      if (!activeChatId) {
        const chat = await createChatSession(selectedProjectId);
        activeChatId = chat.id;
        setSelectedChatId(chat.id);
        setChatsByProject((current) => ({
          ...current,
          [selectedProjectId]: [chat, ...(current[selectedProjectId] ?? [])],
        }));
      }

      const hadMessages = (messagesByChat[activeChatId] ?? []).length > 0;
      const response = await sendMessage(
        selectedProjectId,
        activeChatId,
        submittedQuestion,
        responseLanguage,
      );
      let actionChangeSetId = "";
      if (response.proposed_operations?.length) {
        try {
          const changeSet = await createEditChangeSet(selectedProjectId, response.proposed_operations);
          setActiveEditChangeSet(changeSet);
          setPlannerChangeSetId(changeSet.id);
          setPlannerAutomationPrompt(submittedQuestion);
          setPlannerAutomationChatId(activeChatId);
          setPlannerAutomationStatus("Editor Agent prepared a diff preview. You can approve it here in Chat or open Planner for the larger workspace.");
          setCommitContext(submittedQuestion);
          setCommitPreview(null);
          setCreatedCommit(null);
          const firstOperation = response.proposed_operations[0];
          setEditAction(firstOperation.action);
          setEditFilePath(firstOperation.path);
          setEditContent(firstOperation.content ?? "");
          actionChangeSetId = changeSet.id;
        } catch (previewError) {
          setError(previewError instanceof Error ? previewError.message : "Agent could not prepare an edit preview");
        }
      } else if (
        response.agent_status === "redirect_required" &&
        response.suggested_workspace_mode === "editor"
      ) {
        setEditAction((response.suggested_action as FileEditOperation["action"]) || "edit");
        setEditFilePath(response.suggested_path || "");
        setEditContent("");
        setActiveEditChangeSet(null);
      }
      const chatMessage: ChatMessage = {
        id: crypto.randomUUID(),
        question: submittedQuestion,
        answer: response.answer,
        sources: response.sources,
        createdAt: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        routedAgent: response.routed_agent,
        agentStatus: response.agent_status,
        suggestedWorkspaceMode: response.suggested_workspace_mode as WorkspaceMode | null,
        suggestedAction: response.suggested_action,
        suggestedPath: response.suggested_path,
        actionChangeSetId: actionChangeSetId || undefined,
      };
      if (response.suggested_workspace_mode === "architecture") {
        setWorkspaceMode("architecture");
      }
      setMessagesByChat((current) => ({
        ...current,
        [activeChatId]: [...(current[activeChatId] ?? []), chatMessage],
      }));
      if (!hadMessages) {
        setChatsByProject((current) => ({
          ...current,
          [selectedProjectId]: (current[selectedProjectId] ?? []).map((chat) =>
            chat.id === activeChatId
              ? {
                  ...chat,
                  title: titleFromQuestion(submittedQuestion),
                  updated_at: new Date().toISOString(),
                }
              : chat,
          ),
        }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to ask question");
      setMessage(submittedQuestion);
    } finally {
      setPendingAction("");
      setPendingQuestion("");
    }
  }

  if (checkingAuth) {
    return (
      <div className={`min-h-screen bg-brand-bg text-ink flex flex-col items-center justify-center ${theme === "light" ? "light-theme" : ""}`} style={{ background: 'var(--color-brand-bg)' }}>
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-purple-600 rounded-full mix-blend-screen filter blur-3xl opacity-20 pointer-events-none animate-pulse" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-indigo-600 rounded-full mix-blend-screen filter blur-3xl opacity-20 pointer-events-none animate-pulse" style={{ animationDelay: '2s' }} />
        <div className="glass-panel p-8 rounded-2xl shadow-2xl flex flex-col items-center gap-4 relative z-10" style={{ background: 'var(--color-glass-panel-bg)', borderColor: 'var(--color-glass-panel-border)' }}>
          <div className="w-12 h-12 rounded-xl flex items-center justify-center animate-bounce" style={{ background: 'linear-gradient(135deg, var(--color-accent), #a78bfa)' }}>
            <Loader2 className="w-6 h-6 text-white animate-spin" />
          </div>
          <h2 className="text-xl font-bold tracking-tight" style={{ color: 'var(--color-text-primary)', fontFamily: 'inherit' }}>Verifying Session...</h2>
          <p className="text-xs text-textSecondary">Securing your codebase exploration environment</p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <AuthView onSuccess={(user) => setCurrentUser(user)} />;
  }

  return (
    <main className={`h-screen overflow-hidden bg-brand-bg text-ink ${theme === "light" ? "light-theme" : ""}`}>
      <div className={`grid h-screen w-full grid-cols-1 gap-0 transition-[grid-template-columns] duration-300 ${sidebarCollapsed ? "lg:grid-cols-[0px_1fr]" : "lg:grid-cols-[300px_1fr]"}`}>
        <ProjectSidebar
          collapsed={sidebarCollapsed}
          filteredProjects={filteredProjects}
          chatsByProject={chatsByProject}
          selectedProjectId={selectedProjectId}
          selectedChatId={selectedChatId}
          name={name}
          repoUrl={repoUrl}
          projectSearch={projectSearch}
          editingChatId={editingChatId}
          editingTitle={editingTitle}
          loadingProjects={loadingProjects}
          isLoadingChats={isLoadingChats}
          busy={busy}
          pendingAction={pendingAction}
          currentUser={currentUser}
          githubRepos={githubRepos}
          loadingGithubRepos={loadingGithubRepos}
          onCreateProject={handleCreateProject}
          onCreateChat={handleCreateChat}
          onDeleteProject={handleDeleteProject}
          onReindexProject={handleReindexProject}
          onSyncProject={handleSyncProject}
          onImportLocal={handleImportLocal}
          onReuploadProject={handleReuploadProject}
          updatesByProject={updatesByProject}
          onDeleteChat={handleDeleteChat}
          onRenameChat={handleRenameChat}
          onSelectProject={(project) => {
            setSelectedProjectId(project.id);
            setSelectedChatId(chatsByProject[project.id]?.[0]?.id ?? "");
            setSelectedFilePath("");
            setSearchResults([]);
            setGitDiff("");
            setActiveEditChangeSet(null);
            setCommitPreview(null);
            setCreatedCommit(null);
            setError("");
            setNotice("");
          }}
          onSelectChat={(chatId) => {
            setSelectedChatId(chatId);
            setError("");
          }}
          setName={setName}
          setRepoUrl={setRepoUrl}
          setProjectSearch={setProjectSearch}
          setEditingChatId={setEditingChatId}
          setEditingTitle={setEditingTitle}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
        />

        <section className="flex h-screen min-h-0 min-w-0 flex-col">
          {/* Header Bar */}
          <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line px-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-2">
              {/* Mobile sidebar trigger */}
              <button
                type="button"
                className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg text-textSecondary transition hover:bg-surface2 hover:text-ink"
                onClick={() => setMobileSidebarOpen(true)}
                title="Open sidebar"
              >
                <PanelLeft size={18} />
              </button>

              {/* Desktop sidebar toggle */}
              <button
                type="button"
                className="hidden lg:inline-flex h-9 w-9 items-center justify-center rounded-lg text-textSecondary transition hover:bg-surface2 hover:text-ink"
                onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
                title={sidebarCollapsed ? "Show sidebar" : "Hide sidebar"}
              >
                {sidebarCollapsed ? <PanelLeft size={18} /> : <PanelLeftClose size={18} />}
              </button>

              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-1.5 text-sm">
                  {selectedProject ? (
                    <>
                      <span className="truncate font-semibold text-ink">{selectedProject.name}</span>
                      {selectedChat?.title ? (
                        <>
                          <span className="text-textMuted">/</span>
                          <span className="truncate text-textSecondary">{selectedChat.title}</span>
                        </>
                      ) : null}
                    </>
                  ) : (
                    <span className="font-semibold text-ink">No project selected</span>
                  )}
                </div>
                <p className="hidden truncate text-xs text-textMuted sm:block">
                  {selectedProject
                    ? selectedProject.source === "local"
                      ? "Uploaded from this computer"
                      : selectedProject.repo_url
                    : "Import a repository or a folder from the sidebar to get started."}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {selectedProject && (
                <span
                  className={`hidden sm:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                    isActualWriteEnabled
                      ? "bg-emerald-dim text-emerald-400"
                      : "bg-amber-dim text-amber-400"
                  }`}
                  title={isActualWriteEnabled ? "You can apply edits to this repository" : "Edits are disabled for this repository"}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${isActualWriteEnabled ? "bg-emerald-400" : "bg-amber-400"}`} />
                  {isActualWriteEnabled ? "Editable" : "Read-only"}
                </span>
              )}
              {selectedProject && !isActualWriteEnabled && !currentUser?.has_github && (
                <button
                  type="button"
                  onClick={handleConnectGitHub}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-accent-light disabled:opacity-50"
                >
                  <GithubIcon style={{ width: 13, height: 13 }} />
                  <span className="hidden sm:inline">Connect GitHub</span>
                </button>
              )}

              <div className="mx-1 hidden h-6 w-px bg-line sm:block" />

              {/* Theme */}
              <button
                type="button"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-textSecondary transition hover:bg-surface2 hover:text-ink"
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              >
                {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
              </button>

              {/* Focus mode */}
              <button
                type="button"
                className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-lg text-textSecondary transition hover:bg-surface2 hover:text-ink"
                onClick={() => setHeaderCollapsed(!headerCollapsed)}
                title={headerCollapsed ? "Show tabs" : "Hide tabs (focus mode)"}
              >
                {headerCollapsed ? <ChevronDown size={17} /> : <ChevronUp size={17} />}
              </button>

              {/* Account / settings */}
              {currentUser && (
                <button
                  type="button"
                  className="ml-1 inline-flex items-center gap-2 rounded-lg py-1 pl-1 pr-2 transition hover:bg-surface2"
                  onClick={() => setSettingsOpen(true)}
                  title="Account & settings"
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent text-xs font-semibold uppercase text-white">
                    {currentUser.username?.charAt(0) ?? "?"}
                  </span>
                  <span className="hidden flex-col items-start leading-tight md:flex">
                    <span className="text-xs font-semibold text-ink">{currentUser.username}</span>
                    <span className="flex items-center gap-1 text-[11px] text-textMuted">
                      {currentUser.has_github ? (
                        <>
                          <GithubIcon style={{ width: 10, height: 10 }} /> GitHub linked
                        </>
                      ) : (
                        "Settings"
                      )}
                    </span>
                  </span>
                  <Settings size={15} className="text-textMuted" />
                </button>
              )}
            </div>
          </header>

          {/* Workspace tabs (hidden in focus mode) */}
          <div
            className={`shrink-0 overflow-hidden border-b border-line transition-all duration-200 ${
              headerCollapsed ? "max-h-0 border-b-0 opacity-0" : "max-h-16 opacity-100"
            }`}
          >
            <WorkspaceTabs workspaceMode={workspaceMode} selectedProjectId={selectedProjectId} setWorkspaceMode={setWorkspaceMode} />
          </div>

          <div className={`flex min-h-0 flex-1 flex-col px-3 pb-4 sm:px-6 ${workspaceMode === "chat" ? "" : "overflow-y-auto"}`}>
          {error ? (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-dim px-3 py-2.5 text-sm text-rose-400">
              <span className="font-semibold">Error:</span>
              <span className="min-w-0 break-words">{error}</span>
            </div>
          ) : null}

          <ProjectStatusBar
            project={selectedProject}
            hasUpdates={Boolean(selectedProject && updatesByProject[selectedProject.id])}
            uploadProgress={uploadProgress}
            notice={notice}
            busy={busy}
            pendingAction={pendingAction}
            onSync={handleSyncProject}
            onReindex={handleReindexProject}
            onDismissNotice={() => setNotice("")}
          />

          {workspaceMode === "chat" ? (
            <ChatView
              selectedProject={selectedProject}
              selectedChat={selectedChat}
              selectedProjectId={selectedProjectId}
              currentMessages={currentMessages}
              pendingQuestion={pendingQuestion}
              pendingAction={pendingAction}
              message={message}
              responseLanguage={responseLanguage}
              busy={busy}
              isLoadingMessages={isLoadingMessages}
              activeEditChangeSet={activeEditChangeSet}
              plannerChangeSetId={plannerChangeSetId}
              commitPreview={commitPreview}
              createdCommit={createdCommit}
              messagesEndRef={messagesEndRef}
              setMessage={setMessage}
              setResponseLanguage={setResponseLanguage}
              setWorkspaceMode={setWorkspaceMode}
              onChat={handleChat}
              onApproveEdit={handleApprovePlannerAutomation}
              onRejectEdit={handleRejectEditChangeSet}
              onApproveReview={handleApprovePlannerReview}
              onCreateCommit={handleCreateCommit}
              onConnectGitHub={handleConnectGitHub}
              onOpenFile={handleOpenFile}
              onSkipReview={() => {
                setPlannerChangeSetId("");
                setPlannerAutomationPrompt("");
                setPlannerAutomationChatId("");
                setPlannerAutomationStatus("");
                setCommitPreview(null);
                setCreatedCommit(null);
                setReviewSuggestionFiles([]);
                setReviewSuggestionChangeSetId("");
              }}
            />
          ) : workspaceMode === "files" ? (
            <FilesView
              selectedProject={selectedProject}
              selectedProjectId={selectedProjectId}
              filteredFiles={filteredFiles}
              selectedFilePath={selectedFilePath}
              selectedFileContent={selectedFileContent}
              fileFilter={fileFilter}
              codeSearch={codeSearch}
              searchResults={searchResults}
              gitDiff={gitDiff}
              loadingFilesProjectId={loadingFilesProjectId}
              loadingFilePath={loadingFilePath}
              busy={busy}
              pendingAction={pendingAction}
              setFileFilter={setFileFilter}
              setCodeSearch={setCodeSearch}
              onOpenFile={handleOpenFile}
              onSearchCode={handleSearchCode}
              onReadGitDiff={handleReadGitDiff}
            />
          ) : workspaceMode === "architecture" ? (
            <ArchitectureView
              selectedProject={selectedProject}
              selectedProjectId={selectedProjectId}
              files={projectFiles}
              loadingFilesProjectId={loadingFilesProjectId}
              onOpenFile={handleOpenFile}
            />
          ) : workspaceMode === "navigator" ? (
            <NavigatorView
              selectedProjectId={selectedProjectId}
              busy={busy}
              pendingAction={pendingAction}
              investigationMode={investigationMode}
              investigationPrompt={investigationPrompt}
              currentMessages={currentMessages}
              setInvestigationMode={setInvestigationMode}
              setInvestigationPrompt={setInvestigationPrompt}
              onInvestigation={handleInvestigation}
            />
          ) : workspaceMode === "editor" ? (
            <EditorView
              selectedProjectId={selectedProjectId}
              canWrite={selectedProjectCanWrite}
              busy={busy}
              pendingAction={pendingAction}
              editAction={editAction}
              editFilePath={editFilePath}
              editContent={editContent}
              activeEditChangeSet={activeEditChangeSet}
              loadingEditFilePath={loadingEditFilePath}
              reviewSuggestionFiles={reviewSuggestionFiles}
              setEditAction={setEditAction}
              setEditFilePath={setEditFilePath}
              setEditContent={setEditContent}
              setActiveEditChangeSet={setActiveEditChangeSet}
              clearReviewSuggestion={() => {
                setReviewSuggestionFiles([]);
                setReviewSuggestionChangeSetId("");
              }}
              loadEditorFileContent={loadEditorFileContent}
              onCreateEditPreview={handleCreateEditPreview}
              onApplyEdit={handleApplyEditChangeSet}
              onRejectEdit={handleRejectEditChangeSet}
              onRollbackEdit={handleRollbackEditChangeSet}
              onSuggestedCodeReview={handleSuggestedCodeReview}
            />
          ) : workspaceMode === "planner" ? (
            <PlannerView
              selectedProjectId={selectedProjectId}
              busy={busy}
              pendingAction={pendingAction}
              plannerPrompt={plannerPrompt}
              activeEditChangeSet={activeEditChangeSet}
              plannerChangeSetId={plannerChangeSetId}
              plannerAutomationPrompt={plannerAutomationPrompt}
              plannerAutomationStatus={plannerAutomationStatus}
              commitPreview={commitPreview}
              createdCommit={createdCommit}
              currentMessages={currentMessages}
              setPlannerPrompt={setPlannerPrompt}
              setCommitMessage={(value) => updateCommitPreviewField("commit_message", value)}
              setPrTitle={(value) => updateCommitPreviewField("pr_title", value)}
              setPrDescription={(value) => updateCommitPreviewField("pr_description", value)}
              onChangePlan={handleChangePlan}
              onApproveEdit={handleApprovePlannerAutomation}
              onCreateCommit={handleCreateCommit}
              onRejectEdit={handleRejectEditChangeSet}
              onApproveReview={handleApprovePlannerReview}
              onSkipReview={() => {
                setPlannerChangeSetId("");
                setPlannerAutomationPrompt("");
                setPlannerAutomationChatId("");
                setPlannerAutomationStatus("");
                setCommitPreview(null);
                setCreatedCommit(null);
                setReviewSuggestionFiles([]);
                setReviewSuggestionChangeSetId("");
              }}
            />
          ) : workspaceMode === "review" ? (
            <ReviewView
              selectedProjectId={selectedProjectId}
              busy={busy}
              pendingAction={pendingAction}
              reviewPrompt={reviewPrompt}
              currentMessages={currentMessages}
              setReviewPrompt={setReviewPrompt}
              onCodeReview={handleCodeReview}
            />
          ) : workspaceMode === "security" ? (
            <SecurityView selectedProjectId={selectedProjectId} projectStatus={selectedProject?.status} />
          ) : (
            <CommitView
              selectedProjectId={selectedProjectId}
              canWrite={selectedProjectCanWrite}
              busy={busy}
              pendingAction={pendingAction}
              commitContext={commitContext}
              commitPreview={commitPreview}
              createdCommit={createdCommit}
              setCommitContext={setCommitContext}
              setCommitMessage={(value) => updateCommitPreviewField("commit_message", value)}
              setPrTitle={(value) => updateCommitPreviewField("pr_title", value)}
              setPrDescription={(value) => updateCommitPreviewField("pr_description", value)}
              onPreviewCommit={handlePreviewCommit}
              onCreateCommit={handleCreateCommit}
            />
          )}
          </div>
        </section>
      </div>

      {currentUser && (
        <SettingsModal
          isOpen={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          currentUser={currentUser}
          onUserUpdate={setCurrentUser}
          theme={theme}
          setTheme={setTheme}
          onLogout={handleLogout}
        />
      )}
    </main>
  );
}
