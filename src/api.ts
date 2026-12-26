import type {
  AgentOption,
  AppSettings,
  Attachment,
  ChatMessage,
  ChatOverrides,
  ChatSession,
  McpConfig,
  McpServerConfig,
  McpStatus,
  ModelOption,
  SubAgentRun,
  ToolCallEvent,
} from './types';

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    let errText = `${res.status} ${res.statusText}`;
    try {
      const data = await res.json();
      if (data?.error) errText = data.error;
    } catch {
      // ignore
    }
    throw new Error(errText);
  }
  return res.json() as Promise<T>;
}

export const api = {
  // Chats
  listChats: () => jsonRequest<ChatSession[]>('/api/chats'),
  getChat: (chatId: string) => jsonRequest<ChatSession>(`/api/chats/${chatId}`),
  createChat: (body?: { title?: string; overrides?: ChatOverrides }) =>
    jsonRequest<ChatSession>('/api/chats', { method: 'POST', body: JSON.stringify(body || {}) }),
  updateChat: (chatId: string, body: { title?: string; pinned?: boolean; overrides?: ChatOverrides }) =>
    jsonRequest<ChatSession>(`/api/chats/${chatId}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteChat: (chatId: string) =>
    jsonRequest<{ ok: boolean }>(`/api/chats/${chatId}`, { method: 'DELETE' }),
  clearAllChats: () => jsonRequest<{ ok: boolean }>('/api/chats', { method: 'DELETE' }),

  // Uploads
  async uploadFiles(chatId: string, files: File[]): Promise<Attachment[]> {
    const form = new FormData();
    for (const file of files) {
      form.append('files', file);
    }
    const res = await fetch(`/api/chats/${chatId}/uploads`, {
      method: 'POST',
      body: form,
    });
    if (!res.ok) {
      let msg = 'Upload failed';
      try {
        const d = await res.json();
        if (d?.error) msg = d.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const data = (await res.json()) as { attachments: Attachment[] };
    return data.attachments;
  },

  // Settings
  getSettings: () => jsonRequest<AppSettings>('/api/settings'),
  updateSettings: (patch: Partial<AppSettings>) =>
    jsonRequest<AppSettings>('/api/settings', { method: 'PATCH', body: JSON.stringify(patch) }),

  // MCP
  getMcpStatus: (health = false) =>
    jsonRequest<McpStatus>(`/api/mcp/status${health ? '?health=1' : ''}`),
  getMcpConfig: () => jsonRequest<McpConfig>('/api/mcp/config'),
  saveMcpConfig: (config: McpConfig) =>
    jsonRequest<{ config: McpConfig; status: McpStatus }>('/api/mcp/config', {
      method: 'PUT',
      body: JSON.stringify(config),
    }),
  reconnectMcp: () => jsonRequest<McpStatus>('/api/mcp/reconnect', { method: 'POST' }),
  testMcpServer: (server: McpServerConfig) =>
    jsonRequest<McpStatus>('/api/mcp/test', { method: 'POST', body: JSON.stringify(server) }),
  listModels: () => jsonRequest<{ models: ModelOption[]; error?: string }>('/api/mcp/models'),
  listAgents: () => jsonRequest<{ agents: AgentOption[]; error?: string }>('/api/mcp/agents'),

  // Sub-Agents
  listSubAgents: (chatId: string) => jsonRequest<SubAgentRun[]>(`/api/chats/${chatId}/subagents`),
  launchSubAgent: (
    chatId: string,
    payload: {
      name?: string;
      role: string;
      prompt: string;
      includeChatContext?: boolean;
      model?: string;
      effort?: string;
      agent?: string;
      attachments?: Attachment[];
    }
  ) =>
    jsonRequest<SubAgentRun>(`/api/chats/${chatId}/subagents`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  cancelSubAgent: (chatId: string, subagentId: string) =>
    jsonRequest<SubAgentRun>(`/api/chats/${chatId}/subagents/${subagentId}/cancel`, {
      method: 'POST',
    }),
  deleteSubAgent: (chatId: string, subagentId: string) =>
    jsonRequest<{ ok: boolean }>(`/api/chats/${chatId}/subagents/${subagentId}`, {
      method: 'DELETE',
    }),

  stopRequest: (requestId: string) =>
    jsonRequest<{ ok: boolean; stopped: boolean }>(`/api/requests/${requestId}/stop`, {
      method: 'POST',
    }),

  // Streaming message send via SSE
  async streamMessage(
    chatId: string,
    payload: {
      content: string;
      attachments?: Attachment[];
      overrides?: ChatOverrides;
      regenerateFromMessageId?: string;
    },
    handlers: {
      onStart?: (data: {
        requestId: string;
        chatId: string;
        title?: string;
        userMessage?: ChatMessage;
        assistantMessageId: string;
        mcpServerName?: string;
      }) => void;
      onDelta?: (delta: string) => void;
      onThinking?: (delta: string) => void;
      onTool?: (toolCall: ToolCallEvent) => void;
      onStatus?: (message: string) => void;
      onDone?: (data: { message: ChatMessage; agyConversationId?: string; title?: string }) => void;
      onError?: (data: { error: string; message?: ChatMessage }) => void;
    },
    signal?: AbortSignal
  ): Promise<void> {
    const res = await fetch(`/api/chats/${chatId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });

    if (!res.ok || !res.body) {
      let msg = `${res.status} ${res.statusText}`;
      try {
        const d = await res.json();
        if (d?.error) msg = d.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const processChunk = (rawBlock: string) => {
      const lines = rawBlock.split('\n');
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (dataLines.length === 0) return;
      let data: unknown;
      try {
        data = JSON.parse(dataLines.join('\n'));
      } catch {
        return;
      }

      if (eventName === 'start') handlers.onStart?.(data as Parameters<NonNullable<typeof handlers.onStart>>[0]);
      else if (eventName === 'delta') handlers.onDelta?.((data as { delta: string }).delta);
      else if (eventName === 'thinking') handlers.onThinking?.((data as { delta: string }).delta);
      else if (eventName === 'tool') handlers.onTool?.((data as { toolCall: ToolCallEvent }).toolCall);
      else if (eventName === 'status') handlers.onStatus?.((data as { message: string }).message);
      else if (eventName === 'done') handlers.onDone?.(data as Parameters<NonNullable<typeof handlers.onDone>>[0]);
      else if (eventName === 'error') handlers.onError?.(data as Parameters<NonNullable<typeof handlers.onError>>[0]);
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep = buffer.indexOf('\n\n');
      while (sep !== -1) {
        const block = buffer.slice(0, sep).trim();
        buffer = buffer.slice(sep + 2);
        if (block) processChunk(block);
        sep = buffer.indexOf('\n\n');
      }
    }
    if (buffer.trim()) processChunk(buffer.trim());
  },
};
