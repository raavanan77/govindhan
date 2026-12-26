import express, { type Request, type Response } from 'express';
import cors from 'cors';
import multer from 'multer';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { store, UPLOADS_DIR } from './store.js';
import { mcpHost } from './mcpHost.js';
import type {
  AppSettings,
  Attachment,
  ChatMessage,
  ChatOverrides,
  McpConfig,
  McpServerConfig,
  SubAgentRun,
  ToolCallEvent,
} from './types.js';

const PORT = Number(process.env.PORT || 3001);
const app = express();

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Track active AbortControllers for running chat turns and sub-agents
const activeRequests = new Map<string, AbortController>();
const activeSubAgents = new Map<string, AbortController>();

// Multer storage organized per chat
const storage = multer.diskStorage({
  destination(req, _file, cb) {
    const chatId = String(req.params.chatId || 'general').replace(/[^a-zA-Z0-9_-]/g, '');
    const dir = join(UPLOADS_DIR, chatId);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(_req, file, cb) {
    const safeName = basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${randomUUID().slice(0, 8)}-${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB per file
    files: 20,
  },
});

function buildTextPreview(filePath: string, mimeType: string): string | undefined {
  try {
    const stats = statSync(filePath);
    if (stats.size > 128 * 1024) return undefined;
    const isText =
      mimeType.startsWith('text/') ||
      /json|xml|javascript|typescript|yaml/.test(mimeType) ||
      /\.(txt|md|json|js|jsx|ts|tsx|py|go|rs|java|c|cpp|h|cs|rb|php|sh|sql|yaml|yml|toml|html|css|scss|csv|log|svg)$/i.test(
        filePath
      );
    if (!isText) return undefined;
    const content = readFileSync(filePath, 'utf8');
    if (content.includes('\0')) return undefined;
    return content.slice(0, 8000);
  } catch {
    return undefined;
  }
}

function autoTitle(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New chat';
  return cleaned.length > 48 ? `${cleaned.slice(0, 48).trim()}…` : cleaned;
}

function writeSse(res: Response, event: string, data: unknown) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function mergeSettings(settings: AppSettings, overrides: ChatOverrides) {
  return {
    model: overrides.model ?? settings.model,
    effort: overrides.effort ?? settings.effort,
    mode: overrides.mode ?? settings.mode,
    agent: overrides.agent ?? settings.agent,
    systemPrompt: overrides.systemPrompt ?? settings.systemPrompt,
    workspaceDir: overrides.workspaceDir ?? settings.workspaceDir,
    sandbox: overrides.sandbox ?? settings.sandbox,
    skipPermissions: overrides.skipPermissions ?? settings.skipPermissions,
    disableSlashCommands: overrides.disableSlashCommands ?? settings.disableSlashCommands,
    timeoutSeconds: overrides.timeoutSeconds ?? settings.timeoutSeconds,
  };
}

// ---------------------------------------------------------------------------
// Health & MCP Endpoints
// ---------------------------------------------------------------------------

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, service: 'govindhan-mcp-chat-server' });
});

app.get('/api/mcp/status', async (req: Request, res: Response) => {
  const checkHealth = req.query.health === '1' || req.query.health === 'true';
  const status = await mcpHost.getStatus(checkHealth);
  res.json(status);
});

app.get('/api/mcp/config', (_req: Request, res: Response) => {
  res.json(store.getMcpConfig());
});

app.put('/api/mcp/config', async (req: Request, res: Response) => {
  const body = req.body as McpConfig;
  if (!body || !Array.isArray(body.servers) || body.servers.length === 0) {
    res.status(400).json({ error: 'Invalid MCP config: at least one server is required.' });
    return;
  }
  const saved = store.updateMcpConfig({
    activeServerId: body.activeServerId || body.servers[0].id,
    servers: body.servers,
  });
  const status = await mcpHost.getStatus(true);
  res.json({ config: saved, status });
});

app.post('/api/mcp/reconnect', async (_req: Request, res: Response) => {
  try {
    await mcpHost.ensureConnected(true);
  } catch {
    // status call below reports error cleanly
  }
  const status = await mcpHost.getStatus(true);
  res.json(status);
});

app.post('/api/mcp/test', async (req: Request, res: Response) => {
  const config = req.body as McpServerConfig;
  if (!config || !config.transport) {
    res.status(400).json({ error: 'Invalid MCP server config.' });
    return;
  }
  const status = await mcpHost.testServer(config);
  res.json(status);
});

app.get('/api/mcp/models', async (_req: Request, res: Response) => {
  const data = await mcpHost.listModels();
  res.json(data);
});

