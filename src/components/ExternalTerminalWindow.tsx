import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Copy,
  Keyboard,
  Maximize2,
  Minimize2,
  Minus,
  PanelBottom,
  Play,
  Plus,
  Square,
  TerminalSquare,
  Trash2,
  X,
} from 'lucide-react';
import { ActiveEngine, EngineMode, TerminalEntry } from '../types';

interface ExternalTerminalWindowProps {
  entries: TerminalEntry[];
  activeFileName: string | null;
  isRunning: boolean;
  engineMode: EngineMode;
  detectedCompiler: string | null;
  activeEngine: ActiveEngine;
  stdinValue: string;
  onStdinChange: (val: string) => void;
  onEngineModeChange: (mode: EngineMode) => void;
  onSubmitCommand: (cmd: string) => void;
  onSendInput: (line: string) => void;
  onStopRun: () => void;
  onClear: () => void;
  onRunActive: () => void;
  onDock: () => void;
  onClose: () => void;
}

const ENTRY_STYLE: Record<TerminalEntry['kind'], string> = {
  command: 'text-[#569cd6] font-medium',
  stdout: 'text-[#e5e5e5]',
  stderr: 'text-[#f48771]',
  stdin: 'text-[#ffffff] font-medium',
  info: 'text-[#4ec9b0]',
  warning: 'text-[#cca700]',
  exit: 'text-[#858585]',
};

type RenderGroup =
  | { kind: 'block'; entry: TerminalEntry }
  | { kind: 'inline'; key: string; items: TerminalEntry[] };

function groupEntries(entries: TerminalEntry[]): RenderGroup[] {
  const groups: RenderGroup[] = [];
  for (const entry of entries) {
    if (entry.inline) {
      const last = groups[groups.length - 1];
      if (last && last.kind === 'inline') {
        last.items.push(entry);
      } else {
        groups.push({ kind: 'inline', key: entry.id, items: [entry] });
      }
    } else {
      groups.push({ kind: 'block', entry });
    }
  }
  return groups;
}

