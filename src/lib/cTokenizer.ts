export type TokenKind =
  | 'plain'
  | 'comment'
  | 'string'
  | 'number'
  | 'keyword'
  | 'control'
  | 'type'
  | 'preprocessor'
  | 'function'
  | 'operator';

export interface HighlightToken {
  kind: TokenKind;
  value: string;
}

const C_CONTROL_KEYWORDS = new Set([
  'if',
  'else',
  'for',
  'while',
  'do',
  'switch',
  'case',
  'default',
  'break',
  'continue',
  'return',
  'goto',
]);

const C_KEYWORDS = new Set([
  'auto',
  'const',
  'enum',
  'extern',
  'inline',
  'register',
  'restrict',
  'sizeof',
  'static',
  'struct',
  'typedef',
  'union',
  'volatile',
  'NULL',
  'true',
  'false',
]);

const C_TYPES = new Set([
  'void',
  'char',
  'short',
  'int',
  'long',
  'float',
  'double',
  'signed',
  'unsigned',
  'bool',
  'size_t',
  'ssize_t',
  'int8_t',
  'int16_t',
  'int32_t',
  'int64_t',
  'uint8_t',
  'uint16_t',
  'uint32_t',
  'uint64_t',
  'FILE',
]);

const RUST_CONTROL = new Set([
  'if',
  'else',
  'match',
  'for',
  'while',
  'loop',
  'break',
  'continue',
  'return',
  'async',
  'await',
]);

const RUST_KEYWORDS = new Set([
  'fn',
  'let',
  'mut',
  'pub',
  'use',
  'mod',
  'struct',
  'enum',
  'impl',
  'trait',
  'where',
  'const',
  'static',
  'type',
  'crate',
  'self',
  'Self',
  'super',
  'in',
  'as',
  'ref',
  'move',
  'unsafe',
  'true',
  'false',
]);

const RUST_TYPES = new Set([
  'i8',
  'i16',
  'i32',
  'i64',
  'isize',
  'u8',
  'u16',
  'u32',
  'u64',
  'usize',
  'f32',
  'f64',
  'bool',
  'char',
  'str',
  'String',
  'Vec',
  'Option',
  'Result',
  'Ok',
  'Err',
  'Some',
  'None',
  'Path',
  'PathBuf',
]);

export const TOKEN_CLASS_MAP: Record<TokenKind, string> = {
  plain: 'text-[#d4d4d4]',
  comment: 'text-[#6a9955] italic',
  string: 'text-[#ce9178]',
  number: 'text-[#b5cea8]',
  keyword: 'text-[#569cd6]',
  control: 'text-[#c586c0]',
  type: 'text-[#4ec9b0]',
  preprocessor: 'text-[#c586c0]',
  function: 'text-[#dcdcaa]',
  operator: 'text-[#d4d4d4]',
};

