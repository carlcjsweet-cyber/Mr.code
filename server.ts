import express, { type Request, type Response } from 'express';
import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import { promisify } from 'util';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_FILES = 32;
const MAX_FILE_BYTES = 100 * 1024;
const MAX_STDIN_BYTES = 32 * 1024;
const MAX_OUTPUT_BYTES = 64 * 1024;
const COMPILE_TIMEOUT_MS = 5000;
const RUN_TIMEOUT_MS = 3000;
const INTERACTIVE_TIMEOUT_MS = 120_000;
const MAX_ACTIVE_SESSIONS = 16;

const ALLOWED_COMPILE_FLAGS = new Set([
  '-Wall',
  '-Wextra',
  '-std=c99',
  '-std=c11',
  '-std=c17',
  '-O0',
  '-O1',
  '-O2',
]);

const ALLOWED_LINK_FLAGS = new Set(['-lm']);

interface IncomingFile {
  path: string;
  content: string;
}

interface CompilerInfo {
  compiler: string | null;
  version: string | null;
}

let cachedCompiler: CompilerInfo | null = null;

async function detectCompiler(): Promise<CompilerInfo> {
  if (cachedCompiler) {
    return cachedCompiler;
  }

  for (const candidate of ['gcc', 'cc', 'clang']) {
    try {
      const { stdout, stderr } = await execFileAsync(candidate, ['--version'], {
        timeout: 2000,
        shell: false,
      });
      const firstLine = (stdout || stderr).split('\n')[0]?.trim() || candidate;
      cachedCompiler = { compiler: candidate, version: firstLine };
      return cachedCompiler;
    } catch {
      // Try next compiler candidate
    }
  }

  cachedCompiler = { compiler: null, version: null };
  return cachedCompiler;
}

let cachedStdbuf: boolean | null = null;
async function hasStdbuf(): Promise<boolean> {
  if (cachedStdbuf !== null) return cachedStdbuf;
  try {
    await execFileAsync('stdbuf', ['--version'], { timeout: 1000, shell: false });
    cachedStdbuf = true;
  } catch {
    cachedStdbuf = false;
  }
  return cachedStdbuf;
}

interface StreamEvent {
  type: 'stdout' | 'stderr' | 'warning' | 'exit';
  data?: string;
  exitCode?: number | null;
  signal?: string | null;
  timedOut?: boolean;
  truncated?: boolean;
  runMs?: number;
}

interface RunSession {
  id: string;
  child: ChildProcessWithoutNullStreams;
  tempDir: string;
  startedAt: number;
  timer: NodeJS.Timeout;
  outputBytes: number;
  truncated: boolean;
  timedOut: boolean;
  closed: boolean;
  buffer: StreamEvent[];
  listeners: Set<(ev: StreamEvent) => void>;
}

const activeSessions = new Map<string, RunSession>();

function emitSessionEvent(session: RunSession, ev: StreamEvent) {
  if (session.buffer.length < 512) {
    session.buffer.push(ev);
  }
  for (const listener of session.listeners) {
    listener(ev);
  }
}

async function destroySession(sessionId: string) {
  const session = activeSessions.get(sessionId);
  if (!session) return;
  clearTimeout(session.timer);
  if (!session.closed) {
    try {
      session.child.kill('SIGKILL');
    } catch {
      // Process may already have exited
    }
  }
  activeSessions.delete(sessionId);
  await fs.rm(session.tempDir, { recursive: true, force: true }).catch(() => {
    // Best-effort cleanup
  });
}

function sanitizeRelativePath(rawPath: string): string | null {
  if (typeof rawPath !== 'string' || rawPath.length === 0 || rawPath.length > 200) {
    return null;
  }
  if (rawPath.includes('\0') || rawPath.includes('\\')) {
    return null;
  }
  if (rawPath.startsWith('/') || /^[a-zA-Z]:/.test(rawPath)) {
    return null;
  }
  const normalized = path.posix.normalize(rawPath).replace(/^(\.\/)+/, '');
  if (!normalized || normalized === '.' || normalized === '..' || normalized.startsWith('../') || normalized.includes('/../')) {
    return null;
  }
  if (!/^[a-zA-Z0-9._\-/ ]+$/.test(normalized)) {
    return null;
  }
  return normalized;
}

