import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { LoggingMessageNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import type { McpServerConfig, McpStatus, TokenUsage, ToolCallEvent } from './types.js';
import { store } from './store.js';

export type StreamListener = (event: Record<string, unknown>) => void;

export interface ChatToolResult {
  reply: string;
  conversationId?: string;
  thinking?: string;
  toolCalls?: ToolCallEvent[];
  usage?: TokenUsage;
  durationMs?: number;
  stderr?: string;
  raw?: unknown;
}

export interface ModelOption {
  id: string;
  name: string;
  isDefault?: boolean;
}

export interface AgentOption {
  id: string;
  name: string;
  description?: string;
}

function parseTextContent(result: unknown): string {
  if (!result || typeof result !== 'object') return '';
  const r = result as { content?: Array<{ type?: string; text?: string }> };
  if (Array.isArray(r.content)) {
    return r.content
      .filter((c) => c && c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text)
      .join('\n');
  }
  return '';
}

function parseJsonOrFallback<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

class McpHost {
  private client: Client | null = null;
  private activeConfig: McpServerConfig | null = null;
  private availableTools: string[] = [];
  private serverInfo: { name?: string; version?: string } | undefined;
  private lastError: string | undefined;
  private connectingPromise: Promise<void> | null = null;
  private streamListeners = new Map<string, StreamListener>();

  registerListener(requestId: string, listener: StreamListener) {
    this.streamListeners.set(requestId, listener);
  }

  unregisterListener(requestId: string) {
    this.streamListeners.delete(requestId);
  }

  private getActiveConfig(): McpServerConfig {
    const cfg = store.getMcpConfig();
    const found = cfg.servers.find((s) => s.id === cfg.activeServerId) || cfg.servers[0];
    if (!found) {
      throw new Error('No MCP server configured in mcp.config.json');
    }
    return found;
  }

  private async createConnectedClient(config: McpServerConfig, attachListeners: boolean): Promise<{
    client: Client;
    tools: string[];
    serverInfo?: { name?: string; version?: string };
  }> {
    const client = new Client(
      { name: 'govindhan-chat-host', version: '1.0.0' },
      { capabilities: {} }
    );

    if (attachListeners) {
      client.setNotificationHandler(LoggingMessageNotificationSchema, (notification) => {
        const data = notification.params?.data;
        if (data && typeof data === 'object') {
          const evt = data as Record<string, unknown>;
          const reqId = typeof evt.requestId === 'string' ? evt.requestId : undefined;
          if (reqId) {
            const listener = this.streamListeners.get(reqId);
            listener?.(evt);
          }
        }
      });
    }

    if (config.transport === 'stdio') {
      if (!config.command) {
        throw new Error(`MCP server "${config.name}" is missing a stdio command.`);
      }
      const env: Record<string, string> = {};
      for (const [k, v] of Object.entries(process.env)) {
        if (v !== undefined) env[k] = v;
      }
      for (const [k, v] of Object.entries(config.env || {})) {
        env[k] = v;
      }
      const transport = new StdioClientTransport({
        command: config.command,
        args: config.args || [],
        env,
        cwd: config.cwd || process.cwd(),
        stderr: 'pipe',
      });
      await client.connect(transport);
    } else if (config.transport === 'http') {
      if (!config.url) {
        throw new Error(`MCP server "${config.name}" is missing an HTTP URL.`);
      }
      const url = new URL(config.url);
      const requestInit: RequestInit = config.headers
        ? { headers: config.headers }
        : {};
      try {
        const streamable = new StreamableHTTPClientTransport(url, { requestInit });
        await client.connect(streamable);
      } catch {
        const sse = new SSEClientTransport(url, { requestInit });
        await client.connect(sse);
      }
    } else {
      throw new Error(`Unsupported MCP transport: ${String(config.transport)}`);
    }

    const toolsResp = await client.listTools();
    const tools = (toolsResp.tools || []).map((t) => t.name);
    const info = client.getServerVersion();

    return {
      client,
      tools,
      serverInfo: info ? { name: info.name, version: info.version } : undefined,
    };
  }

  async ensureConnected(forceReconnect = false): Promise<Client> {
    const config = this.getActiveConfig();
    const configChanged =
      !this.activeConfig || JSON.stringify(this.activeConfig) !== JSON.stringify(config);

    if (this.client && !forceReconnect && !configChanged) {
      return this.client;
    }

    if (this.connectingPromise) {
      await this.connectingPromise;
      if (this.client) return this.client;
    }

    this.connectingPromise = (async () => {
      await this.disconnect();
      this.activeConfig = config;
      try {
        const { client, tools, serverInfo } = await this.createConnectedClient(config, true);
        this.client = client;
        this.availableTools = tools;
        this.serverInfo = serverInfo;
        this.lastError = undefined;
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : String(err);
        this.client = null;
        this.availableTools = [];
        this.serverInfo = undefined;
        throw err;
      } finally {
        this.connectingPromise = null;
      }
    })();

    await this.connectingPromise;
    if (!this.client) {
      throw new Error(this.lastError || 'Failed to connect to MCP server');
    }
    return this.client;
  }

  async disconnect() {
    if (this.client) {
      try {
        await this.client.close();
      } catch {
        // Ignore close errors
      }
      this.client = null;
    }
  }

  async getStatus(runHealthCheck = false): Promise<McpStatus> {
    const config = this.getActiveConfig();
    try {
      await this.ensureConnected();
      let health: McpStatus['health'];
      if (runHealthCheck && config.tools.health && this.availableTools.includes(config.tools.health)) {
        try {
          const result = await this.client!.callTool({
            name: config.tools.health,
            arguments: {},
          });
          const text = parseTextContent(result);
          const parsed = parseJsonOrFallback<McpStatus['health']>(text);
          health = parsed || { ok: !result.isError, details: text };
        } catch (err) {
          health = { ok: false, details: err instanceof Error ? err.message : String(err) };
        }
      }

      return {
        connected: true,
        activeServerId: config.id,
        activeServerName: config.name,
        transport: config.transport,
        availableTools: this.availableTools,
        serverInfo: this.serverInfo,
        health,
      };
    } catch (err) {
      return {
        connected: false,
        activeServerId: config.id,
        activeServerName: config.name,
        transport: config.transport,
        availableTools: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async testServer(config: McpServerConfig): Promise<McpStatus> {
    let tempClient: Client | null = null;
    try {
      const { client, tools, serverInfo } = await this.createConnectedClient(config, false);
      tempClient = client;
      let health: McpStatus['health'];
      if (config.tools.health && tools.includes(config.tools.health)) {
        try {
          const res = await client.callTool({ name: config.tools.health, arguments: {} });
          const text = parseTextContent(res);
          health = parseJsonOrFallback<McpStatus['health']>(text) || { ok: !res.isError, details: text };
        } catch (err) {
          health = { ok: false, details: err instanceof Error ? err.message : String(err) };
        }
      }
      return {
        connected: true,
        activeServerId: config.id,
        activeServerName: config.name,
        transport: config.transport,
        availableTools: tools,
        serverInfo,
        health,
      };
    } catch (err) {
      return {
        connected: false,
        activeServerId: config.id,
        activeServerName: config.name,
        transport: config.transport,
        availableTools: [],
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      if (tempClient) {
        try {
          await tempClient.close();
        } catch {
          // Ignore
        }
      }
    }
  }

  async callChat(
    args: Record<string, unknown>,
    options: { requestId: string; signal?: AbortSignal; onEvent?: StreamListener }
  ): Promise<ChatToolResult> {
    const config = this.getActiveConfig();
    const client = await this.ensureConnected();
    const toolName = config.tools.chat;
    if (!toolName) {
      throw new Error(`No chat tool mapped for MCP server "${config.name}".`);
    }

    if (options.onEvent) {
      this.registerListener(options.requestId, options.onEvent);
    }

    try {
      const timeoutMs =
        typeof args.timeoutSeconds === 'number' && args.timeoutSeconds > 0
          ? args.timeoutSeconds * 1000 + 15000
          : 5 * 60 * 1000;

      const result = await client.callTool(
        {
          name: toolName,
          arguments: { ...args, requestId: options.requestId },
          _meta: { progressToken: options.requestId },
        },
        undefined,
        {
          signal: options.signal,
          timeout: timeoutMs,
        }
      );

      const text = parseTextContent(result);
      const parsed = parseJsonOrFallback<ChatToolResult & { error?: string }>(text);

      if (result.isError) {
        throw new Error(parsed?.error || text || `MCP tool "${toolName}" returned an error`);
      }

      if (parsed && typeof parsed === 'object' && ('reply' in parsed || 'response' in (parsed as unknown as Record<string, unknown>))) {
        const rec = parsed as unknown as Record<string, unknown>;
        return {
          reply: typeof parsed.reply === 'string' ? parsed.reply : String(rec.response ?? ''),
          conversationId: parsed.conversationId,
          thinking: parsed.thinking,
          toolCalls: parsed.toolCalls,
          usage: parsed.usage,
          durationMs: parsed.durationMs,
          stderr: parsed.stderr,
          raw: parsed,
        };
      }

      // Generic MCP server fallback (any tool returning plain text!)
      return {
        reply: text,
        raw: result,
      };
    } finally {
      this.unregisterListener(options.requestId);
    }
  }

  async callSubAgent(
    args: Record<string, unknown>,
    options: { requestId: string; signal?: AbortSignal; onEvent?: StreamListener }
  ): Promise<ChatToolResult> {
    const config = this.getActiveConfig();
    const client = await this.ensureConnected();
    const toolName = config.tools.subagent || config.tools.chat;
    if (!toolName) {
      throw new Error(`No sub-agent or chat tool mapped for MCP server "${config.name}".`);
    }

    if (options.onEvent) {
      this.registerListener(options.requestId, options.onEvent);
    }

    try {
      const timeoutMs =
        typeof args.timeoutSeconds === 'number' && args.timeoutSeconds > 0
          ? args.timeoutSeconds * 1000 + 15000
          : 5 * 60 * 1000;

      const result = await client.callTool(
        {
          name: toolName,
          arguments: { ...args, requestId: options.requestId },
          _meta: { progressToken: options.requestId },
        },
        undefined,
        {
          signal: options.signal,
          timeout: timeoutMs,
        }
      );

      const text = parseTextContent(result);
      const parsed = parseJsonOrFallback<ChatToolResult & { error?: string }>(text);

      if (result.isError) {
        throw new Error(parsed?.error || text || `MCP tool "${toolName}" returned an error`);
      }

      if (parsed && typeof parsed === 'object' && ('reply' in parsed || 'response' in (parsed as unknown as Record<string, unknown>))) {
        const rec = parsed as unknown as Record<string, unknown>;
        return {
          reply: typeof parsed.reply === 'string' ? parsed.reply : String(rec.response ?? ''),
          conversationId: parsed.conversationId,
          thinking: parsed.thinking,
          toolCalls: parsed.toolCalls,
          usage: parsed.usage,
          durationMs: parsed.durationMs,
          stderr: parsed.stderr,
          raw: parsed,
        };
      }

      return { reply: text, raw: result };
    } finally {
      this.unregisterListener(options.requestId);
    }
  }

  async listModels(): Promise<{ models: ModelOption[]; error?: string }> {
    const config = this.getActiveConfig();
    try {
      const client = await this.ensureConnected();
      const toolName = config.tools.listModels;
      if (!toolName || !this.availableTools.includes(toolName)) {
        return { models: [] };
      }
      const res = await client.callTool({ name: toolName, arguments: {} }, undefined, { timeout: 20000 });
      const text = parseTextContent(res);
      const parsed = parseJsonOrFallback<{ models?: ModelOption[]; error?: string }>(text);
      return {
        models: Array.isArray(parsed?.models) ? parsed.models : [],
        error: parsed?.error,
      };
    } catch (err) {
      return { models: [], error: err instanceof Error ? err.message : String(err) };
    }
  }

  async listAgents(): Promise<{ agents: AgentOption[]; error?: string }> {
    const config = this.getActiveConfig();
    try {
      const client = await this.ensureConnected();
      const toolName = config.tools.listAgents;
      if (!toolName || !this.availableTools.includes(toolName)) {
        return { agents: [] };
      }
      const res = await client.callTool({ name: toolName, arguments: {} }, undefined, { timeout: 20000 });
      const text = parseTextContent(res);
      const parsed = parseJsonOrFallback<{ agents?: AgentOption[]; error?: string }>(text);
      return {
        agents: Array.isArray(parsed?.agents) ? parsed.agents : [],
        error: parsed?.error,
      };
    } catch (err) {
      return { agents: [], error: err instanceof Error ? err.message : String(err) };
    }
  }
}

export const mcpHost = new McpHost();
