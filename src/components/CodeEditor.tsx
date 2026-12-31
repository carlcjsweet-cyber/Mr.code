import React, { useMemo, useRef, useEffect, useImperativeHandle, forwardRef } from 'react';
import { tokenizeCode, TOKEN_CLASS_MAP } from '../lib/cTokenizer';

export interface CodeEditorHandle {
  insertAtCursor: (text: string, cursorOffset?: number) => void;
  focus: () => void;
  jumpToLine: (lineNumber: number) => void;
}

interface CodeEditorProps {
  value: string;
  filename: string;
  onChange: (nextValue: string) => void;
  onSave: () => void;
  onRun: () => void;
  onCursorChange: (line: number, column: number) => void;
  readOnly?: boolean;
}

const PAIRS: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
};

export const CodeEditor = forwardRef<CodeEditorHandle, CodeEditorProps>(function CodeEditor(
  { value, filename, onChange, onSave, onRun, onCursorChange, readOnly = false },
  ref,
) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const tokens = useMemo(() => tokenizeCode(value, filename), [value, filename]);
  const lineCount = useMemo(() => Math.max(1, value.split('\n').length), [value]);

  const updateCursorStats = (target: HTMLTextAreaElement) => {
    const start = target.selectionStart ?? 0;
    const before = target.value.slice(0, start);
    const lines = before.split('\n');
    const line = lines.length;
    const col = lines[lines.length - 1].length + 1;
    onCursorChange(line, col);
  };

  useImperativeHandle(ref, () => ({
    insertAtCursor(text: string, cursorOffset?: number) {
      const el = textareaRef.current;
      if (!el || readOnly) return;
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? start;
      const nextValue = el.value.slice(0, start) + text + el.value.slice(end);
      onChange(nextValue);

      const nextPos = cursorOffset !== undefined ? start + cursorOffset : start + text.length;
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(nextPos, nextPos);
        updateCursorStats(el);
      });
    },
    focus() {
      textareaRef.current?.focus();
    },
    jumpToLine(lineNumber: number) {
      const el = textareaRef.current;
      if (!el) return;
      const lines = el.value.split('\n');
      const clamped = Math.max(1, Math.min(lineNumber, lines.length));
      let offset = 0;
      for (let i = 0; i < clamped - 1; i++) {
        offset += lines[i].length + 1;
      }
      el.focus();
      el.setSelectionRange(offset, offset + (lines[clamped - 1]?.length ?? 0));
      const lineHeight = 21.6;
      const targetScrollTop = Math.max(0, (clamped - 4) * lineHeight);
      el.scrollTop = targetScrollTop;
      if (preRef.current) preRef.current.scrollTop = targetScrollTop;
      if (gutterRef.current) gutterRef.current.scrollTop = targetScrollTop;
      updateCursorStats(el);
    },
  }));

  useEffect(() => {
    const el = textareaRef.current;
    if (el) {
      updateCursorStats(el);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filename]);

  const handleScroll = () => {
    const el = textareaRef.current;
    if (!el) return;
    if (preRef.current) {
      preRef.current.scrollTop = el.scrollTop;
      preRef.current.scrollLeft = el.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = el.scrollTop;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const isMod = e.metaKey || e.ctrlKey;

    if (isMod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSave();
      return;
    }

    if (isMod && e.key === 'Enter') {
      e.preventDefault();
      onRun();
      return;
    }

    if (readOnly) return;

    const start = el.selectionStart;
    const end = el.selectionEnd;

    if (e.key === 'Tab') {
      e.preventDefault();
      const spaces = '    ';
      const nextValue = value.slice(0, start) + spaces + value.slice(end);
      onChange(nextValue);
      requestAnimationFrame(() => {
        el.setSelectionRange(start + spaces.length, start + spaces.length);
        updateCursorStats(el);
      });
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const before = value.slice(0, start);
      const after = value.slice(end);
      const lineStart = before.lastIndexOf('\n') + 1;
      const currentLine = before.slice(lineStart);
      const indentMatch = currentLine.match(/^[ \t]*/);
      let indent = indentMatch ? indentMatch[0] : '';
      const trimmedEnd = currentLine.trimEnd();
      const opensBlock = trimmedEnd.endsWith('{');
      const closesBlockImmediately = after.trimStart().startsWith('}');

      if (opensBlock) {
        const innerIndent = indent + '    ';
        if (closesBlockImmediately && after.startsWith('}')) {
          const insertion = `\n${innerIndent}\n${indent}`;
          onChange(before + insertion + after);
          const caret = start + 1 + innerIndent.length;
          requestAnimationFrame(() => {
            el.setSelectionRange(caret, caret);
            updateCursorStats(el);
          });
          return;
        }
        indent = innerIndent;
      }

      const insertion = `\n${indent}`;
      onChange(before + insertion + after);
      const caret = start + insertion.length;
      requestAnimationFrame(() => {
        el.setSelectionRange(caret, caret);
        updateCursorStats(el);
      });
      return;
    }

    // Auto-close brackets/quotes when nothing is selected
    if (start === end && PAIRS[e.key] && !isMod && !e.altKey) {
      const closing = PAIRS[e.key];
      const nextChar = value[start];
      if ((e.key === '"' || e.key === "'") && nextChar === e.key) {
        e.preventDefault();
        el.setSelectionRange(start + 1, start + 1);
        updateCursorStats(el);
        return;
      }
      e.preventDefault();
      const nextValue = value.slice(0, start) + e.key + closing + value.slice(end);
      onChange(nextValue);
      requestAnimationFrame(() => {
        el.setSelectionRange(start + 1, start + 1);
        updateCursorStats(el);
      });
      return;
    }

    // Skip over matching closing delimiter
    if (start === end && (e.key === ')' || e.key === ']' || e.key === '}') && value[start] === e.key) {
      e.preventDefault();
      el.setSelectionRange(start + 1, start + 1);
      updateCursorStats(el);
    }
  };

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-[#1e1e1e]">
      {/* Line number gutter */}
      <div
        ref={gutterRef}
        aria-hidden="true"
        className="code-layer shrink-0 select-none overflow-hidden bg-[#1e1e1e] py-3 pl-2 pr-3 text-right text-[#858585] tabular-nums border-r border-[#2b2b2b]"
        style={{ minWidth: `${Math.max(3, String(lineCount).length + 1)}ch` }}
      >
        {Array.from({ length: lineCount }, (_, idx) => (
          <div key={idx} className="leading-[1.6]">
            {idx + 1}
          </div>
        ))}
      </div>

      {/* Overlay syntax layer + transparent editable textarea */}
      <div className="relative flex-1 overflow-hidden">
        <pre
          ref={preRef}
          aria-hidden="true"
          className="code-layer pointer-events-none absolute inset-0 m-0 overflow-hidden px-4 py-3"
        >
          <code>
            {tokens.map((tok, i) => (
              <span key={i} className={TOKEN_CLASS_MAP[tok.kind]}>
                {tok.value}
              </span>
            ))}
            {value.endsWith('\n') ? ' ' : null}
          </code>
        </pre>

        <textarea
          ref={textareaRef}
          value={value}
          readOnly={readOnly}
          onChange={(e) => {
            onChange(e.target.value);
            updateCursorStats(e.currentTarget);
          }}
          onKeyDown={handleKeyDown}
          onScroll={handleScroll}
          onClick={(e) => updateCursorStats(e.currentTarget)}
          onKeyUp={(e) => updateCursorStats(e.currentTarget)}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          aria-label={`Code editor for ${filename}`}
          className="code-layer absolute inset-0 h-full w-full resize-none overflow-auto bg-transparent px-4 py-3 text-transparent caret-[#aeafad] outline-none"
        />
      </div>
    </div>
  );
});
