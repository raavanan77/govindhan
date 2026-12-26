import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { spawn, execFile } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';

const execFileAsync = promisify(execFile);
const AGY_BIN = process.env.AGY_BIN || 'agy';

interface AttachmentInput {
  id?: string;
  name: string;
  mimeType?: string;
  size?: number;
  path: string;
  textPreview?: string;
}

interface ParsedToolCall {
  id: string;
  name: string;
  input?: unknown;
  output?: unknown;
  status: 'running' | 'done' | 'error';
  timestamp: string;
}

interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cacheReadTokens?: number;
  costUsd?: number;
}

interface AgyRunOptions {
  prompt: string;
  conversationId?: string;
  systemPrompt?: string;
  model?: string;
  effort?: string;
  mode?: string;
  agent?: string;
  workspaceDir?: string;
  addDirs?: string[];
  attachments?: AttachmentInput[];
  sandbox?: boolean;
  skipPermissions?: boolean;
  disableSlashCommands?: boolean;
  timeoutSeconds?: number;
  subagentId?: string;
  subagentRole?: string;
  signal?: AbortSignal;
  onEvent?: (event: Record<string, unknown>) => void;
}

interface AgyRunResult {
  reply: string;
  conversationId?: string;
  thinking: string;
  toolCalls: ParsedToolCall[];
  usage?: TokenUsage;
  durationMs: number;
  exitCode: number | null;
  stderr?: string;
}

const server = new McpServer(
  {
    name: 'govindhan-agy-mcp-server',
    version: '1.0.0',
  },
  {
    capabilities: {
      logging: {},
      tools: {},
    },
  }
);

function emitStreamEvent(data: Record<string, unknown>, progressToken?: string | number, progress?: number) {
  // Send structured streaming event as standard MCP logging notification
  // Never throw if client hasn't subscribed or closed stream
  server.server
    .sendLoggingMessage({
      level: 'info',
      logger: 'agy-stream',
      data,
    })
    .catch(() => {});

  if (progressToken !== undefined && progress !== undefined) {
    server.server
      .notification({
        method: 'notifications/progress',
        params: {
          progressToken,
          progress,
          message: typeof data.type === 'string' ? data.type : 'update',
        },
      })
      .catch(() => {});
  }
}

function safeReadSnippet(filePath: string, mimeType?: string): string | undefined {
  try {
    if (!existsSync(filePath)) return undefined;
    const stats = statSync(filePath);
    if (stats.size > 256 * 1024) return undefined;
    const lower = filePath.toLowerCase();
    const isTextMime =
      mimeType?.startsWith('text/') ||
      mimeType?.includes('json') ||
      mimeType?.includes('xml') ||
      mimeType?.includes('javascript') ||
      mimeType?.includes('typescript') ||
      mimeType?.includes('yaml');
    const isTextExt = /\.(txt|md|markdown|json|jsonl|js|jsx|ts|tsx|mjs|cjs|py|go|rs|java|c|cc|cpp|h|hpp|cs|rb|php|sh|bash|zsh|sql|yaml|yml|toml|ini|env|xml|html|css|scss|csv|tsv|log|svg)$/i.test(
      lower
    );
    if (!isTextMime && !isTextExt) return undefined;
    const content = readFileSync(filePath, 'utf8');
    if (content.includes('\0')) return undefined;
    return content.slice(0, 12000);
  } catch {
    return undefined;
  }
}

