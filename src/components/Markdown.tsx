import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { Check, Copy } from 'lucide-react';

function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const match = /language-(\w+)/.exec(className || '');
  const lang = match?.[1] || 'text';

  const extractText = (node: React.ReactNode): string => {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(extractText).join('');
    if (node && typeof node === 'object' && 'props' in node) {
      const props = (node as { props?: { children?: React.ReactNode } }).props;
      return extractText(props?.children);
    }
    return '';
  };

  const handleCopy = () => {
    const text = extractText(children).replace(/\n$/, '');
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div
      className="my-3 overflow-hidden rounded-xl border"
      style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-code)' }}
    >
      <div
        className="flex items-center justify-between px-3.5 py-2 text-xs"
        style={{ backgroundColor: 'var(--bg-code-header)', color: '#B5AEA2' }}
      >
        <span className="font-mono-claude uppercase tracking-wide text-[11px]">{lang}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium transition-colors hover:bg-white/10"
          style={{ color: copied ? '#8BC9A0' : '#D4CEC3' }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre>
        <code className={className}>{children}</code>
      </pre>
    </div>
  );
}

export function Markdown({ content, className = '' }: { content: string; className?: string }) {
  return (
    <div className={`prose-claude ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          pre({ children }) {
            const child = Array.isArray(children) ? children[0] : children;
            if (child && typeof child === 'object' && 'props' in child) {
              const codeProps = (child as { props: { className?: string; children?: React.ReactNode } }).props;
              return <CodeBlock className={codeProps.className}>{codeProps.children}</CodeBlock>;
            }
            return <CodeBlock>{children}</CodeBlock>;
          },
          a({ href, children }) {
            return (
              <a href={href} target="_blank" rel="noreferrer noopener">
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