export const ExternalTerminalWindow: React.FC<ExternalTerminalWindowProps> = ({
  entries,
  activeFileName,
  isRunning,
  engineMode,
  detectedCompiler,
  activeEngine,
  stdinValue,
  onStdinChange,
  onEngineModeChange,
  onSubmitCommand,
  onSendInput,
  onStopRun,
  onClear,
  onRunActive,
  onDock,
  onClose,
}) => {
  const [commandInput, setCommandInput] = useState('');
  const [liveInput, setLiveInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [showStdin, setShowStdin] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fontSize, setFontSize] = useState(14);
  const [copied, setCopied] = useState(false);

  const [position, setPosition] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 80, y: 72 };
    const w = Math.min(760, Math.max(320, window.innerWidth - 120));
    return {
      x: Math.max(16, Math.round((window.innerWidth - w) / 2)),
      y: Math.max(48, Math.round(window.innerHeight * 0.14)),
    };
  });
  const [size, setSize] = useState<{ width: number; height: number }>(() => {
    if (typeof window === 'undefined') return { width: 720, height: 420 };
    return {
      width: Math.min(760, Math.max(360, window.innerWidth - 120)),
      height: Math.min(460, Math.max(260, window.innerHeight - 180)),
    };
  });

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const liveInputRef = useRef<HTMLInputElement>(null);

  const groups = useMemo(() => groupEntries(entries), [entries]);

  // Keep latest output and live input visible
  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [entries, isRunning, liveInput]);

  // Automatically focus the live keyboard input whenever a program starts running
  useEffect(() => {
    if (isRunning) {
      setLiveInput('');
      const timer = window.setTimeout(() => liveInputRef.current?.focus(), 40);
      return () => window.clearTimeout(timer);
    } else {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
      return () => window.clearTimeout(timer);
    }
  }, [isRunning]);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [onClose]);

  const handleStartDrag = (e: React.MouseEvent) => {
    if (isFullscreen || window.innerWidth < 768) return;
    if ((e.target as HTMLElement).closest('button, select, input')) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = position.x;
    const origY = position.y;

    const onMove = (ev: MouseEvent) => {
      const nextX = Math.max(0, Math.min(window.innerWidth - 180, origX + (ev.clientX - startX)));
      const nextY = Math.max(0, Math.min(window.innerHeight - 60, origY + (ev.clientY - startY)));
      setPosition({ x: nextX, y: nextY });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleStartResize = (e: React.MouseEvent) => {
    if (isFullscreen) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origW = size.width;
    const origH = size.height;

    const onMove = (ev: MouseEvent) => {
      setSize({
        width: Math.max(380, Math.min(window.innerWidth - position.x - 8, origW + (ev.clientX - startX))),
        height: Math.max(240, Math.min(window.innerHeight - position.y - 8, origH + (ev.clientY - startY))),
      });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleLiveInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      setLiveInput('');
      onStopRun();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = liveInput;
      setLiveInput('');
      onSendInput(val);
    }
  };

  const handleCommandKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      const cmd = commandInput.trim();
      if (!cmd) return;
      setHistory((prev) => [...prev.slice(-49), cmd]);
      setHistoryIndex(-1);
      setCommandInput('');
      onSubmitCommand(cmd);
    } else if (e.key === 'ArrowUp') {
      if (history.length === 0) return;
      e.preventDefault();
      const nextIdx = historyIndex === -1 ? history.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(nextIdx);
      setCommandInput(history[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      if (historyIndex === -1) return;
      e.preventDefault();
      if (historyIndex + 1 >= history.length) {
        setHistoryIndex(-1);
        setCommandInput('');
      } else {
        setHistoryIndex(historyIndex + 1);
        setCommandInput(history[historyIndex + 1]);
      }
    }
  };

  const handleCopyAll = async () => {
    try {
      const text = entries.map((e) => e.text).join('\n');
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures cleanly
    }
  };

  const focusActiveInput = () => {
    if (isRunning) {
      liveInputRef.current?.focus();
    } else {
      inputRef.current?.focus();
    }
  };

  const engineLabel =
    activeEngine === 'checking'
      ? 'Checking compiler'
      : activeEngine === 'interpreter'
        ? 'C Interpreter'
        : activeEngine.toUpperCase();

  // Check if the latest group is an inline stream that doesn't end with a newline
  const lastGroup = groups[groups.length - 1];
  const lastItem = lastGroup?.kind === 'inline' ? lastGroup.items[lastGroup.items.length - 1] : null;
  const endsWithInlinePrompt = Boolean(lastItem && !lastItem.text.endsWith('\n'));

  return (
    <div className="pointer-events-none fixed inset-0 z-[60]">
      <div
        className={`pointer-events-auto fixed inset-0 bg-black/75 ${
          isFullscreen ? 'block' : 'md:hidden block'
        }`}
        onClick={onClose}
        aria-hidden="true"
      />

      <section
        role="dialog"
        aria-label="External Terminal Window"
        className={`pointer-events-auto fixed flex flex-col overflow-hidden bg-[#141414] border border-[#3c3c3c] shadow-2xl ${
          isFullscreen
            ? 'inset-0 rounded-none border-0'
            : 'inset-0 md:inset-auto md:rounded-sm'
        }`}
        style={
          !isFullscreen && typeof window !== 'undefined' && window.innerWidth >= 768
            ? {
                left: `${position.x}px`,
                top: `${position.y}px`,
                width: `${size.width}px`,
                height: `${size.height}px`,
              }
            : undefined
        }
      >
        {/* Window Title Bar */}
        <div
          onMouseDown={handleStartDrag}
          className="flex h-12 md:h-10 shrink-0 items-center justify-between gap-2 border-b border-[#3c3c3c] bg-[#2c2c2d] px-2.5 md:px-3 md:cursor-move select-none"
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to code editor"
              className="flex h-9 w-9 md:hidden items-center justify-center rounded-sm text-[#e5e5e5] hover:bg-[#3c3c3c] shrink-0"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <TerminalSquare className="h-4 w-4 shrink-0 text-[#4ec9b0]" />
            <span className="truncate font-mono text-[12.5px] font-semibold text-[#f0f0f0]">
              {activeFileName ? `mr-code-terminal — ${activeFileName}` : 'mr-code-terminal'}
            </span>
            <span className="hidden sm:inline text-[11px] text-[#9d9d9d] shrink-0">
              · {engineLabel}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onDock}
              title="Dock back to bottom panel"
              aria-label="Dock terminal back to editor panel"
              className="hidden md:flex h-7 items-center gap-1 rounded-sm px-2 text-[11px] text-[#cccccc] hover:bg-[#3c3c3c] hover:text-white whitespace-nowrap"
            >
              <PanelBottom className="h-3.5 w-3.5" />
              <span>Dock</span>
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((f) => !f)}
              title={isFullscreen ? 'Restore window size' : 'Fullscreen window'}
              aria-label={isFullscreen ? 'Restore window size' : 'Maximize terminal window'}
              className="hidden md:flex h-7 w-7 items-center justify-center rounded-sm text-[#cccccc] hover:bg-[#3c3c3c] hover:text-white"
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close external terminal (Esc)"
              aria-label="Close external terminal"
              className="flex h-9 w-9 md:h-7 md:w-7 items-center justify-center rounded-sm text-[#cccccc] hover:bg-[#c42b1c] hover:text-white transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex shrink-0 items-center justify-between gap-2 overflow-x-auto no-scrollbar border-b border-[#2b2b2b] bg-[#1e1e1e] px-3 py-1.5">
          <div className="flex items-center gap-1.5 shrink-0">
            {isRunning ? (
              <button
                type="button"
                onClick={onStopRun}
                title="Stop running program (Ctrl+C)"
                className="flex h-8 md:h-7 items-center gap-1.5 rounded-sm bg-[#c42b1c] px-3 text-[12px] font-medium text-white whitespace-nowrap hover:bg-[#d93a2b]"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onRunActive}
                disabled={!activeFileName}
                className="flex h-8 md:h-7 items-center gap-1.5 rounded-sm bg-[#007acc] px-3 text-[12px] font-medium text-white whitespace-nowrap hover:bg-[#1f8ad2] disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Run</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowStdin((s) => !s)}
              title="Optional pre-filled batch stdin"
              className={`flex h-8 md:h-7 items-center gap-1 rounded-sm border px-2.5 text-[11.5px] whitespace-nowrap transition-colors ${
                showStdin
                  ? 'border-[#007acc] bg-[#094771] text-white'
                  : 'border-[#3c3c3c] bg-[#252526] text-[#cccccc] hover:text-white'
              }`}
            >
              <Keyboard className="h-3.5 w-3.5" />
              <span>Preset stdin</span>
            </button>

            <select
              aria-label="Execution engine"
              value={engineMode}
              onChange={(e) => onEngineModeChange(e.target.value as EngineMode)}
              className="h-8 md:h-7 rounded-sm border border-[#3c3c3c] bg-[#252526] px-2 text-[11.5px] text-[#cccccc] outline-none focus:border-[#007acc]"
            >
              <option value="auto">
                Auto ({detectedCompiler ? detectedCompiler.toUpperCase() : 'Interpreter'})
              </option>
              <option value="gcc" disabled={!detectedCompiler}>
                {detectedCompiler ? detectedCompiler.toUpperCase() : 'GCC (unavailable)'}
              </option>
              <option value="interpreter">Interpreter</option>
            </select>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <div className="hidden sm:flex items-center rounded-sm border border-[#3c3c3c] bg-[#252526]">
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.max(11, s - 1))}
                aria-label="Decrease terminal font size"
                className="flex h-7 w-7 items-center justify-center text-[#cccccc] hover:text-white"
              >
                <Minus className="h-3 w-3" />
              </button>
              <span className="px-1.5 font-mono text-[11px] text-[#9d9d9d] tabular-nums">
                {fontSize}
              </span>
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.min(20, s + 1))}
                aria-label="Increase terminal font size"
                className="flex h-7 w-7 items-center justify-center text-[#cccccc] hover:text-white"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleCopyAll()}
              title="Copy terminal output"
              aria-label="Copy terminal output"
              className="flex h-8 md:h-7 items-center gap-1 rounded-sm border border-[#3c3c3c] bg-[#252526] px-2.5 text-[11.5px] text-[#cccccc] hover:text-white whitespace-nowrap"
            >
              <Copy className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
            </button>

            <button
              type="button"
              onClick={onClear}
              title="Clear output"
              aria-label="Clear terminal output"
              className="flex h-8 w-8 md:h-7 md:w-7 items-center justify-center rounded-sm border border-[#3c3c3c] bg-[#252526] text-[#cccccc] hover:text-white"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Optional pre-filled batch stdin bar */}
        {showStdin && (
          <div className="flex shrink-0 items-center gap-2 border-b border-[#2b2b2b] bg-[#252526] px-3 py-2">
            <label
              htmlFor="external-terminal-stdin"
              className="font-mono text-[12px] text-[#858585] shrink-0"
            >
              preset
            </label>
            <input
              id="external-terminal-stdin"
              type="text"
              value={stdinValue}
              onChange={(e) => onStdinChange(e.target.value)}
              placeholder="Optional values sent automatically at start (you can still type live)"
              className="h-8 flex-1 rounded-sm border border-[#3c3c3c] bg-[#141414] px-2.5 font-mono text-[12.5px] text-[#e5e5e5] placeholder-[#6a6a6a] outline-none focus:border-[#007acc]"
            />
          </div>
        )}

        {/* Console Output Stream with VS Code-style live inline stdin */}
        <div
          ref={scrollRef}
          onClick={focusActiveInput}
          className="flex-1 overflow-y-auto px-4 py-3 font-mono leading-[1.6] bg-[#141414] cursor-text"
          style={{ fontSize: `${fontSize}px` }}
        >
          {entries.length === 0 && !isRunning ? (
            <div className="text-[#858585]">
              Ready. Tap <span className="text-[#e5e5e5]">Run</span> to execute your C program in this window.
            </div>
          ) : (
            groups.map((group, idx) => {
              const isLastGroup = idx === groups.length - 1;
              if (group.kind === 'block') {
                return (
                  <pre
                    key={group.entry.id}
                    className={`m-0 whitespace-pre-wrap break-words font-mono ${ENTRY_STYLE[group.entry.kind]}`}
                  >
                    {group.entry.text}
                  </pre>
                );
              }
              return (
                <div
                  key={group.key}
                  className="m-0 whitespace-pre-wrap break-words font-mono"
                >
                  {group.items.map((item) => (
                    <span key={item.id} className={ENTRY_STYLE[item.kind]}>
                      {item.text}
                    </span>
                  ))}
                  {isRunning && isLastGroup && endsWithInlinePrompt && (
                    <input
                      ref={liveInputRef}
                      type="text"
                      value={liveInput}
                      onChange={(e) => setLiveInput(e.target.value)}
                      onKeyDown={handleLiveInputKeyDown}
                      aria-label="Live program keyboard input"
                      enterKeyHint="send"
                      autoCapitalize="none"
                      autoCorrect="off"
                      autoComplete="off"
                      spellCheck={false}
                      size={Math.max(2, liveInput.length + 1)}
                      className="inline m-0 p-0 bg-transparent font-mono font-medium text-white caret-[#4ec9b0] outline-none align-baseline min-w-[2ch] max-w-full"
                    />
                  )}
                </div>
              );
            })
          )}

          {isRunning && !endsWithInlinePrompt && (
            <div className="flex items-center gap-0.5 whitespace-pre-wrap break-words font-mono">
              <input
                ref={liveInputRef}
                type="text"
                value={liveInput}
                onChange={(e) => setLiveInput(e.target.value)}
                onKeyDown={handleLiveInputKeyDown}
                placeholder="Type input and press Enter..."
                aria-label="Live program keyboard input"
                enterKeyHint="send"
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                className="flex-1 min-w-0 bg-transparent font-mono font-medium text-white placeholder-[#555555] caret-[#4ec9b0] outline-none"
              />
            </div>
          )}
        </div>

        {/* Bottom Prompt Bar (switches cleanly between running stdin hint and shell prompt) */}
        {isRunning ? (
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[#2b2b2b] bg-[#1a1a1a] px-4 py-2 text-[11.5px] font-mono text-[#858585]">
            <span className="truncate">
              Program running — type above and press <span className="text-[#e5e5e5]">Enter</span> for scanf()
            </span>
            <button
              type="button"
              onClick={() => {
                const val = liveInput;
                setLiveInput('');
                onSendInput(val);
                liveInputRef.current?.focus();
              }}
              className="shrink-0 rounded-sm bg-[#007acc] px-2.5 py-1 text-[11px] font-sans font-medium text-white hover:bg-[#1f8ad2]"
            >
              Send
            </button>
          </div>
        ) : (
          <div className="flex shrink-0 items-center gap-2 border-t border-[#2b2b2b] bg-[#1a1a1a] px-4 py-2.5">
            <span className="font-mono text-[13px] font-semibold text-[#4ec9b0] select-none">$</span>
            <input
              ref={inputRef}
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              onKeyDown={handleCommandKeyDown}
              placeholder="run | gcc main.c | ls | cat main.c | clear | help"
              aria-label="External terminal command prompt"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              className="h-8 flex-1 bg-transparent font-mono text-[13px] text-[#f0f0f0] placeholder-[#6a6a6a] outline-none"
            />
          </div>
        )}

        {/* Desktop corner resize grip */}
        {!isFullscreen && (
          <div
            onMouseDown={handleStartResize}
            aria-hidden="true"
            title="Resize window"
            className="hidden md:block absolute bottom-0 right-0 h-4 w-4 cursor-nwse-resize"
            style={{
              background:
                'linear-gradient(135deg, transparent 50%, #555555 50%, #555555 62%, transparent 62%, transparent 74%, #555555 74%, #555555 86%, transparent 86%)',
            }}
          />
        )}
      </section>
    </div>
  );
};