function buildPrompt(options: AgyRunOptions): string {
  const parts: string[] = [];

  if (options.subagentRole) {
    parts.push(
      `You are operating as a focused sub-agent with role: "${options.subagentRole}". Complete the assigned task thoroughly, concisely, and independently. Do not assume unstated conversational context beyond what is provided below.`
    );
  }

  if (options.systemPrompt && options.systemPrompt.trim() && !options.conversationId) {
    parts.push(`[System Instructions]\n${options.systemPrompt.trim()}\n[/System Instructions]`);
  }

  if (options.attachments && options.attachments.length > 0) {
    const fileBlocks: string[] = ['[Attached Files]'];
    for (const att of options.attachments) {
      const sizeStr = att.size ? ` (${att.size} bytes)` : '';
      const mimeStr = att.mimeType ? `, ${att.mimeType}` : '';
      fileBlocks.push(`- File: ${att.name}${sizeStr}${mimeStr}\n  Path: ${att.path}`);
      const snippet = att.textPreview || safeReadSnippet(att.path, att.mimeType);
      if (snippet) {
        fileBlocks.push(`  Content Preview:\n\`\`\`\n${snippet}\n\`\`\``);
      } else {
        fileBlocks.push(`  (Binary or large file available at the path above; inspect it directly if needed.)`);
      }
    }
    fileBlocks.push('[/Attached Files]');
    parts.push(fileBlocks.join('\n'));
  }

  parts.push(options.prompt);
  return parts.join('\n\n');
}

function extractUsage(obj: Record<string, unknown>): TokenUsage | undefined {
  const raw = (obj.usage || obj.token_usage || obj.tokenUsage || obj.stats) as Record<string, unknown> | undefined;
  if (!raw || typeof raw !== 'object') return undefined;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const inputTokens = num(raw.input_tokens ?? raw.inputTokens ?? raw.prompt_tokens ?? raw.promptTokens);
  const outputTokens = num(raw.output_tokens ?? raw.outputTokens ?? raw.completion_tokens ?? raw.completionTokens);
  const totalTokens =
    num(raw.total_tokens ?? raw.totalTokens) ??
    (inputTokens !== undefined && outputTokens !== undefined ? inputTokens + outputTokens : undefined);
  const cacheReadTokens = num(raw.cache_read_input_tokens ?? raw.cacheReadTokens ?? raw.cached_tokens);
  const costUsd = num(raw.cost_usd ?? raw.costUsd ?? raw.total_cost_usd);
  if (
    inputTokens === undefined &&
    outputTokens === undefined &&
    totalTokens === undefined &&
    cacheReadTokens === undefined &&
    costUsd === undefined
  ) {
    return undefined;
  }
  return { inputTokens, outputTokens, totalTokens, cacheReadTokens, costUsd };
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          const p = part as Record<string, unknown>;
          if (typeof p.text === 'string') return p.text;
          if (typeof p.content === 'string') return p.content;
        }
        return '';
      })
      .join('');
  }
  if (content && typeof content === 'object') {
    const c = content as Record<string, unknown>;
    if (typeof c.text === 'string') return c.text;
    if (typeof c.delta === 'string') return c.delta;
  }
  return '';
}

