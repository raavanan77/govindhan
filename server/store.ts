import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AppSettings, ChatSession, McpConfig, SubAgentPreset } from './types.js';

export const DATA_DIR = resolve(process.env.DATA_DIR || join(process.cwd(), '.data'));
export const UPLOADS_DIR = join(DATA_DIR, 'uploads');
const CHATS_FILE = join(DATA_DIR, 'chats.json');
const SETTINGS_FILE = join(DATA_DIR, 'settings.json');
export const MCP_CONFIG_PATH = resolve(process.env.MCP_CONFIG_PATH || join(process.cwd(), 'mcp.config.json'));

export const DEFAULT_SUBAGENT_PRESETS: SubAgentPreset[] = [
  {
    id: 'researcher',
    name: 'Researcher',
    role: 'Code & Context Researcher',
    description: 'Deeply inspects files, gathers facts, and returns a concise cited summary.',
    promptTemplate: 'Investigate thoroughly and provide a structured summary with concrete findings, file paths, and key takeaways.',
    effort: 'medium',
  },
  {
    id: 'reviewer',
    name: 'Code Reviewer',
    role: 'Senior Code Reviewer',
    description: 'Checks for bugs, edge cases, security issues, and maintainability improvements.',
    promptTemplate: 'Review the relevant code/content critically. List issues by severity (critical, warning, suggestion) with concrete fixes.',
    effort: 'high',
  },
  {
    id: 'architect',
    name: 'Architect',
    role: 'System Architect',
    description: 'Designs clean architecture, trade-offs, data flow, and implementation steps.',
    promptTemplate: 'Propose a pragmatic architecture with trade-offs, module boundaries, edge cases, and a clear execution plan.',
    effort: 'high',
  },
  {
    id: 'writer',
    name: 'Technical Writer',
    role: 'Documentation & Clarity Writer',
    description: 'Polishes explanations, docs, specs, and user-facing copy in clear prose.',
    promptTemplate: 'Draft clear, well-structured, concise documentation or prose suited for engineers and end users.',
    effort: 'low',
  },
];

export const DEFAULT_SETTINGS: AppSettings = {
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
  workspaceDir: process.cwd(),
  sandbox: false,
  skipPermissions: true,
  disableSlashCommands: false,
  timeoutSeconds: 300,
  maxConcurrentSubAgents: 4,
  defaultSubAgentEffort: 'medium',
  defaultSubAgentModel: '',
  subAgentPresets: DEFAULT_SUBAGENT_PRESETS,
};

export const DEFAULT_MCP_CONFIG: McpConfig = {
  activeServerId: 'agy-cli',
  servers: [
    {
      id: 'agy-cli',
      name: 'Antigravity CLI (agy)',
      description: 'Default local MCP server invoking the agy CLI for each chat turn and sub-agent run.',
      transport: 'stdio',
      command: 'npx',
      args: ['tsx', 'mcp-server/index.ts'],
      env: {},
      tools: {
        chat: 'chat_send',
        subagent: 'run_subagent',
        listModels: 'list_models',
        listAgents: 'list_agents',
        health: 'health_check',
      },
    },
  ],
};

function ensureDirs() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(UPLOADS_DIR)) mkdirSync(UPLOADS_DIR, { recursive: true });
}

function readJson<T>(filePath: string, fallback: T): T {
  try {
    if (!existsSync(filePath)) return fallback;
    const raw = readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(filePath: string, value: unknown) {
  ensureDirs();
  writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
}

class Store {
  private chats: ChatSession[] = [];
  private settings: AppSettings = DEFAULT_SETTINGS;
  private mcpConfig: McpConfig = DEFAULT_MCP_CONFIG;

  constructor() {
    ensureDirs();
    this.chats = readJson<ChatSession[]>(CHATS_FILE, []);
    const loadedSettings = readJson<Partial<AppSettings>>(SETTINGS_FILE, {});
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...loadedSettings,
      subAgentPresets:
        Array.isArray(loadedSettings.subAgentPresets) && loadedSettings.subAgentPresets.length > 0
          ? loadedSettings.subAgentPresets
          : DEFAULT_SUBAGENT_PRESETS,
    };
    const loadedMcp = readJson<McpConfig>(MCP_CONFIG_PATH, DEFAULT_MCP_CONFIG);
    this.mcpConfig = {
      activeServerId: loadedMcp.activeServerId || DEFAULT_MCP_CONFIG.activeServerId,
      servers:
        Array.isArray(loadedMcp.servers) && loadedMcp.servers.length > 0
          ? loadedMcp.servers
          : DEFAULT_MCP_CONFIG.servers,
    };
    // Ensure clean state on startup: mark any stale running sub-agents as cancelled
    let dirty = false;
    for (const chat of this.chats) {
      if (!Array.isArray(chat.subAgents)) {
        chat.subAgents = [];
        dirty = true;
      }
      for (const sa of chat.subAgents) {
        if (sa.status === 'running' || sa.status === 'queued') {
          sa.status = 'cancelled';
          sa.error = 'Server restarted while sub-agent was running.';
          sa.finishedAt = new Date().toISOString();
          dirty = true;
        }
      }
    }
    if (dirty) this.saveChats();
  }

  private saveChats() {
    writeJson(CHATS_FILE, this.chats);
  }

  private saveSettings() {
    writeJson(SETTINGS_FILE, this.settings);
  }

  private saveMcpConfig() {
    writeJson(MCP_CONFIG_PATH, this.mcpConfig);
  }

  // Chats
  listChats(): ChatSession[] {
    return [...this.chats].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }

  getChat(id: string): ChatSession | undefined {
    return this.chats.find((c) => c.id === id);
  }

  createChat(partial?: Partial<ChatSession>): ChatSession {
    const now = new Date().toISOString();
    const chat: ChatSession = {
      id: randomUUID(),
      title: partial?.title?.trim() || 'New chat',
      pinned: Boolean(partial?.pinned),
      createdAt: now,
      updatedAt: now,
      overrides: partial?.overrides || {},
      messages: [],
      subAgents: [],
    };
    this.chats.unshift(chat);
    this.saveChats();
    return chat;
  }

  updateChat(id: string, updater: (chat: ChatSession) => void): ChatSession | undefined {
    const chat = this.getChat(id);
    if (!chat) return undefined;
    updater(chat);
    chat.updatedAt = new Date().toISOString();
    this.saveChats();
    return chat;
  }

  deleteChat(id: string): boolean {
    const idx = this.chats.findIndex((c) => c.id === id);
    if (idx === -1) return false;
    this.chats.splice(idx, 1);
    this.saveChats();
    return true;
  }

  clearAllChats() {
    this.chats = [];
    this.saveChats();
  }

  // Settings
  getSettings(): AppSettings {
    return this.settings;
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    this.settings = {
      ...this.settings,
      ...patch,
    };
    this.saveSettings();
    return this.settings;
  }

  // MCP config
  getMcpConfig(): McpConfig {
    return this.mcpConfig;
  }

  updateMcpConfig(next: McpConfig): McpConfig {
    this.mcpConfig = next;
    this.saveMcpConfig();
    return this.mcpConfig;
  }
}

export const store = new Store();
