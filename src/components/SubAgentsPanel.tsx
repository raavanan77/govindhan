import { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerDownLeft,
  Loader2,
  Play,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AgentOption,
  AppSettings,
  EffortLevel,
  ModelOption,
  SubAgentRun,
} from '../types';
import { Markdown } from './Markdown';

interface SubAgentsPanelProps {
  open: boolean;
  subAgents: SubAgentRun[];
  selectedId: string | null;
  settings: AppSettings;
  models: ModelOption[];
  agents: AgentOption[];
  onClose: () => void;
  onLaunch: (payload: {
    name: string;
    role: string;
    prompt: string;
    includeChatContext: boolean;
    model?: string;
    effort?: EffortLevel;
    agent?: string;
  }) => Promise<void>;
  onCancel: (id: string) => void;
  onDelete: (id: string) => void;
  onInsertIntoChat: (run: SubAgentRun) => void;
}

export function SubAgentsPanel({
  open,
  subAgents,
  selectedId,
  settings,
  models,
  agents,
  onClose,
  onLaunch,
  onCancel,
  onDelete,
  onInsertIntoChat,
}: SubAgentsPanelProps) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('');
  const [effort, setEffort] = useState<EffortLevel>(settings.defaultSubAgentEffort || 'medium');
  const [agent, setAgent] = useState('');
  const [includeContext, setIncludeContext] = useState(true);
  const [launching, setLaunching] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(selectedId);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedId) setExpandedId(selectedId);
  }, [selectedId]);

  if (!open) return null;

  const applyPreset = (presetId: string) => {
    const p = settings.subAgentPresets.find((x) => x.id === presetId);
    if (!p) return;
    setName(p.name);
    setRole(p.role);
    setPrompt(p.promptTemplate);
    if (p.model) setModel(p.model);
    if (p.effort) setEffort(p.effort);
    if (p.agent) setAgent(p.agent);
  };

  const handleLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    setError(null);
    setLaunching(true);
    try {
      await onLaunch({
        name: name.trim() || role.trim() || 'Sub-Agent',
        role: role.trim() || name.trim() || 'Specialist Sub-Agent',
        prompt: prompt.trim(),
        includeChatContext: includeContext,
        model: model || undefined,
        effort,
        agent: agent || undefined,
      });
      setPrompt('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLaunching(false);
    }
  };

  const runningCount = subAgents.filter((s) => s.status === 'running').length;

  return (
    <aside
      className="flex h-full w-[360px] shrink-0 flex-col border-l"
      style={{
        backgroundColor: 'var(--bg-sidebar)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between border-b px-4 py-3"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2">
          <div
            className="flex h-7 w-7 items-center justify-center rounded-lg"
            style={{ backgroundColor: 'var(--bg-soft-accent)', color: 'var(--accent)' }}
          >
            <Bot size={15} />
          </div>
          <div>
            <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              Sub-Agents
            </div>
            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {runningCount} running · max {settings.maxConcurrentSubAgents} parallel
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer"
          style={{ color: 'var(--text-secondary)' }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
        >
          <X size={16} />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* Launch form */}
        <form
          onSubmit={handleLaunch}
          className="rounded-xl border p-3 space-y-2.5"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              Spawn sub-agent
            </span>
          </div>

          {/* Preset pills */}
          <div className="flex flex-wrap gap-1.5">
            {settings.subAgentPresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                className="rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer"
                style={{
                  borderColor: name === preset.name ? 'var(--accent)' : 'var(--border-subtle)',
                  backgroundColor: name === preset.name ? 'var(--bg-soft-accent)' : 'var(--bg-sidebar)',
                  color: name === preset.name ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                {preset.name}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Name (e.g. Reviewer)"
              className="rounded-lg border px-2.5 py-1.5 text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <input
              type="text"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="Role specialization"
              className="rounded-lg border px-2.5 py-1.5 text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe the task this sub-agent should execute independently via MCP…"
            className="w-full resize-none rounded-lg border px-2.5 py-2 text-xs leading-relaxed outline-none"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />

          <div className="grid grid-cols-2 gap-2">
            <select
              value={effort}
              onChange={(e) => setEffort(e.target.value as EffortLevel)}
              className="rounded-lg border px-2 py-1 text-[11px] outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <option value="low">Effort: low</option>
              <option value="medium">Effort: medium</option>
              <option value="high">Effort: high</option>
              <option value="xhigh">Effort: xhigh</option>
            </select>

            {models.length > 0 ? (
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="rounded-lg border px-2 py-1 text-[11px] outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <option value="">Default model</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Model (optional)"
                className="rounded-lg border px-2 py-1 text-[11px] outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            )}
          </div>

          {agents.length > 0 && (
            <select
              value={agent}
              onChange={(e) => setAgent(e.target.value)}
              className="w-full rounded-lg border px-2 py-1 text-[11px] outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <option value="">CLI default agent</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}

          <label className="flex items-center gap-2 text-[11px] cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={includeContext}
              onChange={(e) => setIncludeContext(e.target.checked)}
              className="accent-[#D97757]"
            />
            Pass recent chat context to sub-agent
          </label>

          {error && (
            <div
              className="rounded-lg px-2.5 py-1.5 text-[11px]"
              style={{ backgroundColor: 'var(--bg-danger-soft)', color: 'var(--danger)' }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={launching || !prompt.trim()}
            className="flex w-full items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium text-white transition-opacity disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            {launching ? <Loader2 size={13} className="animate-spin" /> : <Play size={12} fill="currentColor" />}
            Run Sub-Agent
          </button>
        </form>

        {/* Sub-Agent Runs List */}
        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
            Runs in this chat ({subAgents.length})
          </div>

          {subAgents.length === 0 ? (
            <div
              className="rounded-xl border border-dashed p-5 text-center text-xs"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
            >
              No sub-agents yet. Spawn one above or type{' '}
              <code className="font-mono-claude px-1 rounded" style={{ backgroundColor: 'var(--bg-hover)' }}>
                /subagent Role: task
              </code>{' '}
              in the chat box.
            </div>
          ) : (
            subAgents.map((sa) => {
              const isOpen = expandedId === sa.id;
              return (
                <div
                  key={sa.id}
                  className="overflow-hidden rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: isOpen ? 'var(--border-strong)' : 'var(--border-subtle)',
                  }}
                >
                  <div
                    onClick={() => setExpandedId(isOpen ? null : sa.id)}
                    className="flex items-center gap-2 px-3 py-2.5 cursor-pointer"
                  >
                    {sa.status === 'running' ? (
                      <Loader2 size={14} className="shrink-0 animate-spin" style={{ color: 'var(--accent)' }} />
                    ) : (
                      <Bot size={14} className="shrink-0" style={{ color: 'var(--accent)' }} />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {sa.name}
                        </span>
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[9px] font-medium capitalize"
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
                      </div>
                      <div className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {sa.prompt}
                      </div>
                    </div>
                    {isOpen ? (
                      <ChevronDown size={14} style={{ color: 'var(--text-muted)' }} />
                    ) : (
                      <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                    )}
                  </div>

                  {isOpen && (
                    <div
                      className="border-t px-3 py-2.5 space-y-2.5 text-xs"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div
                        className="rounded-lg p-2 text-[11px]"
                        style={{ backgroundColor: 'var(--bg-sidebar)', color: 'var(--text-secondary)' }}
                      >
                        <div className="font-medium mb-0.5" style={{ color: 'var(--text-primary)' }}>
                          Task ({sa.role})
                        </div>
                        {sa.prompt}
                      </div>

                      {sa.error && (
                        <div
                          className="rounded-lg p-2 text-[11px]"
                          style={{ backgroundColor: 'var(--bg-danger-soft)', color: 'var(--danger)' }}
                        >
                          {sa.error}
                        </div>
                      )}

                      {sa.output ? (
                        <div
                          className="max-h-64 overflow-y-auto rounded-lg border p-2.5 text-[12px]"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <Markdown content={sa.output} />
                        </div>
                      ) : sa.status === 'running' ? (
                        <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          <Loader2 size={12} className="animate-spin" style={{ color: 'var(--accent)' }} />
                          Running via MCP…
                        </div>
                      ) : null}

                      <div className="flex items-center justify-between pt-0.5">
                        <div className="flex items-center gap-1">
                          {sa.status === 'running' && (
                            <button
                              type="button"
                              onClick={() => onCancel(sa.id)}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer"
                              style={{ backgroundColor: 'var(--bg-danger-soft)', color: 'var(--danger)' }}
                            >
                              <Square size={10} fill="currentColor" /> Cancel
                            </button>
                          )}
                          {sa.output && (
                            <>
                              <button
                                type="button"
                                onClick={() => onInsertIntoChat(sa)}
                                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer"
                                style={{ backgroundColor: 'var(--bg-soft-accent)', color: 'var(--accent)' }}
                              >
                                <CornerDownLeft size={11} /> Insert
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(sa.output || '').then(() => {
                                    setCopiedId(sa.id);
                                    setTimeout(() => setCopiedId(null), 1500);
                                  });
                                }}
                                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] cursor-pointer"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                {copiedId === sa.id ? <Check size={11} /> : <Copy size={11} />}
                                {copiedId === sa.id ? 'Copied' : 'Copy'}
                              </button>
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onDelete(sa.id)}
                          title="Delete run"
                          className="rounded-md p-1 cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
