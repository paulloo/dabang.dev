import { useEffect, useRef, useState, type ReactNode } from "react";

export type MarkdownContentProps = {
  content: string;
  copyLabel?: string;
  copiedLabel?: string;
  className?: string;
};

type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3; text: string; line: number }
  | { type: "code"; language: string; code: string; line: number }
  | { type: "ul"; items: Array<{ text: string; line: number }>; line: number }
  | { type: "ol"; items: Array<{ text: string; line: number }>; line: number }
  | { type: "paragraph"; text: string; line: number };

const HEADING_RE = /^(#{1,3})\s+(.+)$/;
const FENCE_OPEN_RE = /^```([^\n`]*)$/;
const FENCE_CLOSE_RE = /^```\s*$/;
const UL_ITEM_RE = /^\s*[-*+]\s+(.+)$/;
const OL_ITEM_RE = /^\s*\d+[.)]\s+(.+)$/;

function parseBlocks(content: string): MarkdownBlock[] {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }

    const fenceMatch = FENCE_OPEN_RE.exec(line);
    if (fenceMatch) {
      const startLine = i;
      const language = fenceMatch[1].trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE_CLOSE_RE.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && FENCE_CLOSE_RE.test(lines[i])) {
        i += 1;
      }
      blocks.push({
        type: "code",
        language,
        code: codeLines.join("\n"),
        line: startLine,
      });
      continue;
    }

    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      blocks.push({
        type: "heading",
        level: headingMatch[1].length as 1 | 2 | 3,
        text: headingMatch[2].trim(),
        line: i,
      });
      i += 1;
      continue;
    }

    const ulMatch = UL_ITEM_RE.exec(line);
    if (ulMatch) {
      const startLine = i;
      const items: Array<{ text: string; line: number }> = [];
      while (i < lines.length) {
        const match = UL_ITEM_RE.exec(lines[i]);
        if (!match) break;
        items.push({ text: match[1].trim(), line: i });
        i += 1;
      }
      blocks.push({ type: "ul", items, line: startLine });
      continue;
    }

    const olMatch = OL_ITEM_RE.exec(line);
    if (olMatch) {
      const startLine = i;
      const items: Array<{ text: string; line: number }> = [];
      while (i < lines.length) {
        const match = OL_ITEM_RE.exec(lines[i]);
        if (!match) break;
        items.push({ text: match[1].trim(), line: i });
        i += 1;
      }
      blocks.push({ type: "ol", items, line: startLine });
      continue;
    }

    const startLine = i;
    const paragraphLines: string[] = [];
    while (i < lines.length) {
      const current = lines[i];
      if (
        !current.trim() ||
        FENCE_OPEN_RE.test(current) ||
        HEADING_RE.test(current) ||
        UL_ITEM_RE.test(current) ||
        OL_ITEM_RE.test(current)
      ) {
        break;
      }
      paragraphLines.push(current.trimEnd());
      i += 1;
    }
    blocks.push({
      type: "paragraph",
      text: paragraphLines.join(" "),
      line: startLine,
    });
  }

  return blocks;
}

function countSingleAsterisks(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "*") {
      if (text[i + 1] === "*") {
        i += 1;
      } else {
        count += 1;
      }
    }
  }
  return count;
}

function findClosingSingleAsterisk(text: string, from: number): number {
  for (let i = from; i < text.length; i += 1) {
    if (text[i] === "`") {
      const codeClose = text.indexOf("`", i + 1);
      if (codeClose !== -1) {
        i = codeClose;
        continue;
      }
    }
    if (text[i] === "*") {
      if (text[i + 1] === "*") {
        i += 1;
        continue;
      }
      return i;
    }
  }
  return -1;
}