function runAgyCli(options: AgyRunOptions): Promise<AgyRunResult> {
  return new Promise((resolvePromise, rejectPromise) => {
    const startedAt = Date.now();
    const fullPrompt = buildPrompt(options);
    const args: string[] = ['--print', fullPrompt, '--output-format', 'stream-json'];

    if (options.conversationId) {
      args.push('--conversation', options.conversationId);
    }
    if (options.model) {
      args.push('--model', options.model);
    }
    if (options.effort && options.effort !== 'none') {
      args.push('--effort', options.effort);
    }
    if (options.mode) {
      args.push('--mode', options.mode);
    }
    if (options.agent) {
      args.push('--agent', options.agent);
    }
    if (options.sandbox) {
      args.push('--sandbox');
    }
    if (options.skipPermissions) {
      args.push('--dangerously-skip-permissions');
    }
    if (options.disableSlashCommands) {
      args.push('--disable-slash-commands');
    }
    if (options.timeoutSeconds && options.timeoutSeconds > 0) {
      args.push('--print-timeout', `${Math.round(options.timeoutSeconds)}s`);
    }

    const dirs = new Set<string>();
    if (options.workspaceDir && options.workspaceDir.trim()) {
      dirs.add(resolve(options.workspaceDir.trim()));
    }
    for (const d of options.addDirs || []) {
      if (d && d.trim()) dirs.add(resolve(d.trim()));
    }
    for (const att of options.attachments || []) {
      if (att.path) {
        dirs.add(dirname(resolve(att.path)));
      }
    }
    for (const d of dirs) {
      args.push('--add-dir', d);
    }

    const spawnCwd =
      options.workspaceDir && existsSync(options.workspaceDir)
        ? options.workspaceDir
        : process.cwd();

    options.onEvent?.({
      type: 'status',
      subagentId: options.subagentId,
      status: 'starting',
      message: options.conversationId ? 'Continuing agy session…' : 'Starting agy session…',
    });

    const child = spawn(AGY_BIN, args, {
      cwd: spawnCwd,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdoutBuffer = '';
    let stderrBuffer = '';
    let accumulatedReply = '';
    let finalResultText = '';
    let accumulatedThinking = '';
    let conversationId = options.conversationId;
    let usage: TokenUsage | undefined;
    const toolCalls: ParsedToolCall[] = [];
    const toolMap = new Map<string, ParsedToolCall>();
    let aborted = false;

    const handleAbort = () => {
      aborted = true;
      if (!child.killed) {
        child.kill('SIGTERM');
        setTimeout(() => {
          if (!child.killed) child.kill('SIGKILL');
        }, 2500).unref();
      }
    };

    if (options.signal) {
      if (options.signal.aborted) {
        handleAbort();
      } else {
        options.signal.addEventListener('abort', handleAbort, { once: true });
      }
    }

    const processLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line) return;

      let evt: Record<string, unknown>;
      try {
        evt = JSON.parse(line) as Record<string, unknown>;
      } catch {
        // Plain-text fallback line from agy
        const chunk = accumulatedReply ? `\n${line}` : line;
        accumulatedReply += chunk;
        options.onEvent?.({
          type: 'text_delta',
          subagentId: options.subagentId,
          delta: chunk,
        });
        return;
      }

      // Capture conversation/session ID from any event shape
      const cid =
        evt.conversation_id ??
        evt.conversationId ??
        evt.session_id ??
        evt.sessionId ??
        (evt.metadata && typeof evt.metadata === 'object'
          ? (evt.metadata as Record<string, unknown>).conversation_id ??
            (evt.metadata as Record<string, unknown>).conversationId
          : undefined);
      if (typeof cid === 'string' && cid.trim()) {
        conversationId = cid.trim();
        options.onEvent?.({
          type: 'session',
          subagentId: options.subagentId,
          conversationId,
        });
      }

      // Usage metrics
      const maybeUsage = extractUsage(evt);
      if (maybeUsage) {
        usage = { ...usage, ...maybeUsage };
      }

      const type = String(evt.type ?? evt.event ?? evt.kind ?? '').toLowerCase();

      // Native agy CLI stream-json format: {"event":"step_update","step_update":{...}}
      if (type === 'step_update' && evt.step_update && typeof evt.step_update === 'object') {
        const su = evt.step_update as Record<string, unknown>;
        if (typeof su.conversation_id === 'string' && su.conversation_id.trim()) {
          conversationId = su.conversation_id.trim();
          options.onEvent?.({
            type: 'session',
            subagentId: options.subagentId,
            conversationId,
          });
        }
        const suUsage = extractUsage(su);
        if (suUsage) {
          usage = { ...usage, ...suUsage };
        }
        const stepType = String(su.step_type ?? '').toLowerCase();
        const state = String(su.state ?? '').toLowerCase();

        if (typeof su.thinking_delta === 'string' && su.thinking_delta) {
          accumulatedThinking += su.thinking_delta;
          options.onEvent?.({
            type: 'thinking_delta',
            subagentId: options.subagentId,
            delta: su.thinking_delta,
          });
        } else if (stepType.includes('thinking') && typeof su.text_delta === 'string' && su.text_delta) {
          accumulatedThinking += su.text_delta;
          options.onEvent?.({
            type: 'thinking_delta',
            subagentId: options.subagentId,
            delta: su.text_delta,
          });
        } else if (
          stepType === 'agent_response' &&
          typeof su.text_delta === 'string' &&
          su.text_delta
        ) {
          accumulatedReply += su.text_delta;
          options.onEvent?.({
            type: 'text_delta',
            subagentId: options.subagentId,
            delta: su.text_delta,
          });
        } else if (stepType.includes('tool')) {
          const id = String(su.call_id ?? su.id ?? `step-${su.step_index ?? toolCalls.length + 1}`);
          const name = String(su.tool_name ?? su.name ?? stepType);
          const existing = toolMap.get(id);
          if (!existing) {
            const call: ParsedToolCall = {
              id,
              name,
              input: su.input ?? su.args ?? su.arguments,
              output: su.output ?? su.result,
              status: state === 'done' || state === 'completed' ? 'done' : state === 'error' || state === 'failed' ? 'error' : 'running',
              timestamp: new Date().toISOString(),
            };
            toolCalls.push(call);
            toolMap.set(id, call);
            options.onEvent?.({
              type: call.status === 'running' ? 'tool_call' : 'tool_result',
              subagentId: options.subagentId,
              toolCall: call,
            });
          } else {
            if (su.output !== undefined || su.result !== undefined) existing.output = su.output ?? su.result;
            existing.status =
              state === 'done' || state === 'completed'
                ? 'done'
                : state === 'error' || state === 'failed'
                  ? 'error'
                  : existing.status;
            options.onEvent?.({
              type: 'tool_result',
              subagentId: options.subagentId,
              toolCall: existing,
            });
          }
        }
        return;
      }

      // Native agy CLI stream-json init event
      if (type === 'init') {
        options.onEvent?.({
          type: 'status',
          subagentId: options.subagentId,
          status: 'running',
          message: 'Connected to agy, generating response…',
        });
        return;
      }

      // Final result event (handles both nested agy evt.result object and flat string forms)
      if (type === 'result' || type === 'done' || type === 'complete' || type === 'final') {
        const nested =
          evt.result && typeof evt.result === 'object'
            ? (evt.result as Record<string, unknown>)
            : undefined;
        if (nested) {
          if (typeof nested.conversation_id === 'string' && nested.conversation_id.trim()) {
            conversationId = nested.conversation_id.trim();
            options.onEvent?.({
              type: 'session',
              subagentId: options.subagentId,
              conversationId,
            });
          }
          const nestedUsage = extractUsage(nested);
          if (nestedUsage) {
            usage = { ...usage, ...nestedUsage };
          }
        }
        const resultText =
          nested && typeof nested.response === 'string'
            ? nested.response
            : nested && typeof nested.result === 'string'
              ? nested.result
              : nested && typeof nested.text === 'string'
                ? nested.text
                : typeof evt.result === 'string'
                  ? evt.result
                  : typeof evt.response === 'string'
                    ? evt.response
                    : typeof evt.text === 'string'
                      ? evt.text
                      : extractTextFromContent(evt.message ?? evt.content);
        if (resultText) {
          finalResultText = resultText;
          if (!accumulatedReply) {
            accumulatedReply = resultText;
            options.onEvent?.({
              type: 'text_delta',
              subagentId: options.subagentId,
              delta: resultText,
            });
          }
        }
        if (nested && typeof nested.thinking === 'string' && !accumulatedThinking) {
          accumulatedThinking = nested.thinking;
        } else if (typeof evt.thinking === 'string' && !accumulatedThinking) {
          accumulatedThinking = evt.thinking;
        }
        const isErr =
          Boolean(evt.is_error || evt.error) ||
          (nested ? nested.status === 'ERROR' || nested.status === 'FAILED' || Boolean(nested.error) : false);
        if (isErr) {
          const errVal = nested?.error ?? evt.error ?? evt.result;
          const errMsg = typeof errVal === 'string' ? errVal : JSON.stringify(errVal);
          stderrBuffer += (stderrBuffer ? '\n' : '') + errMsg;
        }
        return;
      }

      // Thinking / reasoning events
      if (type.includes('thinking') || type.includes('reasoning')) {
        const delta =
          typeof evt.delta === 'string'
            ? evt.delta
            : typeof evt.thinking === 'string'
              ? evt.thinking
              : extractTextFromContent(evt.content ?? evt.text);
        if (delta) {
          accumulatedThinking += delta;
          options.onEvent?.({
            type: 'thinking_delta',
            subagentId: options.subagentId,
            delta,
          });
        }
        return;
      }

      // Tool call start / update
      if (type.includes('tool_use') || type.includes('tool_call') || type === 'function_call') {
        const id = String(evt.id ?? evt.call_id ?? evt.tool_use_id ?? `tool-${toolCalls.length + 1}`);
        const name = String(evt.name ?? evt.tool_name ?? evt.tool ?? 'tool');
        const input = evt.input ?? evt.args ?? evt.arguments ?? evt.parameters;
        const call: ParsedToolCall = {
          id,
          name,
          input,
          status: 'running',
          timestamp: new Date().toISOString(),
        };
        toolCalls.push(call);
        toolMap.set(id, call);
        options.onEvent?.({
          type: 'tool_call',
          subagentId: options.subagentId,
          toolCall: call,
        });
        return;
      }

      // Tool result
      if (type.includes('tool_result') || type === 'function_response') {
        const id = String(evt.tool_use_id ?? evt.call_id ?? evt.id ?? '');
        const output = evt.output ?? evt.result ?? evt.content;
        const isError = Boolean(evt.is_error ?? evt.error);
        const existing = id ? toolMap.get(id) : toolCalls[toolCalls.length - 1];
        if (existing) {
          existing.output = output;
          existing.status = isError ? 'error' : 'done';
          options.onEvent?.({
            type: 'tool_result',
            subagentId: options.subagentId,
            toolCall: existing,
          });
        } else {
          const call: ParsedToolCall = {
            id: id || `tool-${toolCalls.length + 1}`,
            name: String(evt.name ?? 'tool'),
            output,
            status: isError ? 'error' : 'done',
            timestamp: new Date().toISOString(),
          };
          toolCalls.push(call);
          options.onEvent?.({
            type: 'tool_result',
            subagentId: options.subagentId,
            toolCall: call,
          });
        }
        return;
      }

      // Content block delta (Anthropic/Gemini stream-json conventions)
      if (type === 'content_block_delta' || type === 'text_delta' || type === 'message_delta' || type === 'delta') {
        const deltaObj = evt.delta as Record<string, unknown> | string | undefined;
        let text = '';
        let thinking = '';
        if (typeof deltaObj === 'string') {
          text = deltaObj;
        } else if (deltaObj && typeof deltaObj === 'object') {
          if (deltaObj.type === 'thinking_delta' && typeof deltaObj.thinking === 'string') {
            thinking = deltaObj.thinking;
          } else if (typeof deltaObj.text === 'string') {
            text = deltaObj.text;
          } else if (typeof deltaObj.content === 'string') {
            text = deltaObj.content;
          }
        }
        if (!text && typeof evt.text === 'string') text = evt.text;
        if (!text && typeof evt.content === 'string') text = evt.content;

        if (thinking) {
          accumulatedThinking += thinking;
          options.onEvent?.({
            type: 'thinking_delta',
            subagentId: options.subagentId,
            delta: thinking,
          });
        }
        if (text) {
          accumulatedReply += text;
          options.onEvent?.({
            type: 'text_delta',
            subagentId: options.subagentId,
            delta: text,
          });
        }
        return;
      }

      // Full assistant message event
      if (type === 'assistant' || type === 'message' || type === 'response') {
        const msg = (evt.message ?? evt) as Record<string, unknown>;
        const content = msg.content;
        if (Array.isArray(content)) {
          for (const block of content) {
            if (!block || typeof block !== 'object') continue;
            const b = block as Record<string, unknown>;
            if (b.type === 'thinking' && typeof b.thinking === 'string') {
              if (!accumulatedThinking.includes(b.thinking)) {
                accumulatedThinking += b.thinking;
                options.onEvent?.({
                  type: 'thinking_delta',
                  subagentId: options.subagentId,
                  delta: b.thinking,
                });
              }
            } else if (b.type === 'tool_use') {
              const id = String(b.id ?? `tool-${toolCalls.length + 1}`);
              if (!toolMap.has(id)) {
                const call: ParsedToolCall = {
                  id,
                  name: String(b.name ?? 'tool'),
                  input: b.input,
                  status: 'running',
                  timestamp: new Date().toISOString(),
                };
                toolCalls.push(call);
                toolMap.set(id, call);
                options.onEvent?.({
                  type: 'tool_call',
                  subagentId: options.subagentId,
                  toolCall: call,
                });
              }
            } else if (b.type === 'text' && typeof b.text === 'string') {
              if (!accumulatedReply) {
                accumulatedReply += b.text;
                options.onEvent?.({
                  type: 'text_delta',
                  subagentId: options.subagentId,
                  delta: b.text,
                });
              } else if (b.text.startsWith(accumulatedReply) && b.text.length > accumulatedReply.length) {
                const diff = b.text.slice(accumulatedReply.length);
                accumulatedReply = b.text;
                options.onEvent?.({
                  type: 'text_delta',
                  subagentId: options.subagentId,
                  delta: diff,
                });
              }
            }
          }
        } else {
          const text = extractTextFromContent(content ?? evt.text ?? evt.response);
          if (text) {
            if (!accumulatedReply) {
              accumulatedReply = text;
              options.onEvent?.({
                type: 'text_delta',
                subagentId: options.subagentId,
                delta: text,
              });
            } else if (text.startsWith(accumulatedReply) && text.length > accumulatedReply.length) {
              const diff = text.slice(accumulatedReply.length);
              accumulatedReply = text;
              options.onEvent?.({
                type: 'text_delta',
                subagentId: options.subagentId,
                delta: diff,
              });
            }
          }
        }
        return;
      }

      // Error event
      if (type === 'error') {
        const msg =
          typeof evt.error === 'string'
            ? evt.error
            : typeof evt.message === 'string'
              ? evt.message
              : JSON.stringify(evt);
        stderrBuffer += (stderrBuffer ? '\n' : '') + msg;
        options.onEvent?.({
          type: 'error',
          subagentId: options.subagentId,
          error: msg,
        });
        return;
      }

      // Generic fallback for unknown JSON objects carrying text/delta/response
      const genericDelta = extractTextFromContent(evt.text ?? evt.delta ?? evt.response ?? evt.output);
      if (genericDelta && type !== 'system' && type !== 'init' && type !== 'start' && type !== 'ping') {
        accumulatedReply += genericDelta;
        options.onEvent?.({
          type: 'text_delta',
          subagentId: options.subagentId,
          delta: genericDelta,
        });
      }
    };

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuffer += chunk.toString('utf8');
      let nl = stdoutBuffer.indexOf('\n');
      while (nl !== -1) {
        const line = stdoutBuffer.slice(0, nl);
        stdoutBuffer = stdoutBuffer.slice(nl + 1);
        processLine(line);
        nl = stdoutBuffer.indexOf('\n');
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stderrBuffer += text;
    });

    child.on('error', (err) => {
      options.signal?.removeEventListener('abort', handleAbort);
      rejectPromise(new Error(`Failed to execute "${AGY_BIN}": ${err.message}`));
    });

    child.on('close', (code) => {
      options.signal?.removeEventListener('abort', handleAbort);
      if (stdoutBuffer.trim()) {
        processLine(stdoutBuffer);
      }

      const durationMs = Date.now() - startedAt;
      const finalReply = (finalResultText || accumulatedReply).trim();

      if (aborted) {
        resolvePromise({
          reply: finalReply || '_Generation cancelled._',
          conversationId,
          thinking: accumulatedThinking,
          toolCalls,
          usage,
          durationMs,
          exitCode: code,
          stderr: 'Cancelled by user',
        });
        return;
      }

      if (code !== 0 && !finalReply) {
        const errMessage = stderrBuffer.trim() || `agy exited with code ${code}`;
        rejectPromise(new Error(errMessage));
        return;
      }

      resolvePromise({
        reply: finalReply || (stderrBuffer.trim() ? `Error: ${stderrBuffer.trim()}` : ''),
        conversationId,
        thinking: accumulatedThinking,
        toolCalls,
        usage,
        durationMs,
        exitCode: code,
        stderr: stderrBuffer.trim() || undefined,
      });
    });
  });
}

