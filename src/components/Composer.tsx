import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Bot,
  FileText,
  Loader2,
  Paperclip,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  Attachment,
  ChatOverrides,
  EffortLevel,
  ModelOption,
} from '../types';

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  attachments: Attachment[];
  uploading: boolean;
  streaming: boolean;
  settings: AppSettings;
  chatOverrides: ChatOverrides;
  models: ModelOption[];
  runningSubAgents: number;
  onSend: () => void;
  onStop: () => void;
  onFilesSelected: (files: File[]) => void;
  onRemoveAttachment: (id: string) => void;
  onUpdateOverrides: (patch: ChatOverrides) => void;
  onOpenSubAgents: () => void;
  onOpenSettings: (tab?: string) => void;
}

const EFFORT_LEVELS: EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max'];

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function Composer({
  value,
  onChange,
  attachments,
  uploading,
  streaming,
  settings,
  chatOverrides,
  models,
  runningSubAgents,
  onSend,
  onStop,
  onFilesSelected,
  onRemoveAttachment,
  onUpdateOverrides,
  onOpenSubAgents,
  onOpenSettings,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);

  const effectiveModel = chatOverrides.model ?? settings.model;
  const effectiveEffort = chatOverrides.effort ?? settings.effort;
  const effectiveMode = chatOverrides.mode ?? settings.mode;
  const canSend = (value.trim().length > 0 || attachments.length > 0) && !uploading;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [value]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter') {
      if (settings.sendOnEnter && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        if (streaming) return;
        if (canSend) onSend();
      } else if (!settings.sendOnEnter && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (streaming) return;
        if (canSend) onSend();
      }
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData.items || []);
    const files: File[] = [];
    for (const item of items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      onFilesSelected(files);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-4 pt-2">
      <div
        className="rounded-2xl transition-shadow duration-150"
        style={{
          backgroundColor: 'var(--bg-input)',
          boxShadow: focused ? 'var(--shadow-composer-focus)' : 'var(--shadow-composer)',
        }}
      >
        {/* Attachment chips */}
        {(attachments.length > 0 || uploading) && (
          <div className="flex flex-wrap gap-2 px-3.5 pt-3">
            {attachments.map((att) => {
              const isImg = att.mimeType.startsWith('image/');
              return (
                <div
                  key={att.id}
                  className="group relative flex items-center gap-2 rounded-xl border py-1 pl-1.5 pr-2 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-sidebar)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {isImg ? (
                    <img
                      src={att.url}
                      alt={att.name}
                      className="h-7 w-7 rounded-lg object-cover border"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    />
                  ) : (
                    <div
                      className="flex h-7 w-7 items-center justify-center rounded-lg"
                      style={{ backgroundColor: 'var(--bg-soft-accent)', color: 'var(--accent)' }}
                    >
                      <FileText size={14} />
                    </div>
                  )}
                  <div className="max-w-[160px] leading-tight">
                    <div className="truncate font-medium">{att.name}</div>
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {formatSize(att.size)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveAttachment(att.id)}
                    className="ml-0.5 flex h-5 w-5 items-center justify-center rounded-full transition-colors cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    title="Remove file"
                  >
                    <X size={12} />
                  </button>
                </div>
              );
            })}
            {uploading && (
              <div
                className="flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs"
                style={{
                  backgroundColor: 'var(--bg-sidebar)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Loader2 size={13} className="animate-spin" style={{ color: 'var(--accent)' }} />
                Uploading…
              </div>
            )}
          </div>
        )}

        {/* Textarea */}
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="Message Govindhan… (attach files or type /subagent Role: task)"
          className="w-full resize-none bg-transparent px-4 pb-2 pt-3.5 text-[15px] leading-relaxed outline-none"
          style={{ color: 'var(--text-primary)', maxHeight: '220px' }}
        />

        {/* Action bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-1">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const selected = Array.from(e.target.files || []);
                if (selected.length > 0) onFilesSelected(selected);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Upload files"
              className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
            >
              <Paperclip size={16} />
            </button>

            <button
              type="button"
              onClick={onOpenSubAgents}
              title="Sub-Agents"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors cursor-pointer"
              style={{
                color: runningSubAgents > 0 ? 'var(--accent)' : 'var(--text-secondary)',
                backgroundColor: runningSubAgents > 0 ? 'var(--bg-soft-accent)' : 'transparent',
              }}
              onMouseEnter={(e) => {
                if (!runningSubAgents) e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
              }}
              onMouseLeave={(e) => {
                if (!runningSubAgents) e.currentTarget.style.backgroundColor = 'transparent';
              }}
            >
              <Bot size={14} />
              <span className="hidden sm:inline">Sub-Agents</span>
              {runningSubAgents > 0 && (
                <span className="rounded-full px-1.5 text-[10px]" style={{ backgroundColor: 'var(--accent)', color: '#fff' }}>
                  {runningSubAgents}
                </span>
              )}
            </button>

            {/* Quick Effort Selector */}
            <select
              value={effectiveEffort}
              onChange={(e) => onUpdateOverrides({ effort: e.target.value as EffortLevel })}
              title="Reasoning effort for this chat"
              className="h-7 rounded-lg border px-2 text-[11px] font-medium outline-none cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-sidebar)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {EFFORT_LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  Effort: {lvl}
                </option>
              ))}
            </select>

            {/* Quick Mode Selector */}
            <select
              value={effectiveMode}
              onChange={(e) =>
                onUpdateOverrides({ mode: e.target.value as AppSettings['mode'] })
              }
              title="Execution mode for this chat"
              className="hidden h-7 rounded-lg border px-2 text-[11px] font-medium outline-none sm:inline-block cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-sidebar)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <option value="auto">Mode: auto</option>
              <option value="accept-edits">Mode: accept-edits</option>
              <option value="plan">Mode: plan</option>
            </select>

            <button
              type="button"
              onClick={() => onOpenSettings('model')}
              title="Chat & model settings"
              className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
            >
              <SlidersHorizontal size={13} />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {/* Quick model pill */}
            {models.length > 0 ? (
              <select
                value={effectiveModel}
                onChange={(e) => onUpdateOverrides({ model: e.target.value })}
                title="Model for this chat"
                className="hidden max-w-[175px] h-7 rounded-lg bg-transparent px-1.5 text-[11px] font-medium outline-none md:inline-block cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <option value="">CLI default model</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            ) : (
              effectiveModel && (
                <span
                  className="hidden text-[11px] md:inline truncate max-w-[140px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {effectiveModel}
                </span>
              )
            )}

            {streaming ? (
              <button
                type="button"
                onClick={onStop}
                title="Stop generating"
                className="flex h-8 w-8 items-center justify-center rounded-xl transition-transform active:scale-95 cursor-pointer"
                style={{ backgroundColor: 'var(--text-primary)', color: 'var(--text-inverse)' }}
              >
                <Square size={12} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!canSend}
                onClick={onSend}
                title="Send message"
                className="flex h-8 w-8 items-center justify-center rounded-xl transition-all active:scale-95 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                style={{
                  backgroundColor: canSend ? 'var(--accent)' : 'var(--border-strong)',
                  color: '#FFFFFF',
                }}
              >
                <ArrowUp size={16} strokeWidth={2.5} />
              </button>
            )}
          </div>
        </div>
      </div>

      <div
        className="mt-1.5 flex items-center justify-between px-1 text-[10px]"
        style={{ color: 'var(--text-muted)' }}
      >
        <span>
          {settings.sendOnEnter ? 'Enter to send · Shift+Enter for new line' : 'Cmd/Ctrl+Enter to send'}
        </span>
        <span>Calls executed via replaceable MCP backend</span>
      </div>
    </div>
  );
}
