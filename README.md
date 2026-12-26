# Govindhan — Claude-Themed AI Chat with Pluggable MCP Backend

A React + TypeScript AI chat application styled with the warm Claude palette (parchment light & charcoal dark modes). Every user turn and sub-agent execution flows through a **real Model Context Protocol (MCP) server**—defaulting to a standalone `agy` CLI MCP server (`mcp-server/index.ts`) that can be replaced with **any** AI MCP server via `mcp.config.json` or the in-app **Settings → MCP Backend** panel.

## Features

1. **Sidebar for chats** — Collapsible sidebar with New Chat, live search across titles and messages, Pinned/Today/Yesterday/7-day/Older grouping, inline rename, pin/unpin, Markdown export, delete, live MCP connection pill, and theme toggle.
2. **File uploads** — Paperclip picker, drag-and-drop onto the window, and clipboard image/file paste. Files are stored under `.data/uploads/<chatId>/`, rendered as downloadable/previewable pills, and passed to the MCP server along with `--add-dir` access and text previews so `agy` can read them.
3. **Chat & Runtime Settings** — Global defaults + per-chat overrides for model, reasoning effort, execution mode (`auto`, `accept-edits`, `plan`), agent, system prompt, workspace directory, theme, typography size, thinking/tool-call visibility, sandbox, permissions, and timeout.
4. **Parallel Sub-Agents** — Dedicated Sub-Agents drawer with editable presets (Researcher, Code Reviewer, Architect, Technical Writer), live status polling, inline chat badges, cancellation, result copying, and **Insert into chat**. Also supports `/subagent Role: task` directly in the chat box.
5. **Replaceable MCP Architecture** — The Express backend (`server/mcpHost.ts`) is strictly an MCP *client* using `@modelcontextprotocol/sdk`. It never calls `agy` directly.

## Architecture

```text
React Frontend (src/)
   │  REST + SSE streaming
   ▼
Express MCP Client Host (server/)
   │  MCP protocol (stdio OR Streamable HTTP / SSE)
   ▼
Standalone MCP Server (mcp-server/index.ts)  ◄── Swap with ANY AI MCP server!
   │  spawns `agy --print ... --output-format stream-json`
   ▼
Antigravity CLI (agy)
```

## Quick Start

```bash
npm install
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend / MCP Host: `http://127.0.0.1:3001`

### Production Build

```bash
npm run build
npm start
```

## Replacing the `agy` MCP Server with Any Other AI MCP Server

Edit `mcp.config.json` **or** open **Settings → MCP Backend** in the UI:

```json
{
  "activeServerId": "custom-ai",
  "servers": [
    {
      "id": "custom-ai",
      "name": "My Custom AI MCP Server",
      "transport": "http",
      "url": "http://127.0.0.1:4000/mcp",
      "tools": {
        "chat": "your_chat_tool",
        "subagent": "your_subagent_tool",
        "listModels": "your_list_models_tool",
        "listAgents": "your_list_agents_tool",
        "health": "your_health_tool"
      }
    }
  ]
}
```

Both `stdio` and `http` (Streamable HTTP with automatic SSE fallback) MCP transports are supported. Any plain-text or structured JSON response from your mapped `chat` tool works seamlessly.