// ---------------------------------------------------------------------------
// MCP Tool Definitions
// ---------------------------------------------------------------------------

server.tool(
  'health_check',
  'Verify that the agy CLI binary is installed and reachable.',
  {},
  async () => {
    try {
      const { stdout: whichOut } = await execFileAsync('which', [AGY_BIN]);
      const { stdout: helpOut } = await execFileAsync(AGY_BIN, ['--help'], { timeout: 5000 });
      const payload = {
        ok: true,
        binary: AGY_BIN,
        path: whichOut.trim(),
        details: helpOut.split('\n')[0]?.trim() || 'agy CLI ready',
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(payload) }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify({ ok: false, binary: AGY_BIN, error: message }) }],
      };
    }
  }
);

server.tool(
  'list_models',
  'List available models from the agy CLI.',
  {},
  async () => {
    try {
      const { stdout, stderr } = await execFileAsync(AGY_BIN, ['models'], { timeout: 15000 });
      const lines = stdout
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !/^available models/i.test(l) && !/^-+$/.test(l) && !/^warning/i.test(l));
      const models = lines.map((line) => {
        const cleaned = line.replace(/^[*•\-]\s*/, '').replace(/\s+\(default\)$/i, '').trim();
        const isDefault = /\(default\)/i.test(line) || line.startsWith('*');
        return { id: cleaned.split(/\s{2,}/)[0] || cleaned, name: cleaned, isDefault };
      });
      return {
        content: [{ type: 'text', text: JSON.stringify({ models, raw: stdout.trim(), stderr: stderr.trim() || undefined }) }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              models: [],
              error: message,
            }),
          },
        ],
      };
    }
  }
);

