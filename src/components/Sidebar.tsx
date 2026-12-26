import { useMemo, useState } from 'react';
import {
  Bot,
  Check,
  Download,
  MessageSquare,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Pin,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatSession, McpStatus, ThemeMode } from '../types';
import { BrandIcon } from './BrandIcon';

interface SidebarProps {
  open: boolean;
  chats: ChatSession[];
  activeChatId: string | null;
  mcpStatus: McpStatus | null;
  theme: ThemeMode;
  onToggleOpen: () => void;
  onNewChat: () => void;
  onSelectChat: (id: string) => void;
  onRenameChat: (id: string, title: string) => void;
  onPinChat: (id: string, pinned: boolean) => void;
  onDeleteChat: (id: string) => void;
  onExportChat: (chat: ChatSession) => void;
  onOpenSettings: (tab?: string) => void;
  onToggleTheme: () => void;
}

function groupChats(chats: ChatSession[]) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterdayStart = todayStart - 86400000;
  const weekStart = todayStart - 7 * 86400000;

  const groups: Array<{ label: string; items: ChatSession[] }> = [
    { label: 'Pinned', items: [] },
    { label: 'Today', items: [] },
    { label: 'Yesterday', items: [] },
    { label: 'Previous 7 days', items: [] },
    { label: 'Older', items: [] },
  ];

  for (const chat of chats) {
    if (chat.pinned) {
      groups[0].items.push(chat);
      continue;
    }
    const ts = new Date(chat.updatedAt).getTime();
    if (ts >= todayStart) groups[1].items.push(chat);
    else if (ts >= yesterdayStart) groups[2].items.push(chat);
    else if (ts >= weekStart) groups[3].items.push(chat);
    else groups[4].items.push(chat);
  }

  return groups.filter((g) => g.items.length > 0);
}