app.get('/api/mcp/agents', async (_req: Request, res: Response) => {
  const data = await mcpHost.listAgents();
  res.json(data);
});

// ---------------------------------------------------------------------------
// Settings Endpoints
// ---------------------------------------------------------------------------

app.get('/api/settings', (_req: Request, res: Response) => {
  res.json(store.getSettings());
});

app.patch('/api/settings', (req: Request, res: Response) => {
  const patch = req.body as Partial<AppSettings>;
  const updated = store.updateSettings(patch);
  res.json(updated);
});

// ---------------------------------------------------------------------------
// Chat CRUD Endpoints
// ---------------------------------------------------------------------------

app.get('/api/chats', (_req: Request, res: Response) => {
  res.json(store.listChats());
});

app.post('/api/chats', (req: Request, res: Response) => {
  const { title, overrides } = (req.body || {}) as { title?: string; overrides?: ChatOverrides };
  const chat = store.createChat({ title, overrides });
  res.status(201).json(chat);
});

app.get('/api/chats/:chatId', (req: Request, res: Response) => {
  const chat = store.getChat(String(req.params.chatId));
  if (!chat) {
    res.status(404).json({ error: 'Chat not found' });
    return;
  }
  res.json(chat);
});

app.patch('/api/chats/:chatId', (req: Request, res: Response) => {
  const { title, pinned, overrides } = (req.body || {}) as {
    title?: string;
    pinned?: boolean;
    overrides?: ChatOverrides;
  };
  const updated = store.updateChat(String(req.params.chatId), (chat) => {
    if (typeof title === 'string') chat.title = title.trim() || 'Untitled chat';
    if (typeof pinned === 'boolean') chat.pinned = pinned;
    if (overrides && typeof overrides === 'object') {
      chat.overrides = { ...chat.overrides, ...overrides };
    }
  });
  if (!updated) {
    res.status(404).json({ error: 'Chat not found' });
    return;
  }
  res.json(updated);
});

app.delete('/api/chats/:chatId', (req: Request, res: Response) => {
  const deleted = store.deleteChat(String(req.params.chatId));
  if (!deleted) {
    res.status(404).json({ error: 'Chat not found' });
    return;
  }
  res.json({ ok: true });
});

