import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Keyboard, Play, Square, Trash2, X } from 'lucide-react';
import { ActiveEngine, EngineMode, TerminalEntry } from '../types';

interface TerminalPanelProps {
  entries: TerminalEntry[];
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
  onPopOut: () => void;
  onClose: () => void;
  isMaximized: boolean;
  onToggleMaximize: () => void;
}

const ENTRY_STYLE: Record<TerminalEntry['kind'], string> = {
  command: 'text-[#569cd6] font-medium',
  stdout: 'text-[#d4d4d4]',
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

export const TerminalPanel: React.FC<TerminalPanelProps> = ({
  entries,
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
  onPopOut,
  onClose,
  isMaximized,
  onToggleMaximize,
}) => {
  const [commandInput, setCommandInput] = useState('');
  const [liveInput, setLiveInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [showStdin, setShowStdin] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const liveInputRef = useRef<HTMLInputElement>(null);
  const commandInputRef = useRef<HTMLInputElement>(null);

  const groups = useMemo(() => groupEntries(entries), [entries]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [entries, isRunning, liveInput]);

  useEffect(() => {
    if (isRunning) {
      setLiveInput('');
      const timer = window.setTimeout(() => liveInputRef.current?.focus(), 40);
      return () => window.clearTimeout(timer);
    }
  }, [isRunning]);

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

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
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

  const engineLabel =
    activeEngine === 'checking'
      ? 'Checking compiler'
      : activeEngine === 'interpreter'
        ? 'C Interpreter'
        : activeEngine.toUpperCase();

  const lastGroup = groups[groups.length - 1];
  const lastItem = lastGroup?.kind === 'inline' ? lastGroup.items[lastGroup.items.length - 1] : null;
  const endsWithInlinePrompt = Boolean(lastItem && !lastItem.text.endsWith('\n'));

  return (
    <div className="flex h-full flex-col bg-[#1e1e1e] border-t border-[#3c3c3c]">
      {/* Terminal header */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 px-3 border-b border-[#2b2b2b] bg-[#1e1e1e]">
        <div className="flex items-center gap-3 min-w-0">
          <span className="border-b border-[#007acc] py-2 text-[12px] font-medium text-[#e7e7e7] whitespace-nowrap shrink-0">
            Terminal
          </span>
          <span className="hidden sm:inline text-[11px] text-[#858585] whitespace-nowrap shrink-0">
            {engineLabel}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <select
            aria-label="Execution engine mode"
            value={engineMode}
            onChange={(e) => onEngineModeChange(e.target.value as EngineMode)}
            className="h-7 rounded-sm border border-[#3c3c3c] bg-[#252526] px-1.5 text-[11px] text-[#cccccc] outline-none focus:border-[#007acc]"
          >
            <option value="auto">
              Auto ({detectedCompiler ? detectedCompiler.toUpperCase() : 'Interpreter'})
            </option>
            <option value="gcc" disabled={!detectedCompiler}>
              {detectedCompiler ? detectedCompiler.toUpperCase() : 'GCC (unavailable)'}
            </option>
            <option value="interpreter">Interpreter</option>
          </select>

          <button
            type="button"
            onClick={() => setShowStdin((s) => !s)}
            title="Optional pre-filled batch stdin"
            aria-label="Toggle preset stdin input"
            className={`flex h-7 items-center gap-1 rounded-sm px-2 text-[11px] whitespace-nowrap transition-colors ${
              showStdin
                ? 'bg-[#094771] text-white'
                : 'text-[#cccccc] hover:bg-[#2a2d2e] hover:text-white'
            }`}
          >
            <Keyboard className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Preset</span>
          </button>

          {isRunning ? (
            <button
              type="button"
              onClick={onStopRun}
              title="Stop running program (Ctrl+C)"
              aria-label="Stop running program"
              className="flex h-7 w-7 items-center justify-center rounded-sm text-[#f48771] hover:bg-[#2a2d2e]"
            >
              <Square className="h-3 w-3 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onRunActive}
              title="Run active C file"
              aria-label="Run active C file"
              className="flex h-7 w-7 items-center justify-center rounded-sm text-[#4ec9b0] hover:bg-[#2a2d2e]"
            >
              <Play className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onPopOut}
            title="Open in external terminal window"
            aria-label="Open external terminal window"
            className="flex h-7 w-7 items-center justify-center rounded-sm text-[#cccccc] hover:bg-[#2a2d2e] hover:text-white"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onClear}
            title="Clear terminal"
            aria-label="Clear terminal"
            className="flex h-7 w-7 items-center justify-center rounded-sm text-[#cccccc] hover:bg-[#2a2d2e] hover:text-white"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleMaximize}
            title={isMaximized ? 'Restore terminal height' : 'Expand terminal'}
            aria-label={isMaximized ? 'Restore terminal height' : 'Expand terminal'}
            className="flex h-7 w-7 items-center justify-center rounded-sm text-[#cccccc] hover:bg-[#2a2d2e] hover:text-white"
          >
            {isMaximized ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Close terminal"
            aria-label="Close terminal"
            className="flex h-7 w-7 items-center justify-center rounded-sm text-[#cccccc] hover:bg-[#2a2d2e] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Optional pre-filled stdin drawer */}
      {showStdin && (
        <div className="flex shrink-0 items-center gap-2 border-b border-[#2b2b2b] bg-[#252526] px-3 py-1.5">
          <label htmlFor="terminal-stdin" className="text-[11px] font-mono text-[#858585] shrink-0">
            preset
          </label>
          <input
            id="terminal-stdin"
            type="text"
            value={stdinValue}
            onChange={(e) => onStdinChange(e.target.value)}
            placeholder="Optional values sent automatically at start..."
            className="h-7 flex-1 rounded-sm border border-[#3c3c3c] bg-[#1e1e1e] px-2 font-mono text-[12px] text-[#d4d4d4] placeholder-[#6a6a6a] outline-none focus:border-[#007acc]"
          />
        </div>
      )}

      {/* Output stream with live inline keyboard input */}
      <div
        ref={scrollRef}
        onClick={() => (isRunning ? liveInputRef.current?.focus() : commandInputRef.current?.focus())}
        className="flex-1 overflow-y-auto px-3 py-2 font-mono text-[12.5px] leading-[1.55] cursor-text"
      >
        {entries.length === 0 && !isRunning ? (
          <div className="text-[#858585]">
            Type <span className="text-[#d4d4d4]">run</span> to compile and execute the active file, or{' '}
            <span className="text-[#d4d4d4]">help</span> to view commands.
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
          <div className="flex items-center font-mono">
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

      {/* Interactive shell command prompt or running hint */}
      {isRunning ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[#2b2b2b] bg-[#1e1e1e] px-3 py-1.5 text-[11px] font-mono text-[#858585]">
          <span className="truncate">
            Running — type above and press <span className="text-[#e5e5e5]">Enter</span>
          </span>
          <button
            type="button"
            onClick={() => {
              const val = liveInput;
              setLiveInput('');
              onSendInput(val);
              liveInputRef.current?.focus();
            }}
            className="shrink-0 rounded-sm bg-[#007acc] px-2 py-0.5 text-[11px] font-sans text-white hover:bg-[#1f8ad2]"
          >
            Send
          </button>
        </div>
      ) : (
        <div className="flex shrink-0 items-center gap-2 border-t border-[#2b2b2b] bg-[#1e1e1e] px-3 py-1.5">
          <span className="font-mono text-[12.5px] font-semibold text-[#4ec9b0] select-none">$</span>
          <input
            ref={commandInputRef}
            type="text"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="run | gcc main.c | ls | cat main.c | clear | help"
            aria-label="Terminal command input"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            className="h-7 flex-1 bg-transparent font-mono text-[12.5px] text-[#d4d4d4] placeholder-[#6a6a6a] outline-none"
          />
        </div>
      )}
    </div>
  );
};
