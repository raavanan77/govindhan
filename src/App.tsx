import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  PanelLeftOpen,
  Plug,
  Settings,
  Upload,
} from 'lucide-react';
import { api } from './api';
import type {
  AgentOption,
  AppSettings,
  Attachment,
  ChatMessage as ChatMessageType,
  ChatOverrides,
  ChatSession,
  EffortLevel,
  McpConfig,
  McpStatus,
  ModelOption,
  SubAgentRun,
  ToolCallEvent,
} from './types';
import { Sidebar } from './components/Sidebar';
import { WelcomeScreen } from './components/WelcomeScreen';
import { ChatMessage } from './components/ChatMessage';
import { Composer } from './components/Composer';
import { SubAgentsPanel } from './components/SubAgentsPanel';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  fontSize: 'md',
  sendOnEnter: true,
  showTimestamps: false,
  showThinking: true,
  showToolCalls: true,
  autoTitleChats: true,
  model: '',
  effort: 'high',
  mode: 'auto',
  agent: '',
  systemPrompt: '',
  workspaceDir: '',
  sandbox: false,
  skipPermissions: true,
  disableSlashCommands: false,
  timeoutSeconds: 300,
  maxConcurrentSubAgents: 4,
  defaultSubAgentEffort: 'medium',
  defaultSubAgentModel: '',
  subAgentPresets: [],
};