server.tool(
  'list_agents',
  'List available agents from the agy CLI.',
  {},
  async () => {
    try {
      const { stdout, stderr } = await execFileAsync(AGY_BIN, ['agents'], { timeout: 15000 });
      const lines = stdout
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !/^available agents/i.test(l) && !/^-+$/.test(l));
      const agents = lines.map((line) => {
        const cleaned = line.replace(/^[*•\-]\s*/, '').trim();
        const [name, ...rest] = cleaned.split(/\s{2,}|\s[-:]\s/);
        return { id: name.trim(), name: name.trim(), description: rest.join(' ').trim() || undefined };
      });
      return {
        content: [{ type: 'text', text: JSON.stringify({ agents, raw: stdout.trim(), stderr: stderr.trim() || undefined }) }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              agents: [],
              error: message,
            }),
          },
        ],
      };
    }
  }
);

server.tool(
  'list_conversations',
  'List saved conversations known to the agy CLI.',
  {},
  async () => {
    try {
      const { stdout } = await execFileAsync(AGY_BIN, ['conversations', 'list'], { timeout: 15000 });
      return {
        content: [{ type: 'text', text: JSON.stringify({ raw: stdout.trim() }) }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify({ error: message }) }],
      };
    }
  }
);

const attachmentSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  mimeType: z.string().optional(),
  size: z.number().optional(),
  path: z.string(),
  textPreview: z.string().optional(),
});

