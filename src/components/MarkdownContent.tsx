import { Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface CodeBlockProps {
  language?: string;
  code: string;
}

function CodeBlock({ language, code }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div
      dir="ltr"
      className="my-3 overflow-hidden rounded-xl border border-white/[0.08] bg-[#0a0c0f]"
    >
      <div className="flex items-center justify-between border-b border-white/[0.06] bg-[#111419] px-3.5 py-1.5">
        <span className="font-mono text-[11px] text-[#9aa1ad]">
          {language || "code"}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] text-[#9aa1ad] transition-colors hover:bg-white/[0.06] hover:text-[#eceef2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-teal-400/60"
          aria-label="کپی کد"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-teal-400" aria-hidden="true" />
              <span className="text-teal-300">کپی شد</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" aria-hidden="true" />
              <span>کپی</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-[13px] leading-6 text-[#e2e8f0]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

interface MarkdownContentProps {
  content: string;
  isStreaming?: boolean;
}

export function MarkdownContent({ content, isStreaming }: MarkdownContentProps) {
  return (
    <div className="prose-farsi text-[15px] leading-[1.85] text-[#eceef2]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }: { children?: ReactNode }) => (
            <p className="mb-3 last:mb-0 whitespace-pre-wrap break-words">{children}</p>
          ),
          h1: ({ children }: { children?: ReactNode }) => (
            <h1 className="mb-3 mt-5 text-xl font-bold text-white first:mt-0">{children}</h1>
          ),
          h2: ({ children }: { children?: ReactNode }) => (
            <h2 className="mb-2.5 mt-4 text-lg font-semibold text-white first:mt-0">{children}</h2>
          ),
          h3: ({ children }: { children?: ReactNode }) => (
            <h3 className="mb-2 mt-4 text-base font-semibold text-[#f1f5f9] first:mt-0">{children}</h3>
          ),
          ul: ({ children }: { children?: ReactNode }) => (
            <ul className="mb-3 list-disc space-y-1.5 pe-1 ps-5 last:mb-0">{children}</ul>
          ),
          ol: ({ children }: { children?: ReactNode }) => (
            <ol className="mb-3 list-decimal space-y-1.5 pe-1 ps-5 last:mb-0">{children}</ol>
          ),
          li: ({ children }: { children?: ReactNode }) => (
            <li className="leading-[1.8]">{children}</li>
          ),
          blockquote: ({ children }: { children?: ReactNode }) => (
            <blockquote className="my-3 rounded-lg border border-white/[0.08] bg-white/[0.03] px-4 py-2.5 text-[#cbd5e1]">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="my-4 border-white/[0.08]" />,
          strong: ({ children }: { children?: ReactNode }) => (
            <strong className="font-semibold text-white">{children}</strong>
          ),
          a: ({ href, children }: { href?: string; children?: ReactNode }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-teal-300 underline decoration-teal-400/40 underline-offset-4 transition-colors hover:text-teal-200"
            >
              {children}
            </a>
          ),
          table: ({ children }: { children?: ReactNode }) => (
            <div className="my-3 overflow-x-auto rounded-lg border border-white/[0.08]">
              <table className="w-full border-collapse text-sm">{children}</table>
            </div>
          ),
          thead: ({ children }: { children?: ReactNode }) => (
            <thead className="bg-white/[0.04] text-[#f1f5f9]">{children}</thead>
          ),
          th: ({ children }: { children?: ReactNode }) => (
            <th className="border-b border-white/[0.08] px-3 py-2 text-start font-semibold">
              {children}
            </th>
          ),
          td: ({ children }: { children?: ReactNode }) => (
            <td className="border-b border-white/[0.05] px-3 py-2 text-[#cbd5e1]">
              {children}
            </td>
          ),
          code: ({ className, children }) => {
            const match = /language-(\w+)/.exec(className || "");
            const rawCode = String(children ?? "").replace(/\n$/, "");
            const isBlock = Boolean(match) || rawCode.includes("\n");
            if (isBlock) {
              return <CodeBlock language={match?.[1]} code={rawCode} />;
            }
            return (
              <code
                dir="ltr"
                className="mx-0.5 inline-block rounded-md border border-white/[0.08] bg-white/[0.06] px-1.5 py-0.5 font-mono text-[0.86em] text-teal-200"
              >
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
      {isStreaming ? <span className="streaming-caret" aria-hidden="true" /> : null}
    </div>
  );
}
