const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8001";

export type User = {
  id: string;
  username: string;
  email: string;
  has_github: boolean;
  github_user_login?: string | null;
};

export type AuthResponse = {
  access_token: string;
  token_type: string;
  user: User;
};

export function getAuthToken(): string | null {
  if (typeof window !== "undefined") {
    return localStorage.getItem("repomind_token");
  }
  return null;
}

export async function authFetch(url: string, init?: RequestInit): Promise<Response> {
  const token = getAuthToken();
  const headers = new Headers(init?.headers);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(url, {
    ...init,
    headers,
  });
}

export async function signupUser(username: string, email: string, password: string): Promise<User> {
  const response = await fetch(`${API_BASE_URL}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, email, password }),
  });
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function loginUser(emailOrUsername: string, password: string): Promise<AuthResponse> {
  const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: emailOrUsername, password }),
  });
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  const data = await response.json();
  if (data.access_token) {
    localStorage.setItem("repomind_token", data.access_token);
  }
  return data;
}

export async function githubLoginUser(code: string): Promise<AuthResponse> {
  const response = await fetch(`${API_BASE_URL}/api/auth/github/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  const data = await response.json();
  if (data.access_token) {
    localStorage.setItem("repomind_token", data.access_token);
  }
  return data;
}

export async function linkGitHubUser(code: string): Promise<User> {
  const response = await authFetch(`${API_BASE_URL}/api/auth/link-github`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function forgotPassword(email: string): Promise<{ message: string }> {
  const response = await fetch(`${API_BASE_URL}/api/auth/forgot-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function resetPassword(payload: { email: string; otp: string; new_password: string }): Promise<{ message: string }> {
  const response = await fetch(`${API_BASE_URL}/api/auth/reset-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: payload.email, otp: payload.otp, new_password: payload.new_password }),
  });
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function getProfile(): Promise<User> {
  const response = await authFetch(`${API_BASE_URL}/api/auth/me`);
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export type Project = {
  id: string;
  name: string;
  repo_url: string;
  status: string;
  access_mode: "read_only" | "write_enabled";
  auth_provider?: string | null;
  github_owner?: string | null;
  github_repo?: string | null;
  github_user_login?: string | null;
  github_permissions?: {
    pull?: boolean;
    push?: boolean;
  };
  source?: "github" | "local";
  status_message?: string | null;
  index_progress?: { phase: string; done: number; total: number } | null;
  file_count?: number;
  chunk_count?: number;
  embedding?: string | null;
  last_commit?: string | null;
  last_synced_at?: string | null;
};

export type ProjectUpdates = {
  supported: boolean;
  has_updates: boolean;
  branch?: string | null;
  local_commit?: string | null;
  remote_commit?: string | null;
  last_synced_at?: string | null;
};

export type SyncResult = {
  status: "up_to_date" | "updated";
  message: string;
  changed_files: number;
  commit?: string | null;
  project: Project;
};

/** Thrown when syncing would discard local edits; the user can retry with force. */
export class SyncConflictError extends Error {}

export type UploadItem = { file: File; path: string };

export type UploadProgress = { uploadedFiles: number; totalFiles: number; skipped: number };

export type ChatSession = {
  id: string;
  project_id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

export type ChatResponse = {
  answer: string;
  sources: {
    file_path: string;
    start_line: number;
    end_line: number;
    content: string;
  }[];
  proposed_operations?: FileEditOperation[] | null;
  routed_agent?: string | null;
  agent_status?: string | null;
  suggested_workspace_mode?: string | null;
  suggested_action?: string | null;
  suggested_path?: string | null;
};

export type ChatMessageResponse = ChatResponse & {
  id: string;
  project_id: string;
  chat_id: string;
  question: string;
  created_at: string;
};

export type FileEntry = {
  path: string;
  name: string;
  size: number;
  modified_at: number;
};

export type FileContent = {
  path: string;
  content: string;
  size: number;
  line_count: number;
};

export type CodeSearchResult = {
  file_path: string;
  line_number: number;
  line: string;
};

export type FileEditOperation = {
  action: "create" | "edit" | "delete";
  path: string;
  content?: string;
};

export type EditChangeSet = {
  id: string;
  project_id: string;
  status: "pending" | "applied" | "rejected" | "rolled_back";
  files: string[];
  diff: string;
};

export type CommitAssistantPreview = {
  has_changes: boolean;
  changed_files: string[];
  commit_message: string;
  pr_title: string;
  pr_description: string;
  diff: string;
};

export type CreatedCommit = {
  commit_hash: string;
  commit_message: string;
  changed_files: string[];
  branch: string;
  remote: string;
  pushed: boolean;
  push_summary: string;
};

export type GitHubAuthStart = {
  auth_url: string;
  state: string;
};

export async function createProject(name: string, repoUrl: string): Promise<Project> {
  const response = await authFetch(`${API_BASE_URL}/api/projects`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, repo_url: repoUrl }),
  });

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }

  return response.json();
}