server.tool(
  'chat_send',
  'Send a user message for a chat session through the agy CLI, streaming live updates via MCP logging notifications.',
  {
    prompt: z.string().min(1),
    conversationId: z.string().optional(),
    systemPrompt: z.string().optional(),
    model: z.string().optional(),
    effort: z.string().optional(),
    mode: z.string().optional(),
    agent: z.string().optional(),
    workspaceDir: z.string().optional(),
    addDirs: z.array(z.string()).optional(),
    attachments: z.array(attachmentSchema).optional(),
    sandbox: z.boolean().optional(),
    skipPermissions: z.boolean().optional(),
    disableSlashCommands: z.boolean().optional(),
    timeoutSeconds: z.number().optional(),
    requestId: z.string().optional(),
  },
  async (params, extra) => {
    const progressToken = extra._meta?.progressToken;
    let progressCounter = 0;

    try {
      const result = await runAgyCli({
        ...params,
        signal: extra.signal,
        onEvent: (event) => {
          progressCounter += 1;
          emitStreamEvent(
            {
              ...event,
              requestId: params.requestId,
            },
            progressToken,
            progressCounter
          );
        },
      });

      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      emitStreamEvent(
        {
          type: 'error',
          requestId: params.requestId,
          error: message,
        },
        progressToken,
        progressCounter + 1
      );
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify({ error: message }) }],
      };
    }
  }
);

