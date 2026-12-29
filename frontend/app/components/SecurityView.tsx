"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  EyeOff,
  FileCode2,
  KeyRound,
  Loader2,
  Package,
  RefreshCw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Undo2,
  XCircle,
} from "lucide-react";
import {
  dismissSecurityFinding,
  explainSecurityFinding,
  getSecurityReport,
  SecurityCategory,
  SecurityFinding,
  SecurityReport,
  SecuritySeverity,
  startSecurityScan,
} from "@/lib/api";

const SEVERITIES: SecuritySeverity[] = ["critical", "high", "medium", "low", "info"];

const SEVERITY_STYLE: Record<
  SecuritySeverity,
  { label: string; badge: string; dot: string; text: string; bar: string; meaning: string }
> = {
  critical: {
    label: "Critical",
    badge: "bg-rose-500/10 text-rose-500 ring-1 ring-inset ring-rose-500/25",
    dot: "bg-rose-600",
    text: "text-rose-500",
    bar: "bg-rose-600",
    meaning: "Can be exploited easily. Fix before deploying.",
  },
  high: {
    label: "High",
    badge: "bg-orange-500/10 text-orange-500 ring-1 ring-inset ring-orange-500/25",
    dot: "bg-orange-500",
    text: "text-orange-500",
    bar: "bg-orange-500",
    meaning: "Serious risk. Plan a fix soon.",
  },
  medium: {
    label: "Medium",
    badge: "bg-amber-500/10 text-amber-500 ring-1 ring-inset ring-amber-500/25",
    dot: "bg-amber-400",
    text: "text-amber-500",
    bar: "bg-amber-400",
    meaning: "Worth fixing; harder to exploit.",
  },
  low: {
    label: "Low",
    badge: "bg-sky-500/10 text-sky-500 ring-1 ring-inset ring-sky-500/25",
    dot: "bg-sky-500",
    text: "text-sky-500",
    bar: "bg-sky-500",
    meaning: "Minor hardening.",
  },
  info: {
    label: "Info",
    badge: "bg-surface2 text-textSecondary ring-1 ring-inset ring-line",
    dot: "bg-textMuted",
    text: "text-textMuted",
    bar: "bg-textMuted",
    meaning: "For your information only.",
  },
};

const CATEGORY: Record<SecurityCategory, { label: string; icon: typeof FileCode2 }> = {
  code: { label: "Code", icon: FileCode2 },
  secret: { label: "Secrets", icon: KeyRound },
  dependency: { label: "Vulnerable dependencies", icon: Package },
  supply_chain: { label: "Supply chain", icon: Package },
  config: { label: "Configuration", icon: Settings2 },
  sensitive_file: { label: "Sensitive files", icon: KeyRound },
};

const GRADE_STYLE: Record<string, string> = {
  A: "border-emerald-500/40 bg-emerald-500/10 text-emerald-500",
  B: "border-lime-500/40 bg-lime-500/10 text-lime-500",
  C: "border-amber-400/40 bg-amber-400/10 text-amber-500",
  D: "border-orange-500/40 bg-orange-500/10 text-orange-500",
  E: "border-rose-500/40 bg-rose-500/10 text-rose-500",
  F: "border-rose-600/50 bg-rose-600/10 text-rose-500",
};

const GRADE_TEXT: Record<string, string> = {
  A: "No significant issues in production code.",
  B: "A few medium-severity issues.",
  C: "Several medium-severity issues.",
  D: "High-severity issues need attention.",
  E: "Multiple high-severity issues.",
  F: "Critical issues: fix these before deploying.",
};

type SecurityViewProps = {
  selectedProjectId: string;
  projectStatus?: string;
};