function resolveInside(baseDir: string, relativePath: string): string | null {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relativePath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

function runBinary(
  binaryPath: string,
  cwd: string,
  stdinData: string,
): Promise<{
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  truncated: boolean;
  runMs: number;
}> {
  return new Promise((resolve) => {
    const start = Date.now();
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutLen = 0;
    let stderrLen = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;

    const child = spawn(binaryPath, [], {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
      env: { LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, RUN_TIMEOUT_MS);

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdoutLen >= MAX_OUTPUT_BYTES) {
        truncated = true;
        return;
      }
      const remaining = MAX_OUTPUT_BYTES - stdoutLen;
      if (chunk.length > remaining) {
        stdoutChunks.push(chunk.subarray(0, remaining));
        stdoutLen += remaining;
        truncated = true;
      } else {
        stdoutChunks.push(chunk);
        stdoutLen += chunk.length;
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrLen >= MAX_OUTPUT_BYTES) {
        truncated = true;
        return;
      }
      const remaining = MAX_OUTPUT_BYTES - stderrLen;
      if (chunk.length > remaining) {
        stderrChunks.push(chunk.subarray(0, remaining));
        stderrLen += remaining;
        truncated = true;
      } else {
        stderrChunks.push(chunk);
        stderrLen += chunk.length;
      }
    });

    child.stdin.on('error', () => {
      // Ignore EPIPE when program exits before consuming stdin
    });

    if (stdinData.length > 0) {
      child.stdin.write(stdinData);
    }
    child.stdin.end();

    const finish = (code: number | null, signal: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        exitCode: code,
        signal,
        timedOut,
        truncated,
        runMs: Date.now() - start,
      });
    };

    child.on('error', (err) => {
      stderrChunks.push(Buffer.from(err.message));
      finish(1, null);
    });

    child.on('close', (code, signal) => {
      finish(code, signal);
    });
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', async (_req: Request, res: Response) => {
    const info = await detectCompiler();
    res.json({
      ok: true,
      compiler: info.compiler,
      version: info.version,
    });
  });

  app.post('/api/run-c', async (req: Request, res: Response) => {
    const compilerInfo = await detectCompiler();
    if (!compilerInfo.compiler) {
      res.status(503).json({
        ok: false,
        engine: 'unavailable',
        error: 'No native C compiler (gcc/cc/clang) found on the server.',
      });
      return;
    }

    const body = req.body as {
      files?: unknown;
      activeFile?: unknown;
      compileFiles?: unknown;
      stdin?: unknown;
      flags?: unknown;
    };

    if (!Array.isArray(body.files) || body.files.length === 0 || body.files.length > MAX_FILES) {
      res.status(400).json({ ok: false, error: `Provide between 1 and ${MAX_FILES} project files.` });
      return;
    }

    if (typeof body.activeFile !== 'string') {
      res.status(400).json({ ok: false, error: 'activeFile is required.' });
      return;
    }

    const safeActivePath = sanitizeRelativePath(body.activeFile);
    if (!safeActivePath || !safeActivePath.toLowerCase().endsWith('.c')) {
      res.status(400).json({ ok: false, error: 'Active file must be a valid .c source file.' });
      return;
    }

    const stdinData = typeof body.stdin === 'string' ? body.stdin : '';
    if (Buffer.byteLength(stdinData, 'utf8') > MAX_STDIN_BYTES) {
      res.status(400).json({ ok: false, error: 'Standard input exceeds the 32 KB limit.' });
      return;
    }

    const sanitizedFiles: IncomingFile[] = [];
    const seenPaths = new Set<string>();
    for (const entry of body.files) {
      if (!entry || typeof entry !== 'object') {
        res.status(400).json({ ok: false, error: 'Invalid file entry.' });
        return;
      }
      const { path: rawPath, content } = entry as { path?: unknown; content?: unknown };
      if (typeof rawPath !== 'string' || typeof content !== 'string') {
        res.status(400).json({ ok: false, error: 'Each file must include string path and content.' });
        return;
      }
      if (Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) {
        res.status(400).json({ ok: false, error: `File "${rawPath}" exceeds 100 KB.` });
        return;
      }
      const cleanPath = sanitizeRelativePath(rawPath);
      if (!cleanPath) {
        res.status(400).json({ ok: false, error: `Invalid file path: "${rawPath}".` });
        return;
      }
      if (!seenPaths.has(cleanPath)) {
        seenPaths.add(cleanPath);
        sanitizedFiles.push({ path: cleanPath, content });
      }
    }

    if (!seenPaths.has(safeActivePath)) {
      res.status(400).json({ ok: false, error: 'Active file was not found in submitted files.' });
      return;
    }

    const targetSources: string[] = [];
    if (Array.isArray(body.compileFiles) && body.compileFiles.length > 0) {
      for (const candidate of body.compileFiles) {
        if (typeof candidate !== 'string') continue;
        const clean = sanitizeRelativePath(candidate);
        if (clean && clean.toLowerCase().endsWith('.c') && seenPaths.has(clean)) {
          targetSources.push(clean);
        }
      }
    }
    if (targetSources.length === 0) {
      targetSources.push(safeActivePath);
    }

    const compileFlags: string[] = ['-Wall', '-std=c11'];
    const linkFlags: string[] = ['-lm'];
    if (Array.isArray(body.flags)) {
      compileFlags.length = 0;
      for (const flag of body.flags) {
        if (typeof flag !== 'string') continue;
        if (ALLOWED_COMPILE_FLAGS.has(flag)) {
          compileFlags.push(flag);
        } else if (ALLOWED_LINK_FLAGS.has(flag) && !linkFlags.includes(flag)) {
          linkFlags.push(flag);
        }
      }
      if (!compileFlags.some((f) => f.startsWith('-std='))) {
        compileFlags.push('-std=c11');
      }
    }

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mr-code-'));
    try {
      const includeDirs = new Set<string>([tempDir]);

      for (const file of sanitizedFiles) {
        const dest = resolveInside(tempDir, file.path);
        if (!dest) {
          res.status(400).json({ ok: false, error: 'Path escapes build directory.' });
          return;
        }
        const parentDir = path.dirname(dest);
        await fs.mkdir(parentDir, { recursive: true });
        await fs.writeFile(dest, file.content, 'utf8');
        if (file.path.toLowerCase().endsWith('.h')) {
          includeDirs.add(parentDir);
        }
      }

      const resolvedSources: string[] = [];
      for (const src of targetSources) {
        const fullSrc = resolveInside(tempDir, src);
        if (!fullSrc) {
          res.status(400).json({ ok: false, error: 'Source path escapes build directory.' });
          return;
        }
        resolvedSources.push(fullSrc);
        includeDirs.add(path.dirname(fullSrc));
      }

      const binaryPath = path.join(tempDir, 'program.out');
      const includeArgs = Array.from(includeDirs).flatMap((dir) => ['-I', dir]);
      const gccArgs = [...compileFlags, ...includeArgs, ...resolvedSources, '-o', binaryPath, ...linkFlags];

      const compileStart = Date.now();
      let compileWarnings = '';
      try {
        const result = await execFileAsync(compilerInfo.compiler, gccArgs, {
          cwd: tempDir,
          timeout: COMPILE_TIMEOUT_MS,
          maxBuffer: 256 * 1024,
          shell: false,
        });
        compileWarnings = (result.stderr || '').replaceAll(tempDir + path.sep, '');
      } catch (err: unknown) {
        const execErr = err as { stderr?: string; stdout?: string; message?: string };
        const rawDiag = execErr.stderr || execErr.stdout || execErr.message || 'Compilation failed.';
        const cleanedDiag = rawDiag.replaceAll(tempDir + path.sep, '');
        res.json({
          ok: true,
          engine: compilerInfo.compiler,
          compiled: false,
          compileError: cleanedDiag,
          compileWarnings: '',
          stdout: '',
          stderr: '',
          exitCode: 1,
          timedOut: false,
          truncated: false,
          compileMs: Date.now() - compileStart,
          runMs: 0,
        });
        return;
      }

      const compileMs = Date.now() - compileStart;
      const runResult = await runBinary(binaryPath, tempDir, stdinData);

      res.json({
        ok: true,
        engine: compilerInfo.compiler,
        compiled: true,
        compileError: '',
        compileWarnings,
        stdout: runResult.stdout,
        stderr: runResult.stderr,
        exitCode: runResult.exitCode,
        signal: runResult.signal,
        timedOut: runResult.timedOut,
        truncated: runResult.truncated,
        compileMs,
        runMs: runResult.runMs,
      });
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {
        // Best-effort cleanup
      });
    }
  });

  // Helper to validate and compile a C project into a temp dir
  async function validateAndCompile(req: Request, res: Response) {
    const compilerInfo = await detectCompiler();
    if (!compilerInfo.compiler) {
      res.status(503).json({
        ok: false,
        engine: 'unavailable',
        error: 'No native C compiler (gcc/cc/clang) found on the server.',
      });
      return null;
    }

    const body = req.body as {
      files?: unknown;
      activeFile?: unknown;
      compileFiles?: unknown;
      stdin?: unknown;
      flags?: unknown;
    };

    if (!Array.isArray(body.files) || body.files.length === 0 || body.files.length > MAX_FILES) {
      res.status(400).json({ ok: false, error: `Provide between 1 and ${MAX_FILES} project files.` });
      return null;
    }

    if (typeof body.activeFile !== 'string') {
      res.status(400).json({ ok: false, error: 'activeFile is required.' });
      return null;
    }

    const safeActivePath = sanitizeRelativePath(body.activeFile);
    if (!safeActivePath || !safeActivePath.toLowerCase().endsWith('.c')) {
      res.status(400).json({ ok: false, error: 'Active file must be a valid .c source file.' });
      return null;
    }

    const stdinData = typeof body.stdin === 'string' ? body.stdin : '';
    if (Buffer.byteLength(stdinData, 'utf8') > MAX_STDIN_BYTES) {
      res.status(400).json({ ok: false, error: 'Standard input exceeds the 32 KB limit.' });
      return null;
    }

    const sanitizedFiles: IncomingFile[] = [];
    const seenPaths = new Set<string>();
    for (const entry of body.files) {
      if (!entry || typeof entry !== 'object') {
        res.status(400).json({ ok: false, error: 'Invalid file entry.' });
        return null;
      }
      const { path: rawPath, content } = entry as { path?: unknown; content?: unknown };
      if (typeof rawPath !== 'string' || typeof content !== 'string') {
        res.status(400).json({ ok: false, error: 'Each file must include string path and content.' });
        return null;
      }
      if (Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) {
        res.status(400).json({ ok: false, error: `File "${rawPath}" exceeds 100 KB.` });
        return null;
      }
      const cleanPath = sanitizeRelativePath(rawPath);
      if (!cleanPath) {
        res.status(400).json({ ok: false, error: `Invalid file path: "${rawPath}".` });
        return null;
      }
      if (!seenPaths.has(cleanPath)) {
        seenPaths.add(cleanPath);
        sanitizedFiles.push({ path: cleanPath, content });
      }
    }

    if (!seenPaths.has(safeActivePath)) {
      res.status(400).json({ ok: false, error: 'Active file was not found in submitted files.' });
      return null;
    }

    const targetSources: string[] = [];
    if (Array.isArray(body.compileFiles) && body.compileFiles.length > 0) {
      for (const candidate of body.compileFiles) {
        if (typeof candidate !== 'string') continue;
        const clean = sanitizeRelativePath(candidate);
        if (clean && clean.toLowerCase().endsWith('.c') && seenPaths.has(clean)) {
          targetSources.push(clean);
        }
      }
    }
    if (targetSources.length === 0) {
      targetSources.push(safeActivePath);
    }

    const compileFlags: string[] = ['-Wall', '-std=c11'];
    const linkFlags: string[] = ['-lm'];
    if (Array.isArray(body.flags)) {
      compileFlags.length = 0;
      for (const flag of body.flags) {
        if (typeof flag !== 'string') continue;
        if (ALLOWED_COMPILE_FLAGS.has(flag)) {
          compileFlags.push(flag);
        } else if (ALLOWED_LINK_FLAGS.has(flag) && !linkFlags.includes(flag)) {
          linkFlags.push(flag);
        }
      }
      if (!compileFlags.some((f) => f.startsWith('-std='))) {
        compileFlags.push('-std=c11');
      }
    }

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mr-code-'));
    const includeDirs = new Set<string>([tempDir]);
    for (const file of sanitizedFiles) {
      const dest = resolveInside(tempDir, file.path);
      if (!dest) {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
        res.status(400).json({ ok: false, error: 'Path escapes build directory.' });
        return null;
      }
      const parentDir = path.dirname(dest);
      await fs.mkdir(parentDir, { recursive: true });
      await fs.writeFile(dest, file.content, 'utf8');
      if (file.path.toLowerCase().endsWith('.h')) {
        includeDirs.add(parentDir);
      }
    }

    const resolvedSources: string[] = [];
    for (const src of targetSources) {
      const fullSrc = resolveInside(tempDir, src);
      if (!fullSrc) {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
        res.status(400).json({ ok: false, error: 'Source path escapes build directory.' });
        return null;
      }
      resolvedSources.push(fullSrc);
      includeDirs.add(path.dirname(fullSrc));
    }

    const binaryPath = path.join(tempDir, 'program.out');
    const includeArgs = Array.from(includeDirs).flatMap((dir) => ['-I', dir]);
    const gccArgs = [...compileFlags, ...includeArgs, ...resolvedSources, '-o', binaryPath, ...linkFlags];

    const compileStart = Date.now();
    try {
      const result = await execFileAsync(compilerInfo.compiler, gccArgs, {
        cwd: tempDir,
        timeout: COMPILE_TIMEOUT_MS,
        maxBuffer: 256 * 1024,
        shell: false,
      });
      const compileWarnings = (result.stderr || '').replaceAll(tempDir + path.sep, '');
      return {
        compiler: compilerInfo.compiler,
        tempDir,
        binaryPath,
        compileWarnings,
        compileMs: Date.now() - compileStart,
        stdinData,
      };
    } catch (err: unknown) {
      const execErr = err as { stderr?: string; stdout?: string; message?: string };
      const rawDiag = execErr.stderr || execErr.stdout || execErr.message || 'Compilation failed.';
      const cleanedDiag = rawDiag.replaceAll(tempDir + path.sep, '');
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      res.json({
        ok: true,
        engine: compilerInfo.compiler,
        compiled: false,
        compileError: cleanedDiag,
        compileWarnings: '',
        compileMs: Date.now() - compileStart,
        exitCode: 1,
      });
      return null;
    }
  }

  // Interactive compile & start endpoint for live keyboard scanf()/getchar()/fgets()
  app.post('/api/run-c/start', async (req: Request, res: Response) => {
    if (activeSessions.size >= MAX_ACTIVE_SESSIONS) {
      res.status(429).json({ ok: false, error: 'Too many active terminal sessions. Stop one and retry.' });
      return;
    }

    const compiled = await validateAndCompile(req, res);
    if (!compiled) return;

    const useStdbuf = await hasStdbuf();
    const cmd = useStdbuf ? 'stdbuf' : compiled.binaryPath;
    const args = useStdbuf ? ['-o0', '-e0', compiled.binaryPath] : [];

    const child = spawn(cmd, args, {
      cwd: compiled.tempDir,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
      env: { LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
    });

    const sessionId = crypto.randomUUID();
    const session: RunSession = {
      id: sessionId,
      child,
      tempDir: compiled.tempDir,
      startedAt: Date.now(),
      timer: setTimeout(() => {
        session.timedOut = true;
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
      }, INTERACTIVE_TIMEOUT_MS),
      outputBytes: 0,
      truncated: false,
      timedOut: false,
      closed: false,
      buffer: [],
      listeners: new Set(),
    };

    activeSessions.set(sessionId, session);

    if (compiled.compileWarnings) {
      emitSessionEvent(session, { type: 'warning', data: compiled.compileWarnings });
    }

    const forwardChunk = (type: 'stdout' | 'stderr', chunk: Buffer) => {
      if (session.outputBytes >= MAX_OUTPUT_BYTES) {
        if (!session.truncated) {
          session.truncated = true;
          emitSessionEvent(session, {
            type: 'warning',
            data: 'Output truncated at 64 KB limit.',
          });
        }
        return;
      }
      const remaining = MAX_OUTPUT_BYTES - session.outputBytes;
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      session.outputBytes += slice.length;
      if (chunk.length > remaining) {
        session.truncated = true;
      }
      emitSessionEvent(session, { type, data: slice.toString('utf8') });
    };

    child.stdout.on('data', (chunk: Buffer) => forwardChunk('stdout', chunk));
    child.stderr.on('data', (chunk: Buffer) => forwardChunk('stderr', chunk));
    child.stdin.on('error', () => {
      // Ignore EPIPE when program exits before consuming stdin
    });

    const finalize = (code: number | null, signal: string | null) => {
      if (session.closed) return;
      session.closed = true;
      clearTimeout(session.timer);
      emitSessionEvent(session, {
        type: 'exit',
        exitCode: code,
        signal,
        timedOut: session.timedOut,
        truncated: session.truncated,
        runMs: Date.now() - session.startedAt,
      });
      // Keep finished session briefly so late SSE reconnects still receive buffered exit event
      setTimeout(() => {
        void destroySession(sessionId);
      }, 15_000);
    };

    child.on('error', (err) => {
      emitSessionEvent(session, { type: 'stderr', data: err.message });
      finalize(1, null);
    });

    child.on('close', (code, signal) => {
      finalize(code, signal);
    });

    if (compiled.stdinData.length > 0) {
      try {
        child.stdin.write(compiled.stdinData.endsWith('\n') ? compiled.stdinData : `${compiled.stdinData}\n`);
      } catch {
        // ignore if already exited
      }
    }

    res.json({
      ok: true,
      sessionId,
      engine: compiled.compiler,
      compiled: true,
      compileWarnings: compiled.compileWarnings,
      compileMs: compiled.compileMs,
    });
  });

  // Server-Sent Events stream for an active C process
  app.get('/api/run-c/stream/:sessionId', (req: Request, res: Response) => {
    const { sessionId } = req.params;
    const session = activeSessions.get(sessionId);
    if (!session) {
      res.status(404).json({ ok: false, error: 'Session not found or expired.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (ev: StreamEvent) => {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    };

    for (const ev of session.buffer) {
      sendEvent(ev);
    }

    if (session.closed) {
      res.end();
      return;
    }

    const listener = (ev: StreamEvent) => {
      sendEvent(ev);
      if (ev.type === 'exit') {
        cleanup();
        res.end();
      }
    };

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 15_000);

    const cleanup = () => {
      clearInterval(heartbeat);
      session.listeners.delete(listener);
    };

    session.listeners.add(listener);
    req.on('close', cleanup);
  });

  // Send live keyboard input to a running C process
  app.post('/api/run-c/input', (req: Request, res: Response) => {
    const { sessionId, data } = req.body as { sessionId?: unknown; data?: unknown };
    if (typeof sessionId !== 'string' || typeof data !== 'string') {
      res.status(400).json({ ok: false, error: 'sessionId and data string are required.' });
      return;
    }
    if (Buffer.byteLength(data, 'utf8') > MAX_STDIN_BYTES) {
      res.status(400).json({ ok: false, error: 'Input chunk exceeds limit.' });
      return;
    }
    const session = activeSessions.get(sessionId);
    if (!session || session.closed) {
      res.status(404).json({ ok: false, error: 'Process is no longer running.' });
      return;
    }
    try {
      session.child.stdin.write(data);
      res.json({ ok: true });
    } catch {
      res.status(409).json({ ok: false, error: 'Failed to write to process stdin.' });
    }
  });

  // Stop / kill a running C process (Ctrl+C or Stop button)
  app.post('/api/run-c/stop', async (req: Request, res: Response) => {
    const { sessionId } = req.body as { sessionId?: unknown };
    if (typeof sessionId !== 'string') {
      res.status(400).json({ ok: false, error: 'sessionId is required.' });
      return;
    }
    const session = activeSessions.get(sessionId);
    if (session && !session.closed) {
      try {
        session.child.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
    res.json({ ok: true });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // Vite 8 still calls transport.connect() inside /@vite/client even when hmr/ws are false.
    // Disable the WS connection attempt while keeping updateStyle/createHotContext exports intact.
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const code = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            'void handleMessage;',
          )
          .replace(
            'setupForwardConsoleHandler(transport, forwardConsole);',
            'void forwardConsole;',
          )
          .replaceAll(
            'throw new SendBeforeConnectError("send was called before connect");',
            'return;',
          )
          .replaceAll(
            'throw new SendBeforeConnectError("invoke was called before connect");',
            'return Promise.resolve(undefined);',
          );
        res.type('application/javascript').send(code);
      } catch (err) {
        next(err);
      }
    });

    app.get('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req: Request, res: Response) => {
      res
        .type('application/javascript')
        .send('export default function registerDevSW() {}');
    });

    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Mr.code server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
