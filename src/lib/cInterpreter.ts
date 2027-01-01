import { RunResultPayload } from '../types';

type Value = number | string | number[];

interface Tok {
  type: 'id' | 'num' | 'str' | 'char' | 'op' | 'punct' | 'eof';
  value: string;
  line: number;
}

interface ParamDef {
  name: string;
  isFloat: boolean;
}

interface FuncDef {
  name: string;
  params: ParamDef[];
  bodyStart: number;
}

interface VarEntry {
  value: Value;
  isFloat: boolean;
  isArray: boolean;
}

interface ReturnSignal {
  __signal: 'return';
  value: Value;
}

interface BreakSignal {
  __signal: 'break';
}

interface ContinueSignal {
  __signal: 'continue';
}

type Signal = ReturnSignal | BreakSignal | ContinueSignal | null;

const TYPE_NAMES = new Set([
  'int',
  'long',
  'short',
  'char',
  'float',
  'double',
  'void',
  'unsigned',
  'signed',
  'const',
  'static',
  'inline',
  'bool',
  'size_t',
]);

const MAX_STEPS = 50000;

function stripCommentsAndPreprocess(source: string): string {
  const macros = new Map<string, string>();
  let out = '';
  let i = 0;
  const len = source.length;

  while (i < len) {
    if (source[i] === '/' && source[i + 1] === '/') {
      while (i < len && source[i] !== '\n') i++;
      continue;
    }
    if (source[i] === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }
    if (source[i] === '#') {
      let lineStart = i - 1;
      while (lineStart >= 0 && (source[lineStart] === ' ' || source[lineStart] === '\t')) lineStart--;
      if (lineStart < 0 || source[lineStart] === '\n') {
        const end = source.indexOf('\n', i);
        const line = (end === -1 ? source.slice(i) : source.slice(i, end)).trim();
        const defineMatch = line.match(/^#\s*define\s+([A-Za-z_]\w*)\s+(.+)$/);
        if (defineMatch) {
          macros.set(defineMatch[1], defineMatch[2].trim());
        }
        out += '\n';
        i = end === -1 ? len : end + 1;
        continue;
      }
    }
    out += source[i];
    i++;
  }

  // Apply simple object-like macros outside string literals
  if (macros.size > 0) {
    const parts = out.split(/("(?:\\.|[^"\\])*")/g);
    for (let p = 0; p < parts.length; p += 2) {
      let chunk = parts[p];
      for (const [name, replacement] of macros.entries()) {
        chunk = chunk.replace(new RegExp(`\\b${name}\\b`, 'g'), replacement);
      }
      parts[p] = chunk;
    }
    out = parts.join('');
  }

  return out;
}

function unescapeCString(raw: string): string {
  return raw.replace(/\\(n|t|r|\\|"|'|0)/g, (_m, ch) => {
    if (ch === 'n') return '\n';
    if (ch === 't') return '\t';
    if (ch === 'r') return '\r';
    if (ch === '0') return '\0';
    return ch;
  });
}

function lex(source: string): Tok[] {
  const tokens: Tok[] = [];
  let i = 0;
  let line = 1;
  const len = source.length;
  const twoCharOps = new Set(['==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '<<', '>>', '->']);

  while (i < len) {
    const ch = source[i];
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      continue;
    }
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      let val = '';
      while (j < len && source[j] !== '"') {
        if (source[j] === '\\' && j + 1 < len) {
          val += source[j] + source[j + 1];
          j += 2;
        } else {
          val += source[j];
          j++;
        }
      }
      tokens.push({ type: 'str', value: unescapeCString(val), line });
      i = j + 1;
      continue;
    }
    if (ch === "'") {
      let j = i + 1;
      let raw = '';
      while (j < len && source[j] !== "'") {
        if (source[j] === '\\' && j + 1 < len) {
          raw += source[j] + source[j + 1];
          j += 2;
        } else {
          raw += source[j];
          j++;
        }
      }
      const unescaped = unescapeCString(raw);
      tokens.push({ type: 'char', value: String(unescaped.charCodeAt(0) || 0), line });
      i = j + 1;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || (ch === '.' && source[i + 1] >= '0' && source[i + 1] <= '9')) {
      let j = i;
      if (ch === '0' && (source[i + 1] === 'x' || source[i + 1] === 'X')) {
        j += 2;
        while (j < len && /[0-9a-fA-F]/.test(source[j])) j++;
        tokens.push({ type: 'num', value: String(parseInt(source.slice(i, j), 16)), line });
        i = j;
        continue;
      }
      while (j < len && /[0-9.]/.test(source[j])) j++;
      const numStr = source.slice(i, j);
      while (j < len && /[uUlLfF]/.test(source[j])) j++;
      tokens.push({ type: 'num', value: numStr, line });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[A-Za-z0-9_]/.test(source[j])) j++;
      tokens.push({ type: 'id', value: source.slice(i, j), line });
      i = j;
      continue;
    }
    const two = source.slice(i, i + 2);
    if (twoCharOps.has(two)) {
      tokens.push({ type: 'op', value: two, line });
      i += 2;
      continue;
    }
    if ('+-*/%=<>!&|^~?:'.includes(ch)) {
      tokens.push({ type: 'op', value: ch, line });
      i++;
      continue;
    }
    if ('(){}[],;.'.includes(ch)) {
      tokens.push({ type: 'punct', value: ch, line });
      i++;
      continue;
    }
    i++;
  }

  tokens.push({ type: 'eof', value: '', line });
  return tokens;
}

function formatPrintf(fmt: string, args: Value[]): string {
  let argIdx = 0;
  return fmt.replace(/%(-)?(\d+)?(?:\.(\d+))?(ld|lu|lf|d|i|u|f|c|s|x|X|o|%)/g, (_m, leftAlign, widthStr, precStr, spec) => {
    if (spec === '%') return '%';
    const rawVal = args[argIdx++];
    let formatted = '';

    if (spec === 's') {
      formatted = typeof rawVal === 'string' ? rawVal : '';
    } else if (spec === 'c') {
      formatted = typeof rawVal === 'number' ? String.fromCharCode(rawVal) : String(rawVal ?? '');
    } else if (spec === 'f' || spec === 'lf') {
      const n = Number(rawVal ?? 0);
      const prec = precStr !== undefined ? Number(precStr) : 6;
      formatted = n.toFixed(prec);
    } else if (spec === 'x') {
      formatted = Math.trunc(Number(rawVal ?? 0)).toString(16);
    } else if (spec === 'X') {
      formatted = Math.trunc(Number(rawVal ?? 0)).toString(16).toUpperCase();
    } else if (spec === 'o') {
      formatted = Math.trunc(Number(rawVal ?? 0)).toString(8);
    } else if (spec === 'u' || spec === 'lu') {
      formatted = String((Math.trunc(Number(rawVal ?? 0)) >>> 0));
    } else {
      formatted = String(Math.trunc(Number(rawVal ?? 0)));
    }

    if (widthStr !== undefined) {
      const width = Number(widthStr);
      if (formatted.length < width) {
        const pad = ' '.repeat(width - formatted.length);
        formatted = leftAlign ? formatted + pad : pad + formatted;
      }
    }
    return formatted;
  });
}