function renderInline(text: string, depth = 0, keyPrefix = "in"): ReactNode[] {
  const nodes: ReactNode[] = [];
  let plainStart = 0;
  let pos = 0;

  const flushPlain = (end: number) => {
    if (end > plainStart) {
      nodes.push(text.slice(plainStart, end));
    }
  };

  while (pos < text.length) {
    const ch = text[pos];

    if (ch === "`") {
      const close = text.indexOf("`", pos + 1);
      if (close > pos + 1) {
        flushPlain(pos);
        nodes.push(
          <code key={`${keyPrefix}-c-${pos}`} className="md-inline-code">
            {text.slice(pos + 1, close)}
          </code>,
        );
        pos = close + 1;
        plainStart = pos;
        continue;
      }
    }

    if (ch === "*" && text[pos + 1] === "*") {
      let close = text.indexOf("**", pos + 2);
      if (close > pos + 2) {
        const candidate = text.slice(pos + 2, close);
        if (
          countSingleAsterisks(candidate) % 2 === 1 &&
          text[close + 2] === "*"
        ) {
          close += 1;
        }
        const inner = text.slice(pos + 2, close);
        if (inner && !inner.startsWith(" ") && !inner.endsWith(" ")) {
          flushPlain(pos);
          nodes.push(
            <strong key={`${keyPrefix}-b-${pos}`}>
              {depth < 2
                ? renderInline(inner, depth + 1, `${keyPrefix}-b${pos}`)
                : inner}
            </strong>,
          );
          pos = close + 2;
          plainStart = pos;
          continue;
        }
      }
    }

    if (ch === "*" && text[pos + 1] !== "*") {
      const close = findClosingSingleAsterisk(text, pos + 1);
      if (close > pos + 1) {
        const inner = text.slice(pos + 1, close);
        if (inner && !inner.startsWith(" ") && !inner.endsWith(" ")) {
          flushPlain(pos);
          nodes.push(
            <em key={`${keyPrefix}-i-${pos}`}>
              {depth < 2
                ? renderInline(inner, depth + 1, `${keyPrefix}-i${pos}`)
                : inner}
            </em>,
          );
          pos = close + 1;
          plainStart = pos;
          continue;
        }
      }
    }

    pos += 1;
  }

  flushPlain(text.length);
  return nodes;
}

function CodeBlock({
  language,
  code,
  copyLabel,
  copiedLabel,
}: {
  language: string;
  code: string;
  copyLabel: string;
  copiedLabel: string;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    if (!navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1800);
    } catch {
      // Clipboard write can fail in restricted browser contexts.
    }
  }

  return (
    <div className="md-code-block">
      <div className="md-code-header">
        <span className="md-code-lang">{language || "code"}</span>
        <button
          type="button"
          className="md-copy-button"
          onClick={() => void handleCopy()}
        >
          {copied ? copiedLabel : copyLabel}
        </button>
      </div>
      <pre className="md-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownContent({
  content,
  copyLabel = "Copy",
  copiedLabel = "Copied",
  className,
}: MarkdownContentProps) {
  if (!content.trim()) return null;

  const blocks = parseBlocks(content);
  const rootClass = className ? `md-root ${className}` : "md-root";

  return (
    <div className={rootClass}>
      {blocks.map((block) => {
        const key = `${block.type}-${block.line}`;
        if (block.type === "code") {
          return (
            <CodeBlock
              key={key}
              language={block.language}
              code={block.code}
              copyLabel={copyLabel}
              copiedLabel={copiedLabel}
            />
          );
        }
        if (block.type === "heading") {
          const contentNodes = renderInline(block.text, 0, key);
          if (block.level === 1) {
            return (
              <h1 key={key} className="md-heading md-h1">
                {contentNodes}
              </h1>
            );
          }
          if (block.level === 2) {
            return (
              <h2 key={key} className="md-heading md-h2">
                {contentNodes}
              </h2>
            );
          }
          return (
            <h3 key={key} className="md-heading md-h3">
              {contentNodes}
            </h3>
          );
        }
        if (block.type === "ul") {
          return (
            <ul key={key} className="md-list md-ul">
              {block.items.map((item) => (
                <li key={`${key}-${item.line}`}>
                  {renderInline(item.text, 0, `${key}-${item.line}`)}
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === "ol") {
          return (
            <ol key={key} className="md-list md-ol">
              {block.items.map((item) => (
                <li key={`${key}-${item.line}`}>
                  {renderInline(item.text, 0, `${key}-${item.line}`)}
                </li>
              ))}
            </ol>
          );
        }
        return (
          <p key={key} className="md-paragraph">
            {renderInline(block.text, 0, key)}
          </p>
        );
      })}
    </div>
  );
}
