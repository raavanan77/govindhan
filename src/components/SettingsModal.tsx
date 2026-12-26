import { useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Loader2,
  Plug,
  Plus,
  RefreshCw,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AgentOption,
  AppSettings,
  ChatSession,
  EffortLevel,
  ExecutionMode,
  FontSize,
  McpConfig,
  McpServerConfig,
  McpStatus,
  ModelOption,
  ThemeMode,
} from '../types';

export type SettingsTab = 'general' | 'model' | 'mcp' | 'subagents' | 'safety';

interface SettingsModalProps {
  open: boolean;
  initialTab: SettingsTab;
  settings: AppSettings;
  activeChat: ChatSession | null;
  mcpConfig: McpConfig | null;
  mcpStatus: McpStatus | null;
  models: ModelOption[];
  agents: AgentOption[];
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onUpdateChatOverrides: (patch: ChatSession['overrides']) => Promise<void>;
  onSaveMcpConfig: (config: McpConfig) => Promise<McpStatus>;
  onTestMcpServer: (server: McpServerConfig) => Promise<McpStatus>;
  onReconnectMcp: () => Promise<McpStatus>;
  onClearAllChats: () => Promise<void>;
}

const TABS: Array<{ id: SettingsTab; label: string; icon: typeof Sliders }> = [
  { id: 'general', label: 'General', icon: Sliders },
  { id: 'model', label: 'Model & Chat', icon: Sparkles },
  { id: 'mcp', label: 'MCP Backend', icon: Plug },
  { id: 'subagents', label: 'Sub-Agents', icon: Bot },
  { id: 'safety', label: 'Safety & CLI', icon: Shield },
];

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div>
        <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
          {label}
        </div>
        {hint && (
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {hint}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-4 py-1.5 cursor-pointer">
      <div>
        <div className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
          {label}
        </div>
        {description && (
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {description}
          </div>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="relative h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer"
        style={{ backgroundColor: checked ? 'var(--accent)' : 'var(--border-strong)' }}
      >
        <span
          className="absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform"
          style={{ left: checked ? '18px' : '2px' }}
        />
      </button>
    </label>
  );
}

export function SettingsModal({
  open,
  initialTab,
  settings,
  activeChat,
  mcpConfig,
  mcpStatus,
  models,
  agents,
  onClose,
  onUpdateSettings,
  onUpdateChatOverrides,
  onSaveMcpConfig,
  onTestMcpServer,
  onReconnectMcp,
  onClearAllChats,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [draftMcp, setDraftMcp] = useState<McpConfig | null>(mcpConfig);
  const [editingServerId, setEditingServerId] = useState<string>('');
  const [testResult, setTestResult] = useState<McpStatus | null>(null);
  const [testing, setTesting] = useState(false);
  const [savingMcp, setSavingMcp] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetRole, setNewPresetRole] = useState('');
  const [newPresetPrompt, setNewPresetPrompt] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (open && mcpConfig) {
      setDraftMcp(structuredClone(mcpConfig));
      setEditingServerId(mcpConfig.activeServerId || mcpConfig.servers[0]?.id || '');
      setTestResult(null);
    }
  }, [open, mcpConfig]);

  if (!open) return null;

  const editingServer = draftMcp?.servers.find((s) => s.id === editingServerId) || null;

  const updateEditingServer = (patch: Partial<McpServerConfig>) => {
    if (!draftMcp || !editingServer) return;
    setDraftMcp({
      ...draftMcp,
      servers: draftMcp.servers.map((s) => (s.id === editingServer.id ? { ...s, ...patch } : s)),
    });
  };

  const addNewMcpServer = () => {
    if (!draftMcp) return;
    const id = `mcp-${Date.now().toString(36)}`;
    const next: McpServerConfig = {
      id,
      name: 'Custom AI MCP Server',
      description: 'Replaceable external AI MCP server',
      transport: 'http',
      url: 'http://127.0.0.1:4000/mcp',
      tools: {
        chat: 'chat_send',
        subagent: 'run_subagent',
        listModels: 'list_models',
        listAgents: 'list_agents',
        health: 'health_check',
      },
    };
    setDraftMcp({
      ...draftMcp,
      servers: [...draftMcp.servers, next],
    });
    setEditingServerId(id);
    setTestResult(null);
  };

  const deleteEditingServer = () => {
    if (!draftMcp || !editingServer || draftMcp.servers.length <= 1) return;
    const remaining = draftMcp.servers.filter((s) => s.id !== editingServer.id);
    setDraftMcp({
      activeServerId:
        draftMcp.activeServerId === editingServer.id ? remaining[0].id : draftMcp.activeServerId,
      servers: remaining,
    });
    setEditingServerId(remaining[0].id);
  };

  const handleTestServer = async () => {
    if (!editingServer) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await onTestMcpServer(editingServer);
      setTestResult(res);
    } finally {
      setTesting(false);
    }
  };

  const handleSaveMcp = async () => {
    if (!draftMcp) return;
    setSavingMcp(true);
    try {
      const st = await onSaveMcpConfig(draftMcp);
      setTestResult(st);
    } finally {
      setSavingMcp(false);
    }
  };

  const inputStyle = {
    backgroundColor: 'var(--bg-canvas)',
    borderColor: 'var(--border-subtle)',
    color: 'var(--text-primary)',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[min(680px,90vh)] w-full max-w-4xl overflow-hidden rounded-2xl border"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-subtle)',
          boxShadow: 'var(--shadow-modal)',
        }}
      >
        {/* Left Tab Rail */}
        <div
          className="flex w-52 shrink-0 flex-col border-r p-3"
          style={{
            backgroundColor: 'var(--bg-sidebar)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="px-2 pb-3 pt-1">
            <h2 className="font-serif-claude text-xl font-medium" style={{ color: 'var(--text-primary)' }}>
              Settings
            </h2>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Chat, MCP & sub-agents
            </p>
          </div>
          <nav className="space-y-0.5 flex-1">
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--bg-active)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <Icon size={14} style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }} />
                  {t.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Right Content */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div
            className="flex items-center justify-between border-b px-5 py-3.5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              {TABS.find((t) => t.id === tab)?.label}
            </h3>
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

          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            {/* GENERAL */}
            {tab === 'general' && (
              <>
                <Field label="Appearance" hint="Claude-inspired warm parchment light or warm charcoal dark theme.">
                  <div className="grid grid-cols-3 gap-2">
                    {(['light', 'dark', 'system'] as ThemeMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onUpdateSettings({ theme: m })}
                        className="rounded-xl border py-2 text-xs font-medium capitalize transition-colors cursor-pointer"
                        style={{
                          borderColor: settings.theme === m ? 'var(--accent)' : 'var(--border-subtle)',
                          backgroundColor: settings.theme === m ? 'var(--bg-soft-accent)' : 'var(--bg-canvas)',
                          color: settings.theme === m ? 'var(--accent)' : 'var(--text-primary)',
                        }}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </Field>

                <Field label="Message text size">
                  <div className="grid grid-cols-3 gap-2">
                    {([
                      { id: 'sm', label: 'Compact' },
                      { id: 'md', label: 'Default' },
                      { id: 'lg', label: 'Comfortable' },
                    ] as Array<{ id: FontSize; label: string }>).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => onUpdateSettings({ fontSize: s.id })}
                        className="rounded-xl border py-2 text-xs font-medium transition-colors cursor-pointer"
                        style={{
                          borderColor: settings.fontSize === s.id ? 'var(--accent)' : 'var(--border-subtle)',
                          backgroundColor: settings.fontSize === s.id ? 'var(--bg-soft-accent)' : 'var(--bg-canvas)',
                          color: settings.fontSize === s.id ? 'var(--accent)' : 'var(--text-primary)',
                        }}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </Field>

                <div className="space-y-1 border-t pt-4" style={{ borderColor: 'var(--border-subtle)' }}>
                  <ToggleRow
                    label="Send on Enter"
                    description="Press Enter to send (Shift+Enter inserts a newline). Turn off to require Cmd/Ctrl+Enter."
                    checked={settings.sendOnEnter}
                    onChange={(v) => onUpdateSettings({ sendOnEnter: v })}
                  />
                  <ToggleRow
                    label="Show timestamps"
                    description="Display message send times beneath chat turns."
                    checked={settings.showTimestamps}
                    onChange={(v) => onUpdateSettings({ showTimestamps: v })}
                  />
                  <ToggleRow
                    label="Show thinking blocks"
                    description="Display collapsible reasoning blocks emitted by the MCP server."
                    checked={settings.showThinking}
                    onChange={(v) => onUpdateSettings({ showThinking: v })}
                  />
                  <ToggleRow
                    label="Show tool call activity"
                    description="Display tool invocations and arguments reported over MCP."
                    checked={settings.showToolCalls}
                    onChange={(v) => onUpdateSettings({ showToolCalls: v })}
                  />
                  <ToggleRow
                    label="Auto-title new chats"
                    description="Automatically generate a title from your first message."
                    checked={settings.autoTitleChats}
                    onChange={(v) => onUpdateSettings({ autoTitleChats: v })}
                  />
                </div>

                <div className="border-t pt-4" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-semibold" style={{ color: 'var(--danger)' }}>
                        Clear all chats
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        Remove all locally stored chat sessions from .data/chats.json.
                      </div>
                    </div>
                    {!confirmClear ? (
                      <button
                        type="button"
                        onClick={() => setConfirmClear(true)}
                        className="rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer"
                        style={{
                          borderColor: 'rgba(192,57,43,0.35)',
                          color: 'var(--danger)',
                          backgroundColor: 'var(--bg-danger-soft)',
                        }}
                      >
                        Clear history
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await onClearAllChats();
                            setConfirmClear(false);
                          }}
                          className="rounded-lg px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                          style={{ backgroundColor: 'var(--danger)' }}
                        >
                          Confirm delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClear(false)}
                          className="rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer"
                          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}

            {/* MODEL & CHAT */}
            {tab === 'model' && (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Default model" hint="Leave empty to use agy CLI's default model.">
                    {models.length > 0 ? (
                      <select
                        value={settings.model}
                        onChange={(e) => onUpdateSettings({ model: e.target.value })}
                        className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                        style={inputStyle}
                      >
                        <option value="">CLI default model</option>
                        {models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={settings.model}
                        onChange={(e) => onUpdateSettings({ model: e.target.value })}
                        placeholder="e.g. Gemini Helium (High)"
                        className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                        style={inputStyle}
                      />
                    )}
                  </Field>

                  <Field label="Default reasoning effort">
                    <select
                      value={settings.effort}
                      onChange={(e) => onUpdateSettings({ effort: e.target.value as EffortLevel })}
                      className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                      style={inputStyle}
                    >
                      <option value="none">none</option>
                      <option value="low">low</option>
                      <option value="medium">medium</option>
                      <option value="high">high</option>
                      <option value="xhigh">xhigh</option>
                      <option value="max">max</option>
                    </select>
                  </Field>

                  <Field label="Execution mode (--mode)">
                    <select
                      value={settings.mode}
                      onChange={(e) => onUpdateSettings({ mode: e.target.value as ExecutionMode })}
                      className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                      style={inputStyle}
                    >
                      <option value="auto">auto</option>
                      <option value="accept-edits">accept-edits</option>
                      <option value="plan">plan</option>
                    </select>
                  </Field>

                  <Field label="Default agent (--agent)" hint="Optional named agent from `agy agents`.">
                    {agents.length > 0 ? (
                      <select
                        value={settings.agent}
                        onChange={(e) => onUpdateSettings({ agent: e.target.value })}
                        className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                        style={inputStyle}
                      >
                        <option value="">Default agent</option>
                        {agents.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={settings.agent}
                        onChange={(e) => onUpdateSettings({ agent: e.target.value })}
                        placeholder="Optional agent name"
                        className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                        style={inputStyle}
                      />
                    )}
                  </Field>
                </div>

                <Field
                  label="Workspace directory (--add-dir)"
                  hint="Local directory exposed to agy CLI and sub-agents during chat turns."
                >
                  <input
                    type="text"
                    value={settings.workspaceDir}
                    onChange={(e) => onUpdateSettings({ workspaceDir: e.target.value })}
                    className="w-full rounded-lg border px-3 py-2 font-mono-claude text-xs outline-none"
                    style={inputStyle}
                  />
                </Field>

                <Field
                  label="Global system prompt"
                  hint="Prepended to the first turn of every new conversation."
                >
                  <textarea
                    rows={4}
                    value={settings.systemPrompt}
                    onChange={(e) => onUpdateSettings({ systemPrompt: e.target.value })}
                    placeholder="e.g. You are a concise senior engineer who favors clean, minimal solutions…"
                    className="w-full resize-none rounded-lg border px-3 py-2 text-xs leading-relaxed outline-none"
                    style={inputStyle}
                  />
                </Field>

                {activeChat && (
                  <div
                    className="rounded-xl border p-4 space-y-3"
                    style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                          Current chat override: {activeChat.title}
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          Session ID: {activeChat.agyConversationId || 'Created on first message'}
                        </div>
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={activeChat.overrides.systemPrompt || ''}
                      onChange={(e) => onUpdateChatOverrides({ systemPrompt: e.target.value || undefined })}
                      placeholder="Optional system prompt override just for this chat…"
                      className="w-full resize-none rounded-lg border px-3 py-2 text-xs outline-none"
                      style={inputStyle}
                    />
                  </div>
                )}
              </>
            )}

            {/* MCP BACKEND */}
            {tab === 'mcp' && draftMcp && (
              <>
                <div
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5"
                  style={{
                    backgroundColor: mcpStatus?.connected ? 'var(--bg-success-soft)' : 'var(--bg-warn-soft)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {mcpStatus?.connected ? (
                      <CheckCircle2 size={18} style={{ color: 'var(--success)' }} />
                    ) : (
                      <XCircle size={18} style={{ color: 'var(--warn)' }} />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                        {mcpStatus?.connected
                          ? `Connected to ${mcpStatus.activeServerName}`
                          : 'MCP Server Disconnected'}
                      </div>
                      <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                        {mcpStatus?.connected
                          ? `Tools: ${mcpStatus.availableTools.join(', ') || 'none'}`
                          : mcpStatus?.error || 'Click Reconnect or check server command/URL.'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const st = await onReconnectMcp();
                      setTestResult(st);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <RefreshCw size={12} /> Reconnect
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                      Configured AI MCP Servers
                    </span>
                    <button
                      type="button"
                      onClick={addNewMcpServer}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                      style={{ backgroundColor: 'var(--bg-soft-accent)', color: 'var(--accent)' }}
                    >
                      <Plus size={12} /> Add MCP Server
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {draftMcp.servers.map((srv) => {
                      const isActive = draftMcp.activeServerId === srv.id;
                      const isEditing = editingServerId === srv.id;
                      return (
                        <button
                          key={srv.id}
                          type="button"
                          onClick={() => setEditingServerId(srv.id)}
                          className="flex items-start justify-between rounded-xl border p-3 text-left transition-colors cursor-pointer"
                          style={{
                            borderColor: isEditing ? 'var(--accent)' : 'var(--border-subtle)',
                            backgroundColor: isEditing ? 'var(--bg-soft-accent)' : 'var(--bg-canvas)',
                          }}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                              <span className="truncate">{srv.name}</span>
                              {isActive && (
                                <span
                                  className="rounded-full px-1.5 py-0.5 text-[9px] font-semibold text-white"
                                  style={{ backgroundColor: 'var(--accent)' }}
                                >
                                  ACTIVE
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 truncate font-mono-claude text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              {srv.transport === 'stdio'
                                ? `${srv.command} ${(srv.args || []).join(' ')}`
                                : srv.url}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {editingServer && (
                  <div
                    className="rounded-xl border p-4 space-y-3.5"
                    style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                        Edit server: {editingServer.name}
                      </span>
                      <div className="flex items-center gap-2">
                        {draftMcp.activeServerId !== editingServer.id && (
                          <button
                            type="button"
                            onClick={() => setDraftMcp({ ...draftMcp, activeServerId: editingServer.id })}
                            className="rounded-lg px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
                            style={{ backgroundColor: 'var(--accent)' }}
                          >
                            Set active
                          </button>
                        )}
                        {draftMcp.servers.length > 1 && (
                          <button
                            type="button"
                            onClick={deleteEditingServer}
                            className="rounded-lg p-1.5 cursor-pointer"
                            style={{ color: 'var(--danger)' }}
                            title="Remove server"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field label="Display name">
                        <input
                          type="text"
                          value={editingServer.name}
                          onChange={(e) => updateEditingServer({ name: e.target.value })}
                          className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                          style={inputStyle}
                        />
                      </Field>
                      <Field label="Transport">
                        <select
                          value={editingServer.transport}
                          onChange={(e) =>
                            updateEditingServer({ transport: e.target.value as 'stdio' | 'http' })
                          }
                          className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                          style={inputStyle}
                        >
                          <option value="stdio">stdio (local process)</option>
                          <option value="http">http (Streamable HTTP / SSE)</option>
                        </select>
                      </Field>
                    </div>

                    {editingServer.transport === 'stdio' ? (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <Field label="Command">
                          <input
                            type="text"
                            value={editingServer.command || ''}
                            onChange={(e) => updateEditingServer({ command: e.target.value })}
                            placeholder="npx"
                            className="w-full rounded-lg border px-2.5 py-1.5 font-mono-claude text-xs outline-none"
                            style={inputStyle}
                          />
                        </Field>
                        <div className="sm:col-span-2">
                          <Field label="Arguments (space-separated)">
                            <input
                              type="text"
                              value={(editingServer.args || []).join(' ')}
                              onChange={(e) =>
                                updateEditingServer({
                                  args: e.target.value.split(/\s+/).filter(Boolean),
                                })
                              }
                              placeholder="tsx mcp-server/index.ts"
                              className="w-full rounded-lg border px-2.5 py-1.5 font-mono-claude text-xs outline-none"
                              style={inputStyle}
                            />
                          </Field>
                        </div>
                      </div>
                    ) : (
                      <Field label="MCP Server URL">
                        <input
                          type="url"
                          value={editingServer.url || ''}
                          onChange={(e) => updateEditingServer({ url: e.target.value })}
                          placeholder="http://127.0.0.1:4000/mcp"
                          className="w-full rounded-lg border px-2.5 py-1.5 font-mono-claude text-xs outline-none"
                          style={inputStyle}
                        />
                      </Field>
                    )}

                    <div className="border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div className="mb-2 text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                        Tool Name Mapping (replace with any AI MCP server's tool names)
                      </div>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                        {(['chat', 'subagent', 'listModels', 'listAgents', 'health'] as const).map((key) => (
                          <div key={key}>
                            <label className="block text-[10px] mb-0.5" style={{ color: 'var(--text-muted)' }}>
                              {key}
                            </label>
                            <input
                              type="text"
                              value={editingServer.tools[key] || ''}
                              onChange={(e) =>
                                updateEditingServer({
                                  tools: { ...editingServer.tools, [key]: e.target.value },
                                })
                              }
                              className="w-full rounded-lg border px-2 py-1 font-mono-claude text-[11px] outline-none"
                              style={inputStyle}
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    {testResult && (
                      <div
                        className="rounded-lg border px-3 py-2 text-[11px]"
                        style={{
                          backgroundColor: testResult.connected ? 'var(--bg-success-soft)' : 'var(--bg-danger-soft)',
                          borderColor: 'var(--border-subtle)',
                          color: testResult.connected ? 'var(--success)' : 'var(--danger)',
                        }}
                      >
                        {testResult.connected
                          ? `OK — Connected to ${testResult.serverInfo?.name || testResult.activeServerName}. Discovered tools: ${testResult.availableTools.join(', ')}`
                          : `Connection failed: ${testResult.error}`}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={testing}
                        onClick={handleTestServer}
                        className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {testing && <Loader2 size={12} className="animate-spin" />}
                        Test Connection
                      </button>
                      <button
                        type="button"
                        disabled={savingMcp}
                        onClick={handleSaveMcp}
                        className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        {savingMcp && <Loader2 size={12} className="animate-spin" />}
                        Save & Connect
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* SUB-AGENTS */}
            {tab === 'subagents' && (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Field label="Max concurrent">
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={settings.maxConcurrentSubAgents}
                      onChange={(e) =>
                        onUpdateSettings({ maxConcurrentSubAgents: Math.max(1, Number(e.target.value) || 1) })
                      }
                      className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                      style={inputStyle}
                    />
                  </Field>
                  <Field label="Default effort">
                    <select
                      value={settings.defaultSubAgentEffort}
                      onChange={(e) =>
                        onUpdateSettings({ defaultSubAgentEffort: e.target.value as EffortLevel })
                      }
                      className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                      style={inputStyle}
                    >
                      <option value="low">low</option>
                      <option value="medium">medium</option>
                      <option value="high">high</option>
                      <option value="xhigh">xhigh</option>
                    </select>
                  </Field>
                  <Field label="Default model">
                    <input
                      type="text"
                      value={settings.defaultSubAgentModel}
                      onChange={(e) => onUpdateSettings({ defaultSubAgentModel: e.target.value })}
                      placeholder="Inherit chat model"
                      className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                      style={inputStyle}
                    />
                  </Field>
                </div>

                <div className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Sub-Agent Presets
                  </div>
                  <div className="space-y-2">
                    {settings.subAgentPresets.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-start justify-between gap-3 rounded-xl border p-3"
                        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {p.name}{' '}
                            <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
                              · {p.role}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {p.promptTemplate}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              subAgentPresets: settings.subAgentPresets.filter((x) => x.id !== p.id),
                            })
                          }
                          className="shrink-0 p-1 cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div
                    className="rounded-xl border p-3 space-y-2"
                    style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      Add preset
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={newPresetName}
                        onChange={(e) => setNewPresetName(e.target.value)}
                        placeholder="Preset name"
                        className="rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                        style={inputStyle}
                      />
                      <input
                        type="text"
                        value={newPresetRole}
                        onChange={(e) => setNewPresetRole(e.target.value)}
                        placeholder="Role title"
                        className="rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                        style={inputStyle}
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={newPresetPrompt}
                      onChange={(e) => setNewPresetPrompt(e.target.value)}
                      placeholder="Default instruction template…"
                      className="w-full resize-none rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={inputStyle}
                    />
                    <button
                      type="button"
                      disabled={!newPresetName.trim() || !newPresetPrompt.trim()}
                      onClick={() => {
                        onUpdateSettings({
                          subAgentPresets: [
                            ...settings.subAgentPresets,
                            {
                              id: `preset-${Date.now()}`,
                              name: newPresetName.trim(),
                              role: newPresetRole.trim() || newPresetName.trim(),
                              description: newPresetPrompt.trim().slice(0, 80),
                              promptTemplate: newPresetPrompt.trim(),
                              effort: settings.defaultSubAgentEffort,
                            },
                          ],
                        });
                        setNewPresetName('');
                        setNewPresetRole('');
                        setNewPresetPrompt('');
                      }}
                      className="rounded-lg px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40 cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      Save preset
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* SAFETY & CLI */}
            {tab === 'safety' && (
              <div className="space-y-4">
                <ToggleRow
                  label="Sandbox mode (--sandbox)"
                  description="Run agy CLI inside a restricted terminal sandbox."
                  checked={settings.sandbox}
                  onChange={(v) => onUpdateSettings({ sandbox: v })}
                />
                <ToggleRow
                  label="Auto-approve tool permissions (--dangerously-skip-permissions)"
                  description="Recommended for headless MCP print mode so agy never stalls waiting for interactive approval."
                  checked={settings.skipPermissions}
                  onChange={(v) => onUpdateSettings({ skipPermissions: v })}
                />
                <ToggleRow
                  label="Disable slash commands (--disable-slash-commands)"
                  description="Send raw text to agy print mode without expanding CLI slash commands."
                  checked={settings.disableSlashCommands}
                  onChange={(v) => onUpdateSettings({ disableSlashCommands: v })}
                />

                <Field
                  label="Turn timeout in seconds (--print-timeout)"
                  hint="Maximum duration before an agy CLI turn times out (0 = wait indefinitely)."
                >
                  <input
                    type="number"
                    min={0}
                    max={3600}
                    value={settings.timeoutSeconds}
                    onChange={(e) =>
                      onUpdateSettings({ timeoutSeconds: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-40 rounded-lg border px-3 py-2 text-xs outline-none"
                    style={inputStyle}
                  />
                </Field>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
