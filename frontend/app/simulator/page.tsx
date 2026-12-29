"use client";

import React, { useState, useEffect } from "react";
import { 
  Database, 
  Search, 
  Code, 
  Cpu, 
  Layers, 
  ArrowRight, 
  Check, 
  RefreshCw, 
  Play, 
  X, 
  Terminal, 
  ShieldCheck, 
  AlertCircle,
  FileText,
  FileCode2,
  GitCommit
} from "lucide-react";

// Preloaded authentic code snippet from security.py
const DEFAULT_CODE_SNIPPET = `def hash_password(password: str) -> str:
    pwd_bytes = password.encode("utf-8")
    salt = bcrypt.gensalt()
    hashed = bcrypt.hashpw(pwd_bytes, salt)
    return hashed.decode("utf-8")`;

const MOCK_DB_CHUNKS = [
  {
    id: "security.py:1",
    path: "backend/app/core/security.py",
    lines: "L11-15",
    content: `def hash_password(password: str) -> str:
    pwd_bytes = password.encode("utf-8")
    salt = bcrypt.gensalt()
    hashed = bcrypt.hashpw(pwd_bytes, salt)
    return hashed.decode("utf-8")`
  },
  {
    id: "security.py:2",
    path: "backend/app/core/security.py",
    lines: "L17-21",
    content: `def verify_password(password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), hashed_password.encode("utf-8"))
    except Exception:
        return false`
  },
  {
    id: "auth.py:1",
    path: "backend/app/api/auth.py",
    lines: "L48-59",
    content: `user_id = str(uuid4())
user = {
    "_id": user_id,
    "username": username,
    "email": email,
    "hashed_password": hash_password(payload.password),
    "created_at": utc_now(),
}
await db.users.insert_one(user)`
  }
];

