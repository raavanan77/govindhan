export type ThemeMode = 'light' | 'dark' | 'system';
export type FontSize = 'sm' | 'md' | 'lg';
export type EffortLevel = 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export type ExecutionMode = 'auto' | 'accept-edits' | 'plan';

export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  path: string;
  url: string;
  textPreview?: string;
}

export interface ToolCallEvent {
  id: string;
  name: string;
  input?: unknown;
  output?: unknown;
  status: 'running' | 'done' | 'error';
  timestamp: string;
}

export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cacheReadTokens?: number;
  costUsd?: number;
}

export interface SubAgentRun {
  id: string;
  chatId: string;
  name: string;
  role: string;
  prompt: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  model?: string;
  effort?: EffortLevel;
  agent?: string;
  thinking?: string;
  output?: string;
  error?: string;
  toolCalls: ToolCallEvent[];
  conversationId?: string;
  usage?: TokenUsage;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  parentMessageId?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  attachments?: Attachment[];
  thinking?: string;
  toolCalls?: ToolCallEvent[];
  subAgentIds?: string[];
  model?: string;
  effort?: EffortLevel;
  usage?: TokenUsage;
  durationMs?: number;
  error?: string;
  mcpServerName?: string;
}

export interface ChatOverrides {
  model?: string;
  effort?: EffortLevel;
  mode?: ExecutionMode;
  agent?: string;
  systemPrompt?: string;
  workspaceDir?: string;
  sandbox?: boolean;
  skipPermissions?: boolean;
  disableSlashCommands?: boolean;
  timeoutSeconds?: number;
}

export interface ChatSession {
  id: string;
  title: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  agyConversationId?: string;
  overrides: ChatOverrides;
  messages: ChatMessage[];
  subAgents: SubAgentRun[];
}

export interface SubAgentPreset {
  id: string;
  name: string;
  role: string;
  description: string;
  promptTemplate: string;
  model?: string;
  effort?: EffortLevel;
  agent?: string;
}

export interface AppSettings {
  theme: ThemeMode;
  fontSize: FontSize;
  sendOnEnter: boolean;
  showTimestamps: boolean;
  showThinking: boolean;
  showToolCalls: boolean;
  autoTitleChats: boolean;
  // Chat & agy defaults
  model: string;
  effort: EffortLevel;
  mode: ExecutionMode;
  agent: string;
  systemPrompt: string;
  workspaceDir: string;
  sandbox: boolean;
  skipPermissions: boolean;
  disableSlashCommands: boolean;
  timeoutSeconds: number;
  // Sub-agent settings
  maxConcurrentSubAgents: number;
  defaultSubAgentEffort: EffortLevel;
  defaultSubAgentModel: string;
  subAgentPresets: SubAgentPreset[];
}

export interface McpToolMapping {
  chat: string;
  subagent: string;
  listModels: string;
  listAgents: string;
  health: string;
}

export interface McpServerConfig {
  id: string;
  name: string;
  description?: string;
  transport: 'stdio' | 'http';
  // For stdio transport
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  // For http (Streamable HTTP) transport
  url?: string;
  headers?: Record<string, string>;
  // Tool mapping so ANY AI MCP server can be plugged in
  tools: McpToolMapping;
}

export interface McpConfig {
  activeServerId: string;
  servers: McpServerConfig[];
}

export interface McpStatus {
  connected: boolean;
  activeServerId: string;
  activeServerName: string;
  transport: 'stdio' | 'http';
  availableTools: string[];
  serverInfo?: { name?: string; version?: string };
  health?: { ok: boolean; details?: string; path?: string; version?: string };
  error?: string;
}
