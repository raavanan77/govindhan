import { useState } from 'react';
import {
  AlertCircle,
  Bot,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Wrench,
} from 'lucide-react';
import type { Attachment, ChatMessage as ChatMessageType, SubAgentRun } from '../types';
import { BrandIcon } from './BrandIcon';
import { Markdown } from './Markdown';

interface ChatMessageProps {
  message: ChatMessageType;
  streaming?: boolean;
  statusText?: string;
  showTimestamps: boolean;
  showThinking: boolean;
  showToolCalls: boolean;
  subAgents?: SubAgentRun[];
  onRegenerate?: () => void;
  onOpenSubAgent?: (subagentId: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function AttachmentPill({ att }: { att: Attachment }) {
  const isImage = att.mimeType.startsWith('image/');
  return (
    <a
      href={att.url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex max-w-[230px] items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs transition-colors hover:opacity-90"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: 'var(--border-subtle)',
        color: 'var(--text-primary)',
      }}
      title={`${att.name} (${formatBytes(att.size)})`}
    >
      {isImage ? (
        <img
          src={att.url}
          alt={att.name}
          className="h-6 w-6 rounded object-cover shrink-0 border"
          style={{ borderColor: 'var(--border-subtle)' }}
        />
      ) : (
        <span
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
          style={{ backgroundColor: 'var(--bg-soft-accent)', color: 'var(--accent)' }}
        >
          {att.mimeType.startsWith('image/') ? <ImageIcon size={13} /> : <FileText size={13} />}
        </span>
      )}
      <span className="min-w-0 truncate font-medium">{att.name}</span>
      <span className="shrink-0 text-[10px]" style={{ color: 'var(--text-muted)' }}>
        {formatBytes(att.size)}
      </span>
    </a>
  );
}

export function ChatMessage({
  message,
  streaming = false,
  statusText,
  showTimestamps,
  showThinking,
  showToolCalls,
  subAgents = [],
  onRegenerate,
  onOpenSubAgent,
}: ChatMessageProps) {
  const [copied, setCopied] = useState(false);
  const [thinkingOpen, setThinkingOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(message.content || '').then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  if (message.role === 'user') {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col items-end px-4 animate-fade-in-up">
        {message.attachments && message.attachments.length > 0 && (
          <div className="mb-2 flex flex-wrap justify-end gap-1.5">
            {message.attachments.map((att) => (
              <AttachmentPill key={att.id} att={att} />
            ))}
          </div>
        )}
        <div
          className="max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap"
          style={{
            backgroundColor: 'var(--bg-user-bubble)',
            color: 'var(--text-primary)',
          }}
        >
          {message.content}
        </div>
        {showTimestamps && (
          <div className="mt-1 pr-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {formatTime(message.createdAt)}
          </div>
        )}
        {subAgents.length > 0 && (
          <div className="mt-2 flex flex-wrap justify-end gap-1.5">
            {subAgents.map((sa) => (
              <button
                key={sa.id}
                type="button"
                onClick={() => onOpenSubAgent?.(sa.id)}
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Bot size={12} style={{ color: 'var(--accent)' }} />
                {sa.name}
                {sa.status === 'running' && <Loader2 size={11} className="animate-spin" style={{ color: 'var(--accent)' }} />}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="group mx-auto flex w-full max-w-3xl gap-3.5 px-4 animate-fade-in-up">
      <div className="mt-0.5 shrink-0">
        <div
          className="flex h-7 w-7 items-center justify-center rounded-lg border"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <BrandIcon size={17} className={streaming ? 'animate-spin-slow' : ''} />
        </div>
      </div>

      <div className="min-w-0 flex-1">
        {/* Thinking accordion */}
        {showThinking && message.thinking && (
          <div
            className="mb-2.5 overflow-hidden rounded-xl border"
            style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-sidebar)' }}
          >
            <button
              type="button"
              onClick={() => setThinkingOpen((v) => !v)}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-xs font-medium cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Brain size={13} style={{ color: 'var(--accent)' }} />
              <span>Thinking</span>
              {thinkingOpen ? <ChevronDown size={13} className="ml-auto" /> : <ChevronRight size={13} className="ml-auto" />}
            </button>
            {thinkingOpen && (
              <div
                className="border-t px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                {message.thinking}
              </div>
            )}
          </div>
        )}

        {/* Tool calls accordion */}
        {showToolCalls && message.toolCalls && message.toolCalls.length > 0 && (
          <div
            className="mb-2.5 overflow-hidden rounded-xl border"
            style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-sidebar)' }}
          >
            <button
              type="button"
              onClick={() => setToolsOpen((v) => !v)}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-xs font-medium cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Wrench size={13} style={{ color: 'var(--accent)' }} />
              <span>
                {message.toolCalls.length} tool {message.toolCalls.length === 1 ? 'call' : 'calls'}
              </span>
              {toolsOpen ? <ChevronDown size={13} className="ml-auto" /> : <ChevronRight size={13} className="ml-auto" />}
            </button>
            {toolsOpen && (
              <div
                className="divide-y border-t text-xs"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                {message.toolCalls.map((tc) => (
                  <div key={tc.id} className="px-3 py-2">
                    <div className="flex items-center gap-2 font-mono-claude font-medium" style={{ color: 'var(--text-primary)' }}>
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                          backgroundColor:
                            tc.status === 'error'
                              ? 'var(--danger)'
                              : tc.status === 'running'
                                ? 'var(--warn)'
                                : 'var(--success)',
                        }}
                      />
                      {tc.name}
                    </div>
                    {tc.input !== undefined && (
                      <pre
                        className="mt-1 max-h-32 overflow-auto rounded p-1.5 text-[11px]"
                        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-secondary)' }}
                      >
                        {typeof tc.input === 'string' ? tc.input : JSON.stringify(tc.input, null, 2)}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Main assistant content */}
        {message.content ? (
          <Markdown content={message.content} />
        ) : streaming ? (
          <div className="flex items-center gap-2 py-1 text-sm" style={{ color: 'var(--text-muted)' }}>
            <Loader2 size={14} className="animate-spin" style={{ color: 'var(--accent)' }} />
            <span>{statusText || 'Thinking via MCP…'}</span>
          </div>
        ) : null}

        {streaming && message.content && (
          <span
            className="ml-1 inline-block h-3.5 w-1.5 rounded-sm align-middle animate-pulse-dot"
            style={{ backgroundColor: 'var(--accent)' }}
          />
        )}

        {/* Error banner */}
        {message.error && (
          <div
            className="mt-2.5 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs"
            style={{
              backgroundColor: 'var(--bg-danger-soft)',
              borderColor: 'rgba(192, 57, 43, 0.28)',
              color: 'var(--danger)',
            }}
          >
            <AlertCircle size={14} className="mt-0.5 shrink-0" />
            <div className="min-w-0 break-words whitespace-pre-wrap">{message.error}</div>
          </div>
        )}

        {/* Inline spawned sub-agent badges */}
        {subAgents.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {subAgents.map((sa) => (
              <button
                key={sa.id}
                type="button"
                onClick={() => onOpenSubAgent?.(sa.id)}
                className="inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs transition-colors cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <Bot size={13} style={{ color: 'var(--accent)' }} />
                <span className="font-medium">{sa.name}</span>
                <span
                  className="rounded-full px-1.5 py-0.5 text-[10px] font-medium capitalize"
                  style={{
                    backgroundColor:
                      sa.status === 'completed'
                        ? 'var(--bg-success-soft)'
                        : sa.status === 'failed'
                          ? 'var(--bg-danger-soft)'
                          : 'var(--bg-soft-accent)',
                    color:
                      sa.status === 'completed'
                        ? 'var(--success)'
                        : sa.status === 'failed'
                          ? 'var(--danger)'
                          : 'var(--accent)',
                  }}
                >
                  {sa.status}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Actions & metadata */}
        {!streaming && (
          <div className="mt-2 flex items-center gap-1 opacity-75 transition-opacity group-hover:opacity-100">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] transition-colors cursor-pointer"
              style={{ color: copied ? 'var(--success)' : 'var(--text-muted)' }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
              title="Copy message"
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            {onRegenerate && (
              <button
                type="button"
                onClick={onRegenerate}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] transition-colors cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                title="Regenerate response"
              >
                <RotateCcw size={12} />
                Retry
              </button>
            )}
            <div className="ml-2 flex items-center gap-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {message.durationMs !== undefined && (
                <span>{(message.durationMs / 1000).toFixed(1)}s</span>
              )}
              {message.usage?.totalTokens !== undefined && (
                <span>{message.usage.totalTokens.toLocaleString()} tok</span>
              )}
              {showTimestamps && <span>{formatTime(message.createdAt)}</span>}
              {message.model && <span className="hidden sm:inline">{message.model}</span>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
