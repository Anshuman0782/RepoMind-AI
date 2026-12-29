"use client";

import React, { useState } from "react";
import { Copy, Check, FileCode2, ExternalLink } from "lucide-react";

type AnswerPart =
  | {
      type: "text";
      content: string;
    }
  | {
      type: "code";
      language: string;
      content: string;
    };

function parseAnswer(answer: string): AnswerPart[] {
  const parts: AnswerPart[] = [];
  const codeBlockPattern = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = codeBlockPattern.exec(answer)) !== null) {
    const textBefore = answer.slice(lastIndex, match.index);
    if (textBefore.trim()) {
      parts.push({ type: "text", content: textBefore });
    }
    parts.push({
      type: "code",
      language: match[1]?.trim() || "code",
      content: match[2].replace(/\n$/, ""),
    });
    lastIndex = match.index + match[0].length;
  }

  const text = answer;
  const remainingText = text.slice(lastIndex);
  if (remainingText.trim()) {
    parts.push({ type: "text", content: remainingText });
  }

  return parts.length > 0 ? parts : [{ type: "text", content: answer }];
}

function getRelativePath(url: string): string {
  let decodedUrl = decodeURIComponent(url);
  decodedUrl = decodedUrl.replace(/\\/g, '/');
  
  // Find project folder segment
  const matchSegment = "OneDrive/Documents/New project 2/";
  const index = decodedUrl.indexOf(matchSegment);
  if (index !== -1) {
    return decodedUrl.slice(index + matchSegment.length);
  }
  
  // Or strip any file:// protocol
  const filePrefix = "file:///";
  if (decodedUrl.startsWith(filePrefix)) {
    decodedUrl = decodedUrl.slice(filePrefix.length);
  }
  
  // Strip drive letter if it's like C:/Users/USER/...
  const driveMatch = decodedUrl.match(/^[a-zA-Z]:\//);
  if (driveMatch) {
    decodedUrl = decodedUrl.replace(/^[a-zA-Z]:\//, "");
  }
  
  return decodedUrl;
}

function renderInlineText(text: string, onOpenFile?: (path: string) => void) {
  const parts = text.split(/(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|`[^`]+`)/g);

  return parts.map((part, index) => {
    if (part.startsWith("[") && part.includes("](")) {
      const match = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (match) {
        const linkText = match[1];
        const linkUrl = match[2];
        const isFileLink = linkUrl.startsWith("file://") || linkUrl.includes("/") || linkUrl.endsWith(".py") || linkUrl.endsWith(".tsx") || linkUrl.endsWith(".ts") || linkUrl.endsWith(".js") || linkUrl.endsWith(".json");

        if (isFileLink && onOpenFile) {
          const relativePath = getRelativePath(linkUrl);
          return (
            <button
              key={index}
              type="button"
              className="inline cursor-pointer border-0 bg-transparent p-0 align-baseline font-mono text-[0.88em] text-accent underline decoration-accent/40 underline-offset-2 transition hover:decoration-accent"
              onClick={() => onOpenFile(relativePath)}
              title={`Open ${relativePath}`}
            >
              {linkText}
            </button>
          );
        }

        return (
          <a
            key={index}
            href={linkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
          >
            {linkText}
            <ExternalLink size={10} className="shrink-0" />
          </a>
        );
      }
    }

    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={index} className="rounded-md border border-line bg-surface2 px-1.5 py-px font-mono text-[0.84em] text-accent-text">
          {part.slice(1, -1)}
        </code>
      );
    }

    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={index} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }

    return part;
  });
}

function CodeBlock({ content, language }: { content: string; language: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="my-4 overflow-hidden rounded-xl border border-line bg-brand-sidebar text-textPrimary">
      <div className="flex items-center justify-between border-b border-line bg-surface2/50 px-3 py-1.5 text-[11px] text-textMuted">
        <span className="flex items-center gap-2">
          <FileCode2 size={13} />
          <span className="font-medium lowercase text-textSecondary">{language}</span>
          <span>· {content.split("\n").length} line{content.split("\n").length === 1 ? "" : "s"}</span>
        </span>
        <button
          type="button"
          className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-textMuted transition hover:bg-surface3 hover:text-ink"
          onClick={handleCopy}
          aria-label="Copy code"
        >
          {copied ? (
            <>
              <Check size={12} className="text-emerald-400" />
              <span className="text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy size={12} />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="max-h-96 overflow-auto px-4 py-3 font-mono text-[13px] leading-relaxed text-textPrimary">
        <code>{content}</code>
      </pre>
    </div>
  );
}

function renderMarkdownBlock(markdown: string, onOpenFile?: (path: string) => void): React.ReactNode[] {
  const lines = markdown.split("\n");
  const elements: React.ReactNode[] = [];
  let currentListItems: { text: string; indent: number }[] = [];
  let currentListType: "ul" | "ol" | null = null;

  function flushList() {
    if (currentListItems.length === 0) return;
    const listKey = `list:${elements.length}`;
    if (currentListType === "ol") {
      elements.push(
        <ol key={listKey} className="my-3 list-decimal space-y-1.5 pl-6 text-[15px] text-ink/90 marker:font-mono marker:text-[0.85em] marker:text-accent-text">
          {currentListItems.map((item, idx) => (
            <li key={idx} style={{ marginLeft: `${item.indent * 8}px` }}>
              {renderInlineText(item.text, onOpenFile)}
            </li>
          ))}
        </ol>
      );
    } else {
      elements.push(
        <ul key={listKey} className="my-3 list-disc space-y-1.5 pl-6 text-[15px] text-ink/90 marker:text-accent/70">
          {currentListItems.map((item, idx) => (
            <li key={idx} style={{ marginLeft: `${item.indent * 8}px` }}>
              {renderInlineText(item.text, onOpenFile)}
            </li>
          ))}
        </ul>
      );
    }
    currentListItems = [];
    currentListType = null;
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      flushList();
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushList();
      elements.push(<hr key={`hr:${elements.length}:${i}`} className="my-6 border-line" />);
      continue;
    }

    // Table: a header row followed by a |---|---| separator row
    const nextLine = lines[i + 1]?.trim() ?? "";
    if (trimmed.startsWith("|") && /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(nextLine)) {
      flushList();
      const splitRow = (row: string) =>
        row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
      const header = splitRow(trimmed);
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].trim().startsWith("|")) {
        rows.push(splitRow(lines[j]));
        j++;
      }
      elements.push(
        <div key={`t:${elements.length}:${i}`} className="my-4 overflow-x-auto rounded-xl border border-line">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-surface2/60">
              <tr>
                {header.map((cell, idx) => (
                  <th key={idx} className="border-b border-line-strong px-3 py-2 text-xs font-medium uppercase tracking-[0.05em] text-textMuted">
                    {renderInlineText(cell, onOpenFile)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="border-b border-line transition last:border-b-0 hover:bg-surface2/40">
                  {header.map((_, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 align-top text-ink/90">
                      {renderInlineText(row[cIdx] ?? "", onOpenFile)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      i = j - 1;
      continue;
    }

    // Check headings
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length;
      const title = headingMatch[2];
      const hKey = `h:${elements.length}:${i}`;
      if (level === 1) {
        elements.push(
          <h1 key={hKey} className="mb-2 mt-7 text-lg font-semibold tracking-tight text-ink first:mt-0">
            {renderInlineText(title, onOpenFile)}
          </h1>
        );
      } else if (level === 2) {
        elements.push(
          <h2 key={hKey} className="mb-2 mt-7 border-b border-line pb-1.5 text-base font-semibold text-ink first:mt-0">
            {renderInlineText(title, onOpenFile)}
          </h2>
        );
      } else {
        elements.push(
          <h3 key={hKey} className="mb-1.5 mt-5 text-[15px] font-semibold text-ink first:mt-0">
            {renderInlineText(title, onOpenFile)}
          </h3>
        );
      }
      continue;
    }

    // Check blockquote
    if (trimmed.startsWith("> ")) {
      flushList();
      const quoteText = line.substring(line.indexOf(">") + 1).trim();
      elements.push(
        <blockquote key={`q:${elements.length}:${i}`} className="my-3 rounded-r-lg border-l-2 border-accent/60 bg-surface2/50 py-2 pl-4 pr-3 text-textSecondary">
          {renderInlineText(quoteText, onOpenFile)}
        </blockquote>
      );
      continue;
    }

    // Check unordered list
    const ulMatch = line.match(/^(\s*)([-*+])\s+(.+)$/);
    if (ulMatch) {
      if (currentListType === "ol") flushList();
      currentListType = "ul";
      const indent = ulMatch[1].length;
      currentListItems.push({ text: ulMatch[3], indent });
      continue;
    }

    // Check ordered list
    const olMatch = line.match(/^(\s*)(\d+)\.\s+(.+)$/);
    if (olMatch) {
      if (currentListType === "ul") flushList();
      currentListType = "ol";
      const indent = olMatch[1].length;
      currentListItems.push({ text: olMatch[3], indent });
      continue;
    }

    // Default: paragraph line
    flushList();
    elements.push(
      <p key={`p:${elements.length}:${i}`} className="my-2.5 whitespace-pre-wrap text-[15px] leading-relaxed text-ink/90">
        {renderInlineText(line, onOpenFile)}
      </p>
    );
  }

  flushList();
  return elements;
}

export function AnswerContent({ answer, onOpenFile }: { answer: string; onOpenFile?: (path: string) => void }) {
  const parts = parseAnswer(answer);

  return (
    <div className="space-y-2 leading-6 sm:leading-7">
      {parts.map((part, index) => {
        if (part.type === "code") {
          return <CodeBlock key={`code:${index}`} content={part.content} language={part.language} />;
        }
        return (
          <div key={`md:${index}`} className="markdown-block">
            {renderMarkdownBlock(part.content, onOpenFile)}
          </div>
        );
      })}
    </div>
  );
}