export async function listProjects(): Promise<Project[]> {
  const response = await authFetch(`${API_BASE_URL}/api/projects`);
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function deleteProject(projectId: string): Promise<void> {
  const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}`, {
    method: "DELETE",
  });

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
}

export async function reindexProject(projectId: string): Promise<Project> {
  const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}/reindex`, {
    method: "POST",
  });

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }

  return response.json();
}

export async function checkProjectUpdates(projectId: string): Promise<ProjectUpdates> {
  const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}/updates`);
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function syncProject(projectId: string, force = false): Promise<SyncResult> {
  const response = await authFetch(
    `${API_BASE_URL}/api/projects/${projectId}/sync${force ? "?force=true" : ""}`,
    { method: "POST" },
  );
  if (response.status === 409) {
    throw new SyncConflictError(await readApiError(response));
  }
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function createLocalProject(name: string): Promise<Project> {
  const response = await authFetch(`${API_BASE_URL}/api/projects/local`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function startLocalReupload(projectId: string): Promise<Project> {
  const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}/upload/start`, {
    method: "POST",
  });
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

const UPLOAD_BATCH_FILES = 150;
const UPLOAD_BATCH_BYTES = 8 * 1024 * 1024;

/**
 * Sends files in small batches so big folders never hit server limits, then
 * tells the server to index them. Reports progress after every batch.
 */
export async function uploadLocalFiles(
  projectId: string,
  items: UploadItem[],
  onProgress?: (progress: UploadProgress) => void,
): Promise<Project> {
  let uploadedFiles = 0;
  let skipped = 0;
  let index = 0;
  while (index < items.length) {
    const form = new FormData();
    let batchBytes = 0;
    let batchCount = 0;
    while (
      index < items.length &&
      batchCount < UPLOAD_BATCH_FILES &&
      (batchCount === 0 || batchBytes + items[index].file.size <= UPLOAD_BATCH_BYTES)
    ) {
      form.append("files", items[index].file, items[index].file.name);
      form.append("paths", items[index].path);
      batchBytes += items[index].file.size;
      batchCount += 1;
      index += 1;
    }
    const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}/upload/files`, {
      method: "POST",
      body: form,
    });
    if (!response.ok) {
      throw new Error(await readApiError(response));
    }
    const result = (await response.json()) as { saved: number; skipped: number };
    uploadedFiles += batchCount;
    skipped += result.skipped;
    onProgress?.({ uploadedFiles, totalFiles: items.length, skipped });
  }

  const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}/upload/finish`, {
    method: "POST",
  });
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function startGitHubProjectAuth(projectId: string): Promise<GitHubAuthStart> {
  const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}/github-auth/start`, {
    method: "POST",
  });

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }

  return response.json();
}

export async function listProjectFiles(projectId: string): Promise<FileEntry[]> {
  const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}/files`);
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function readProjectFile(projectId: string, path: string): Promise<FileContent> {
  const params = new URLSearchParams({ path });
  const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}/files/content?${params}`);
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function searchProjectCode(
  projectId: string,
  query: string,
): Promise<CodeSearchResult[]> {
  const params = new URLSearchParams({ query, limit: "100" });
  const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}/search?${params}`);
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function getProjectGitDiff(projectId: string): Promise<string> {
  const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}/git-diff`);
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  const payload = (await response.json()) as { diff: string };
  return payload.diff;
}

export async function previewCommitAssistant(
  projectId: string,
  context: string,
): Promise<CommitAssistantPreview> {
  const safeContext = context.trim().slice(0, 2000);
  const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}/commit-assistant/preview`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ context: safeContext }),
  });

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }

  return response.json();
}

export async function createCommit(
  projectId: string,
  commitMessage: string,
): Promise<CreatedCommit> {
  const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}/commit-assistant/commit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ commit_message: commitMessage }),
  });

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }

  return response.json();
}

