import express, { Request, Response } from 'express';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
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

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ccode-'));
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
    console.log(`CCode Studio server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