function formatTime(value?: string | null) {
  if (!value) return "";
  const date = new Date(value.endsWith("Z") || value.includes("+") ? value : `${value}Z`);
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function SecurityView({ selectedProjectId, projectStatus }: SecurityViewProps) {
  const [report, setReport] = useState<SecurityReport | null>(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [severityFilter, setSeverityFilter] = useState<SecuritySeverity | "all">("all");
  const [categoryFilter, setCategoryFilter] = useState<SecurityCategory | "all">("all");
  const [showReview, setShowReview] = useState(true);
  const [showNonProduction, setShowNonProduction] = useState(true);
  const [showDismissed, setShowDismissed] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!selectedProjectId) return;
    try {
      setReport(await getSecurityReport(selectedProjectId));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the security report.");
    }
  }, [selectedProjectId]);

  useEffect(() => {
    setReport(null);
    setExpanded(null);
    load();
  }, [load]);

  const active = report?.status === "queued" || report?.status === "running";
  const projectBusy = projectStatus === "importing" || projectStatus === "indexing";

  // Poll while a scan runs (or while the project is still indexing, after which a scan starts by itself).
  useEffect(() => {
    if (!active && !projectBusy) return;
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [active, projectBusy, load]);

  async function runScan() {
    setStarting(true);
    try {
      setReport(await startSecurityScan(selectedProjectId));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start the scan.");
    } finally {
      setStarting(false);
    }
  }

  const updateFinding = useCallback((fingerprint: string, patch: Partial<SecurityFinding>) => {
    setReport((current) =>
      current?.findings
        ? { ...current, findings: current.findings.map((item) => (item.fingerprint === fingerprint ? { ...item, ...patch } : item)) }
        : current,
    );
  }, []);

  const findings = report?.findings ?? [];
  const visible = useMemo(
    () =>
      findings.filter(
        (item) =>
          (showDismissed ? item.dismissed : !item.dismissed) &&
          (severityFilter === "all" || item.severity === severityFilter) &&
          (categoryFilter === "all" || item.category === categoryFilter) &&
          (showReview || !item.needs_review) &&
          (showNonProduction || !item.non_production),
      ),
    [findings, showDismissed, severityFilter, categoryFilter, showReview, showNonProduction],
  );

  if (!selectedProjectId) {
    return <div className="flex flex-1 items-center justify-center text-sm text-textMuted">Select a project first.</div>;
  }

  const summary = report?.summary;
  const categoriesPresent = (Object.keys(CATEGORY) as SecurityCategory[]).filter((key) =>
    findings.some((item) => item.category === key && !item.dismissed),
  );

  const counts = summary?.counts;
  const countTotal = counts ? SEVERITIES.reduce((sum, severity) => sum + (counts[severity] ?? 0), 0) : 0;
  const firstSeverity = counts ? SEVERITIES.find((severity) => counts[severity] > 0) : undefined;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto py-4">
      <div className="mx-auto max-w-5xl space-y-5 px-1">
        {/* Report header */}
        <section className="overflow-hidden rounded-xl border border-line bg-panel">
          <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center">
            {summary && report?.status === "completed" ? (
              <div className="flex shrink-0 flex-col items-center">
                <div
                  className={`flex h-16 w-16 items-center justify-center rounded-2xl border-2 text-3xl font-bold ${GRADE_STYLE[summary.grade]}`}
                  title="Security grade, from open issues in production code"
                >
                  {summary.grade}
                </div>
                <span className="mt-1.5 text-[11px] uppercase tracking-wider text-textMuted">Grade</span>
              </div>
            ) : (
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-2 border-line bg-surface2 text-textSecondary">
                {active ? <Loader2 size={26} className="animate-spin" /> : <ShieldAlert size={26} />}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium uppercase tracking-wider text-textMuted">Security report</p>
              <h2 className="mt-1 text-lg font-semibold leading-snug text-ink">
                {report?.status === "completed" && summary
                  ? summary.total === 0
                    ? "No open security issues found"
                    : `${summary.total} open issue${summary.total === 1 ? "" : "s"} to look at`
                  : report?.status === "failed"
                    ? "The last scan failed"
                    : active
                      ? "Scanning your project…"
                      : projectBusy
                        ? "Waiting for the import to finish"
                        : "This project has not been scanned yet"}
              </h2>
              <p className="mt-1 text-sm text-textSecondary">
                {report?.status === "completed" && summary
                  ? summary.total === 0
                    ? "None of the scanners reported a problem in production code."
                    : GRADE_TEXT[summary.grade]
                  : projectBusy
                    ? "A scan starts by itself when the import finishes."
                    : active
                      ? "You can keep working; results fill in as each check finishes."
                      : "Run a scan to check the code, secrets, dependencies and configuration."}
              </p>
              {report?.finished_at && (
                <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-textMuted">
                  <span>Scanned {formatTime(report.finished_at)}</span>
                  {report.commit ? <span className="font-mono">commit {report.commit.slice(0, 7)}</span> : null}
                  {report.file_count ? <span>{report.file_count.toLocaleString()} files</span> : null}
                  {summary?.new ? <span className="text-accent-text">{summary.new} new since last scan</span> : null}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={runScan}
              disabled={active || starting || projectBusy}
              className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-lg border border-line-strong bg-surface2 px-4 py-2 text-sm font-medium text-ink transition hover:bg-surface3 disabled:opacity-50 sm:self-center"
            >
              {active || starting ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
              {active ? "Scanning…" : report?.status === "none" || !report ? "Run security scan" : "Scan again"}
            </button>
          </div>

          {active && report?.progress && (
            <div className="border-t border-line px-5 py-4">
              <div className="mb-2 flex justify-between text-xs">
                <span className="font-medium text-ink">{report.phase}</span>
                <span className="text-textMuted">
                  Step {Math.min(report.progress.done + 1, report.progress.total)} of {report.progress.total}
                </span>
              </div>
              <div className="flex gap-1">
                {Array.from({ length: report.progress.total }).map((_, index) => (
                  <span
                    key={index}
                    className={`h-1.5 flex-1 rounded-full ${
                      index < report.progress!.done
                        ? "bg-accent"
                        : index === report.progress!.done
                          ? "animate-pulse bg-accent/50"
                          : "bg-surface2"
                    }`}
                  />
                ))}
              </div>
              <p className="mt-2 text-xs text-textMuted">
                Results appear below as each scanner finishes. Large repositories can take several minutes.
              </p>
            </div>
          )}

          {summary && counts && (report?.status === "completed" || active) && (
            <div className="border-t border-line px-5 py-4">
              {countTotal > 0 ? (
                <div className="flex h-2 overflow-hidden rounded-full bg-surface2">
                  {SEVERITIES.map((severity) =>
                    counts[severity] ? (
                      <span
                        key={severity}
                        className={`h-full ${SEVERITY_STYLE[severity].bar} border-r-2 border-panel last:border-r-0`}
                        style={{ width: `${(counts[severity] / countTotal) * 100}%` }}
                        title={`${counts[severity]} ${SEVERITY_STYLE[severity].label}`}
                      />
                    ) : null,
                  )}
                </div>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {SEVERITIES.map((severity) => {
                  const selected = severityFilter === severity;
                  const count = counts[severity];
                  return (
                    <button
                      key={severity}
                      type="button"
                      onClick={() => setSeverityFilter(severityFilter === severity ? "all" : severity)}
                      title={`${SEVERITY_STYLE[severity].meaning} Click to ${selected ? "show all" : "show only these"}.`}
                      className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm transition ${
                        selected
                          ? "border-line-strong bg-surface2 text-ink"
                          : "border-transparent text-textSecondary hover:bg-surface2 hover:text-ink"
                      } ${count ? "" : "opacity-50"}`}
                    >
                      <span className={`h-2 w-2 rounded-full ${SEVERITY_STYLE[severity].dot}`} />
                      <span className="font-semibold tabular-nums text-ink">{count}</span>
                      {SEVERITY_STYLE[severity].label}
                      {selected ? <XCircle size={13} className="text-textMuted" /> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {report?.status === "completed" && firstSeverity && counts && (firstSeverity === "critical" || firstSeverity === "high") && (
            <div className="flex items-start gap-3 border-t border-line bg-surface2/40 px-5 py-3 text-sm">
              <ArrowRight size={16} className={`mt-0.5 shrink-0 ${SEVERITY_STYLE[firstSeverity].text}`} />
              <p className="text-textSecondary">
                <span className="font-medium text-ink">Where to start: </span>
                the {counts[firstSeverity]} {SEVERITY_STYLE[firstSeverity].label.toLowerCase()} issue
                {counts[firstSeverity] === 1 ? "" : "s"}. {SEVERITY_STYLE[firstSeverity].meaning} Open an issue to see
                the exact line, why it matters and how to fix it.
              </p>
            </div>
          )}

          {(error || report?.error) && (
            <div className="flex items-start gap-2 border-t border-rose-500/20 bg-rose-dim px-5 py-3 text-sm text-rose-500">
              <XCircle size={16} className="mt-0.5 shrink-0" />
              <span>{error || report?.error}</span>
            </div>
          )}
        </section>

        {/* Filters + list */}
        {findings.length > 0 && (
          <section className="overflow-hidden rounded-xl border border-line bg-panel">
            <div className="flex overflow-x-auto border-b border-line px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <FilterChip active={categoryFilter === "all"} onClick={() => setCategoryFilter("all")}>
                All issues
              </FilterChip>
              {categoriesPresent.map((key) => (
                <FilterChip key={key} active={categoryFilter === key} onClick={() => setCategoryFilter(key)}>
                  {CATEGORY[key].label}
                  <span className="ml-1.5 rounded bg-surface2 px-1.5 py-px text-[11px] tabular-nums text-textMuted">
                    {summary?.by_category[key] ?? 0}
                  </span>
                </FilterChip>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line px-4 py-2.5">
              <span className="text-xs text-textMuted">Include</span>
              <Toggle checked={showReview} onChange={setShowReview} label="Needs review" />
              <Toggle checked={showNonProduction} onChange={setShowNonProduction} label="Test & example code" />
              <Toggle checked={showDismissed} onChange={setShowDismissed} label={`Dismissed (${summary?.dismissed ?? 0})`} />
              <span className="ml-auto text-xs tabular-nums text-textMuted">
                Showing {visible.length} of {findings.length}
              </span>
            </div>

            {visible.length === 0 ? (
              <div className="p-10 text-center text-sm text-textMuted">No issues match these filters.</div>
            ) : (
              <ul>
                {visible.map((finding, index) => (
                  <li key={finding.fingerprint}>
                    {(index === 0 || visible[index - 1].severity !== finding.severity) && (
                      <div className="flex items-center gap-2 border-b border-line bg-surface2/40 px-4 py-1.5 text-[11px] font-medium uppercase tracking-wider text-textMuted">
                        <span className={`h-1.5 w-1.5 rounded-full ${SEVERITY_STYLE[finding.severity].dot}`} />
                        {SEVERITY_STYLE[finding.severity].label}
                        <span className="normal-case tracking-normal">· {SEVERITY_STYLE[finding.severity].meaning}</span>
                      </div>
                    )}
                    <FindingCard
                      projectId={selectedProjectId}
                      finding={finding}
                      open={expanded === finding.fingerprint}
                      onToggle={() => setExpanded(expanded === finding.fingerprint ? null : finding.fingerprint)}
                      onUpdate={updateFinding}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {report?.status === "completed" && findings.length === 0 && (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-line bg-panel p-10 text-center">
            <ShieldCheck size={32} className="text-emerald-500" />
            <p className="text-sm font-medium text-ink">No security issues found</p>
            <p className="max-w-md text-xs text-textSecondary">
              No scanner reported a problem. Automated scanning cannot prove code is secure: business-logic and
              authorization flaws still need a human review.
            </p>
          </div>
        )}

        {/* Scanners */}
        {report?.tools && Object.keys(report.tools).length > 0 && <ToolsPanel report={report} />}

        <p className="px-1 pb-2 text-xs leading-relaxed text-textMuted">
          Findings come from Semgrep (static analysis), detect-secrets, the OSV.dev vulnerability database and the
          PyPI/npm registries. AI text only explains what those tools found; it never adds issues. Secret values are
          masked everywhere.
        </p>
      </div>
    </div>
  );
}

function ToolsPanel({ report }: { report: SecurityReport }) {
  const [open, setOpen] = useState(false);
  const tools = Object.entries(report.tools ?? {});
  const problems = tools.filter(([, tool]) => tool.status !== "ok");
  return (
    <section className="rounded-xl border border-line bg-panel">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm">
        {problems.length ? (
          <AlertTriangle size={16} className="shrink-0 text-amber-500" />
        ) : (
          <CheckCircle2 size={16} className="shrink-0 text-emerald-500" />
        )}
        <span className="min-w-0 flex-1">
          <span className="font-medium text-ink">How this report was made</span>
          <span className="ml-2 text-textMuted">
            {tools.length - problems.length} of {tools.length} checks ran
            {problems.length ? ` · ${problems.map(([, tool]) => tool.label).join(", ")} did not` : ""}
          </span>
        </span>
        {report.ai_status?.error && <span className="text-xs text-amber-500">AI explanations unavailable</span>}
        {open ? <ChevronDown size={15} className="text-textMuted" /> : <ChevronRight size={15} className="text-textMuted" />}
      </button>
      {open && (
        <div className="grid gap-px overflow-hidden border-t border-line bg-line sm:grid-cols-2">
          {tools.map(([key, tool]) => (
            <div key={key} className="flex items-start gap-2.5 bg-panel px-4 py-3 text-sm">
              {tool.status === "ok" ? (
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-500" />
              ) : (
                <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-500" />
              )}
              <div className="min-w-0">
                <p className="font-medium text-ink">{tool.label}</p>
                <p className="text-xs text-textMuted">
                  {tool.findings} finding{tool.findings === 1 ? "" : "s"}
                  {tool.seconds !== undefined ? ` · ${tool.seconds}s` : ""}
                  {typeof tool.stats?.rules === "number" ? ` · ${tool.stats.rules} rules` : ""}
                  {typeof tool.stats?.versions_checked === "number" ? ` · ${tool.stats.versions_checked} package versions checked` : ""}
                  {typeof tool.stats?.version === "string" && tool.stats.version ? ` · v${String(tool.stats.version).replace(/^v/, "")}` : ""}
                </p>
                {tool.detail && <p className="mt-1 text-xs text-textSecondary">{tool.detail}</p>}
                {Array.isArray(tool.stats?.manifests) && (tool.stats.manifests as string[]).length > 0 && (
                  <p className="mt-1 text-xs text-textMuted">Read: {(tool.stats.manifests as string[]).slice(0, 8).join(", ")}</p>
                )}
                {Array.isArray(tool.stats?.unpinned) && (tool.stats.unpinned as string[]).length > 0 && (
                  <p className="mt-1 text-xs text-textMuted">
                    Not checked (no exact version or lockfile): {(tool.stats.unpinned as string[]).slice(0, 8).join(", ")}
                    {(tool.stats.unpinned as string[]).length > 8 ? "…" : ""}
                  </p>
                )}
              </div>
            </div>
          ))}
          {report.ai_status?.error && <p className="bg-panel px-4 py-3 text-xs text-amber-500 sm:col-span-2">AI: {report.ai_status.error}</p>}
        </div>
      )}
    </section>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`-mb-px inline-flex shrink-0 items-center whitespace-nowrap border-b-2 px-3 py-3 text-sm transition ${
        active ? "border-accent font-medium text-ink" : "border-transparent text-textSecondary hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer select-none items-center gap-2 text-xs text-textSecondary hover:text-ink">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="peer sr-only" />
      <span className="relative h-4 w-7 rounded-full bg-surface3 transition after:absolute after:left-0.5 after:top-0.5 after:h-3 after:w-3 after:rounded-full after:bg-white after:transition peer-checked:bg-accent peer-checked:after:translate-x-3 peer-focus-visible:ring-2 peer-focus-visible:ring-accent/50" />
      {label}
    </label>
  );
}

function FindingCard({
  projectId,
  finding,
  open,
  onToggle,
  onUpdate,
}: {
  projectId: string;
  finding: SecurityFinding;
  open: boolean;
  onToggle: () => void;
  onUpdate: (fingerprint: string, patch: Partial<SecurityFinding>) => void;
}) {
  const style = SEVERITY_STYLE[finding.severity];
  const Icon = CATEGORY[finding.category]?.icon ?? ShieldAlert;
  return (
    <div className={`relative border-b border-line ${open ? "bg-surface2/30" : ""} ${finding.dismissed ? "opacity-60" : ""}`}>
      <span className={`absolute inset-y-0 left-0 w-[3px] ${style.bar}`} aria-hidden />
      <button type="button" onClick={onToggle} className="flex w-full items-start gap-3 py-3 pl-5 pr-4 text-left transition hover:bg-surface2/40">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface2 text-textSecondary">
          <Icon size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-medium text-ink">{finding.title}</span>
            {finding.is_new && <Tag className="bg-accent-dim text-accent-text">New</Tag>}
            {finding.needs_review && <Tag className="bg-amber-dim text-amber-500">Needs review</Tag>}
            {finding.non_production && <Tag className="bg-surface2 text-textSecondary">Test/example code</Tag>}
            {finding.ai?.verdict === "likely_false_positive" && <Tag className="bg-surface2 text-textSecondary">AI: likely false positive</Tag>}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-textMuted">
            <span className="font-mono text-textSecondary">
              {finding.file_path}:{finding.start_line}
            </span>
            {finding.occurrences ? <span>+{finding.occurrences.length - 1} more</span> : null}
            <span aria-hidden>·</span>
            <span>{CATEGORY[finding.category]?.label}</span>
            <span aria-hidden>·</span>
            <span>found by {finding.tool}</span>
          </div>
        </div>
        <span className={`mt-1 hidden shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold sm:inline ${style.badge}`}>
          {style.label}
        </span>
        <ChevronDown size={16} className={`mt-1.5 shrink-0 text-textMuted transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <FindingDetails projectId={projectId} finding={finding} onUpdate={onUpdate} />}
    </div>
  );
}

function Tag({ className, children }: { className: string; children: React.ReactNode }) {
  return <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${className}`}>{children}</span>;
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="relative pl-9">
      <span className="absolute left-0 top-0 flex h-6 w-6 items-center justify-center rounded-full border border-line-strong bg-panel text-[11px] font-semibold text-textSecondary">
        {n}
      </span>
      <h4 className="mb-2 pt-0.5 text-sm font-semibold text-ink">{title}</h4>
      {children}
    </div>
  );
}

function FindingDetails({
  projectId,
  finding,
  onUpdate,
}: {
  projectId: string;
  finding: SecurityFinding;
  onUpdate: (fingerprint: string, patch: Partial<SecurityFinding>) => void;
}) {
  const [explaining, setExplaining] = useState(false);
  const [aiError, setAiError] = useState("");
  const [dismissing, setDismissing] = useState(false);

  async function explain() {
    setExplaining(true);
    setAiError("");
    try {
      onUpdate(finding.fingerprint, { ai: await explainSecurityFinding(projectId, finding.fingerprint) });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "The AI explanation failed.");
    } finally {
      setExplaining(false);
    }
  }

  async function toggleDismiss() {
    setDismissing(true);
    try {
      const dismissed = !finding.dismissed;
      const reason = dismissed ? window.prompt("Why is this not a problem? (optional)") ?? "" : "";
      await dismissSecurityFinding(projectId, finding.fingerprint, dismissed, reason);
      onUpdate(finding.fingerprint, { dismissed, dismiss_reason: dismissed ? reason : null });
    } finally {
      setDismissing(false);
    }
  }

  const advisories = finding.package?.advisories ?? [];
  const references = finding.references.filter((url) => !advisories.some((advisory) => advisory.url === url));

  return (
    <div className="space-y-6 py-5 pl-5 pr-4 text-sm sm:pl-16">
      <Step n={1} title="What was found">
        <p className="leading-relaxed text-textSecondary">{finding.message}</p>
        {finding.snippet && (
          <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-brand-sidebar">
            <div className="flex items-center justify-between border-b border-line px-3 py-1.5 font-mono text-xs text-textMuted">
              <span className="truncate">{finding.file_path}</span>
              <span className="shrink-0">
                line {finding.start_line}
                {finding.end_line !== finding.start_line ? `–${finding.end_line}` : ""}
              </span>
            </div>
            <pre className="py-2 font-mono text-xs leading-5">
              {finding.snippet.text.split("\n").map((line, index) => {
                const number = finding.snippet!.start_line + index;
                const hit = number >= finding.start_line && number <= finding.end_line;
                return (
                  <div key={index} className={`flex border-l-2 px-3 ${hit ? "border-rose-500 bg-rose-dim" : "border-transparent"}`}>
                    <span className="mr-4 w-8 shrink-0 select-none text-right text-textMuted">{number}</span>
                    <span className={hit ? "text-ink" : "text-textSecondary"}>{line || " "}</span>
                  </div>
                );
              })}
            </pre>
          </div>
        )}
        {finding.occurrences && (
          <p className="mt-2 text-xs text-textMuted">The same problem is also on lines {finding.occurrences.slice(1).join(", ")}.</p>
        )}
        {advisories.length > 0 && (
          <div className="mt-3 overflow-hidden rounded-lg border border-line">
            <div className="border-b border-line bg-surface2/50 px-3 py-1.5 text-xs text-textSecondary">
              Known advisories for <span className="font-mono text-ink">{finding.package?.name} {finding.package?.version}</span>
              {finding.package && !finding.package.direct ? " (pulled in by another package)" : ""}
            </div>
            {advisories.map((advisory) => (
              <div key={advisory.id} className="flex items-start gap-3 border-b border-line px-3 py-2.5 last:border-0">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${SEVERITY_STYLE[advisory.severity].dot}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2">
                    <a href={advisory.url} target="_blank" rel="noreferrer" className="font-mono text-xs text-accent-text hover:underline">
                      {advisory.id}
                    </a>
                    {advisory.cves.length > 0 && <span className="font-mono text-xs text-textMuted">{advisory.cves.join(", ")}</span>}
                    {advisory.cvss !== null && <span className="text-xs text-textMuted">CVSS {advisory.cvss}</span>}
                  </div>
                  <p className="mt-0.5 text-xs text-textSecondary">{advisory.summary}</p>
                </div>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] ${
                    advisory.fixed_in ? "bg-emerald-dim text-emerald-500" : "bg-surface2 text-textMuted"
                  }`}
                >
                  {advisory.fixed_in ? `fixed in ${advisory.fixed_in}` : "no fix yet"}
                </span>
              </div>
            ))}
          </div>
        )}
      </Step>

      <Step n={2} title="Why it matters">
        <p className="leading-relaxed text-textSecondary">{finding.guidance.impact}</p>
      </Step>

      <Step n={3} title="How to fix it">
        <ol className="space-y-1.5 text-textSecondary">
          {finding.guidance.fix.map((step, index) => (
            <li key={index} className="flex gap-2 leading-relaxed">
              <CheckCircle2 size={14} className="mt-[3px] shrink-0 text-emerald-500" />
              <span>{step}</span>
            </li>
          ))}
        </ol>
        {finding.autofix && (
          <div className="mt-3">
            <p className="mb-1 text-xs text-textMuted">Suggested replacement from the rule:</p>
            <pre className="overflow-x-auto rounded-lg border border-emerald-500/20 bg-brand-sidebar px-3 py-2 font-mono text-xs text-emerald-500">{finding.autofix}</pre>
          </div>
        )}
      </Step>

      <Step n={4} title="Second opinion from AI">
        <div className="rounded-lg border border-line bg-panel p-4">
          {finding.ai ? (
            <AIExplanation ai={finding.ai} />
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs leading-relaxed text-textSecondary">
                Ask the AI to read this exact code: is it a real problem here, how could someone exploit it, and what
                would the corrected code look like?
              </p>
              <button
                type="button"
                onClick={explain}
                disabled={explaining}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white transition hover:bg-accent-light disabled:opacity-50"
              >
                {explaining ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                {explaining ? "Analysing…" : "Explain with AI"}
              </button>
            </div>
          )}
          {aiError && <p className="mt-2 text-xs text-rose-500">{aiError}</p>}
        </div>
      </Step>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-textMuted">Learn more</span>
          {finding.cwe.slice(0, 2).map((cwe) => {
            const id = cwe.match(/CWE-(\d+)/)?.[1];
            return id ? (
              <a
                key={cwe}
                href={`https://cwe.mitre.org/data/definitions/${id}.html`}
                target="_blank"
                rel="noreferrer"
                title={cwe}
                className="rounded-md border border-line px-2 py-0.5 font-mono text-[11px] text-textSecondary transition hover:border-line-strong hover:text-ink"
              >
                CWE-{id}
              </a>
            ) : null;
          })}
          {finding.owasp.slice(0, 1).map((item) => (
            <span key={item} className="rounded-md border border-line px-2 py-0.5 text-[11px] text-textSecondary">
              OWASP {item.split(" - ")[0]}
            </span>
          ))}
          {references.slice(0, 3).map((url) => (
            <a
              key={url}
              href={url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex max-w-[16rem] items-center gap-1 truncate rounded-md border border-line px-2 py-0.5 text-[11px] text-accent-text transition hover:border-line-strong"
            >
              <ExternalLink size={10} className="shrink-0" />
              <span className="truncate">{url.replace(/^https?:\/\/(www\.)?/, "")}</span>
            </a>
          ))}
          {finding.guidance.reference && !references.includes(finding.guidance.reference) && (
            <a
              href={finding.guidance.reference}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-[11px] text-accent-text transition hover:border-line-strong"
            >
              <ExternalLink size={10} />
              OWASP guidance
            </a>
          )}
        </div>
        <button
          type="button"
          onClick={toggleDismiss}
          disabled={dismissing}
          className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-xs text-textSecondary transition hover:border-line-strong hover:text-ink disabled:opacity-50"
        >
          {finding.dismissed ? <Undo2 size={13} /> : <EyeOff size={13} />}
          {finding.dismissed ? "Restore" : "Not a problem? Dismiss"}
        </button>
      </div>
      {finding.dismissed && finding.dismiss_reason && (
        <p className="text-xs text-textMuted">Dismissed: {finding.dismiss_reason}</p>
      )}
      <p className="font-mono text-[11px] text-textMuted">
        Rule: {finding.rule_id}
        {finding.related_rules.length ? ` (+${finding.related_rules.length} related)` : ""}
      </p>
    </div>
  );
}

const VERDICT: Record<string, { label: string; className: string }> = {
  true_positive: { label: "Real issue in this code", className: "bg-rose-dim text-rose-500" },
  likely_false_positive: { label: "Likely a false positive", className: "bg-emerald-dim text-emerald-500" },
  needs_context: { label: "Depends on context", className: "bg-amber-dim text-amber-500" },
};

function AIExplanation({ ai }: { ai: NonNullable<SecurityFinding["ai"]> }) {
  const verdict = VERDICT[ai.verdict] ?? VERDICT.needs_context;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Sparkles size={13} className="text-accent-text" />
        <span className="font-semibold text-ink">AI verdict</span>
        <span className={`rounded-md px-2 py-0.5 font-medium ${verdict.className}`}>{verdict.label}</span>
      </div>
      {ai.verdict_reason && <p className="text-xs text-textSecondary">{ai.verdict_reason}</p>}
      <p className="leading-relaxed text-textSecondary">{ai.explanation}</p>
      {ai.attack_scenario && (
        <div className="rounded-md border-l-2 border-rose-500/50 bg-surface2/40 px-3 py-2">
          <h5 className="mb-1 text-xs font-semibold text-ink">How it could be exploited</h5>
          <p className="leading-relaxed text-textSecondary">{ai.attack_scenario}</p>
        </div>
      )}
      {ai.impact && (
        <div>
          <h5 className="mb-1 text-xs font-semibold text-ink">Impact</h5>
          <p className="leading-relaxed text-textSecondary">{ai.impact}</p>
        </div>
      )}
      {ai.fix_steps.length > 0 && (
        <div>
          <h5 className="mb-1 text-xs font-semibold text-ink">Fix</h5>
          <ol className="list-decimal space-y-1 pl-4 text-textSecondary marker:text-textMuted">
            {ai.fix_steps.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
        </div>
      )}
      {ai.fixed_code && (
        <div>
          <h5 className="mb-1 text-xs font-semibold text-ink">Corrected code</h5>
          <pre className="overflow-x-auto rounded-lg border border-emerald-500/20 bg-brand-sidebar px-3 py-2 font-mono text-xs leading-5 text-emerald-500">{ai.fixed_code}</pre>
        </div>
      )}
      {ai.severity_assessment !== "agree" && ai.severity_reason && (
        <p className="text-xs text-textMuted">
          Severity may be {ai.severity_assessment} than reported: {ai.severity_reason}
        </p>
      )}
      <p className="text-[11px] text-textMuted">AI-generated: verify before applying. Secret values were masked before analysis.</p>
    </div>
  );
}