export function Sidebar({
  open,
  chats,
  activeChatId,
  mcpStatus,
  theme,
  onToggleOpen,
  onNewChat,
  onSelectChat,
  onRenameChat,
  onPinChat,
  onDeleteChat,
  onExportChat,
  onOpenSettings,
  onToggleTheme,
}: SidebarProps) {
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [menuId, setMenuId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  }, [chats, search]);

  const groups = useMemo(() => groupChats(filtered), [filtered]);

  const commitRename = (id: string) => {
    const trimmed = draftTitle.trim();
    if (trimmed) onRenameChat(id, trimmed);
    setEditingId(null);
  };

  if (!open) return null;

  return (
    <aside
      className="flex h-full w-[272px] shrink-0 flex-col border-r select-none"
      style={{
        backgroundColor: 'var(--bg-sidebar)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Top bar */}
      <div className="flex items-center justify-between px-3.5 pb-2 pt-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <BrandIcon size={21} />
          <span
            className="font-serif-claude text-lg font-medium tracking-tight truncate"
            style={{ color: 'var(--text-primary)' }}
          >
            Govindhan
          </span>
        </div>
        <button
          type="button"
          onClick={onToggleOpen}
          title="Collapse sidebar"
          className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer"
          style={{ color: 'var(--text-secondary)' }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
        >
          <PanelLeftClose size={16} />
        </button>
      </div>

      {/* New Chat button */}
      <div className="px-3 pt-1">
        <button
          type="button"
          onClick={onNewChat}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-all cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-soft-accent)',
            color: 'var(--accent)',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-soft-accent-strong)')}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-soft-accent)')}
        >
          <span
            className="flex h-5 w-5 items-center justify-center rounded-full text-white"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Plus size={13} strokeWidth={2.5} />
          </span>
          New chat
        </button>
      </div>

      {/* Search */}
      <div className="px-3 pb-2 pt-2.5">
        <div
          className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <Search size={13} style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search chats…"
            className="w-full bg-transparent text-xs outline-none placeholder:opacity-70"
            style={{ color: 'var(--text-primary)' }}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Chat list */}
      <div className="flex-1 overflow-y-auto px-2 pb-3" onClick={() => setMenuId(null)}>
        {groups.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            {search ? 'No matching chats.' : 'No chats yet. Start a conversation!'}
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.label} className="mb-3">
              <div
                className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium tracking-wide"
                style={{ color: 'var(--text-muted)' }}
              >
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((chat) => {
                  const isActive = chat.id === activeChatId;
                  const runningSub = chat.subAgents?.filter((s) => s.status === 'running').length || 0;
                  const isEditing = editingId === chat.id;

                  return (
                    <div
                      key={chat.id}
                      className="group relative flex items-center rounded-lg transition-colors"
                      style={{
                        backgroundColor: isActive ? 'var(--bg-active)' : 'transparent',
                      }}
                    >
                      {isEditing ? (
                        <div className="flex w-full items-center gap-1 px-2 py-1.5">
                          <input
                            autoFocus
                            value={draftTitle}
                            onChange={(e) => setDraftTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitRename(chat.id);
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            className="w-full rounded border px-1.5 py-0.5 text-xs outline-none"
                            style={{
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--border-focus)',
                              color: 'var(--text-primary)',
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => commitRename(chat.id)}
                            className="p-0.5 cursor-pointer"
                            style={{ color: 'var(--accent)' }}
                          >
                            <Check size={13} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectChat(chat.id)}
                          className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left text-[13px] cursor-pointer"
                          style={{
                            color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                            fontWeight: isActive ? 500 : 400,
                          }}
                        >
                          {chat.pinned ? (
                            <Pin size={12} className="shrink-0" style={{ color: 'var(--accent)' }} />
                          ) : (
                            <MessageSquare size={13} className="shrink-0 opacity-65" />
                          )}
                          <span className="truncate flex-1">{chat.title || 'New chat'}</span>
                          {runningSub > 0 && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                              style={{ backgroundColor: 'var(--bg-soft-accent)', color: 'var(--accent)' }}
                              title={`${runningSub} running sub-agent(s)`}
                            >
                              <Bot size={10} className="animate-pulse-dot" />
                              {runningSub}
                            </span>
                          )}
                        </button>
                      )}

                      {!isEditing && (
                        <div
                          className={`pr-1.5 ${
                            menuId === chat.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                          } transition-opacity`}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuId(menuId === chat.id ? null : chat.id);
                            }}
                            className="flex h-6 w-6 items-center justify-center rounded-md cursor-pointer"
                            style={{ color: 'var(--text-secondary)' }}
                            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
                            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                          >
                            <MoreHorizontal size={14} />
                          </button>
                        </div>
                      )}

                      {menuId === chat.id && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-2 top-8 z-30 w-40 rounded-xl border p-1 shadow-lg"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                            boxShadow: 'var(--shadow-pop)',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setDraftTitle(chat.title);
                              setEditingId(chat.id);
                              setMenuId(null);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer"
                            style={{ color: 'var(--text-primary)' }}
                            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
                            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                          >
                            <Pencil size={12} /> Rename
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onPinChat(chat.id, !chat.pinned);
                              setMenuId(null);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer"
                            style={{ color: 'var(--text-primary)' }}
                            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
                            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                          >
                            <Pin size={12} /> {chat.pinned ? 'Unpin' : 'Pin chat'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onExportChat(chat);
                              setMenuId(null);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer"
                            style={{ color: 'var(--text-primary)' }}
                            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
                            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                          >
                            <Download size={12} /> Export Markdown
                          </button>
                          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteChat(chat.id);
                              setMenuId(null);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer"
                            style={{ color: 'var(--danger)' }}
                            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-danger-soft)')}
                            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Bottom footer: MCP status + Theme + Settings */}
      <div
        className="border-t p-2.5 space-y-1.5"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <button
          type="button"
          onClick={() => onOpenSettings('mcp')}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer"
          style={{ backgroundColor: 'var(--bg-canvas)' }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-canvas)')}
          title="Configure MCP server backend"
        >
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{
              backgroundColor: mcpStatus?.connected ? 'var(--success)' : 'var(--warn)',
            }}
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[11px] font-medium" style={{ color: 'var(--text-primary)' }}>
              {mcpStatus?.activeServerName || 'MCP Backend'}
            </div>
            <div className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {mcpStatus?.connected
                ? `Connected · ${mcpStatus.availableTools.length} tools`
                : 'Click to inspect MCP'}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onOpenSettings('general')}
            className="flex flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
          >
            <Settings size={15} />
            Settings
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            title={`Theme: ${theme}`}
            className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </div>
    </aside>
  );
}