export async function createEditChangeSet(
  projectId: string,
  operations: FileEditOperation[],
): Promise<EditChangeSet> {
  const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}/edit-change-sets`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operations }),
  });

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }

  return response.json();
}

export async function applyEditChangeSet(
  projectId: string,
  changeSetId: string,
): Promise<EditChangeSet> {
  return updateEditChangeSet(projectId, changeSetId, "apply");
}

export async function rejectEditChangeSet(
  projectId: string,
  changeSetId: string,
): Promise<EditChangeSet> {
  return updateEditChangeSet(projectId, changeSetId, "reject");
}

export async function rollbackEditChangeSet(
  projectId: string,
  changeSetId: string,
): Promise<EditChangeSet> {
  return updateEditChangeSet(projectId, changeSetId, "rollback");
}

async function updateEditChangeSet(
  projectId: string,
  changeSetId: string,
  action: "apply" | "reject" | "rollback",
): Promise<EditChangeSet> {
  const response = await authFetch(
    `${API_BASE_URL}/api/projects/${projectId}/edit-change-sets/${changeSetId}/${action}`,
    { method: "POST" },
  );

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }

  return response.json();
}

export async function createChatSession(projectId: string, title?: string): Promise<ChatSession> {
  const response = await authFetch(`${API_BASE_URL}/api/chat/projects/${projectId}/chats`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }

  return response.json();
}

export async function listChatSessions(projectId: string): Promise<ChatSession[]> {
  const response = await authFetch(`${API_BASE_URL}/api/chat/projects/${projectId}/chats`);
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function renameChatSession(
  projectId: string,
  chatId: string,
  title: string,
): Promise<ChatSession> {
  const response = await authFetch(`${API_BASE_URL}/api/chat/projects/${projectId}/chats/${chatId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }

  return response.json();
}

export async function deleteChatSession(projectId: string, chatId: string): Promise<void> {
  const response = await authFetch(`${API_BASE_URL}/api/chat/projects/${projectId}/chats/${chatId}`, {
    method: "DELETE",
  });

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
}

export async function sendMessage(
  projectId: string,
  chatId: string,
  message: string,
  responseLanguage = "auto",
): Promise<ChatResponse> {
  const response = await authFetch(`${API_BASE_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      project_id: projectId,
      chat_id: chatId,
      message,
      response_language: responseLanguage,
    }),
  });

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }

  return response.json();
}

export async function investigateCodebase(
  projectId: string,
  chatId: string,
  message: string,
  mode: "navigator" | "bug",
  responseLanguage = "auto",
): Promise<ChatResponse> {
  const response = await authFetch(`${API_BASE_URL}/api/chat/investigate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      project_id: projectId,
      chat_id: chatId,
      message,
      mode,
      response_language: responseLanguage,
    }),
  });

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }

  return response.json();
}