export function runCInterpreter(source: string, stdinData = ''): RunResultPayload {
  const start = performance.now();
  const stdout: string[] = [];
  const stderr: string[] = [];
  let steps = 0;

  const cleaned = stripCommentsAndPreprocess(source);
  const tokens = lex(cleaned);
  let pos = 0;

  const funcs = new Map<string, FuncDef>();
  const globalScope = new Map<string, VarEntry>();
  const stdinTokens = stdinData.trim().length > 0 ? stdinData.trim().split(/\s+/) : [];
  let stdinPtr = 0;

  const peek = (offset = 0): Tok => tokens[Math.min(pos + offset, tokens.length - 1)];
  const next = (): Tok => tokens[Math.min(pos++, tokens.length - 1)];
  const tick = () => {
    steps++;
    if (steps > MAX_STEPS) {
      throw new Error('Execution limit reached (possible infinite loop).');
    }
  };

  const isTypeStart = (tok: Tok): boolean => tok.type === 'id' && TYPE_NAMES.has(tok.value);

  const skipBlock = (open = '{', close = '}') => {
    if (peek().value !== open) return;
    let depth = 0;
    while (peek().type !== 'eof') {
      const t = next();
      if (t.value === open) depth++;
      else if (t.value === close) {
        depth--;
        if (depth === 0) return;
      }
    }
  };

  const lookupVar = (scopes: Map<string, VarEntry>[], name: string): VarEntry | undefined => {
    for (let s = scopes.length - 1; s >= 0; s--) {
      const found = scopes[s].get(name);
      if (found) return found;
    }
    return undefined;
  };

  const toNum = (v: Value): number => (typeof v === 'number' ? v : 0);

  const parseType = (): { isFloat: boolean; isPointer: boolean } => {
    let isFloat = false;
    let isPointer = false;
    while (isTypeStart(peek())) {
      const t = next().value;
      if (t === 'float' || t === 'double') isFloat = true;
    }
    while (peek().value === '*') {
      isPointer = true;
      next();
    }
    return { isFloat, isPointer };
  };

  const evalPrimary = (scopes: Map<string, VarEntry>[]): Value => {
    tick();
    const tok = peek();

    if (tok.value === '(') {
      next();
      const val = evalExpr(scopes);
      if (peek().value === ')') next();
      return val;
    }

    if (tok.type === 'num') {
      next();
      return Number(tok.value);
    }

    if (tok.type === 'char') {
      next();
      return Number(tok.value);
    }

    if (tok.type === 'str') {
      next();
      return tok.value;
    }

    if (tok.type === 'id') {
      next();
      const name = tok.value;

      if (name === 'true') return 1;
      if (name === 'false' || name === 'NULL') return 0;

      // Function call
      if (peek().value === '(') {
        next();
        const args: Value[] = [];
        while (peek().value !== ')' && peek().type !== 'eof') {
          args.push(evalExpr(scopes));
          if (peek().value === ',') next();
          else break;
        }
        if (peek().value === ')') next();
        return callFunction(name, args);
      }

      // Array access
      if (peek().value === '[') {
        next();
        const idx = Math.trunc(toNum(evalExpr(scopes)));
        if (peek().value === ']') next();
        const entry = lookupVar(scopes, name);
        if (entry && Array.isArray(entry.value)) {
          return entry.value[idx] ?? 0;
        }
        return 0;
      }

      // Postfix ++ / --
      const entry = lookupVar(scopes, name);
      if (!entry) return 0;
      const cur = entry.value;
      if (peek().value === '++') {
        next();
        entry.value = toNum(cur) + 1;
        return cur;
      }
      if (peek().value === '--') {
        next();
        entry.value = toNum(cur) - 1;
        return cur;
      }
      return cur;
    }

    if (tok.type !== 'eof') next();
    return 0;
  };

  const evalUnary = (scopes: Map<string, VarEntry>[]): Value => {
    const tok = peek();
    if (tok.value === '+' || tok.value === '-' || tok.value === '!' || tok.value === '~') {
      next();
      const v = toNum(evalUnary(scopes));
      if (tok.value === '-') return -v;
      if (tok.value === '!') return v === 0 ? 1 : 0;
      if (tok.value === '~') return ~Math.trunc(v);
      return v;
    }
    if (tok.value === '++' || tok.value === '--') {
      next();
      const target = peek();
      if (target.type === 'id') {
        next();
        const entry = lookupVar(scopes, target.value);
        if (entry) {
          const nextVal = toNum(entry.value) + (tok.value === '++' ? 1 : -1);
          entry.value = nextVal;
          return nextVal;
        }
      }
      return 0;
    }
    // Simple pointer/address pass-through notice for unsupported complex pointers
    if (tok.value === '&' || tok.value === '*') {
      next();
      return evalUnary(scopes);
    }
    return evalPrimary(scopes);
  };

  const evalMul = (scopes: Map<string, VarEntry>[]): Value => {
    let left = evalUnary(scopes);
    while (peek().value === '*' || peek().value === '/' || peek().value === '%') {
      const op = next().value;
      const right = toNum(evalUnary(scopes));
      const l = toNum(left);
      if (op === '*') left = l * right;
      else if (op === '/') {
        if (right === 0) throw new Error('Runtime error: division by zero.');
        left = Number.isInteger(l) && Number.isInteger(right) ? Math.trunc(l / right) : l / right;
      } else {
        if (right === 0) throw new Error('Runtime error: modulo by zero.');
        left = Math.trunc(l) % Math.trunc(right);
      }
    }
    return left;
  };

  const evalAdd = (scopes: Map<string, VarEntry>[]): Value => {
    let left = evalMul(scopes);
    while (peek().value === '+' || peek().value === '-') {
      const op = next().value;
      const right = toNum(evalMul(scopes));
      left = op === '+' ? toNum(left) + right : toNum(left) - right;
    }
    return left;
  };

  const evalRel = (scopes: Map<string, VarEntry>[]): Value => {
    let left = evalAdd(scopes);
    while (['<', '<=', '>', '>='].includes(peek().value)) {
      const op = next().value;
      const r = toNum(evalAdd(scopes));
      const l = toNum(left);
      if (op === '<') left = l < r ? 1 : 0;
      else if (op === '<=') left = l <= r ? 1 : 0;
      else if (op === '>') left = l > r ? 1 : 0;
      else left = l >= r ? 1 : 0;
    }
    return left;
  };

  const evalEq = (scopes: Map<string, VarEntry>[]): Value => {
    let left = evalRel(scopes);
    while (peek().value === '==' || peek().value === '!=') {
      const op = next().value;
      const r = evalRel(scopes);
      left = op === '==' ? (left === r ? 1 : 0) : left !== r ? 1 : 0;
    }
    return left;
  };

  const evalLogAnd = (scopes: Map<string, VarEntry>[]): Value => {
    let left = evalEq(scopes);
    while (peek().value === '&&') {
      next();
      const r = evalEq(scopes);
      left = toNum(left) !== 0 && toNum(r) !== 0 ? 1 : 0;
    }
    return left;
  };

  const evalLogOr = (scopes: Map<string, VarEntry>[]): Value => {
    let left = evalLogAnd(scopes);
    while (peek().value === '||') {
      next();
      const r = evalLogAnd(scopes);
      left = toNum(left) !== 0 || toNum(r) !== 0 ? 1 : 0;
    }
    return left;
  };

  const evalAssign = (scopes: Map<string, VarEntry>[]): Value => {
    // Check variable assignment or array element assignment
    const t0 = peek(0);
    const t1 = peek(1);
    const assignOps = new Set(['=', '+=', '-=', '*=', '/=', '%=']);

    if (t0.type === 'id' && assignOps.has(t1.value)) {
      const name = next().value;
      const op = next().value;
      const rhs = evalAssign(scopes);
      const entry = lookupVar(scopes, name);
      if (entry) {
        let val = toNum(entry.value);
        const r = toNum(rhs);
        if (op === '=') val = r;
        else if (op === '+=') val += r;
        else if (op === '-=') val -= r;
        else if (op === '*=') val *= r;
        else if (op === '/=') val = entry.isFloat ? val / r : Math.trunc(val / r);
        else if (op === '%=') val = Math.trunc(val) % Math.trunc(r);
        entry.value = entry.isFloat ? val : Math.trunc(val);
        return entry.value;
      }
      return rhs;
    }

    if (t0.type === 'id' && t1.value === '[') {
      const savedPos = pos;
      const name = next().value;
      next(); // '['
      const idx = Math.trunc(toNum(evalExpr(scopes)));
      if (peek().value === ']') {
        next();
        if (assignOps.has(peek().value)) {
          const op = next().value;
          const rhs = toNum(evalAssign(scopes));
          const entry = lookupVar(scopes, name);
          if (entry && Array.isArray(entry.value)) {
            let cur = entry.value[idx] ?? 0;
            if (op === '=') cur = rhs;
            else if (op === '+=') cur += rhs;
            else if (op === '-=') cur -= rhs;
            else if (op === '*=') cur *= rhs;
            else if (op === '/=') cur = Math.trunc(cur / rhs);
            else if (op === '%=') cur = Math.trunc(cur) % Math.trunc(rhs);
            entry.value[idx] = entry.isFloat ? cur : Math.trunc(cur);
            return entry.value[idx];
          }
          return rhs;
        }
      }
      pos = savedPos;
    }

    const cond = evalLogOr(scopes);
    if (peek().value === '?') {
      next();
      const whenTrue = evalExpr(scopes);
      if (peek().value === ':') next();
      const whenFalse = evalAssign(scopes);
      return toNum(cond) !== 0 ? whenTrue : whenFalse;
    }
    return cond;
  };

  const evalExpr = (scopes: Map<string, VarEntry>[]): Value => evalAssign(scopes);

  const execDeclaration = (scopes: Map<string, VarEntry>[]) => {
    const { isFloat } = parseType();
    while (peek().type === 'id') {
      const name = next().value;
      let isArray = false;
      let arrLen = 0;

      if (peek().value === '[') {
        isArray = true;
        next();
        if (peek().value !== ']') {
          arrLen = Math.max(0, Math.trunc(toNum(evalExpr(scopes))));
        }
        if (peek().value === ']') next();
      }

      let value: Value = isArray ? new Array(arrLen).fill(0) : 0;

      if (peek().value === '=') {
        next();
        if (isArray && peek().value === '{') {
          next();
          const vals: number[] = [];
          while (peek().value !== '}' && peek().type !== 'eof') {
            vals.push(toNum(evalExpr(scopes)));
            if (peek().value === ',') next();
            else break;
          }
          if (peek().value === '}') next();
          const targetLen = Math.max(arrLen, vals.length);
          const arr = new Array(targetLen).fill(0);
          for (let k = 0; k < vals.length; k++) arr[k] = vals[k];
          value = arr;
        } else {
          const rhs = evalExpr(scopes);
          value = typeof rhs === 'number' ? (isFloat ? rhs : Math.trunc(rhs)) : rhs;
        }
      }

      scopes[scopes.length - 1].set(name, { value, isFloat, isArray });

      if (peek().value === ',') {
        next();
        while (peek().value === '*') next();
      } else {
        break;
      }
    }
    if (peek().value === ';') next();
  };

  const execStmt = (scopes: Map<string, VarEntry>[]): Signal => {
    tick();
    const tok = peek();
    if (tok.type === 'eof' || tok.value === '}') return null;

    if (tok.value === ';') {
      next();
      return null;
    }

    if (tok.value === '{') {
      next();
      const blockScope = new Map<string, VarEntry>();
      scopes.push(blockScope);
      let sig: Signal = null;
      while (peek().value !== '}' && peek().type !== 'eof') {
        sig = execStmt(scopes);
        if (sig) break;
      }
      scopes.pop();
      if (sig) {
        // Seek closing brace safely
        let depth = 1;
        while (depth > 0 && peek().type !== 'eof') {
          const t = next();
          if (t.value === '{') depth++;
          else if (t.value === '}') depth--;
        }
      } else if (peek().value === '}') {
        next();
      }
      return sig;
    }

    if (tok.type === 'id' && tok.value === 'return') {
      next();
      let val: Value = 0;
      if (peek().value !== ';') {
        val = evalExpr(scopes);
      }
      if (peek().value === ';') next();
      return { __signal: 'return', value: val };
    }

    if (tok.type === 'id' && tok.value === 'break') {
      next();
      if (peek().value === ';') next();
      return { __signal: 'break' };
    }

    if (tok.type === 'id' && tok.value === 'continue') {
      next();
      if (peek().value === ';') next();
      return { __signal: 'continue' };
    }

    if (tok.type === 'id' && tok.value === 'if') {
      next();
      if (peek().value === '(') next();
      const cond = toNum(evalExpr(scopes));
      if (peek().value === ')') next();
      const thenPos = pos;
      if (cond !== 0) {
        const sig = execStmt(scopes);
        if (peek().type === 'id' && peek().value === 'else') {
          next();
          skipStmt();
        }
        return sig;
      } else {
        pos = thenPos;
        skipStmt();
        if (peek().type === 'id' && peek().value === 'else') {
          next();
          return execStmt(scopes);
        }
      }
      return null;
    }

    if (tok.type === 'id' && tok.value === 'while') {
      next();
      if (peek().value === '(') next();
      const condPos = pos;
      evalExpr(scopes);
      if (peek().value === ')') next();
      const bodyPos = pos;

      while (true) {
        tick();
        pos = condPos;
        const c = toNum(evalExpr(scopes));
        if (peek().value === ')') next();
        if (c === 0) {
          pos = bodyPos;
          skipStmt();
          break;
        }
        pos = bodyPos;
        const sig = execStmt(scopes);
        if (sig?.__signal === 'return') return sig;
        if (sig?.__signal === 'break') {
          pos = bodyPos;
          skipStmt();
          break;
        }
      }
      return null;
    }

    if (tok.type === 'id' && tok.value === 'for') {
      next();
      if (peek().value === '(') next();
      const loopScope = new Map<string, VarEntry>();
      scopes.push(loopScope);

      if (peek().value !== ';') {
        if (isTypeStart(peek())) execDeclaration(scopes);
        else {
          evalExpr(scopes);
          if (peek().value === ';') next();
        }
      } else {
        next();
      }

      const condPos = pos;
      if (peek().value !== ';') {
        while (peek().value !== ';' && peek().type !== 'eof') next();
      }
      if (peek().value === ';') next();

      const incPos = pos;
      let parenDepth = 0;
      while (peek().type !== 'eof') {
        if (peek().value === '(') parenDepth++;
        else if (peek().value === ')') {
          if (parenDepth === 0) break;
          parenDepth--;
        }
        next();
      }
      if (peek().value === ')') next();
      const bodyPos = pos;

      while (true) {
        tick();
        pos = condPos;
        let condVal = 1;
        if (peek().value !== ';') {
          condVal = toNum(evalExpr(scopes));
        }
        if (condVal === 0) {
          pos = bodyPos;
          skipStmt();
          break;
        }
        pos = bodyPos;
        const sig = execStmt(scopes);
        if (sig?.__signal === 'return') {
          scopes.pop();
          return sig;
        }
        if (sig?.__signal === 'break') {
          pos = bodyPos;
          skipStmt();
          break;
        }
        pos = incPos;
        if (peek().value !== ')') {
          evalExpr(scopes);
        }
      }
      scopes.pop();
      return null;
    }

    if (isTypeStart(tok)) {
      execDeclaration(scopes);
      return null;
    }

    // Handle scanf specially to bind input variables
    if (tok.type === 'id' && tok.value === 'scanf' && peek(1).value === '(') {
      next();
      next(); // '('
      if (peek().type === 'str') next(); // format string
      while (peek().value === ',') {
        next();
        if (peek().value === '&') next();
        if (peek().type === 'id') {
          const targetName = next().value;
          const rawIn = stdinTokens[stdinPtr++] ?? '0';
          const entry = lookupVar(scopes, targetName);
          if (entry) {
            entry.value = entry.isFloat ? parseFloat(rawIn) || 0 : parseInt(rawIn, 10) || 0;
          }
        }
      }
      if (peek().value === ')') next();
      if (peek().value === ';') next();
      return null;
    }

    evalExpr(scopes);
    if (peek().value === ';') next();
    return null;
  };

  const skipStmt = () => {
    const tok = peek();
    if (tok.value === '{') {
      skipBlock('{', '}');
      return;
    }
    if (tok.value === 'if') {
      next();
      skipBlock('(', ')');
      skipStmt();
      if (peek().value === 'else') {
        next();
        skipStmt();
      }
      return;
    }
    if (tok.value === 'for' || tok.value === 'while') {
      next();
      skipBlock('(', ')');
      skipStmt();
      return;
    }
    while (peek().value !== ';' && peek().type !== 'eof') {
      if (peek().value === '{') skipBlock('{', '}');
      else next();
    }
    if (peek().value === ';') next();
  };

  const callFunction = (name: string, args: Value[]): Value => {
    if (name === 'printf') {
      const fmt = typeof args[0] === 'string' ? args[0] : String(args[0] ?? '');
      stdout.push(formatPrintf(fmt, args.slice(1)));
      return 0;
    }
    if (name === 'puts') {
      stdout.push(`${String(args[0] ?? '')}\n`);
      return 0;
    }
    if (name === 'putchar') {
      stdout.push(String.fromCharCode(Math.trunc(toNum(args[0] ?? 0))));
      return 0;
    }
    if (name === 'abs') return Math.abs(Math.trunc(toNum(args[0] ?? 0)));
    if (name === 'sqrt') return Math.sqrt(toNum(args[0] ?? 0));
    if (name === 'pow') return Math.pow(toNum(args[0] ?? 0), toNum(args[1] ?? 0));
    if (name === 'floor') return Math.floor(toNum(args[0] ?? 0));
    if (name === 'ceil') return Math.ceil(toNum(args[0] ?? 0));
    if (name === 'strlen') return typeof args[0] === 'string' ? args[0].length : 0;

    const fn = funcs.get(name);
    if (!fn) {
      throw new Error(`Interpreter fallback does not support "${name}()" (use GCC server mode).`);
    }

    const savedPos = pos;
    const fnScope = new Map<string, VarEntry>();
    fn.params.forEach((p, idx) => {
      const v = args[idx] ?? 0;
      fnScope.set(p.name, { value: v, isFloat: p.isFloat, isArray: false });
    });

    pos = fn.bodyStart;
    const sig = execStmt([globalScope, fnScope]);
    pos = savedPos;

    if (sig && sig.__signal === 'return') return sig.value;
    return 0;
  };

  try {
    // Parse top-level declarations & functions
    while (peek().type !== 'eof') {
      if (isTypeStart(peek())) {
        const saved = pos;
        const { isFloat } = parseType();
        if (peek().type === 'id') {
          const name = next().value;
          if (peek().value === '(') {
            next();
            const params: ParamDef[] = [];
            while (peek().value !== ')' && peek().type !== 'eof') {
              if (peek().value === 'void' && peek(1).value === ')') {
                next();
                break;
              }
              const pType = parseType();
              if (peek().type === 'id') {
                params.push({ name: next().value, isFloat: pType.isFloat });
              }
              if (peek().value === ',') next();
              else break;
            }
            if (peek().value === ')') next();
            if (peek().value === '{') {
              const bodyStart = pos;
              funcs.set(name, { name, params, bodyStart });
              skipBlock('{', '}');
              continue;
            } else if (peek().value === ';') {
              next();
              continue;
            }
          } else {
            pos = saved;
            void isFloat;
            execDeclaration([globalScope]);
            continue;
          }
        }
      }
      next();
    }

    if (!funcs.has('main')) {
      return {
        ok: true,
        engine: 'interpreter',
        compiled: false,
        compileError: 'error: no main() function found in active file.',
        compileWarnings: '',
        stdout: '',
        stderr: '',
        exitCode: 1,
        timedOut: false,
        truncated: false,
        compileMs: 0,
        runMs: Math.round(performance.now() - start),
      };
    }

    const ret = callFunction('main', []);
    return {
      ok: true,
      engine: 'interpreter',
      compiled: true,
      compileError: '',
      compileWarnings: '',
      stdout: stdout.join(''),
      stderr: stderr.join(''),
      exitCode: typeof ret === 'number' ? Math.trunc(ret) : 0,
      timedOut: false,
      truncated: false,
      compileMs: 0,
      runMs: Math.round(performance.now() - start),
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Interpreter error.';
    return {
      ok: true,
      engine: 'interpreter',
      compiled: false,
      compileError: msg,
      compileWarnings: '',
      stdout: stdout.join(''),
      stderr: msg,
      exitCode: 1,
      timedOut: false,
      truncated: false,
      compileMs: 0,
      runMs: Math.round(performance.now() - start),
    };
  }
}

export interface InteractiveCallbacks {
  onStdout: (chunk: string) => void;
  onStderr: (chunk: string) => void;
  requestInput: () => Promise<string | null>;
  isCancelled: () => boolean;
}

export async function runCInterpreterInteractive(
  source: string,
  callbacks: InteractiveCallbacks,
  initialStdin = '',
): Promise<RunResultPayload> {
  const start = performance.now();
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  let steps = 0;

  const emitOut = (chunk: string) => {
    stdoutChunks.push(chunk);
    callbacks.onStdout(chunk);
  };
  const emitErr = (chunk: string) => {
    stderrChunks.push(chunk);
    callbacks.onStderr(chunk);
  };

  const cleaned = stripCommentsAndPreprocess(source);
  const tokens = lex(cleaned);
  let pos = 0;

  const funcs = new Map<string, FuncDef>();
  const globalScope = new Map<string, VarEntry>();

  // Raw stdin buffer so %d, %f, %s, %c, and getchar() all behave like standard C stdin
  let inputBuffer = initialStdin;

  const ensureLine = async (): Promise<boolean> => {
    if (callbacks.isCancelled()) return false;
    const line = await callbacks.requestInput();
    if (line === null || callbacks.isCancelled()) return false;
    inputBuffer += `${line}\n`;
    return true;
  };

  const readToken = async (): Promise<string | null> => {
    while (true) {
      inputBuffer = inputBuffer.replace(/^[ \t\r\n]+/, '');
      if (inputBuffer.length > 0) {
        const match = inputBuffer.match(/^(\S+)/);
        if (match) {
          inputBuffer = inputBuffer.slice(match[1].length);
          return match[1];
        }
      }
      const ok = await ensureLine();
      if (!ok) return null;
    }
  };

  const readChar = async (skipWhitespace: boolean): Promise<string | null> => {
    while (true) {
      if (skipWhitespace) {
        inputBuffer = inputBuffer.replace(/^[ \t\r\n]+/, '');
      }
      if (inputBuffer.length > 0) {
        const ch = inputBuffer[0];
        inputBuffer = inputBuffer.slice(1);
        return ch;
      }
      const ok = await ensureLine();
      if (!ok) return null;
    }
  };

  const readLine = async (maxLen: number): Promise<string | null> => {
    while (!inputBuffer.includes('\n') && inputBuffer.length < maxLen) {
      const ok = await ensureLine();
      if (!ok) return inputBuffer.length > 0 ? inputBuffer : null;
    }
    const nl = inputBuffer.indexOf('\n');
    const takeEnd = nl !== -1 ? Math.min(nl + 1, maxLen) : Math.min(inputBuffer.length, maxLen);
    const out = inputBuffer.slice(0, takeEnd);
    inputBuffer = inputBuffer.slice(takeEnd);
    return out;
  };

  const peek = (offset = 0): Tok => tokens[Math.min(pos + offset, tokens.length - 1)];
  const next = (): Tok => tokens[Math.min(pos++, tokens.length - 1)];

  const tick = async () => {
    if (callbacks.isCancelled()) {
      throw new Error('__CANCELLED__');
    }
    steps++;
    if (steps > MAX_STEPS) {
      throw new Error('Execution limit reached (possible infinite loop).');
    }
    if (steps % 1500 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };

  const isTypeStart = (tok: Tok): boolean => tok.type === 'id' && TYPE_NAMES.has(tok.value);

  const skipBlock = (open = '{', close = '}') => {
    if (peek().value !== open) return;
    let depth = 0;
    while (peek().type !== 'eof') {
      const t = next();
      if (t.value === open) depth++;
      else if (t.value === close) {
        depth--;
        if (depth === 0) return;
      }
    }
  };

  const lookupVar = (scopes: Map<string, VarEntry>[], name: string): VarEntry | undefined => {
    for (let s = scopes.length - 1; s >= 0; s--) {
      const found = scopes[s].get(name);
      if (found) return found;
    }
    return undefined;
  };

  const toNum = (v: Value): number => (typeof v === 'number' ? v : 0);

  const parseType = (): { isFloat: boolean; isChar: boolean; isPointer: boolean } => {
    let isFloat = false;
    let isChar = false;
    let isPointer = false;
    while (isTypeStart(peek())) {
      const t = next().value;
      if (t === 'float' || t === 'double') isFloat = true;
      if (t === 'char') isChar = true;
    }
    while (peek().value === '*') {
      isPointer = true;
      next();
    }
    return { isFloat, isChar, isPointer };
  };

  const evalPrimary = async (scopes: Map<string, VarEntry>[]): Promise<Value> => {
    await tick();
    const tok = peek();

    if (tok.value === '(') {
      next();
      const val = await evalExpr(scopes);
      if (peek().value === ')') next();
      return val;
    }

    if (tok.type === 'num' || tok.type === 'char') {
      next();
      return Number(tok.value);
    }

    if (tok.type === 'str') {
      next();
      return tok.value;
    }

    if (tok.type === 'id') {
      next();
      const name = tok.value;

      if (name === 'true') return 1;
      if (name === 'false' || name === 'NULL') return 0;

      if (peek().value === '(') {
        next();
        const args: Value[] = [];
        while (peek().value !== ')' && peek().type !== 'eof') {
          args.push(await evalExpr(scopes));
          if (peek().value === ',') next();
          else break;
        }
        if (peek().value === ')') next();
        return callFunction(name, args);
      }

      if (peek().value === '[') {
        next();
        const idx = Math.trunc(toNum(await evalExpr(scopes)));
        if (peek().value === ']') next();
        const entry = lookupVar(scopes, name);
        if (entry && Array.isArray(entry.value)) {
          return entry.value[idx] ?? 0;
        }
        if (entry && typeof entry.value === 'string') {
          return entry.value.charCodeAt(idx) || 0;
        }
        return 0;
      }

      const entry = lookupVar(scopes, name);
      if (!entry) return 0;
      const cur = entry.value;
      if (peek().value === '++') {
        next();
        entry.value = toNum(cur) + 1;
        return cur;
      }
      if (peek().value === '--') {
        next();
        entry.value = toNum(cur) - 1;
        return cur;
      }
      return cur;
    }

    if (tok.type !== 'eof') next();
    return 0;
  };

  const evalUnary = async (scopes: Map<string, VarEntry>[]): Promise<Value> => {
    const tok = peek();
    if (tok.value === '+' || tok.value === '-' || tok.value === '!' || tok.value === '~') {
      next();
      const v = toNum(await evalUnary(scopes));
      if (tok.value === '-') return -v;
      if (tok.value === '!') return v === 0 ? 1 : 0;
      if (tok.value === '~') return ~Math.trunc(v);
      return v;
    }
    if (tok.value === '++' || tok.value === '--') {
      next();
      const target = peek();
      if (target.type === 'id') {
        next();
        const entry = lookupVar(scopes, target.value);
        if (entry) {
          const nextVal = toNum(entry.value) + (tok.value === '++' ? 1 : -1);
          entry.value = nextVal;
          return nextVal;
        }
      }
      return 0;
    }
    if (tok.value === '&' || tok.value === '*') {
      next();
      return evalUnary(scopes);
    }
    return evalPrimary(scopes);
  };

  const evalMul = async (scopes: Map<string, VarEntry>[]): Promise<Value> => {
    let left = await evalUnary(scopes);
    while (peek().value === '*' || peek().value === '/' || peek().value === '%') {
      const op = next().value;
      const right = toNum(await evalUnary(scopes));
      const l = toNum(left);
      if (op === '*') left = l * right;
      else if (op === '/') {
        if (right === 0) throw new Error('Runtime error: division by zero.');
        left = Number.isInteger(l) && Number.isInteger(right) ? Math.trunc(l / right) : l / right;
      } else {
        if (right === 0) throw new Error('Runtime error: modulo by zero.');
        left = Math.trunc(l) % Math.trunc(right);
      }
    }
    return left;
  };

  const evalAdd = async (scopes: Map<string, VarEntry>[]): Promise<Value> => {
    let left = await evalMul(scopes);
    while (peek().value === '+' || peek().value === '-') {
      const op = next().value;
      const right = toNum(await evalMul(scopes));
      left = op === '+' ? toNum(left) + right : toNum(left) - right;
    }
    return left;
  };

  const evalRel = async (scopes: Map<string, VarEntry>[]): Promise<Value> => {
    let left = await evalAdd(scopes);
    while (['<', '<=', '>', '>='].includes(peek().value)) {
      const op = next().value;
      const r = toNum(await evalAdd(scopes));
      const l = toNum(left);
      if (op === '<') left = l < r ? 1 : 0;
      else if (op === '<=') left = l <= r ? 1 : 0;
      else if (op === '>') left = l > r ? 1 : 0;
      else left = l >= r ? 1 : 0;
    }
    return left;
  };

  const evalEq = async (scopes: Map<string, VarEntry>[]): Promise<Value> => {
    let left = await evalRel(scopes);
    while (peek().value === '==' || peek().value === '!=') {
      const op = next().value;
      const r = await evalRel(scopes);
      left = op === '==' ? (left === r ? 1 : 0) : left !== r ? 1 : 0;
    }
    return left;
  };

  const evalLogAnd = async (scopes: Map<string, VarEntry>[]): Promise<Value> => {
    let left = await evalEq(scopes);
    while (peek().value === '&&') {
      next();
      const r = await evalEq(scopes);
      left = toNum(left) !== 0 && toNum(r) !== 0 ? 1 : 0;
    }
    return left;
  };

  const evalLogOr = async (scopes: Map<string, VarEntry>[]): Promise<Value> => {
    let left = await evalLogAnd(scopes);
    while (peek().value === '||') {
      next();
      const r = await evalLogAnd(scopes);
      left = toNum(left) !== 0 || toNum(r) !== 0 ? 1 : 0;
    }
    return left;
  };

  const evalAssign = async (scopes: Map<string, VarEntry>[]): Promise<Value> => {
    const t0 = peek(0);
    const t1 = peek(1);
    const assignOps = new Set(['=', '+=', '-=', '*=', '/=', '%=']);

    if (t0.type === 'id' && assignOps.has(t1.value)) {
      const name = next().value;
      const op = next().value;
      const rhs = await evalAssign(scopes);
      const entry = lookupVar(scopes, name);
      if (entry) {
        let val = toNum(entry.value);
        const r = toNum(rhs);
        if (op === '=') val = r;
        else if (op === '+=') val += r;
        else if (op === '-=') val -= r;
        else if (op === '*=') val *= r;
        else if (op === '/=') val = entry.isFloat ? val / r : Math.trunc(val / r);
        else if (op === '%=') val = Math.trunc(val) % Math.trunc(r);
        entry.value = entry.isFloat ? val : Math.trunc(val);
        return entry.value;
      }
      return rhs;
    }

    if (t0.type === 'id' && t1.value === '[') {
      const savedPos = pos;
      const name = next().value;
      next(); // '['
      const idx = Math.trunc(toNum(await evalExpr(scopes)));
      if (peek().value === ']') {
        next();
        if (assignOps.has(peek().value)) {
          const op = next().value;
          const rhs = toNum(await evalAssign(scopes));
          const entry = lookupVar(scopes, name);
          if (entry && Array.isArray(entry.value)) {
            let cur = entry.value[idx] ?? 0;
            if (op === '=') cur = rhs;
            else if (op === '+=') cur += rhs;
            else if (op === '-=') cur -= rhs;
            else if (op === '*=') cur *= rhs;
            else if (op === '/=') cur = Math.trunc(cur / rhs);
            else if (op === '%=') cur = Math.trunc(cur) % Math.trunc(rhs);
            entry.value[idx] = entry.isFloat ? cur : Math.trunc(cur);
            return entry.value[idx];
          }
          return rhs;
        }
      }
      pos = savedPos;
    }

    const cond = await evalLogOr(scopes);
    if (peek().value === '?') {
      next();
      const whenTrue = await evalExpr(scopes);
      if (peek().value === ':') next();
      const whenFalse = await evalAssign(scopes);
      return toNum(cond) !== 0 ? whenTrue : whenFalse;
    }
    return cond;
  };

  const evalExpr = async (scopes: Map<string, VarEntry>[]): Promise<Value> => evalAssign(scopes);

  const execDeclaration = async (scopes: Map<string, VarEntry>[]) => {
    const { isFloat } = parseType();
    while (peek().type === 'id') {
      const name = next().value;
      let isArray = false;
      let arrLen = 0;

      if (peek().value === '[') {
        isArray = true;
        next();
        if (peek().value !== ']') {
          arrLen = Math.max(0, Math.trunc(toNum(await evalExpr(scopes))));
        }
        if (peek().value === ']') next();
      }

      let value: Value = isArray ? new Array(arrLen).fill(0) : 0;

      if (peek().value === '=') {
        next();
        if (isArray && peek().value === '{') {
          next();
          const vals: number[] = [];
          while (peek().value !== '}' && peek().type !== 'eof') {
            vals.push(toNum(await evalExpr(scopes)));
            if (peek().value === ',') next();
            else break;
          }
          if (peek().value === '}') next();
          const targetLen = Math.max(arrLen, vals.length);
          const arr = new Array(targetLen).fill(0);
          for (let k = 0; k < vals.length; k++) arr[k] = vals[k];
          value = arr;
        } else {
          const rhs = await evalExpr(scopes);
          value = typeof rhs === 'number' ? (isFloat ? rhs : Math.trunc(rhs)) : rhs;
        }
      }

      scopes[scopes.length - 1].set(name, { value, isFloat, isArray });

      if (peek().value === ',') {
        next();
        while (peek().value === '*') next();
      } else {
        break;
      }
    }
    if (peek().value === ';') next();
  };

  const execScanf = async (scopes: Map<string, VarEntry>[]): Promise<number> => {
    let fmt = '';
    if (peek().type === 'str') {
      fmt = next().value;
    }
    const specRegex = /%(\s)?(?:\d+)?(ld|lu|lf|d|i|u|f|c|s)/g;
    const specs: Array<{ spec: string; leadingSpace: boolean }> = [];
    let match: RegExpExecArray | null;
    while ((match = specRegex.exec(fmt)) !== null) {
      specs.push({ spec: match[2], leadingSpace: match[0].startsWith(' %') });
    }
    // Track whitespace immediately before %c in format string
    const rawFormatSpecs: Array<{ spec: string; skipWs: boolean }> = [];
    let idx = 0;
    while (idx < fmt.length) {
      if (fmt[idx] === '%') {
        const prevWs = idx > 0 && /\s/.test(fmt[idx - 1]);
        const rest = fmt.slice(idx);
        const m = rest.match(/^%(?:\d+)?(ld|lu|lf|d|i|u|f|c|s|%)/);
        if (m) {
          if (m[1] !== '%') {
            rawFormatSpecs.push({
              spec: m[1],
              skipWs: m[1] === 'c' ? prevWs : true,
            });
          }
          idx += m[0].length;
          continue;
        }
      }
      idx++;
    }
    void specs;

    let argIdx = 0;
    let matchedCount = 0;
    while (peek().value === ',') {
      next();
      if (peek().value === '&') next();
      if (peek().type !== 'id') break;

      const targetName = next().value;
      let arrIndex: number | null = null;
      if (peek().value === '[') {
        next();
        arrIndex = Math.trunc(toNum(await evalExpr(scopes)));
        if (peek().value === ']') next();
      }

      const entry = lookupVar(scopes, targetName);
      const specInfo = rawFormatSpecs[argIdx++] ?? {
        spec: entry?.isFloat ? 'f' : 'd',
        skipWs: true,
      };

      if (specInfo.spec === 'c') {
        const ch = await readChar(specInfo.skipWs);
        if (ch === null) break;
        const code = ch.charCodeAt(0);
        if (entry) {
          if (arrIndex !== null && Array.isArray(entry.value)) entry.value[arrIndex] = code;
          else entry.value = code;
        }
        matchedCount++;
      } else if (specInfo.spec === 's') {
        const tok = await readToken();
        if (tok === null) break;
        if (entry) entry.value = tok;
        matchedCount++;
      } else if (specInfo.spec === 'f' || specInfo.spec === 'lf') {
        const tok = await readToken();
        if (tok === null) break;
        const num = parseFloat(tok);
        if (!Number.isNaN(num) && entry) {
          if (arrIndex !== null && Array.isArray(entry.value)) entry.value[arrIndex] = num;
          else entry.value = num;
          matchedCount++;
        }
      } else {
        const tok = await readToken();
        if (tok === null) break;
        const num = parseInt(tok, 10);
        if (!Number.isNaN(num) && entry) {
          if (arrIndex !== null && Array.isArray(entry.value)) entry.value[arrIndex] = num;
          else entry.value = num;
          matchedCount++;
        }
      }
    }

    if (peek().value === ')') next();
    if (peek().value === ';') next();
    return matchedCount;
  };

  const execStmt = async (scopes: Map<string, VarEntry>[]): Promise<Signal> => {
    await tick();
    const tok = peek();
    if (tok.type === 'eof' || tok.value === '}') return null;

    if (tok.value === ';') {
      next();
      return null;
    }

    if (tok.value === '{') {
      next();
      const blockScope = new Map<string, VarEntry>();
      scopes.push(blockScope);
      let sig: Signal = null;
      while (peek().value !== '}' && peek().type !== 'eof') {
        sig = await execStmt(scopes);
        if (sig) break;
      }
      scopes.pop();
      if (sig) {
        let depth = 1;
        while (depth > 0 && peek().type !== 'eof') {
          const t = next();
          if (t.value === '{') depth++;
          else if (t.value === '}') depth--;
        }
      } else if (peek().value === '}') {
        next();
      }
      return sig;
    }

    if (tok.type === 'id' && tok.value === 'return') {
      next();
      let val: Value = 0;
      if (peek().value !== ';') {
        val = await evalExpr(scopes);
      }
      if (peek().value === ';') next();
      return { __signal: 'return', value: val };
    }

    if (tok.type === 'id' && tok.value === 'break') {
      next();
      if (peek().value === ';') next();
      return { __signal: 'break' };
    }

    if (tok.type === 'id' && tok.value === 'continue') {
      next();
      if (peek().value === ';') next();
      return { __signal: 'continue' };
    }

    if (tok.type === 'id' && tok.value === 'if') {
      next();
      if (peek().value === '(') next();
      const cond = toNum(await evalExpr(scopes));
      if (peek().value === ')') next();
      const thenPos = pos;
      if (cond !== 0) {
        const sig = await execStmt(scopes);
        if (peek().type === 'id' && peek().value === 'else') {
          next();
          skipStmt();
        }
        return sig;
      } else {
        pos = thenPos;
        skipStmt();
        if (peek().type === 'id' && peek().value === 'else') {
          next();
          return execStmt(scopes);
        }
      }
      return null;
    }

    if (tok.type === 'id' && tok.value === 'while') {
      next();
      if (peek().value === '(') next();
      const condPos = pos;
      // Find matching ')'
      let pDepth = 0;
      while (peek().type !== 'eof') {
        if (peek().value === '(') pDepth++;
        else if (peek().value === ')') {
          if (pDepth === 0) break;
          pDepth--;
        }
        next();
      }
      if (peek().value === ')') next();
      const bodyPos = pos;

      while (true) {
        await tick();
        pos = condPos;
        const c = toNum(await evalExpr(scopes));
        if (peek().value === ')') next();
        if (c === 0) {
          pos = bodyPos;
          skipStmt();
          break;
        }
        pos = bodyPos;
        const sig = await execStmt(scopes);
        if (sig?.__signal === 'return') return sig;
        if (sig?.__signal === 'break') {
          pos = bodyPos;
          skipStmt();
          break;
        }
      }
      return null;
    }

    if (tok.type === 'id' && tok.value === 'for') {
      next();
      if (peek().value === '(') next();
      const loopScope = new Map<string, VarEntry>();
      scopes.push(loopScope);

      if (peek().value !== ';') {
        if (isTypeStart(peek())) await execDeclaration(scopes);
        else {
          await evalExpr(scopes);
          if (peek().value === ';') next();
        }
      } else {
        next();
      }

      const condPos = pos;
      if (peek().value !== ';') {
        while (peek().value !== ';' && peek().type !== 'eof') next();
      }
      if (peek().value === ';') next();

      const incPos = pos;
      let parenDepth = 0;
      while (peek().type !== 'eof') {
        if (peek().value === '(') parenDepth++;
        else if (peek().value === ')') {
          if (parenDepth === 0) break;
          parenDepth--;
        }
        next();
      }
      if (peek().value === ')') next();
      const bodyPos = pos;

      while (true) {
        await tick();
        pos = condPos;
        let condVal = 1;
        if (peek().value !== ';') {
          condVal = toNum(await evalExpr(scopes));
        }
        if (condVal === 0) {
          pos = bodyPos;
          skipStmt();
          break;
        }
        pos = bodyPos;
        const sig = await execStmt(scopes);
        if (sig?.__signal === 'return') {
          scopes.pop();
          return sig;
        }
        if (sig?.__signal === 'break') {
          pos = bodyPos;
          skipStmt();
          break;
        }
        pos = incPos;
        if (peek().value !== ')') {
          await evalExpr(scopes);
        }
      }
      scopes.pop();
      return null;
    }

    if (isTypeStart(tok)) {
      await execDeclaration(scopes);
      return null;
    }

    if (tok.type === 'id' && tok.value === 'scanf' && peek(1).value === '(') {
      next();
      next();
      await execScanf(scopes);
      return null;
    }

    if (tok.type === 'id' && tok.value === 'fgets' && peek(1).value === '(') {
      next();
      next();
      const bufName = peek().type === 'id' ? next().value : '';
      let maxLen = 256;
      if (peek().value === ',') {
        next();
        maxLen = Math.max(1, Math.trunc(toNum(await evalExpr(scopes))));
      }
      while (peek().value !== ')' && peek().type !== 'eof') next();
      if (peek().value === ')') next();
      if (peek().value === ';') next();
      const line = await readLine(maxLen);
      const entry = lookupVar(scopes, bufName);
      if (entry && line !== null) entry.value = line;
      return null;
    }

    await evalExpr(scopes);
    if (peek().value === ';') next();
    return null;
  };

  const skipStmt = () => {
    const tok = peek();
    if (tok.value === '{') {
      skipBlock('{', '}');
      return;
    }
    if (tok.value === 'if') {
      next();
      skipBlock('(', ')');
      skipStmt();
      if (peek().value === 'else') {
        next();
        skipStmt();
      }
      return;
    }
    if (tok.value === 'for' || tok.value === 'while') {
      next();
      skipBlock('(', ')');
      skipStmt();
      return;
    }
    while (peek().value !== ';' && peek().type !== 'eof') {
      if (peek().value === '{') skipBlock('{', '}');
      else next();
    }
    if (peek().value === ';') next();
  };

  const callFunction = async (name: string, args: Value[]): Promise<Value> => {
    if (name === 'printf') {
      const fmt = typeof args[0] === 'string' ? args[0] : String(args[0] ?? '');
      emitOut(formatPrintf(fmt, args.slice(1)));
      return 0;
    }
    if (name === 'puts') {
      emitOut(`${String(args[0] ?? '')}\n`);
      return 0;
    }
    if (name === 'putchar') {
      emitOut(String.fromCharCode(Math.trunc(toNum(args[0] ?? 0))));
      return 0;
    }
    if (name === 'getchar') {
      const ch = await readChar(false);
      return ch === null ? -1 : ch.charCodeAt(0);
    }
    if (name === 'abs') return Math.abs(Math.trunc(toNum(args[0] ?? 0)));
    if (name === 'sqrt') return Math.sqrt(toNum(args[0] ?? 0));
    if (name === 'pow') return Math.pow(toNum(args[0] ?? 0), toNum(args[1] ?? 0));
    if (name === 'floor') return Math.floor(toNum(args[0] ?? 0));
    if (name === 'ceil') return Math.ceil(toNum(args[0] ?? 0));
    if (name === 'strlen') return typeof args[0] === 'string' ? args[0].length : 0;

    const fn = funcs.get(name);
    if (!fn) {
      throw new Error(`Interpreter fallback does not support "${name}()" (use GCC server mode).`);
    }

    const savedPos = pos;
    const fnScope = new Map<string, VarEntry>();
    fn.params.forEach((p, idx) => {
      const v = args[idx] ?? 0;
      fnScope.set(p.name, { value: v, isFloat: p.isFloat, isArray: false });
    });

    pos = fn.bodyStart;
    const sig = await execStmt([globalScope, fnScope]);
    pos = savedPos;

    if (sig && sig.__signal === 'return') return sig.value;
    return 0;
  };

  try {
    while (peek().type !== 'eof') {
      if (isTypeStart(peek())) {
        const saved = pos;
        parseType();
        if (peek().type === 'id') {
          const name = next().value;
          if (peek().value === '(') {
            next();
            const params: ParamDef[] = [];
            while (peek().value !== ')' && peek().type !== 'eof') {
              if (peek().value === 'void' && peek(1).value === ')') {
                next();
                break;
              }
              const pType = parseType();
              if (peek().type === 'id') {
                params.push({ name: next().value, isFloat: pType.isFloat });
              }
              if (peek().value === ',') next();
              else break;
            }
            if (peek().value === ')') next();
            if (peek().value === '{') {
              const bodyStart = pos;
              funcs.set(name, { name, params, bodyStart });
              skipBlock('{', '}');
              continue;
            } else if (peek().value === ';') {
              next();
              continue;
            }
          } else {
            pos = saved;
            await execDeclaration([globalScope]);
            continue;
          }
        }
      }
      next();
    }

    if (!funcs.has('main')) {
      return {
        ok: true,
        engine: 'interpreter',
        compiled: false,
        compileError: 'error: no main() function found in active file.',
        compileWarnings: '',
        stdout: '',
        stderr: '',
        exitCode: 1,
        timedOut: false,
        truncated: false,
        compileMs: 0,
        runMs: Math.round(performance.now() - start),
      };
    }

    const ret = await callFunction('main', []);
    return {
      ok: true,
      engine: 'interpreter',
      compiled: true,
      compileError: '',
      compileWarnings: '',
      stdout: stdoutChunks.join(''),
      stderr: stderrChunks.join(''),
      exitCode: typeof ret === 'number' ? Math.trunc(ret) : 0,
      timedOut: false,
      truncated: false,
      compileMs: 0,
      runMs: Math.round(performance.now() - start),
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Interpreter error.';
    if (msg === '__CANCELLED__') {
      return {
        ok: true,
        engine: 'interpreter',
        compiled: true,
        compileError: '',
        compileWarnings: '',
        stdout: stdoutChunks.join(''),
        stderr: stderrChunks.join(''),
        exitCode: 130,
        timedOut: false,
        truncated: false,
        compileMs: 0,
        runMs: Math.round(performance.now() - start),
      };
    }
    emitErr(msg);
    return {
      ok: true,
      engine: 'interpreter',
      compiled: false,
      compileError: msg,
      compileWarnings: '',
      stdout: stdoutChunks.join(''),
      stderr: stderrChunks.join(''),
      exitCode: 1,
      timedOut: false,
      truncated: false,
      compileMs: 0,
      runMs: Math.round(performance.now() - start),
    };
  }
}