export default function SimulatorPage() {
  const [activeTab, setActiveTab] = useState<"ingestion" | "search" | "prompt" | "llm" | "agent">("ingestion");
  
  // Tab 1: Ingestion State
  const [rawCode, setRawCode] = useState(DEFAULT_CODE_SNIPPET);
  const [ingestionLogs, setIngestionLogs] = useState<string[]>([]);
  const [isIngesting, setIsIngesting] = useState(false);
  const [tokens, setTokens] = useState<string[]>([]);
  const [vector, setVector] = useState<number[]>([]);
  const [stepOneDone, setStepOneDone] = useState(false);

  // Tab 2: Search State
  const [searchQuery, setSearchQuery] = useState("How does the system securely hash user passwords?");
  const [isSearching, setIsSearching] = useState(false);
  const [similarityResults, setSimilarityResults] = useState<{ path: string; lines: string; content: string; score: number }[]>([]);
  const [topMatch, setTopMatch] = useState<typeof MOCK_DB_CHUNKS[0] | null>(null);

  // Tab 3: Prompt State
  const [systemInstruction, setSystemInstruction] = useState(
    "You are a repository-aware coding assistant. Answer the user's question using only the provided context. If you don't know the answer, say so. Do not invent details."
  );

  // Tab 4: LLM State
  const [isGenerating, setIsGenerating] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [llmDone, setLlmDone] = useState(false);

  // Tab 5: Agent Automation State
  const [agentStep, setAgentStep] = useState<"idle" | "planning" | "diff" | "apply" | "commit" | "complete">("idle");
  const [editRequest, setEditRequest] = useState("Change the password reset link expiration to 30 minutes.");
  const [agentLogs, setAgentLogs] = useState<string[]>([]);
  const [proposedOps, setProposedOps] = useState<any[]>([]);
  const [simulatedDiff, setSimulatedDiff] = useState("");
  const [commitMessage, setCommitMessage] = useState("");

  // Simulated Chunking & Ingestion
  const runIngestion = () => {
    setIsIngesting(true);
    setIngestionLogs([]);
    setTokens([]);
    setVector([]);
    setStepOneDone(false);

    const logSteps = [
      { text: "[INFO] Scanner initialized. Reading target directories...", delay: 200 },
      { text: "[INFO] Found file: backend/app/core/security.py", delay: 600 },
      { text: "[INFO] File size: 1,976 bytes. Total line count: 56.", delay: 900 },
      { text: "[INFO] Splitting file into 30-line chunks. Created 2 chunks.", delay: 1300 },
      { text: "[TOKENIZE] Extracting code syntax tokens...", delay: 1800 },
    ];

    logSteps.forEach((step) => {
      setTimeout(() => {
        setIngestionLogs((prev) => [...prev, step.text]);
      }, step.delay);
    });

    // Tokenize
    setTimeout(() => {
      const extracted = rawCode
        .replace(/[(){}:,=\n\r\t]/g, " ")
        .split(" ")
        .filter((w) => w.length > 2 && !["def", "return", "import", "from"].includes(w))
        .map((w) => w.trim());
      setTokens([...new Set(extracted)]);
      setIngestionLogs((prev) => [...prev, `[TOKENIZE] Extracted ${extracted.length} tokens successfully.`]);
    }, 2000);

    // Vector Generation
    setTimeout(() => {
      setIngestionLogs((prev) => [...prev, "[VECTOR] Feeding tokens to SHA-256 local hash embedding function..."]);
    }, 2400);

    setTimeout(() => {
      const mockVector = Array.from({ length: 12 }, () => parseFloat((Math.random() * 2 - 1).toFixed(4)));
      setVector(mockVector);
      setIngestionLogs((prev) => [
        ...prev,
        `[VECTOR] Generated 384-dimensional normalized vector: [${mockVector.slice(0, 4).join(", ")}, ..., ${mockVector.slice(-3).join(", ")}]`
      ]);
    }, 2900);

    // Storing
    setTimeout(() => {
      setIngestionLogs((prev) => [
        ...prev,
        "[DB] Upserting to ChromaDB collection: 'project_simulator_hash_index'",
        "[SUCCESS] Code snippet indexed successfully in vector store."
      ]);
      setIsIngesting(false);
      setStepOneDone(true);
    }, 3500);
  };

  // Simulated Search
  const runSearch = () => {
    setIsSearching(true);
    setSimilarityResults([]);
    setTopMatch(null);

    setTimeout(() => {
      const queryLower = searchQuery.toLowerCase().trim();
      const queryTokens = queryLower.split(/\W+/).filter(t => t.length > 2);
      
      const scores = MOCK_DB_CHUNKS.map((chunk) => {
        const chunkLower = (chunk.content + " " + chunk.path).toLowerCase();
        let matches = 0;
        
        queryTokens.forEach(token => {
          if (chunkLower.includes(token)) {
            matches++;
          }
        });

        // Calculate a score from 0.0 to 1.0 based on matches
        let score = 0.1; // Baseline noise
        if (queryTokens.length > 0) {
          const overlapRatio = matches / queryTokens.length;
          if (overlapRatio > 0) {
            score = 0.45 + overlapRatio * 0.5; // Map to 45% - 95%
          } else {
            // A bit of random noise for realism
            score = 0.08 + Math.random() * 0.08;
          }
        } else {
          score = 0.08 + Math.random() * 0.08;
        }

        // Specific overrides for standard keywords to make it look perfect
        if (queryLower.includes("hash") || queryLower.includes("secure")) {
          if (chunk.id === "security.py:1") score = 0.94;
        } else if (queryLower.includes("verify") || queryLower.includes("check")) {
          if (chunk.id === "security.py:2") score = 0.96;
        } else if (queryLower.includes("insert") || queryLower.includes("mongodb")) {
          if (chunk.id === "auth.py:1") score = 0.91;
        }

        return {
          path: chunk.path,
          lines: chunk.lines,
          content: chunk.content,
          score: parseFloat(Math.min(0.99, Math.max(0.01, score)).toFixed(2))
        };
      }).sort((a, b) => b.score - a.score);

      const best = MOCK_DB_CHUNKS.find((c) => c.path === scores[0].path && c.lines === scores[0].lines) || MOCK_DB_CHUNKS[0];

      setSimilarityResults(scores);
      setTopMatch(best);
      setIsSearching(false);
    }, 1200);
  };

  // Simulated LLM answer generation
  const runLlmGeneration = () => {
    setIsGenerating(true);
    setStreamingText("");
    setLlmDone(false);

    const fullResponse = `Based on the provided context in \`backend/app/core/security.py\`, password hashing is handled securely inside the \`hash_password\` function. 

Here is how it works step-by-step:
1. **UTF-8 Encoding:** It encodes the plain-text password to bytes using \`password.encode("utf-8")\`.
2. **Salt Generation:** It calls \`bcrypt.gensalt()\` to generate a secure, random salt.
3. **Hashing:** It uses \`bcrypt.hashpw()\` with the password bytes and generated salt to securely hash the password.
4. **UTF-8 Decoding:** It decodes the resulting hashed bytes back to a readable string using \`.decode("utf-8")\` before storing it in MongoDB.`;

    let i = 0;
    const interval = setInterval(() => {
      setStreamingText((prev) => prev + fullResponse.charAt(i));
      i++;
      if (i >= fullResponse.length) {
        clearInterval(interval);
        setIsGenerating(false);
        setLlmDone(true);
      }
    }, 15);
  };

  // Agent Automation Stepper
  const runAgentPlanning = () => {
    setAgentStep("planning");
    setAgentLogs([]);
    setProposedOps([]);
    setSimulatedDiff("");
    setCommitMessage("");

    const logs = [
      { text: "[PLANNER] Intent detected: Edit request for config/expiration timing.", delay: 300 },
      { text: "[PLANNER] Searching vector database for password reset or token timers...", delay: 800 },
      { text: "[PLANNER] Match found in backend/app/api/auth.py (Line 86)", delay: 1400 },
      { text: "[PLANNER] Creating structured Change Plan...", delay: 1800 },
    ];

    logs.forEach((log) => {
      setTimeout(() => {
        setAgentLogs((prev) => [...prev, log.text]);
      }, log.delay);
    });

    setTimeout(() => {
      setProposedOps([
        {
          action: "edit",
          path: "backend/app/api/auth.py",
          description: "Update reset OTP token expiration duration from 15 to 30 minutes."
        }
      ]);
      setAgentLogs((prev) => [...prev, "[PLANNER] Proposed Operations generated. Awaiting user approval."]);
    }, 2400);
  };

  const approvePlan = () => {
    setAgentStep("diff");
    setAgentLogs((prev) => [...prev, "[USER] Change plan approved.", "[EDITOR] Generating file diff preview..."]);

    setTimeout(() => {
      setSimulatedDiff(`diff --git a/backend/app/api/auth.py b/backend/app/api/auth.py
index a12b3c4..d5e6f78 100644
--- a/backend/app/api/auth.py
+++ b/backend/app/api/auth.py
@@ -83,5 +83,5 @@
     # Generate 6 digit OTP
     otp = "".join(random.choices(string.digits, k=6))
-    expiration = utc_now() + timedelta(minutes=15)
+    expiration = utc_now() + timedelta(minutes=30)
     
     await db.password_resets.update_one(`);
      setAgentLogs((prev) => [...prev, "[EDITOR] Diff preview ready. Awaiting apply approval."]);
    }, 1500);
  };

  const applyEdits = () => {
    setAgentStep("apply");
    setAgentLogs((prev) => [...prev, "[USER] Apply approved.", "[EDITOR] Writing modifications to disk..."]);

    setTimeout(() => {
      setAgentLogs((prev) => [
        ...prev,
        "[EDITOR] File written successfully: backend/app/api/auth.py",
        "[COMMIT] Running git diff check...",
        "[COMMIT] Formulating commit message..."
      ]);
      setAgentStep("commit");
      setCommitMessage("feat: increase password reset OTP expiration to 30 minutes");
    }, 1800);
  };

  const runCommit = () => {
    setAgentLogs((prev) => [...prev, `[USER] Committing with message: "${commitMessage}"`]);

    setTimeout(() => {
      setAgentLogs((prev) => [
        ...prev,
        "[COMMIT] git commit -am 'feat: increase password reset OTP expiration to 30 minutes'",
        "[SUCCESS] Local Git commit completed. Commit Hash: e9a8b7c6d5",
        "[INFO] System verified and in sync."
      ]);
      setAgentStep("complete");
    }, 1500);
  };

  // Autoload top matched search chunk context into prompt tab when topMatch changes
  const mergedPromptText = `SYSTEM INSTRUCTION:
${systemInstruction}

---
RELEVANT FILE: ${topMatch?.path || "No file selected"}
LINES: ${topMatch?.lines || "N/A"}

${topMatch?.content || "No context loaded yet. Please run Tab 2 (Semantic Search) first."}
---

USER QUESTION: ${searchQuery}
YOUR ANSWER:`;

  return (
    <div className="min-h-screen bg-[#090a12] text-[#fafafa] flex flex-col">
      {/* Secret Header */}
      <header className="border-b border-[#1c1d2d] bg-[#0e101f] px-6 py-4 flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <div className="bg-[#6366f1] p-2 rounded-lg text-white shadow-[0_0_15px_rgba(99,102,241,0.4)]">
            <Cpu className="h-6 w-6 animate-pulse" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white font-outfit">RepoMind AI</h1>
            <p className="text-xs text-[#9ca3af]">Private Developer Core Simulator</p>
          </div>
        </div>
        <div className="bg-[#1c1d2d] border border-[#2d2e45] px-3 py-1.5 rounded-full text-xs text-[#6366f1] font-mono flex items-center space-x-2">
          <span className="w-2 h-2 rounded-full bg-[#10b981] animate-ping"></span>
          <span>Simulation Active</span>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 flex flex-col md:flex-row overflow-hidden">
        {/* Navigation Sidebar */}
        <div className="w-full md:w-64 border-b md:border-b-0 md:border-r border-[#1c1d2d] bg-[#0e101f] p-4 flex flex-col space-y-2">
          <p className="text-xs font-semibold text-[#6b7280] uppercase tracking-wider px-3 mb-2">Steps to Simulate</p>
          
          <button
            onClick={() => setActiveTab("ingestion")}
            className={`w-full text-left px-3 py-3 rounded-lg text-sm font-medium flex items-center space-x-3 transition-all ${
              activeTab === "ingestion"
                ? "bg-[#6366f1]/15 text-[#818cf8] border-l-4 border-[#6366f1]"
                : "text-[#9ca3af] hover:bg-brand-sidebar/50 hover:text-white"
            }`}
          >
            <Database className="h-4 w-4" />
            <div className="flex-1">
              <div className="font-semibold text-xs">STEP 1</div>
              <div className="text-xs font-normal">Code Ingestion</div>
            </div>
            {stepOneDone && <Check className="h-4 w-4 text-[#10b981]" />}
          </button>

          <button
            onClick={() => setActiveTab("search")}
            className={`w-full text-left px-3 py-3 rounded-lg text-sm font-medium flex items-center space-x-3 transition-all ${
              activeTab === "search"
                ? "bg-[#6366f1]/15 text-[#818cf8] border-l-4 border-[#6366f1]"
                : "text-[#9ca3af] hover:bg-brand-sidebar/50 hover:text-white"
            }`}
          >
            <Search className="h-4 w-4" />
            <div className="flex-1">
              <div className="font-semibold text-xs">STEP 2</div>
              <div className="text-xs font-normal">Semantic Search</div>
            </div>
            {topMatch && <Check className="h-4 w-4 text-[#10b981]" />}
          </button>

          <button
            onClick={() => setActiveTab("prompt")}
            className={`w-full text-left px-3 py-3 rounded-lg text-sm font-medium flex items-center space-x-3 transition-all ${
              activeTab === "prompt"
                ? "bg-[#6366f1]/15 text-[#818cf8] border-l-4 border-[#6366f1]"
                : "text-[#9ca3af] hover:bg-brand-sidebar/50 hover:text-white"
            }`}
          >
            <Layers className="h-4 w-4" />
            <div className="flex-1">
              <div className="font-semibold text-xs">STEP 3</div>
              <div className="text-xs font-normal">Prompt Merging</div>
            </div>
          </button>

          <button
            onClick={() => setActiveTab("llm")}
            className={`w-full text-left px-3 py-3 rounded-lg text-sm font-medium flex items-center space-x-3 transition-all ${
              activeTab === "llm"
                ? "bg-[#6366f1]/15 text-[#818cf8] border-l-4 border-[#6366f1]"
                : "text-[#9ca3af] hover:bg-brand-sidebar/50 hover:text-white"
            }`}
          >
            <Cpu className="h-4 w-4" />
            <div className="flex-1">
              <div className="font-semibold text-xs">STEP 4</div>
              <div className="text-xs font-normal">Answer Generation</div>
            </div>
            {llmDone && <Check className="h-4 w-4 text-[#10b981]" />}
          </button>

          <button
            onClick={() => setActiveTab("agent")}
            className={`w-full text-left px-3 py-3 rounded-lg text-sm font-medium flex items-center space-x-3 transition-all ${
              activeTab === "agent"
                ? "bg-[#6366f1]/15 text-[#818cf8] border-l-4 border-[#6366f1]"
                : "text-[#9ca3af] hover:bg-brand-sidebar/50 hover:text-white"
            }`}
          >
            <Terminal className="h-4 w-4" />
            <div className="flex-1">
              <div className="font-semibold text-xs">STEP 5</div>
              <div className="text-xs font-normal">Agent Automation</div>
            </div>
            {agentStep === "complete" && <Check className="h-4 w-4 text-[#10b981]" />}
          </button>
        </div>

        {/* Dynamic Details Area */}
        <div className="flex-1 p-6 overflow-y-auto flex flex-col space-y-6">
          
          {/* TAB 1: CODE INGESTION */}
          {activeTab === "ingestion" && (
            <div className="flex flex-col space-y-6">
              <div className="glass-panel p-5 rounded-xl border border-[#1c1d2d] bg-[#14172a]/70">
                <h2 className="text-lg font-semibold font-outfit text-white mb-1 flex items-center space-x-2">
                  <Database className="h-5 w-5 text-[#6366f1]" />
                  <span>Step 1: Code Ingestion & Vector Ingestion</span>
                </h2>
                <p className="text-xs text-[#9ca3af] mb-4">
                  Simulate scanning, chunking, extracting tokens, and converting the raw security code snippet into a numeric vector.
                </p>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Code Editor */}
                  <div className="flex flex-col space-y-2">
                    <label className="text-xs font-medium text-[#9ca3af] flex items-center space-x-2">
                      <FileCode2 className="h-3.5 w-3.5 text-[#6366f1]" />
                      <span>Input Code Snippet (from security.py)</span>
                    </label>
                    <textarea
                      value={rawCode}
                      onChange={(e) => setRawCode(e.target.value)}
                      className="flex-1 h-60 bg-[#0b0c16] border border-[#1c1d2d] p-3 rounded-lg font-mono text-xs text-[#fafafa] focus:outline-none focus:border-[#6366f1]"
                      spellCheck="false"
                    />
                  </div>

                  {/* Simulator Logs */}
                  <div className="flex flex-col space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-[#9ca3af] flex items-center space-x-2">
                        <Terminal className="h-3.5 w-3.5 text-indigo-400" />
                        <span>Execution Output Logs</span>
                      </label>
                      <button
                        onClick={runIngestion}
                        disabled={isIngesting}
                        className="bg-[#6366f1] hover:bg-[#4f46e5] text-white text-xs px-3 py-1.5 rounded-md flex items-center space-x-1.5 font-medium transition-all shadow-[0_4px_10px_rgba(99,102,241,0.2)] disabled:opacity-50"
                      >
                        {isIngesting ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                        <span>{isIngesting ? "Chunking..." : "Simulate Ingestion"}</span>
                      </button>
                    </div>

                    <div className="bg-[#0b0c16] border border-[#1c1d2d] rounded-lg p-3 h-60 overflow-y-auto font-mono text-[11px] text-[#10b981] space-y-1.5 flex flex-col">
                      {ingestionLogs.length === 0 && (
                        <span className="text-[#6b7280] italic">Click "Simulate Ingestion" to run the scanning engine...</span>
                      )}
                      {ingestionLogs.map((log, idx) => (
                        <div key={idx} className={log.includes("[SUCCESS]") ? "text-[#10b981] font-bold" : log.includes("[VECTOR]") ? "text-[#818cf8]" : "text-textPrimary"}>
                          {log}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Data Artifacts Generated */}
              {stepOneDone && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-fadeIn">
                  <div className="glass-panel p-4 rounded-xl border border-[#1c1d2d] bg-[#14172a]/50">
                    <h3 className="text-sm font-semibold text-white mb-2">1. Extracted Word Tokens</h3>
                    <div className="flex flex-wrap gap-1.5">
                      {tokens.map((t, idx) => (
                        <span key={idx} className="bg-indigo-950/40 text-[#818cf8] border border-[#6366f1]/20 text-[10px] font-mono px-2 py-0.5 rounded-full">
                          {t}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="glass-panel p-4 rounded-xl border border-[#1c1d2d] bg-[#14172a]/50">
                    <h3 className="text-sm font-semibold text-white mb-2 flex items-center space-x-1.5">
                      <ShieldCheck className="h-4 w-4 text-[#10b981]" />
                      <span>2. Numeric Vector Embedding (First 12 Values)</span>
                    </h3>
                    <div className="grid grid-cols-4 gap-1.5 font-mono text-xs text-indigo-300">
                      {vector.map((val, idx) => (
                        <div key={idx} className="bg-[#0b0c16] border border-[#1c1d2d] p-1.5 rounded text-center">
                          {val}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: SEMANTIC SEARCH */}
          {activeTab === "search" && (
            <div className="flex flex-col space-y-6">
              <div className="glass-panel p-5 rounded-xl border border-[#1c1d2d] bg-[#14172a]/70">
                <h2 className="text-lg font-semibold font-outfit text-white mb-1 flex items-center space-x-2">
                  <Search className="h-5 w-5 text-[#6366f1]" />
                  <span>Step 2: Semantic Search & Cosine Match</span>
                </h2>
                <p className="text-xs text-[#9ca3af] mb-4">
                  Simulate converting the user's natural query into a vector and querying the collection to calculate similarity.
                </p>

                <div className="flex flex-col space-y-4">
                  <div className="flex space-x-2">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Enter search query..."
                      className="flex-1 bg-[#0b0c16] border border-[#1c1d2d] px-3 py-2 rounded-lg text-sm focus:outline-none focus:border-[#6366f1]"
                    />
                    <button
                      onClick={runSearch}
                      disabled={isSearching}
                      className="bg-[#6366f1] hover:bg-[#4f46e5] text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center space-x-1.5 disabled:opacity-50"
                    >
                      {isSearching ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                      <span>{isSearching ? "Searching..." : "Search"}</span>
                    </button>
                  </div>

                  {similarityResults.length > 0 && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                      {/* Similarity Scores */}
                      <div className="lg:col-span-1 flex flex-col space-y-2">
                        <label className="text-xs font-semibold text-[#9ca3af]">Cosine Similarity Results</label>
                        <div className="space-y-2">
                          {similarityResults.map((res, idx) => (
                            <div 
                              key={idx} 
                              onClick={() => {
                                const found = MOCK_DB_CHUNKS.find((c) => c.path === res.path && c.lines === res.lines);
                                if (found) setTopMatch(found);
                              }}
                              className={`p-3 rounded-lg border text-left cursor-pointer transition-all ${
                                topMatch?.path === res.path && topMatch?.lines === res.lines
                                  ? "bg-[#6366f1]/10 border-[#6366f1] text-[#818cf8]"
                                  : "bg-[#0b0c16] border-[#1c1d2d] text-textPrimary hover:border-line"
                              }`}
                            >
                              <div className="flex items-center justify-between mb-1.5">
                                <span className="font-mono text-[10px] bg-surface2 text-textPrimary px-2 py-0.5 rounded">
                                  {res.path.split("/").pop()}
                                </span>
                                <span className={`text-[11px] font-bold ${res.score > 0.8 ? "text-[#10b981]" : res.score > 0.4 ? "text-amber-400" : "text-[#6b7280]"}`}>
                                  {(res.score * 100).toFixed(0)}% Similarity
                                </span>
                              </div>
                              <div className="text-[10px] text-[#6b7280] font-mono truncate">{res.path} {res.lines}</div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Matching Code content */}
                      <div className="lg:col-span-2 flex flex-col space-y-2">
                        <label className="text-xs font-semibold text-[#9ca3af]">Top Chunk Source Preview</label>
                        {topMatch ? (
                          <div className="border border-[#1c1d2d] rounded-lg bg-[#0b0c16] p-3 flex flex-col flex-1 min-h-60 justify-between">
                            <div className="flex items-center justify-between border-b border-[#1c1d2d] pb-2 mb-2">
                              <span className="text-xs font-mono text-indigo-400">{topMatch.path} ({topMatch.lines})</span>
                              <span className="text-[10px] text-[#10b981] font-bold flex items-center space-x-1">
                                <ShieldCheck className="h-3.5 w-3.5" />
                                <span>Grounded Source Verified</span>
                              </span>
                            </div>
                            <pre className="text-[11px] font-mono text-textPrimary overflow-x-auto whitespace-pre p-2 bg-[#05060b] rounded flex-1">
                              {topMatch.content}
                            </pre>
                          </div>
                        ) : (
                          <div className="border border-[#1c1d2d] border-dashed rounded-lg bg-[#0b0c16] h-60 flex items-center justify-center text-[#6b7280] italic text-xs">
                            Run a query to fetch matching code...
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: PROMPT CONSTRUCT */}
          {activeTab === "prompt" && (
            <div className="flex flex-col space-y-6">
              <div className="glass-panel p-5 rounded-xl border border-[#1c1d2d] bg-[#14172a]/70">
                <h2 className="text-lg font-semibold font-outfit text-white mb-1 flex items-center space-x-2">
                  <Layers className="h-5 w-5 text-[#6366f1]" />
                  <span>Step 3: Prompt Construction & Context Assembly</span>
                </h2>
                <p className="text-xs text-[#9ca3af] mb-4">
                  View the exact system template used to pack instructions, searched database context, and query parameters together before sending to the LLM.
                </p>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Prompt variables */}
                  <div className="flex flex-col space-y-4">
                    <div className="flex flex-col space-y-2">
                      <label className="text-xs font-semibold text-[#9ca3af]">System Instruction Template</label>
                      <textarea
                        value={systemInstruction}
                        onChange={(e) => setSystemInstruction(e.target.value)}
                        className="h-32 bg-[#0b0c16] border border-[#1c1d2d] p-3 rounded-lg text-xs text-[#fafafa] focus:outline-none focus:border-[#6366f1]"
                      />
                    </div>
                    
                    <div className="bg-[#1c1d2d]/30 border border-[#1c1d2d] p-4 rounded-lg text-xs space-y-2 text-textPrimary">
                      <div className="font-bold text-white mb-1 text-xs">Context Assembly Rules:</div>
                      <div className="flex items-start space-x-2">
                        <Check className="h-3.5 w-3.5 text-[#10b981] mt-0.5 shrink-0" />
                        <span>Inject file name boundaries using \`--- RELEVANT FILE: path ---\` separators.</span>
                      </div>
                      <div className="flex items-start space-x-2">
                        <Check className="h-3.5 w-3.5 text-[#10b981] mt-0.5 shrink-0" />
                        <span>Add line numbers to avoid LLM hallucinations on file changes.</span>
                      </div>
                      <div className="flex items-start space-x-2">
                        <Check className="h-3.5 w-3.5 text-[#10b981] mt-0.5 shrink-0" />
                        <span>Force LLM code explanations to reference verified sources only.</span>
                      </div>
                    </div>
                  </div>

                  {/* Combined output preview */}
                  <div className="flex flex-col space-y-2">
                    <label className="text-xs font-semibold text-[#9ca3af]">Assembled LLM Input Payload Preview</label>
                    <pre className="h-80 bg-[#05060b] border border-[#1c1d2d] rounded-lg p-3 font-mono text-[10px] text-indigo-200 overflow-y-auto whitespace-pre-wrap select-all">
                      {mergedPromptText}
                    </pre>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: ANSWER GENERATION */}
          {activeTab === "llm" && (
            <div className="flex flex-col space-y-6">
              <div className="glass-panel p-5 rounded-xl border border-[#1c1d2d] bg-[#14172a]/70">
                <h2 className="text-lg font-semibold font-outfit text-white mb-1 flex items-center space-x-2">
                  <Cpu className="h-5 w-5 text-[#6366f1]" />
                  <span>Step 4: LLM Generation</span>
                </h2>
                <p className="text-xs text-[#9ca3af] mb-4">
                  Simulate streaming the synthesized explanation generated by the LLM from the context prompt.
                </p>

                <div className="flex flex-col space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex space-x-3 text-xs text-[#9ca3af]">
                      <span>Model: <strong className="text-white">Llama 3.1 8B</strong></span>
                      <span>Temperature: <strong className="text-white">0.2</strong></span>
                      <span>Max Tokens: <strong className="text-white">2048</strong></span>
                    </div>

                    <button
                      onClick={runLlmGeneration}
                      disabled={isGenerating || !topMatch}
                      className="bg-[#6366f1] hover:bg-[#4f46e5] text-white px-4 py-2 rounded-lg text-sm font-semibold flex items-center space-x-1.5 disabled:opacity-50 shadow-[0_4px_10px_rgba(99,102,241,0.2)]"
                    >
                      {isGenerating ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                      <span>{isGenerating ? "Synthesizing..." : "Simulate LLM Generation"}</span>
                    </button>
                  </div>

                  {!topMatch && (
                    <div className="bg-[#rose-dim] border border-red-900/30 p-3 rounded-lg text-xs text-red-300 flex items-center space-x-2">
                      <AlertCircle className="h-4 w-4" />
                      <span>Please complete Step 2 (Semantic Search) first so the model has relevant context to read!</span>
                    </div>
                  )}

                  <div className="border border-[#1c1d2d] rounded-lg bg-[#0b0c16] p-4 min-h-64 flex flex-col justify-between">
                    <div className="flex items-center space-x-2 text-xs text-[#6b7280] border-b border-[#1c1d2d] pb-2 mb-3">
                      <Terminal className="h-3.5 w-3.5" />
                      <span>Streaming Response Output</span>
                    </div>
                    
                    <div className="text-xs text-textPrimary font-mono whitespace-pre-wrap flex-1 bg-[#05060b] p-3 rounded overflow-y-auto min-h-48 leading-relaxed">
                      {streamingText || <span className="text-[#6b7280] italic">Awaiting simulation trigger...</span>}
                      {isGenerating && <span className="w-1.5 h-4 bg-[#6366f1] inline-block animate-ping ml-0.5"></span>}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: AGENT AUTOMATION */}
          {activeTab === "agent" && (
            <div className="flex flex-col space-y-6">
              <div className="glass-panel p-5 rounded-xl border border-[#1c1d2d] bg-[#14172a]/70">
                <h2 className="text-lg font-semibold font-outfit text-white mb-1 flex items-center space-x-2">
                  <Terminal className="h-5 w-5 text-[#6366f1]" />
                  <span>Step 5: AI Agent Automation Loops</span>
                </h2>
                <p className="text-xs text-[#9ca3af] mb-4">
                  Simulate the complete, human-approved write workflow of the automated Planner and Editor agents.
                </p>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Settings and Stepper */}
                  <div className="lg:col-span-1 flex flex-col space-y-4">
                    <div className="flex flex-col space-y-2">
                      <label className="text-xs font-semibold text-[#9ca3af]">AI Code Editing Request</label>
                      <input
                        type="text"
                        value={editRequest}
                        onChange={(e) => setEditRequest(e.target.value)}
                        className="bg-[#0b0c16] border border-[#1c1d2d] px-3 py-2 rounded-lg text-xs focus:outline-none focus:border-[#6366f1]"
                      />
                    </div>

                    <div className="flex flex-col space-y-2 border-t border-[#1c1d2d] pt-4">
                      <label className="text-xs font-semibold text-[#9ca3af]">Automation Steps</label>
                      
                      {/* STEP 1: planning */}
                      <div className="flex items-start space-x-3 p-2 rounded-md bg-[#1c1d2d]/20 border border-[#1c1d2d]/30">
                        <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                          ["planning", "diff", "apply", "commit", "complete"].includes(agentStep)
                            ? "bg-[#6366f1] text-white"
                            : "bg-[#0b0c16] text-[#6b7280]"
                        }`}>
                          1
                        </div>
                        <div className="flex-1">
                          <div className="text-xs font-semibold">Change Planning</div>
                          <p className="text-[10px] text-[#6b7280]">AI drafts change plan and operations</p>
                          {agentStep === "idle" && (
                            <button
                              onClick={runAgentPlanning}
                              className="mt-1.5 bg-[#6366f1] text-[10px] px-2.5 py-1 rounded text-white font-medium"
                            >
                              Run Planner
                            </button>
                          )}
                        </div>
                      </div>

                      {/* STEP 2: diff */}
                      <div className="flex items-start space-x-3 p-2 rounded-md bg-[#1c1d2d]/20 border border-[#1c1d2d]/30">
                        <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                          ["diff", "apply", "commit", "complete"].includes(agentStep)
                            ? "bg-[#6366f1] text-white"
                            : "bg-[#0b0c16] text-[#6b7280]"
                        }`}>
                          2
                        </div>
                        <div className="flex-1">
                          <div className="text-xs font-semibold">Diff Preview & Approve</div>
                          <p className="text-[10px] text-[#6b7280]">Human reviews diff and authorizes edit</p>
                          {proposedOps.length > 0 && agentStep === "planning" && (
                            <button
                              onClick={approvePlan}
                              className="mt-1.5 bg-[#10b981] text-[10px] px-2.5 py-1 rounded text-white font-medium flex items-center space-x-1"
                            >
                              <Check className="h-3 w-3" />
                              <span>Approve Plan</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* STEP 3: apply */}
                      <div className="flex items-start space-x-3 p-2 rounded-md bg-[#1c1d2d]/20 border border-[#1c1d2d]/30">
                        <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                          ["apply", "commit", "complete"].includes(agentStep)
                            ? "bg-[#6366f1] text-white"
                            : "bg-[#0b0c16] text-[#6b7280]"
                        }`}>
                          3
                        </div>
                        <div className="flex-1">
                          <div className="text-xs font-semibold">Apply Modifications</div>
                          <p className="text-[10px] text-[#6b7280]">AI Editor modifies local files safely</p>
                          {agentStep === "diff" && (
                            <button
                              onClick={applyEdits}
                              className="mt-1.5 bg-[#6366f1] text-[10px] px-2.5 py-1 rounded text-white font-medium"
                            >
                              Apply & Verify
                            </button>
                          )}
                        </div>
                      </div>

                      {/* STEP 4: commit */}
                      <div className="flex items-start space-x-3 p-2 rounded-md bg-[#1c1d2d]/20 border border-[#1c1d2d]/30">
                        <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                          ["commit", "complete"].includes(agentStep)
                            ? "bg-[#6366f1] text-white"
                            : "bg-[#0b0c16] text-[#6b7280]"
                        }`}>
                          4
                        </div>
                        <div className="flex-1">
                          <div className="text-xs font-semibold">Git Commit & Sync</div>
                          <p className="text-[10px] text-[#6b7280]">Assistant generates message and commits</p>
                          {agentStep === "commit" && (
                            <button
                              onClick={runCommit}
                              className="mt-1.5 bg-[#6366f1] text-[10px] px-2.5 py-1 rounded text-white font-medium flex items-center space-x-1"
                            >
                              <GitCommit className="h-3.5 w-3.5" />
                              <span>Commit Change</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Dynamic Action Area */}
                  <div className="lg:col-span-2 flex flex-col space-y-4">
                    {/* Operation details */}
                    {proposedOps.length > 0 && (
                      <div className="glass-panel p-4 rounded-lg border border-[#1c1d2d] bg-[#0b0c16]/50">
                        <span className="text-xs font-semibold text-textPrimary block mb-2">1. Proposed Operations</span>
                        {proposedOps.map((op, idx) => (
                          <div key={idx} className="bg-[#0b0c16] border border-[#1c1d2d] p-3 rounded-lg text-xs">
                            <div className="flex items-center space-x-2 mb-1.5">
                              <span className="bg-[#6366f1] text-white text-[9px] uppercase px-1.5 py-0.5 rounded font-bold">{op.action}</span>
                              <span className="font-mono text-indigo-400 font-semibold">{op.path}</span>
                            </div>
                            <p className="text-textSecondary text-[11px]">{op.description}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Diff Preview */}
                    {simulatedDiff && (
                      <div className="glass-panel p-4 rounded-lg border border-[#1c1d2d] bg-[#0b0c16]/50">
                        <span className="text-xs font-semibold text-textPrimary block mb-2">2. Color Git Diff Preview</span>
                        <pre className="font-mono text-[10px] p-3 bg-[#05060b] rounded-lg overflow-x-auto whitespace-pre">
                          {simulatedDiff.split("\n").map((line, idx) => {
                            let colorClass = "text-textSecondary";
                            if (line.startsWith("+") && !line.startsWith("+++")) colorClass = "text-[#10b981] bg-emerald-950/20";
                            if (line.startsWith("-") && !line.startsWith("---")) colorClass = "text-red-400 bg-red-950/20";
                            return (
                              <div key={idx} className={colorClass}>
                                {line}
                              </div>
                            );
                          })}
                        </pre>
                      </div>
                    )}

                    {/* Commit input */}
                    {agentStep === "commit" && (
                      <div className="glass-panel p-4 rounded-lg border border-[#1c1d2d] bg-[#0b0c16]/50 space-y-2">
                        <span className="text-xs font-semibold text-textPrimary block">3. Draft Commit Message</span>
                        <input
                          type="text"
                          value={commitMessage}
                          onChange={(e) => setCommitMessage(e.target.value)}
                          className="w-full bg-[#0b0c16] border border-[#1c1d2d] px-3 py-2 rounded-lg text-xs text-white"
                        />
                      </div>
                    )}

                    {/* Logs console */}
                    <div className="flex flex-col space-y-1.5">
                      <span className="text-xs font-semibold text-[#9ca3af]">Agent Process Monitor Console</span>
                      <div className="h-40 bg-[#05060b] border border-[#1c1d2d] rounded-lg p-3 font-mono text-[10px] text-textSecondary overflow-y-auto space-y-1">
                        {agentLogs.length === 0 && (
                          <span className="italic text-[#6b7280]">Trigger steps in the sidebar stepper to track agent console loops...</span>
                        )}
                        {agentLogs.map((log, idx) => (
                          <div key={idx} className={log.includes("[SUCCESS]") ? "text-[#10b981] font-bold" : log.includes("[USER]") ? "text-amber-400" : "text-indigo-300"}>
                            {log}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

        </div>
      </main>
    </div>
  );
}