function isIdentStart(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isIdentChar(ch: string): boolean {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

export function tokenizeC(code: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  const len = code.length;
  let i = 0;

  while (i < len) {
    const ch = code[i];

    // Line comment
    if (ch === '/' && code[i + 1] === '/') {
      const end = code.indexOf('\n', i);
      const slice = end === -1 ? code.slice(i) : code.slice(i, end);
      tokens.push({ kind: 'comment', value: slice });
      i += slice.length;
      continue;
    }

    // Block comment
    if (ch === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      const slice = end === -1 ? code.slice(i) : code.slice(i, end + 2);
      tokens.push({ kind: 'comment', value: slice });
      i += slice.length;
      continue;
    }

    // Preprocessor directive at start of line
    if (ch === '#') {
      let lineStart = i - 1;
      while (lineStart >= 0 && (code[lineStart] === ' ' || code[lineStart] === '\t')) {
        lineStart--;
      }
      if (lineStart < 0 || code[lineStart] === '\n') {
        let j = i + 1;
        while (j < len && (code[j] === ' ' || code[j] === '\t')) j++;
        while (j < len && isIdentChar(code[j])) j++;
        tokens.push({ kind: 'preprocessor', value: code.slice(i, j) });
        i = j;

        // Highlight included header <stdio.h> cleanly as string color
        let k = j;
        while (k < len && (code[k] === ' ' || code[k] === '\t')) k++;
        if (k > j) {
          tokens.push({ kind: 'plain', value: code.slice(j, k) });
          i = k;
        }
        if (code[i] === '<') {
          const closeIdx = code.indexOf('>', i + 1);
          const nlIdx = code.indexOf('\n', i + 1);
          if (closeIdx !== -1 && (nlIdx === -1 || closeIdx < nlIdx)) {
            tokens.push({ kind: 'string', value: code.slice(i, closeIdx + 1) });
            i = closeIdx + 1;
          }
        }
        continue;
      }
    }

    // String or char literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < len) {
        if (code[j] === '\\' && j + 1 < len) {
          j += 2;
          continue;
        }
        if (code[j] === quote) {
          j++;
          break;
        }
        if (code[j] === '\n') break;
        j++;
      }
      tokens.push({ kind: 'string', value: code.slice(i, j) });
      i = j;
      continue;
    }

    // Numbers (decimal, hex, float)
    if (isDigit(ch) || (ch === '.' && i + 1 < len && isDigit(code[i + 1]))) {
      let j = i;
      if (ch === '0' && (code[i + 1] === 'x' || code[i + 1] === 'X')) {
        j += 2;
        while (j < len && /[0-9a-fA-F]/.test(code[j])) j++;
      } else {
        while (j < len && (isDigit(code[j]) || code[j] === '.')) j++;
        if (j < len && (code[j] === 'e' || code[j] === 'E')) {
          j++;
          if (j < len && (code[j] === '+' || code[j] === '-')) j++;
          while (j < len && isDigit(code[j])) j++;
        }
      }
      while (j < len && /[uUlLfF]/.test(code[j])) j++;
      tokens.push({ kind: 'number', value: code.slice(i, j) });
      i = j;
      continue;
    }

    // Identifiers, keywords, types, function names
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < len && isIdentChar(code[j])) j++;
      const word = code.slice(i, j);

      let kind: TokenKind = 'plain';
      if (C_CONTROL_KEYWORDS.has(word)) {
        kind = 'control';
      } else if (C_KEYWORDS.has(word)) {
        kind = 'keyword';
      } else if (C_TYPES.has(word)) {
        kind = 'type';
      } else {
        // Peek ahead for '(' ignoring spaces
        let k = j;
        while (k < len && (code[k] === ' ' || code[k] === '\t')) k++;
        if (code[k] === '(') {
          kind = 'function';
        }
      }
      tokens.push({ kind, value: word });
      i = j;
      continue;
    }

    // Accumulate contiguous plain punctuation / whitespace
    let j = i + 1;
    while (
      j < len &&
      !isIdentStart(code[j]) &&
      !isDigit(code[j]) &&
      code[j] !== '"' &&
      code[j] !== "'" &&
      code[j] !== '/' &&
      code[j] !== '#' &&
      code[j] !== '.'
    ) {
      j++;
    }
    tokens.push({ kind: 'plain', value: code.slice(i, j) });
    i = j;
  }

  return tokens;
}

export function tokenizeRust(code: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  const len = code.length;
  let i = 0;

  while (i < len) {
    const ch = code[i];
    if (ch === '/' && code[i + 1] === '/') {
      const end = code.indexOf('\n', i);
      const slice = end === -1 ? code.slice(i) : code.slice(i, end);
      tokens.push({ kind: 'comment', value: slice });
      i += slice.length;
      continue;
    }
    if (ch === '#') {
      const end = code.indexOf('\n', i);
      if (code[i + 1] === '[' || code[i + 1] === '!') {
        const close = code.indexOf(']', i);
        if (close !== -1 && (end === -1 || close < end)) {
          tokens.push({ kind: 'preprocessor', value: code.slice(i, close + 1) });
          i = close + 1;
          continue;
        }
      }
    }
    if (ch === '"') {
      let j = i + 1;
      while (j < len) {
        if (code[j] === '\\' && j + 1 < len) {
          j += 2;
          continue;
        }
        if (code[j] === '"') {
          j++;
          break;
        }
        j++;
      }
      tokens.push({ kind: 'string', value: code.slice(i, j) });
      i = j;
      continue;
    }
    if (isDigit(ch)) {
      let j = i + 1;
      while (j < len && (isDigit(code[j]) || code[j] === '.' || code[j] === '_')) j++;
      tokens.push({ kind: 'number', value: code.slice(i, j) });
      i = j;
      continue;
    }
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < len && isIdentChar(code[j])) j++;
      const word = code.slice(i, j);
      let kind: TokenKind = 'plain';
      if (RUST_CONTROL.has(word)) kind = 'control';
      else if (RUST_KEYWORDS.has(word)) kind = 'keyword';
      else if (RUST_TYPES.has(word)) kind = 'type';
      else if (code[j] === '(' || code[j] === '!') kind = 'function';
      tokens.push({ kind, value: word });
      i = j;
      continue;
    }
    let j = i + 1;
    while (j < len && !isIdentStart(code[j]) && !isDigit(code[j]) && code[j] !== '"' && code[j] !== '/' && code[j] !== '#') {
      j++;
    }
    tokens.push({ kind: 'plain', value: code.slice(i, j) });
    i = j;
  }

  return tokens;
}

export function tokenizeCode(code: string, filename: string): HighlightToken[] {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.rs')) return tokenizeRust(code);
  if (lower.endsWith('.c') || lower.endsWith('.h') || lower.endsWith('.cpp') || lower.endsWith('.hpp')) {
    return tokenizeC(code);
  }
  return [{ kind: 'plain', value: code }];
}