server.tool(
  'run_subagent',
  'Run an isolated sub-agent task via the agy CLI and stream updates through MCP notifications.',
  {
    subagentId: z.string(),
    role: z.string(),
    prompt: z.string().min(1),
    context: z.string().optional(),
    model: z.string().optional(),
    effort: z.string().optional(),
    mode: z.string().optional(),
    agent: z.string().optional(),
    workspaceDir: z.string().optional(),
    attachments: z.array(attachmentSchema).optional(),
    sandbox: z.boolean().optional(),
    skipPermissions: z.boolean().optional(),
    timeoutSeconds: z.number().optional(),
    requestId: z.string().optional(),
  },
  async (params, extra) => {
    const progressToken = extra._meta?.progressToken;
    let progressCounter = 0;
    const combinedPrompt = params.context
      ? `[Context from parent chat]\n${params.context}\n[/Context from parent chat]\n\n[Assigned Task]\n${params.prompt}`
      : params.prompt;

    try {
      const result = await runAgyCli({
        prompt: combinedPrompt,
        subagentId: params.subagentId,
        subagentRole: params.role,
        model: params.model,
        effort: params.effort,
        mode: params.mode,
        agent: params.agent,
        workspaceDir: params.workspaceDir,
        attachments: params.attachments,
        sandbox: params.sandbox,
        skipPermissions: params.skipPermissions,
        timeoutSeconds: params.timeoutSeconds,
        signal: extra.signal,
        onEvent: (event) => {
          progressCounter += 1;
          emitStreamEvent(
            {
              ...event,
              requestId: params.requestId,
              subagentId: params.subagentId,
            },
            progressToken,
            progressCounter
          );
        },
      });

      return {
        content: [{ type: 'text', text: JSON.stringify({ ...result, subagentId: params.subagentId, role: params.role }) }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      emitStreamEvent(
        {
          type: 'error',
          requestId: params.requestId,
          subagentId: params.subagentId,
          error: message,
        },
        progressToken,
        progressCounter + 1
      );
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify({ error: message, subagentId: params.subagentId }) }],
      };
    }
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[govindhan-agy-mcp-server] Ready on stdio (binary: ${AGY_BIN})`);
}

main().catch((err) => {
  console.error('[govindhan-agy-mcp-server] Fatal error:', err);
  process.exit(1);
});
