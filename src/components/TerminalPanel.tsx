import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Play, Trash2, X, Keyboard } from 'lucide-react';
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
  info: 'text-[#4ec9b0]',
  warning: 'text-[#cca700]',
  exit: 'text-[#858585]',
};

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
  onClear,
  onRunActive,
  onPopOut,
  onClose,
  isMaximized,
  onToggleMaximize,
}) => {
  const [commandInput, setCommandInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [showStdin, setShowStdin] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [entries, isRunning]);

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
            title="Toggle program input (stdin)"
            aria-label="Toggle stdin input"
            className={`flex h-7 items-center gap-1 rounded-sm px-2 text-[11px] whitespace-nowrap transition-colors ${
              showStdin
                ? 'bg-[#094771] text-white'
                : 'text-[#cccccc] hover:bg-[#2a2d2e] hover:text-white'
            }`}
          >
            <Keyboard className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Input</span>
          </button>

          <button
            type="button"
            onClick={onRunActive}
            disabled={isRunning}
            title="Run active C file"
            aria-label="Run active C file"
            className="flex h-7 w-7 items-center justify-center rounded-sm text-[#4ec9b0] hover:bg-[#2a2d2e] disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
          </button>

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

      {/* Optional stdin drawer for scanf programs */}
      {showStdin && (
        <div className="flex shrink-0 items-center gap-2 border-b border-[#2b2b2b] bg-[#252526] px-3 py-1.5">
          <label htmlFor="terminal-stdin" className="text-[11px] font-mono text-[#858585] shrink-0">
            stdin
          </label>
          <input
            id="terminal-stdin"
            type="text"
            value={stdinValue}
            onChange={(e) => onStdinChange(e.target.value)}
            placeholder="Values sent to scanf / getchar before run..."
            className="h-7 flex-1 rounded-sm border border-[#3c3c3c] bg-[#1e1e1e] px-2 font-mono text-[12px] text-[#d4d4d4] placeholder-[#6a6a6a] outline-none focus:border-[#007acc]"
          />
        </div>
      )}

      {/* Output stream */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-3 py-2 font-mono text-[12.5px] leading-[1.55]"
      >
        {entries.length === 0 ? (
          <div className="text-[#858585]">
            Type <span className="text-[#d4d4d4]">run</span> to compile and execute the active file, or{' '}
            <span className="text-[#d4d4d4]">help</span> to view commands.
          </div>
        ) : (
          entries.map((entry) => (
            <pre
              key={entry.id}
              className={`m-0 whitespace-pre-wrap break-words font-mono ${ENTRY_STYLE[entry.kind]}`}
            >
              {entry.text}
            </pre>
          ))
        )}
        {isRunning && (
          <div className="mt-1 text-[12px] text-[#858585]">Compiling and running...</div>
        )}
      </div>

      {/* Interactive shell command prompt */}
      <div className="flex shrink-0 items-center gap-2 border-t border-[#2b2b2b] bg-[#1e1e1e] px-3 py-1.5">
        <span className="font-mono text-[12.5px] font-semibold text-[#4ec9b0] select-none">$</span>
        <input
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
    </div>
  );
};