export function App() {
  const [chats, setChats] = useState<ChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [mcpConfig, setMcpConfig] = useState<McpConfig | null>(null);
  const [mcpStatus, setMcpStatus] = useState<McpStatus | null>(null);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [agents, setAgents] = useState<AgentOption[]>([]);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [subAgentsOpen, setSubAgentsOpen] = useState(false);
  const [selectedSubAgentId, setSelectedSubAgentId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');

  const [input, setInput] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [draggingOver, setDraggingOver] = useState(false);

  const [streaming, setStreaming] = useState(false);
  const [streamingMsg, setStreamingMsg] = useState<ChatMessageType | null>(null);
  const [streamStatus, setStreamStatus] = useState<string>('');
  const activeRequestIdRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const activeChat = chats.find((c) => c.id === activeChatId) || null;
  const runningSubAgentsCount =
    activeChat?.subAgents?.filter((s) => s.status === 'running').length || 0;

  // Apply theme class to document root
  useEffect(() => {
    const root = document.documentElement;
    const apply = (dark: boolean) => {
      root.classList.toggle('dark', dark);
    };
    if (settings.theme === 'dark') {
      apply(true);
    } else if (settings.theme === 'light') {
      apply(false);
    } else {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      apply(mq.matches);
      const handler = (e: MediaQueryListEvent) => apply(e.matches);
      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
    }
  }, [settings.theme]);

  // Initial load
  useEffect(() => {
    (async () => {
      try {
        const [loadedChats, loadedSettings, loadedMcpConfig, loadedStatus] = await Promise.all([
          api.listChats(),
          api.getSettings(),
          api.getMcpConfig(),
          api.getMcpStatus(false),
        ]);
        setChats(loadedChats);
        setSettings(loadedSettings);
        setMcpConfig(loadedMcpConfig);
        setMcpStatus(loadedStatus);
        if (loadedChats.length > 0) {
          setActiveChatId(loadedChats[0].id);
        }
        // Fetch models & agents lazily
        api.listModels().then((r) => setModels(r.models || [])).catch(() => {});
        api.listAgents().then((r) => setAgents(r.agents || [])).catch(() => {});
      } catch (err) {
        console.error('Failed to initialize Govindhan:', err);
      }
    })();
  }, []);

  // Poll sub-agents while any sub-agent in active chat is running
  useEffect(() => {
    if (!activeChatId || runningSubAgentsCount === 0) return;
    const timer = window.setInterval(async () => {
      try {
        const latest = await api.listSubAgents(activeChatId);
        setChats((prev) =>
          prev.map((c) => (c.id === activeChatId ? { ...c, subAgents: latest } : c))
        );
      } catch {
        // ignore transient errors
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeChatId, runningSubAgentsCount]);

  // Auto-scroll chat canvas
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: streaming ? 'auto' : 'smooth' });
  }, [activeChat?.messages.length, streamingMsg?.content, streaming]);

  const ensureActiveChat = useCallback(async (): Promise<ChatSession> => {
    if (activeChat) return activeChat;
    const created = await api.createChat();
    setChats((prev) => [created, ...prev]);
    setActiveChatId(created.id);
    return created;
  }, [activeChat]);

  const handleNewChat = async () => {
    const created = await api.createChat();
    setChats((prev) => [created, ...prev]);
    setActiveChatId(created.id);
    setPendingAttachments([]);
    setInput('');
  };

  const handleRenameChat = async (id: string, title: string) => {
    const updated = await api.updateChat(id, { title });
    setChats((prev) => prev.map((c) => (c.id === id ? updated : c)));
  };

  const handlePinChat = async (id: string, pinned: boolean) => {
    const updated = await api.updateChat(id, { pinned });
    setChats((prev) =>
      [...prev.map((c) => (c.id === id ? updated : c))].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      })
    );
  };

  const handleDeleteChat = async (id: string) => {
    await api.deleteChat(id);
    setChats((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (activeChatId === id) {
        setActiveChatId(next[0]?.id || null);
      }
      return next;
    });
  };

  const handleExportChat = (chat: ChatSession) => {
    const md = [
      `# ${chat.title}`,
      '',
      ...chat.messages.flatMap((m) => [
        `## ${m.role === 'user' ? 'User' : 'Assistant'}`,
        '',
        m.content,
        '',
      ]),
    ].join('\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${chat.title.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() || 'chat'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFilesSelected = async (files: File[]) => {
    if (files.length === 0) return;
    setUploading(true);
    try {
      const chat = await ensureActiveChat();
      const uploaded = await api.uploadFiles(chat.id, files);
      setPendingAttachments((prev) => [...prev, ...uploaded]);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'File upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleUpdateOverrides = async (patch: ChatOverrides) => {
    const chat = await ensureActiveChat();
    const updated = await api.updateChat(chat.id, { overrides: patch });
    setChats((prev) => prev.map((c) => (c.id === chat.id ? updated : c)));
  };

  const handleLaunchSubAgent = async (payload: {
    name: string;
    role: string;
    prompt: string;
    includeChatContext: boolean;
    model?: string;
    effort?: EffortLevel;
    agent?: string;
  }) => {
    const chat = await ensureActiveChat();
    const run = await api.launchSubAgent(chat.id, {
      ...payload,
      attachments: pendingAttachments,
    });
    setChats((prev) =>
      prev.map((c) => (c.id === chat.id ? { ...c, subAgents: [run, ...(c.subAgents || [])] } : c))
    );
    setSubAgentsOpen(true);
    setSelectedSubAgentId(run.id);
  };

  const handleSend = async (overrideText?: string, regenerateFromMessageId?: string) => {
    const rawText = (overrideText ?? input).trim();
    const attachmentsToSend = overrideText !== undefined ? [] : pendingAttachments;
    if (!rawText && attachmentsToSend.length === 0) return;
    if (streaming) return;

    // Support quick `/subagent Role: Task` slash syntax directly in chat!
    if (!regenerateFromMessageId && rawText.startsWith('/subagent ')) {
      const rest = rawText.slice('/subagent '.length).trim();
      const colonIdx = rest.indexOf(':');
      const role = colonIdx > 0 ? rest.slice(0, colonIdx).trim() : 'Sub-Agent';
      const task = colonIdx > 0 ? rest.slice(colonIdx + 1).trim() : rest;
      setInput('');
      if (task) {
        await handleLaunchSubAgent({
          name: role,
          role,
          prompt: task,
          includeChatContext: true,
        });
      }
      return;
    }

    const chat = await ensureActiveChat();
    if (overrideText === undefined) {
      setInput('');
      setPendingAttachments([]);
    }

    setStreaming(true);
    setStreamStatus('Connecting to MCP server…');
    const tempAssistantId = `stream-${Date.now()}`;
    setStreamingMsg({
      id: tempAssistantId,
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
      toolCalls: [],
      thinking: '',
    });

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      await api.streamMessage(
        chat.id,
        {
          content: rawText,
          attachments: attachmentsToSend,
          regenerateFromMessageId,
        },
        {
          onStart(data) {
            activeRequestIdRef.current = data.requestId;
            setChats((prev) =>
              prev.map((c) => {
                if (c.id !== chat.id) return c;
                let nextMessages = c.messages;
                if (regenerateFromMessageId) {
                  const idx = nextMessages.findIndex((m) => m.id === regenerateFromMessageId);
                  if (idx !== -1) nextMessages = nextMessages.slice(0, idx);
                } else if (data.userMessage) {
                  nextMessages = [...nextMessages, data.userMessage];
                }
                return {
                  ...c,
                  title: data.title || c.title,
                  messages: nextMessages,
                };
              })
            );
          },
          onStatus(message) {
            setStreamStatus(message);
          },
          onDelta(delta) {
            setStreamingMsg((prev) =>
              prev ? { ...prev, content: prev.content + delta } : prev
            );
          },
          onThinking(delta) {
            setStreamingMsg((prev) =>
              prev ? { ...prev, thinking: (prev.thinking || '') + delta } : prev
            );
          },
          onTool(toolCall: ToolCallEvent) {
            setStreamingMsg((prev) => {
              if (!prev) return prev;
              const existing = prev.toolCalls || [];
              const idx = existing.findIndex((t) => t.id === toolCall.id);
              const nextTools =
                idx !== -1
                  ? existing.map((t, i) => (i === idx ? toolCall : t))
                  : [...existing, toolCall];
              return { ...prev, toolCalls: nextTools };
            });
          },
          onDone(data) {
            setChats((prev) =>
              prev.map((c) =>
                c.id === chat.id
                  ? {
                      ...c,
                      title: data.title || c.title,
                      agyConversationId: data.agyConversationId || c.agyConversationId,
                      updatedAt: new Date().toISOString(),
                      messages: [...c.messages, data.message],
                    }
                  : c
              )
            );
            setStreamingMsg(null);
          },
          onError(data) {
            if (data.message) {
              setChats((prev) =>
                prev.map((c) =>
                  c.id === chat.id
                    ? { ...c, messages: [...c.messages, data.message!] }
                    : c
                )
              );
            }
            setStreamingMsg(null);
          },
        },
        controller.signal
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        const msg = err instanceof Error ? err.message : String(err);
        setChats((prev) =>
          prev.map((c) =>
            c.id === chat.id
              ? {
                  ...c,
                  messages: [
                    ...c.messages,
                    {
                      id: `err-${Date.now()}`,
                      role: 'assistant',
                      content: '',
                      error: msg,
                      createdAt: new Date().toISOString(),
                    },
                  ],
                }
              : c
          )
        );
      }
      setStreamingMsg(null);
    } finally {
      setStreaming(false);
      setStreamStatus('');
      activeRequestIdRef.current = null;
      abortControllerRef.current = null;
    }
  };

  const handleStop = () => {
    if (activeRequestIdRef.current) {
      api.stopRequest(activeRequestIdRef.current).catch(() => {});
    }
    abortControllerRef.current?.abort();
  };

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    const updated = await api.updateSettings(patch);
    setSettings(updated);
  };

  const handleSaveMcpConfig = async (cfg: McpConfig): Promise<McpStatus> => {
    const { config: saved, status } = await api.saveMcpConfig(cfg);
    setMcpConfig(saved);
    setMcpStatus(status);
    api.listModels().then((r) => setModels(r.models || [])).catch(() => {});
    api.listAgents().then((r) => setAgents(r.agents || [])).catch(() => {});
    return status;
  };

  const handleReconnectMcp = async (): Promise<McpStatus> => {
    const status = await api.reconnectMcp();
    setMcpStatus(status);
    api.listModels().then((r) => setModels(r.models || [])).catch(() => {});
    api.listAgents().then((r) => setAgents(r.agents || [])).catch(() => {});
    return status;
  };

  const handleInsertSubAgent = (run: SubAgentRun) => {
    const snippet = `[Sub-Agent "${run.name}" Result]\n${run.output}\n[/Sub-Agent Result]\n\n`;
    setInput((prev) => snippet + prev);
  };

  const fontSizeClass =
    settings.fontSize === 'sm' ? 'text-[13.5px]' : settings.fontSize === 'lg' ? 'text-[16.5px]' : 'text-[15px]';

  return (
    <div
      className="relative flex h-screen w-screen overflow-hidden"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types).includes('Files')) {
          e.preventDefault();
          setDraggingOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDraggingOver(false);
        const files = Array.from(e.dataTransfer.files || []);
        if (files.length > 0) handleFilesSelected(files);
      }}
    >
      {/* Drag & drop overlay */}
      {draggingOver && (
        <div
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px]"
        >
          <div
            className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-10 py-8 shadow-xl"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--accent)',
              color: 'var(--text-primary)',
            }}
          >
            <Upload size={30} style={{ color: 'var(--accent)' }} />
            <div className="text-sm font-semibold">Drop files to attach to this chat</div>
          </div>
        </div>
      )}

      {/* Left Sidebar */}
      <Sidebar
        open={sidebarOpen}
        chats={chats}
        activeChatId={activeChatId}
        mcpStatus={mcpStatus}
        theme={settings.theme}
        onToggleOpen={() => setSidebarOpen((v) => !v)}
        onNewChat={handleNewChat}
        onSelectChat={(id) => {
          setActiveChatId(id);
          setPendingAttachments([]);
        }}
        onRenameChat={handleRenameChat}
        onPinChat={handlePinChat}
        onDeleteChat={handleDeleteChat}
        onExportChat={handleExportChat}
        onOpenSettings={(tab) => {
          setSettingsTab((tab as SettingsTab) || 'general');
          setSettingsOpen(true);
        }}
        onToggleTheme={() =>
          handleUpdateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
        }
      />

      {/* Main Chat Column */}
      <main className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header
          className="flex h-12 shrink-0 items-center justify-between border-b px-3"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-canvas)',
          }}
        >
          <div className="flex min-w-0 items-center gap-2">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                title="Open sidebar"
                className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
              >
                <PanelLeftOpen size={17} />
              </button>
            )}
            <div className="truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
              {activeChat?.title || 'New chat'}
            </div>
            {activeChat?.agyConversationId && (
              <span
                className="hidden rounded-full border px-2 py-0.5 font-mono-claude text-[10px] sm:inline"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                title={`agy conversation ID: ${activeChat.agyConversationId}`}
              >
                {activeChat.agyConversationId.slice(0, 8)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setSettingsTab('mcp');
                setSettingsOpen(true);
              }}
              className="hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors sm:inline-flex cursor-pointer"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-sidebar)',
                color: 'var(--text-secondary)',
              }}
              title="MCP Server Backend"
            >
              <Plug size={11} style={{ color: mcpStatus?.connected ? 'var(--success)' : 'var(--warn)' }} />
              {mcpStatus?.activeServerName || 'MCP'}
            </button>

            <button
              type="button"
              onClick={() => setSubAgentsOpen((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors cursor-pointer"
              style={{
                borderColor: subAgentsOpen ? 'var(--accent)' : 'var(--border-subtle)',
                backgroundColor: subAgentsOpen ? 'var(--bg-soft-accent)' : 'transparent',
                color: subAgentsOpen ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              <Bot size={14} />
              <span className="hidden sm:inline">Sub-Agents</span>
              {activeChat && activeChat.subAgents?.length > 0 && (
                <span
                  className="rounded-full px-1.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: runningSubAgentsCount > 0 ? 'var(--accent)' : 'var(--bg-hover)',
                    color: runningSubAgentsCount > 0 ? '#fff' : 'var(--text-secondary)',
                  }}
                >
                  {runningSubAgentsCount > 0 ? runningSubAgentsCount : activeChat.subAgents.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setSettingsTab('model');
                setSettingsOpen(true);
              }}
              title="Settings"
              className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
            >
              <Settings size={16} />
            </button>
          </div>
        </header>

        {/* Chat Messages Canvas */}
        <div ref={scrollRef} className={`flex-1 overflow-y-auto ${fontSizeClass}`}>
          {!activeChat || (activeChat.messages.length === 0 && !streamingMsg) ? (
            <div className="flex min-h-full flex-col items-center justify-center">
              <WelcomeScreen
                mcpServerName={mcpStatus?.activeServerName}
                onSelectPrompt={(prompt) => setInput(prompt)}
                onOpenSubAgents={() => setSubAgentsOpen(true)}
              />
            </div>
          ) : (
            <div className="space-y-6 py-6">
              {activeChat.messages.map((msg, idx) => {
                const linkedSubAgents = (msg.subAgentIds || [])
                  .map((id) => activeChat.subAgents?.find((s) => s.id === id))
                  .filter(Boolean) as SubAgentRun[];
                const isLastAssistant =
                  msg.role === 'assistant' && idx === activeChat.messages.length - 1;
                const prevUserMsg =
                  isLastAssistant && idx > 0 ? activeChat.messages[idx - 1] : undefined;

                return (
                  <ChatMessage
                    key={msg.id}
                    message={msg}
                    showTimestamps={settings.showTimestamps}
                    showThinking={settings.showThinking}
                    showToolCalls={settings.showToolCalls}
                    subAgents={linkedSubAgents}
                    onOpenSubAgent={(id) => {
                      setSelectedSubAgentId(id);
                      setSubAgentsOpen(true);
                    }}
                    onRegenerate={
                      isLastAssistant && prevUserMsg && !streaming
                        ? () => handleSend(prevUserMsg.content, msg.id)
                        : undefined
                    }
                  />
                );
              })}

              {streamingMsg && (
                <ChatMessage
                  message={streamingMsg}
                  streaming
                  statusText={streamStatus}
                  showTimestamps={false}
                  showThinking={settings.showThinking}
                  showToolCalls={settings.showToolCalls}
                />
              )}
            </div>
          )}
        </div>

        {/* Composer */}
        <Composer
          value={input}
          onChange={setInput}
          attachments={pendingAttachments}
          uploading={uploading}
          streaming={streaming}
          settings={settings}
          chatOverrides={activeChat?.overrides || {}}
          models={models}
          runningSubAgents={runningSubAgentsCount}
          onSend={() => handleSend()}
          onStop={handleStop}
          onFilesSelected={handleFilesSelected}
          onRemoveAttachment={(id) =>
            setPendingAttachments((prev) => prev.filter((a) => a.id !== id))
          }
          onUpdateOverrides={handleUpdateOverrides}
          onOpenSubAgents={() => setSubAgentsOpen(true)}
          onOpenSettings={(tab) => {
            setSettingsTab((tab as SettingsTab) || 'model');
            setSettingsOpen(true);
          }}
        />
      </main>

      {/* Right Sub-Agents Drawer */}
      <SubAgentsPanel
        open={subAgentsOpen}
        subAgents={activeChat?.subAgents || []}
        selectedId={selectedSubAgentId}
        settings={settings}
        models={models}
        agents={agents}
        onClose={() => setSubAgentsOpen(false)}
        onLaunch={handleLaunchSubAgent}
        onCancel={async (id) => {
          if (!activeChat) return;
          const updated = await api.cancelSubAgent(activeChat.id, id);
          setChats((prev) =>
            prev.map((c) =>
              c.id === activeChat.id
                ? {
                    ...c,
                    subAgents: c.subAgents.map((s) => (s.id === id ? updated : s)),
                  }
                : c
            )
          );
        }}
        onDelete={async (id) => {
          if (!activeChat) return;
          await api.deleteSubAgent(activeChat.id, id);
          setChats((prev) =>
            prev.map((c) =>
              c.id === activeChat.id
                ? { ...c, subAgents: c.subAgents.filter((s) => s.id !== id) }
                : c
            )
          );
        }}
        onInsertIntoChat={handleInsertSubAgent}
      />

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        settings={settings}
        activeChat={activeChat}
        mcpConfig={mcpConfig}
        mcpStatus={mcpStatus}
        models={models}
        agents={agents}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={handleUpdateSettings}
        onUpdateChatOverrides={handleUpdateOverrides}
        onSaveMcpConfig={handleSaveMcpConfig}
        onTestMcpServer={(srv) => api.testMcpServer(srv)}
        onReconnectMcp={handleReconnectMcp}
        onClearAllChats={async () => {
          await api.clearAllChats();
          setChats([]);
          setActiveChatId(null);
        }}
      />
    </div>
  );
}

export default App;