app.delete('/api/chats', (_req: Request, res: Response) => {
  store.clearAllChats();
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// File Upload & Download Endpoints
// ---------------------------------------------------------------------------

app.post('/api/chats/:chatId/uploads', upload.array('files', 20), (req: Request, res: Response) => {
  const chatId = String(req.params.chatId).replace(/[^a-zA-Z0-9_-]/g, '');
  const files = (req.files || []) as Express.Multer.File[];
  const attachments: Attachment[] = files.map((file) => ({
    id: randomUUID(),
    name: file.originalname,
    mimeType: file.mimetype || 'application/octet-stream',
    size: file.size,
    path: resolve(file.path),
    url: `/api/uploads/${encodeURIComponent(chatId)}/${encodeURIComponent(file.filename)}`,
    textPreview: buildTextPreview(file.path, file.mimetype || ''),
  }));
  res.status(201).json({ attachments });
});

app.get('/api/uploads/:chatId/:filename', (req: Request, res: Response) => {
  const chatId = String(req.params.chatId).replace(/[^a-zA-Z0-9_-]/g, '');
  const filename = basename(String(req.params.filename));
  const fullPath = resolve(join(UPLOADS_DIR, chatId, filename));
  if (!fullPath.startsWith(UPLOADS_DIR) || !existsSync(fullPath)) {
    res.status(404).json({ error: 'File not found' });
    return;
  }
  res.sendFile(fullPath);
});

// ---------------------------------------------------------------------------
// Chat Message Streaming via MCP (SSE)
// ---------------------------------------------------------------------------

app.post('/api/chats/:chatId/messages', async (req: Request, res: Response) => {
  const chatId = String(req.params.chatId);
  const chat = store.getChat(chatId);
  if (!chat) {
    res.status(404).json({ error: 'Chat not found' });
    return;
  }

  const {
    content,
    attachments = [],
    overrides: turnOverrides,
    regenerateFromMessageId,
  } = (req.body || {}) as {
    content?: string;
    attachments?: Attachment[];
    overrides?: ChatOverrides;
    regenerateFromMessageId?: string;
  };

  const promptText = (content || '').trim();
  if (!promptText && attachments.length === 0) {
    res.status(400).json({ error: 'Message content or attachment is required.' });
    return;
  }

  const settings = store.getSettings();
  const effective = mergeSettings(settings, { ...chat.overrides, ...(turnOverrides || {}) });
  const mcpConfig = store.getMcpConfig();
  const activeServer = mcpConfig.servers.find((s) => s.id === mcpConfig.activeServerId);

  const userMessage: ChatMessage = {
    id: randomUUID(),
    role: 'user',
    content: promptText || '(Attached files)',
    createdAt: new Date().toISOString(),
    attachments: attachments.length > 0 ? attachments : undefined,
  };

  const assistantMessageId = randomUUID();
  const requestId = randomUUID();

  // Persist user message immediately (unless regenerating an existing prompt)
  store.updateChat(chatId, (c) => {
    if (regenerateFromMessageId) {
      const idx = c.messages.findIndex((m) => m.id === regenerateFromMessageId);
      if (idx !== -1) {
        c.messages = c.messages.slice(0, idx);
      }
    } else {
      c.messages.push(userMessage);
      if (settings.autoTitleChats && c.messages.length === 1 && (c.title === 'New chat' || !c.title)) {
        c.title = autoTitle(promptText || attachments[0]?.name || 'New chat');
      }
    }
  });

  // Set up SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const abortController = new AbortController();
  activeRequests.set(requestId, abortController);

  res.on('close', () => {
    if (!res.writableEnded && !res.writableFinished) {
      abortController.abort();
    }
  });

  writeSse(res, 'start', {
    requestId,
    chatId,
    title: store.getChat(chatId)?.title,
    userMessage: regenerateFromMessageId ? undefined : userMessage,
    assistantMessageId,
    mcpServerName: activeServer?.name || 'MCP Server',
  });

  let streamedText = '';
  let streamedThinking = '';
  const streamedToolCalls: ToolCallEvent[] = [];

  try {
    const mcpResult = await mcpHost.callChat(
      {
        prompt: promptText || 'Please inspect the attached files and summarize what you find.',
        conversationId: chat.agyConversationId,
        systemPrompt: effective.systemPrompt || undefined,
        model: effective.model || undefined,
        effort: effective.effort || undefined,
        mode: effective.mode || undefined,
        agent: effective.agent || undefined,
        workspaceDir: effective.workspaceDir || undefined,
        attachments: attachments.map((a) => ({
          id: a.id,
          name: a.name,
          mimeType: a.mimeType,
          size: a.size,
          path: a.path,
          textPreview: a.textPreview,
        })),
        sandbox: effective.sandbox,
        skipPermissions: effective.skipPermissions,
        disableSlashCommands: effective.disableSlashCommands,
        timeoutSeconds: effective.timeoutSeconds,
      },
      {
        requestId,
        signal: abortController.signal,
        onEvent: (evt) => {
          const type = String(evt.type || '');
          if (type === 'text_delta' && typeof evt.delta === 'string') {
            streamedText += evt.delta;
            writeSse(res, 'delta', { delta: evt.delta });
          } else if (type === 'thinking_delta' && typeof evt.delta === 'string') {
            streamedThinking += evt.delta;
            writeSse(res, 'thinking', { delta: evt.delta });
          } else if ((type === 'tool_call' || type === 'tool_result') && evt.toolCall) {
            const tc = evt.toolCall as ToolCallEvent;
            const existingIdx = streamedToolCalls.findIndex((t) => t.id === tc.id);
            if (existingIdx !== -1) streamedToolCalls[existingIdx] = tc;
            else streamedToolCalls.push(tc);
            writeSse(res, 'tool', { toolCall: tc });
          } else if (type === 'status') {
            writeSse(res, 'status', { message: evt.message, status: evt.status });
          }
        },
      }
    );

    const finalContent = mcpResult.reply || streamedText;
    if (!streamedText && finalContent) {
      writeSse(res, 'delta', { delta: finalContent });
    }

    const assistantMessage: ChatMessage = {
      id: assistantMessageId,
      role: 'assistant',
      content: finalContent || '_No response text returned from MCP server._',
      createdAt: new Date().toISOString(),
      thinking: mcpResult.thinking || streamedThinking || undefined,
      toolCalls:
        (mcpResult.toolCalls && mcpResult.toolCalls.length > 0
          ? mcpResult.toolCalls
          : streamedToolCalls.length > 0
            ? streamedToolCalls
            : undefined),
      model: effective.model || undefined,
      effort: effective.effort,
      usage: mcpResult.usage,
      durationMs: mcpResult.durationMs,
      mcpServerName: activeServer?.name,
    };

    store.updateChat(chatId, (c) => {
      if (mcpResult.conversationId) {
        c.agyConversationId = mcpResult.conversationId;
      }
      c.messages.push(assistantMessage);
    });

    writeSse(res, 'done', {
      message: assistantMessage,
      agyConversationId: mcpResult.conversationId || store.getChat(chatId)?.agyConversationId,
      title: store.getChat(chatId)?.title,
    });
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    const assistantMessage: ChatMessage = {
      id: assistantMessageId,
      role: 'assistant',
      content: streamedText || '',
      error: abortController.signal.aborted ? 'Generation stopped by user.' : errorMsg,
      createdAt: new Date().toISOString(),
      thinking: streamedThinking || undefined,
      toolCalls: streamedToolCalls.length > 0 ? streamedToolCalls : undefined,
      mcpServerName: activeServer?.name,
    };

    store.updateChat(chatId, (c) => {
      c.messages.push(assistantMessage);
    });

    writeSse(res, 'error', { error: assistantMessage.error, message: assistantMessage });
  } finally {
    activeRequests.delete(requestId);
    res.end();
  }
});

app.post('/api/requests/:requestId/stop', (req: Request, res: Response) => {
  const controller = activeRequests.get(String(req.params.requestId));
  if (controller) {
    controller.abort();
    activeRequests.delete(String(req.params.requestId));
    res.json({ ok: true, stopped: true });
    return;
  }
  res.json({ ok: true, stopped: false });
});

// ---------------------------------------------------------------------------
// Sub-Agents Endpoints (Real parallel MCP calls!)
// ---------------------------------------------------------------------------

app.post('/api/chats/:chatId/subagents', async (req: Request, res: Response) => {
  const chatId = String(req.params.chatId);
  const chat = store.getChat(chatId);
  if (!chat) {
    res.status(404).json({ error: 'Chat not found' });
    return;
  }

  const settings = store.getSettings();
  const runningCount = chat.subAgents.filter((s) => s.status === 'running').length;
  if (runningCount >= settings.maxConcurrentSubAgents) {
    res.status(429).json({
      error: `Maximum concurrent sub-agents (${settings.maxConcurrentSubAgents}) reached for this chat.`,
    });
    return;
  }

  const {
    name,
    role,
    prompt,
    includeChatContext = true,
    model,
    effort,
    agent,
    attachments = [],
  } = (req.body || {}) as {
    name?: string;
    role?: string;
    prompt?: string;
    includeChatContext?: boolean;
    model?: string;
    effort?: string;
    agent?: string;
    attachments?: Attachment[];
  };

  if (!prompt || !prompt.trim()) {
    res.status(400).json({ error: 'Sub-agent task prompt is required.' });
    return;
  }

  const effective = mergeSettings(settings, chat.overrides);
  const subagentId = randomUUID();
  const requestId = `sub-${subagentId}`;
  const run: SubAgentRun = {
    id: subagentId,
    chatId,
    name: (name || role || 'Sub-Agent').trim(),
    role: (role || name || 'Specialist Sub-Agent').trim(),
    prompt: prompt.trim(),
    status: 'running',
    model: model || settings.defaultSubAgentModel || effective.model || undefined,
    effort: (effort || settings.defaultSubAgentEffort || effective.effort) as SubAgentRun['effort'],
    agent: agent || effective.agent || undefined,
    thinking: '',
    output: '',
    toolCalls: [],
    startedAt: new Date().toISOString(),
  };

  store.updateChat(chatId, (c) => {
    c.subAgents.unshift(run);
    // Attach reference to the most recent message if present so it appears inline too
    const lastMsg = c.messages[c.messages.length - 1];
    if (lastMsg) {
      lastMsg.subAgentIds = [...(lastMsg.subAgentIds || []), subagentId];
      run.parentMessageId = lastMsg.id;
    }
  });

  // Build concise parent context if requested
  const contextText = includeChatContext
    ? chat.messages
        .slice(-8)
        .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 1200)}`)
        .join('\n\n')
    : undefined;

  const controller = new AbortController();
  activeSubAgents.set(subagentId, controller);

  // Return immediately with the running sub-agent record; client polls/subscribes via SSE
  res.status(202).json(run);

  // Execute asynchronously via MCP!
  mcpHost
    .callSubAgent(
      {
        subagentId,
        role: run.role,
        prompt: run.prompt,
        context: contextText || undefined,
        model: run.model,
        effort: run.effort,
        mode: effective.mode,
        agent: run.agent,
        workspaceDir: effective.workspaceDir || undefined,
        attachments: attachments.map((a) => ({
          id: a.id,
          name: a.name,
          mimeType: a.mimeType,
          size: a.size,
          path: a.path,
          textPreview: a.textPreview,
        })),
        sandbox: effective.sandbox,
        skipPermissions: effective.skipPermissions,
        timeoutSeconds: effective.timeoutSeconds,
      },
      {
        requestId,
        signal: controller.signal,
        onEvent: (evt) => {
          store.updateChat(chatId, (c) => {
            const target = c.subAgents.find((s) => s.id === subagentId);
            if (!target) return;
            const type = String(evt.type || '');
            if (type === 'text_delta' && typeof evt.delta === 'string') {
              target.output = (target.output || '') + evt.delta;
            } else if (type === 'thinking_delta' && typeof evt.delta === 'string') {
              target.thinking = (target.thinking || '') + evt.delta;
            } else if ((type === 'tool_call' || type === 'tool_result') && evt.toolCall) {
              const tc = evt.toolCall as ToolCallEvent;
              const idx = target.toolCalls.findIndex((t) => t.id === tc.id);
              if (idx !== -1) target.toolCalls[idx] = tc;
              else target.toolCalls.push(tc);
            }
          });
        },
      }
    )
    .then((result) => {
      store.updateChat(chatId, (c) => {
        const target = c.subAgents.find((s) => s.id === subagentId);
        if (!target) return;
        target.status = controller.signal.aborted ? 'cancelled' : 'completed';
        target.output = result.reply || target.output || '';
        if (result.thinking) target.thinking = result.thinking;
        if (result.toolCalls && result.toolCalls.length > 0) target.toolCalls = result.toolCalls;
        target.conversationId = result.conversationId;
        target.usage = result.usage;
        target.durationMs = result.durationMs ?? Date.now() - new Date(target.startedAt).getTime();
        target.finishedAt = new Date().toISOString();
      });
    })
    .catch((err) => {
      store.updateChat(chatId, (c) => {
        const target = c.subAgents.find((s) => s.id === subagentId);
        if (!target) return;
        target.status = controller.signal.aborted ? 'cancelled' : 'failed';
        target.error = err instanceof Error ? err.message : String(err);
        target.durationMs = Date.now() - new Date(target.startedAt).getTime();
        target.finishedAt = new Date().toISOString();
      });
    })
    .finally(() => {
      activeSubAgents.delete(subagentId);
    });
});

app.get('/api/chats/:chatId/subagents', (req: Request, res: Response) => {
  const chat = store.getChat(String(req.params.chatId));
  if (!chat) {
    res.status(404).json({ error: 'Chat not found' });
    return;
  }
  res.json(chat.subAgents);
});

app.post('/api/chats/:chatId/subagents/:subagentId/cancel', (req: Request, res: Response) => {
  const chatId = String(req.params.chatId);
  const subagentId = String(req.params.subagentId);
  const controller = activeSubAgents.get(subagentId);
  if (controller) {
    controller.abort();
  }
  const updated = store.updateChat(chatId, (c) => {
    const target = c.subAgents.find((s) => s.id === subagentId);
    if (target && target.status === 'running') {
      target.status = 'cancelled';
      target.finishedAt = new Date().toISOString();
      target.durationMs = Date.now() - new Date(target.startedAt).getTime();
    }
  });
  res.json(updated?.subAgents.find((s) => s.id === subagentId) || { ok: true });
});

app.delete('/api/chats/:chatId/subagents/:subagentId', (req: Request, res: Response) => {
  const chatId = String(req.params.chatId);
  const subagentId = String(req.params.subagentId);
  const controller = activeSubAgents.get(subagentId);
  if (controller) controller.abort();
  store.updateChat(chatId, (c) => {
    c.subAgents = c.subAgents.filter((s) => s.id !== subagentId);
    for (const m of c.messages) {
      if (m.subAgentIds) m.subAgentIds = m.subAgentIds.filter((id) => id !== subagentId);
    }
  });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Static frontend serving (production build)
// ---------------------------------------------------------------------------

const distDir = resolve(join(process.cwd(), 'dist'));
if (existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req: Request, res: Response, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(join(distDir, 'index.html'));
  });
}

const httpServer = app.listen(PORT, '127.0.0.1', () => {
  console.log(`[govindhan-server] Running on http://127.0.0.1:${PORT}`);
  // Warm up MCP connection in background without blocking startup
  mcpHost.getStatus(false).then((st) => {
    if (st.connected) {
      console.log(`[govindhan-server] Connected to MCP "${st.activeServerName}" (${st.availableTools.length} tools)`);
    } else {
      console.warn(`[govindhan-server] MCP connection pending/unavailable: ${st.error}`);
    }
  });
});

process.on('SIGINT', async () => {
  await mcpHost.disconnect();
  httpServer.close(() => process.exit(0));
});
process.on('SIGTERM', async () => {
  await mcpHost.disconnect();
  httpServer.close(() => process.exit(0));
});
