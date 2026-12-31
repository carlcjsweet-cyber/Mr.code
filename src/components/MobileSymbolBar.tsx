import React from 'react';

interface MobileSymbolBarProps {
  onInsert: (text: string, cursorOffset?: number) => void;
}

const SYMBOLS: Array<{ label: string; insert: string; offset?: number; ariaLabel: string }> = [
  { label: 'Tab', insert: '    ', ariaLabel: 'Insert tab indent' },
  { label: '{ }', insert: '{}', offset: 1, ariaLabel: 'Insert curly braces' },
  { label: '( )', insert: '()', offset: 1, ariaLabel: 'Insert parentheses' },
  { label: '[ ]', insert: '[]', offset: 1, ariaLabel: 'Insert square brackets' },
  { label: ';', insert: ';', ariaLabel: 'Insert semicolon' },
  { label: '*', insert: '*', ariaLabel: 'Insert pointer asterisk' },
  { label: '&', insert: '&', ariaLabel: 'Insert address-of ampersand' },
  { label: '->', insert: '->', ariaLabel: 'Insert pointer arrow operator' },
  { label: '#', insert: '#', ariaLabel: 'Insert preprocessor hash' },
  { label: '" "', insert: '""', offset: 1, ariaLabel: 'Insert double quotes' },
  { label: "' '", insert: "''", offset: 1, ariaLabel: 'Insert single quotes' },
  { label: '=', insert: ' = ', ariaLabel: 'Insert equals sign' },
  { label: '<', insert: '<', ariaLabel: 'Insert less than' },
  { label: '>', insert: '>', ariaLabel: 'Insert greater than' },
  { label: '\\n', insert: '\\n', ariaLabel: 'Insert newline escape' },
  { label: '+', insert: '+', ariaLabel: 'Insert plus' },
  { label: '-', insert: '-', ariaLabel: 'Insert minus' },
  { label: '/', insert: '/', ariaLabel: 'Insert slash' },
  { label: '%', insert: '%', ariaLabel: 'Insert percent' },
];

export const MobileSymbolBar: React.FC<MobileSymbolBarProps> = ({ onInsert }) => {
  return (
    <div
      className="no-scrollbar flex items-center gap-1 overflow-x-auto border-t border-[#3c3c3c] bg-[#252526] px-2 py-1"
      role="toolbar"
      aria-label="C coding symbols"
    >
      {SYMBOLS.map((sym) => (
        <button
          key={sym.label}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsert(sym.insert, sym.offset)}
          aria-label={sym.ariaLabel}
          className="flex h-9 min-w-[40px] shrink-0 items-center justify-center rounded-sm border border-[#3c3c3c] bg-[#2d2d2d] px-2.5 font-mono text-[13px] font-medium text-[#d4d4d4] whitespace-nowrap transition-colors hover:bg-[#3a3d41] active:bg-[#094771] active:text-white"
        >
          {sym.label}
        </button>
      ))}
    </div>
  );
};
