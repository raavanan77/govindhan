import { Code2, FileSearch, Layers, Sparkles } from 'lucide-react';
import { BrandIcon } from './BrandIcon';

interface WelcomeScreenProps {
  onSelectPrompt: (prompt: string) => void;
  onOpenSubAgents: () => void;
  mcpServerName?: string;
}

const STARTERS = [
  {
    icon: Code2,
    title: 'Design a clean module',
    prompt: 'Design a clean, well-typed TypeScript module architecture with clear boundaries and unit test strategy.',
  },
  {
    icon: FileSearch,
    title: 'Analyze an uploaded file',
    prompt: 'Help me inspect and review a file I am about to upload for bugs, edge cases, and clarity improvements.',
  },
  {
    icon: Layers,
    title: 'Plan with sub-agents',
    prompt: 'Break down a full-stack feature into parallel tasks suitable for Researcher, Architect, and Reviewer sub-agents.',
  },
  {
    icon: Sparkles,
    title: 'Explain a concept clearly',
    prompt: 'Explain how the Model Context Protocol (MCP) enables swapping AI backends cleanly without changing client code.',
  },
];

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function WelcomeScreen({ onSelectPrompt, onOpenSubAgents, mcpServerName }: WelcomeScreenProps) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col items-center justify-center px-4 pb-6 pt-10 text-center animate-fade-in-up">
      <div
        className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border shadow-sm"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        <BrandIcon size={28} />
      </div>

      <h1
        className="font-serif-claude text-3xl font-medium tracking-tight sm:text-4xl"
        style={{ color: 'var(--text-primary)' }}
      >
        {getGreeting()}, how can I help?
      </h1>

      <p className="mt-2.5 max-w-md text-sm" style={{ color: 'var(--text-secondary)' }}>
        Connected via MCP to{' '}
        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
          {mcpServerName || 'Antigravity CLI (agy)'}
        </span>
        . Attach files, tune chat settings, or spawn parallel sub-agents.
      </p>

      <div className="mt-7 grid w-full grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
        {STARTERS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.title}
              type="button"
              onClick={() => onSelectPrompt(item.prompt)}
              className="group flex items-start gap-3 rounded-xl border p-3.5 transition-all duration-150 hover:-translate-y-0.5 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = 'var(--border-strong)';
                e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'var(--border-subtle)';
                e.currentTarget.style.backgroundColor = 'var(--bg-elevated)';
              }}
            >
              <div
                className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                style={{ backgroundColor: 'var(--bg-soft-accent)', color: 'var(--accent)' }}
              >
                <Icon size={15} />
              </div>
              <div className="min-w-0">
                <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                  {item.title}
                </div>
                <div
                  className="mt-0.5 line-clamp-2 text-xs leading-relaxed"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {item.prompt}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onOpenSubAgents}
        className="mt-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer"
        style={{ color: 'var(--accent)', backgroundColor: 'var(--bg-soft-accent)' }}
      >
        <Layers size={13} />
        Open Sub-Agents workspace
      </button>
    </div>
  );
}
