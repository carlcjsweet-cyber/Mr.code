import React, { useEffect, useRef, useState } from 'react';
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
  onClear: () => void;
  onRunActive: () => void;
  onDock: () => void;
  onClose: () => void;
}

const ENTRY_STYLE: Record<TerminalEntry['kind'], string> = {
  command: 'text-[#569cd6] font-medium',
  stdout: 'text-[#e5e5e5]',
  stderr: 'text-[#f48771]',
  info: 'text-[#4ec9b0]',
  warning: 'text-[#cca700]',
  exit: 'text-[#858585]',
};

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
  onClear,
  onRunActive,
  onDock,
  onClose,
}) => {
  const [commandInput, setCommandInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [showStdin, setShowStdin] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fontSize, setFontSize] = useState(14);
  const [copied, setCopied] = useState(false);

  // Desktop floating window geometry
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

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [entries, isRunning]);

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

  const engineLabel =
    activeEngine === 'checking'
      ? 'Checking compiler'
      : activeEngine === 'interpreter'
        ? 'C Interpreter'
        : activeEngine.toUpperCase();

  return (
    <div className="pointer-events-none fixed inset-0 z-[60]">
      {/* Subtle scrim on mobile or desktop fullscreen */}
      <div
        className={`pointer-events-auto fixed inset-0 bg-black/75 ${
          isFullscreen ? 'block' : 'md:hidden block'
        }`}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* External Terminal Window container */}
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
            <button
              type="button"
              onClick={onRunActive}
              disabled={isRunning || !activeFileName}
              className="flex h-8 md:h-7 items-center gap-1.5 rounded-sm bg-[#007acc] px-3 text-[12px] font-medium text-white whitespace-nowrap hover:bg-[#1f8ad2] disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>Run</span>
            </button>

            <button
              type="button"
              onClick={() => setShowStdin((s) => !s)}
              className={`flex h-8 md:h-7 items-center gap-1 rounded-sm border px-2.5 text-[11.5px] whitespace-nowrap transition-colors ${
                showStdin
                  ? 'border-[#007acc] bg-[#094771] text-white'
                  : 'border-[#3c3c3c] bg-[#252526] text-[#cccccc] hover:text-white'
              }`}
            >
              <Keyboard className="h-3.5 w-3.5" />
              <span>Input</span>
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

        {/* Optional stdin input bar */}
        {showStdin && (
          <div className="flex shrink-0 items-center gap-2 border-b border-[#2b2b2b] bg-[#252526] px-3 py-2">
            <label
              htmlFor="external-terminal-stdin"
              className="font-mono text-[12px] text-[#858585] shrink-0"
            >
              stdin
            </label>
            <input
              id="external-terminal-stdin"
              type="text"
              value={stdinValue}
              onChange={(e) => onStdinChange(e.target.value)}
              placeholder="Space-separated values for scanf()..."
              className="h-8 flex-1 rounded-sm border border-[#3c3c3c] bg-[#141414] px-2.5 font-mono text-[12.5px] text-[#e5e5e5] placeholder-[#6a6a6a] outline-none focus:border-[#007acc]"
            />
          </div>
        )}

        {/* Console Output Stream */}
        <div
          ref={scrollRef}
          onClick={() => inputRef.current?.focus()}
          className="flex-1 overflow-y-auto px-4 py-3 font-mono leading-[1.6] bg-[#141414]"
          style={{ fontSize: `${fontSize}px` }}
        >
          {entries.length === 0 ? (
            <div className="text-[#858585]">
              Ready. Tap <span className="text-[#e5e5e5]">Run</span> to execute your C program in this window.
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
            <div className="mt-1.5 text-[#4ec9b0]">Compiling and executing program...</div>
          )}
        </div>

        {/* Interactive Shell Prompt */}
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