export async function createChangePlan(
  projectId: string,
  chatId: string,
  message: string,
  responseLanguage = "auto",
): Promise<ChatResponse> {
  const response = await authFetch(`${API_BASE_URL}/api/chat/plan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      project_id: projectId,
      chat_id: chatId,
      message,
      response_language: responseLanguage,
    }),
  });

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }

  return response.json();
}

export async function reviewCodeChanges(
  projectId: string,
  chatId: string,
  message?: string,
  changeSetId?: string,
  responseLanguage = "auto",
): Promise<ChatResponse> {
  const response = await authFetch(`${API_BASE_URL}/api/chat/review`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      project_id: projectId,
      chat_id: chatId,
      message: message || undefined,
      change_set_id: changeSetId || undefined,
      response_language: responseLanguage,
    }),
  });

  if (!response.ok) {
    throw new Error(await readApiError(response));
  }

  return response.json();
}

export async function listChatMessages(
  projectId: string,
  chatId: string,
): Promise<ChatMessageResponse[]> {
  const response = await authFetch(`${API_BASE_URL}/api/chat/projects/${projectId}/chats/${chatId}/messages`);
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function updateProfile(username: string): Promise<User> {
  const response = await authFetch(`${API_BASE_URL}/api/auth/profile/update`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username }),
  });
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function updatePassword(currentPassword: string, newPassword: string): Promise<{ message: string }> {
  const response = await authFetch(`${API_BASE_URL}/api/auth/profile/password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  });
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export async function unlinkGitHub(): Promise<User> {
  const response = await authFetch(`${API_BASE_URL}/api/auth/profile/unlink-github`, {
    method: "POST",
  });
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

export type GitHubRepo = {
  name: string;
  full_name: string;
  html_url: string;
  clone_url: string;
  private: boolean;
  permissions: {
    pull: boolean;
    push: boolean;
  };
};

export async function listGitHubRepos(): Promise<GitHubRepo[]> {
  const response = await authFetch(`${API_BASE_URL}/api/projects/github/repos`);
  if (!response.ok) {
    throw new Error(await readApiError(response));
  }
  return response.json();
}

async function readApiError(response: Response): Promise<string> {
  const text = await response.text();
  try {
    const parsed = JSON.parse(text) as { detail?: string };
    return parsed.detail ?? text;
  } catch {
    return text || `Request failed with status ${response.status}`;
  }
}

// ---------------------------------------------------------------------------
// Security analysis
// ---------------------------------------------------------------------------

export type SecuritySeverity = "critical" | "high" | "medium" | "low" | "info";
export type SecurityCategory = "code" | "secret" | "dependency" | "supply_chain" | "config" | "sensitive_file";

export type SecurityAdvisory = {
  id: string;
  cves: string[];
  severity: SecuritySeverity;
  cvss: number | null;
  summary: string;
  fixed_in: string | null;
  url: string;
};

export type SecurityAIExplanation = {
  verdict: "true_positive" | "likely_false_positive" | "needs_context";
  verdict_reason: string;
  explanation: string;
  attack_scenario: string;
  impact: string;
  fix_steps: string[];
  fixed_code: string;
  severity_assessment: "agree" | "higher" | "lower";
  severity_reason: string;
  generated_at?: string;
};

export type SecurityFinding = {
  fingerprint: string;
  category: SecurityCategory;
  severity: SecuritySeverity;
  title: string;
  message: string;
  tool: string;
  rule_id: string;
  related_rules: string[];
  file_path: string;
  start_line: number;
  end_line: number;
  occurrences?: number[];
  snippet: { start_line: number; text: string } | null;
  cwe: string[];
  owasp: string[];
  references: string[];
  confidence: string;
  needs_review: boolean;
  non_production: boolean;
  is_new?: boolean;
  autofix: string | null;
  package?: {
    ecosystem: string;
    name: string;
    version: string | null;
    direct: boolean;
    upgrade_to?: string | null;
    advisories?: SecurityAdvisory[];
  };
  guidance: { impact: string; fix: string[]; reference?: string; cwe?: string };
  ai?: SecurityAIExplanation;
  dismissed: boolean;
  dismiss_reason: string | null;
};

export type SecurityToolRun = {
  label: string;
  status: "ok" | "unavailable" | "failed";
  findings: number;
  seconds?: number;
  detail?: string;
  stats?: Record<string, unknown>;
};

export type SecurityReport = {
  status: "none" | "queued" | "running" | "completed" | "failed";
  id?: string;
  trigger?: string;
  phase?: string;
  progress?: { done: number; total: number };
  error?: string | null;
  commit?: string | null;
  file_count?: number;
  created_at?: string;
  started_at?: string | null;
  finished_at?: string | null;
  tools?: Record<string, SecurityToolRun>;
  ai_status?: { explained: number; error: string | null } | null;
  summary?: {
    total: number;
    counts: Record<SecuritySeverity, number>;
    by_category: Partial<Record<SecurityCategory, number>>;
    dismissed: number;
    new: number;
    grade: "A" | "B" | "C" | "D" | "E" | "F";
  };
  findings?: SecurityFinding[];
  tools_installed: { semgrep: boolean; detect_secrets: boolean; git: boolean };
};

export async function getSecurityReport(projectId: string): Promise<SecurityReport> {
  const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}/security`);
  if (!response.ok) throw new Error(await readApiError(response));
  return response.json();
}

export async function startSecurityScan(projectId: string): Promise<SecurityReport> {
  const response = await authFetch(`${API_BASE_URL}/api/projects/${projectId}/security/scan`, { method: "POST" });
  if (!response.ok) throw new Error(await readApiError(response));
  return response.json();
}

export async function explainSecurityFinding(projectId: string, fingerprint: string): Promise<SecurityAIExplanation> {
  const response = await authFetch(
    `${API_BASE_URL}/api/projects/${projectId}/security/findings/${fingerprint}/explain`,
    { method: "POST" },
  );
  if (!response.ok) throw new Error(await readApiError(response));
  return response.json();
}

export async function dismissSecurityFinding(
  projectId: string,
  fingerprint: string,
  dismissed: boolean,
  reason = "",
): Promise<void> {
  const response = await authFetch(
    `${API_BASE_URL}/api/projects/${projectId}/security/findings/${fingerprint}/dismiss`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dismissed, reason }) },
  );
  if (!response.ok) throw new Error(await readApiError(response));
}
