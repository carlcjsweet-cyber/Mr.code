import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Files,
  Menu,
  PanelBottom,
  Play,
  Save,
  Search,
  Smartphone,
  X,
} from 'lucide-react';
import {
  ActiveEngine,
  ActivityView,
  EngineMode,
  FileSystemDirectoryHandleLike,
  FileSystemFileHandleLike,
  RunResultPayload,
  RustProjectFile,
  TerminalEntry,
  WorkspaceNode,
} from './types';
import {
  DEFAULT_WORKSPACE_NAME,
  DEFAULT_WORKSPACE_NODES,
  NEW_FILE_TEMPLATE,
} from './lib/defaultWorkspace';
import { RUST_ANDROID_PROJECT_FILES } from './lib/rustAndroidProject';
import { runCInterpreterInteractive } from './lib/cInterpreter';
import {
  collectParentFolders,
  downloadTextFile,
  exportRustProjectAsZip,
  exportWorkspaceAsZip,
  getFileBaseName,
  getParentPath,
  isSupportedSourceFile,
  normalizeNodePath,
} from './lib/fileUtils';
import { CodeEditor, CodeEditorHandle } from './components/CodeEditor';
import { ExplorerSidebar } from './components/ExplorerSidebar';
import { SearchSidebar } from './components/SearchSidebar';
import { RustAndroidSidebar } from './components/RustAndroidSidebar';
import { TerminalPanel } from './components/TerminalPanel';
import { ExternalTerminalWindow } from './components/ExternalTerminalWindow';
import { PWAInstallButton } from './components/PWAInstallButton';
import { MobileSymbolBar } from './components/MobileSymbolBar';
import { useOnlineStatus } from './hooks/usePWAInstall';

const STORAGE_KEY = 'mr_code_workspace_v1';
const LEGACY_STORAGE_KEY = 'ccode_studio_workspace_v1';

interface PersistedWorkspace {
  workspaceName: string;
  nodes: WorkspaceNode[];
  openTabs: string[];
  activePath: string | null;
}

function loadInitialWorkspace(): PersistedWorkspace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedWorkspace>;
      if (Array.isArray(parsed.nodes) && parsed.nodes.length > 0) {
        return {
          workspaceName:
            typeof parsed.workspaceName === 'string' && parsed.workspaceName.trim()
              ? parsed.workspaceName
              : DEFAULT_WORKSPACE_NAME,
          nodes: parsed.nodes,
          openTabs: Array.isArray(parsed.openTabs) ? parsed.openTabs : ['main.c'],
          activePath: typeof parsed.activePath === 'string' ? parsed.activePath : null,
        };
      }
    }
  } catch {
    // Fall back to starter workspace
  }
  return {
    workspaceName: DEFAULT_WORKSPACE_NAME,
    nodes: DEFAULT_WORKSPACE_NODES,
    openTabs: ['main.c'],
    activePath: 'main.c',
  };
}

function makeId(prefix = 'entry'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function getLanguageLabel(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.c')) return 'C';
  if (lower.endsWith('.h')) return 'C Header';
  if (lower.endsWith('.cpp') || lower.endsWith('.hpp')) return 'C++';
  if (lower.endsWith('.rs')) return 'Rust';
  if (lower.endsWith('.toml')) return 'TOML';
  if (lower.endsWith('.json')) return 'JSON';
  if (lower.endsWith('.sh')) return 'Shell';
  if (lower.endsWith('.md')) return 'Markdown';
  return 'Plain Text';
}

export default function App() {
  const initial = useMemo(() => loadInitialWorkspace(), []);

  const [workspaceName, setWorkspaceName] = useState<string>(initial.workspaceName);
  const [nodes, setNodes] = useState<WorkspaceNode[]>(initial.nodes);
  const [openTabs, setOpenTabs] = useState<string[]>(initial.openTabs);
  const [activePath, setActivePath] = useState<string | null>(initial.activePath);
  const [activeRustFile, setActiveRustFile] = useState<RustProjectFile | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set(['examples']));

  const [activityView, setActivityView] = useState<ActivityView>('explorer');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState<boolean>(false);
  const [terminalOpen, setTerminalOpen] = useState<boolean>(false);
  const [externalTerminalOpen, setExternalTerminalOpen] = useState<boolean>(false);
  const [terminalMaximized, setTerminalMaximized] = useState<boolean>(false);
  const [terminalHeight, setTerminalHeight] = useState<number>(210);
  const [showSymbolBar, setShowSymbolBar] = useState<boolean>(true);
  const isOnline = useOnlineStatus();

  const [cursor, setCursor] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [engineMode, setEngineMode] = useState<EngineMode>('auto');
  const [detectedCompiler, setDetectedCompiler] = useState<string | null>(null);
  const [activeEngine, setActiveEngine] = useState<ActiveEngine>('checking');
  const [stdinValue, setStdinValue] = useState<string>('');
  const [isRunning, setIsRunning] = useState<boolean>(false);

  const [terminalEntries, setTerminalEntries] = useState<TerminalEntry[]>(() => [
    {
      id: makeId('term'),
      kind: 'info',
      text: 'Mr.code terminal ready. Press Run or type "help" for commands.',
      timestamp: Date.now(),
    },
  ]);

  const [toast, setToast] = useState<string | null>(null);
  const [copiedRustPath, setCopiedRustPath] = useState<string | null>(null);

  const editorRef = useRef<CodeEditorHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const dirHandleRef = useRef<FileSystemDirectoryHandleLike | null>(null);
  const fileHandlesRef = useRef<Map<string, FileSystemFileHandleLike>>(new Map());
  const toastTimerRef = useRef<number | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const interpreterCancelRef = useRef<boolean>(false);
  const interpreterInputResolverRef = useRef<((value: string | null) => void) | null>(null);

  const showNotice = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  const appendTerminal = useCallback((kind: TerminalEntry['kind'], text: string) => {
    setTerminalEntries((prev) => [
      ...prev.slice(-240),
      { id: makeId('term'), kind, text, timestamp: Date.now() },
    ]);
  }, []);

  const appendStreamChunk = useCallback(
    (kind: 'stdout' | 'stderr' | 'stdin', chunk: string) => {
      if (!chunk) return;
      setTerminalEntries((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.inline && last.kind === kind) {
          const updated = [...prev];
          updated[updated.length - 1] = {
            ...last,
            text: last.text + chunk,
          };
          return updated;
        }
        return [
          ...prev.slice(-240),
          { id: makeId('term'), kind, text: chunk, timestamp: Date.now(), inline: true },
        ];
      });
    },
    [],
  );

  // Persist workspace to localStorage whenever nodes or tabs change
  useEffect(() => {
    try {
      const payload: PersistedWorkspace = {
        workspaceName,
        nodes,
        openTabs,
        activePath,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [workspaceName, nodes, openTabs, activePath]);

  // Probe server GCC/Clang availability on boot
  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { compiler?: string | null; version?: string | null } | null) => {
        if (cancelled) return;
        if (data?.compiler) {
          setDetectedCompiler(data.compiler);
          setActiveEngine(data.compiler as ActiveEngine);
        } else {
          setDetectedCompiler(null);
          setActiveEngine('interpreter');
        }
      })
      .catch(() => {
        if (cancelled) return;
        setDetectedCompiler(null);
        setActiveEngine('interpreter');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeNode = useMemo(
    () => nodes.find((n) => n.path === activePath && n.type === 'file') ?? null,
    [nodes, activePath],
  );

  const ensureTabOpen = useCallback((filePath: string) => {
    setActiveRustFile(null);
    setOpenTabs((prev) => (prev.includes(filePath) ? prev : [...prev, filePath]));
    setActivePath(filePath);
    const parents = collectParentFolders(filePath);
    if (parents.length > 0) {
      setExpandedFolders((prev) => {
        const next = new Set(prev);
        parents.forEach((p) => next.add(p));
        return next;
      });
    }
  }, []);

  const handleCloseTab = useCallback(
    (tabPath: string) => {
      setOpenTabs((prev) => {
        const idx = prev.indexOf(tabPath);
        const next = prev.filter((p) => p !== tabPath);
        if (activePath === tabPath) {
          const fallback = next[Math.max(0, idx - 1)] ?? null;
          setActivePath(fallback);
        }
        return next;
      });
    },
    [activePath],
  );

  const handleUpdateActiveContent = useCallback(
    (nextContent: string) => {
      if (!activePath) return;
      setNodes((prev) =>
        prev.map((node) =>
          node.path === activePath
            ? { ...node, content: nextContent, isDirty: true, updatedAt: Date.now() }
            : node,
        ),
      );
    },
    [activePath],
  );

  const handleSaveActive = useCallback(async () => {
    if (!activeNode) return;
    const content = activeNode.content ?? '';

    const nativeHandle = fileHandlesRef.current.get(activeNode.path);
    if (nativeHandle && typeof nativeHandle.createWritable === 'function') {
      try {
        const writable = await nativeHandle.createWritable();
        await writable.write(content);
        await writable.close();
        setNodes((prev) =>
          prev.map((n) => (n.path === activeNode.path ? { ...n, isDirty: false } : n)),
        );
        showNotice(`Saved ${activeNode.name} to disk`);
        return;
      } catch {
        // Fallback to localStorage mark saved
      }
    }

    setNodes((prev) =>
      prev.map((n) => (n.path === activeNode.path ? { ...n, isDirty: false } : n)),
    );
    showNotice(`Saved ${activeNode.name}`);
  }, [activeNode, showNotice]);

  const handleCreateFile = useCallback(
    (parentPath: string, name: string) => {
      const fullPath = normalizeNodePath(parentPath ? `${parentPath}/${name}` : name);
      if (!fullPath) return;
      if (nodes.some((n) => n.path === fullPath)) {
        ensureTabOpen(fullPath);
        showNotice(`${name} already exists`);
        return;
      }
      const isC = fullPath.toLowerCase().endsWith('.c');
      const newNode: WorkspaceNode = {
        id: makeId('file'),
        name: getFileBaseName(fullPath),
        path: fullPath,
        type: 'file',
        content: isC ? NEW_FILE_TEMPLATE : '',
        isDirty: false,
        updatedAt: Date.now(),
      };
      setNodes((prev) => [...prev, newNode]);
      ensureTabOpen(fullPath);
      setMobileDrawerOpen(false);
      showNotice(`Created ${newNode.name}`);
    },
    [nodes, ensureTabOpen, showNotice],
  );

  const handleCreateFolder = useCallback(
    (parentPath: string, name: string) => {
      const fullPath = normalizeNodePath(parentPath ? `${parentPath}/${name}` : name);
      if (!fullPath) return;
      if (nodes.some((n) => n.path === fullPath)) {
        showNotice(`Folder ${name} already exists`);
        return;
      }
      const newFolder: WorkspaceNode = {
        id: makeId('folder'),
        name: getFileBaseName(fullPath),
        path: fullPath,
        type: 'folder',
        updatedAt: Date.now(),
      };
      setNodes((prev) => [...prev, newFolder]);
      setExpandedFolders((prev) => {
        const next = new Set(prev);
        next.add(fullPath);
        return next;
      });
    },
    [nodes, showNotice],
  );

  const handleRenameNode = useCallback(
    (oldPath: string, newName: string) => {
      const cleanName = newName.replace(/[\\/]/g, '').trim();
      if (!cleanName) return;
      const parent = getParentPath(oldPath);
      const newPath = parent ? `${parent}/${cleanName}` : cleanName;
      if (newPath === oldPath) return;
      if (nodes.some((n) => n.path === newPath)) {
        showNotice(`"${cleanName}" already exists`);
        return;
      }

      setNodes((prev) =>
        prev.map((node) => {
          if (node.path === oldPath) {
            return { ...node, name: cleanName, path: newPath, updatedAt: Date.now() };
          }
          if (node.path.startsWith(`${oldPath}/`)) {
            const suffix = node.path.slice(oldPath.length);
            return { ...node, path: `${newPath}${suffix}`, updatedAt: Date.now() };
          }
          return node;
        }),
      );

      setOpenTabs((prev) =>
        prev.map((t) => {
          if (t === oldPath) return newPath;
          if (t.startsWith(`${oldPath}/`)) return `${newPath}${t.slice(oldPath.length)}`;
          return t;
        }),
      );

      if (activePath === oldPath) setActivePath(newPath);
      else if (activePath?.startsWith(`${oldPath}/`)) {
        setActivePath(`${newPath}${activePath.slice(oldPath.length)}`);
      }
    },
    [nodes, activePath, showNotice],
  );

  const handleDeleteNode = useCallback(
    (targetPath: string) => {
      setNodes((prev) =>
        prev.filter((n) => n.path !== targetPath && !n.path.startsWith(`${targetPath}/`)),
      );
      setOpenTabs((prev) =>
        prev.filter((t) => t !== targetPath && !t.startsWith(`${targetPath}/`)),
      );
      if (activePath === targetPath || activePath?.startsWith(`${targetPath}/`)) {
        setActivePath(null);
      }
      fileHandlesRef.current.delete(targetPath);
      showNotice(`Deleted ${getFileBaseName(targetPath)}`);
    },
    [activePath, showNotice],
  );

  const handleDownloadFile = useCallback(
    (filePath: string) => {
      const target = nodes.find((n) => n.path === filePath && n.type === 'file');
      if (!target) return;
      downloadTextFile(target.name, target.content ?? '');
      showNotice(`Downloaded ${target.name}`);
    },
    [nodes, showNotice],
  );

  const handleExportWorkspaceZip = useCallback(() => {
    exportWorkspaceAsZip(workspaceName, nodes);
    showNotice(`Exported ${workspaceName}.zip`);
  }, [workspaceName, nodes, showNotice]);

  // Open single .c / .h file from disk
  const handleOpenLocalFile = useCallback(async () => {
    const win = window as unknown as {
      showOpenFilePicker?: (opts?: unknown) => Promise<FileSystemFileHandleLike[]>;
    };
    if (typeof win.showOpenFilePicker === 'function') {
      try {
        const [handle] = await win.showOpenFilePicker({
          multiple: false,
          types: [
            {
              description: 'C source and header files',
              accept: { 'text/plain': ['.c', '.h', '.cpp', '.hpp', '.txt', '.md'] },
            },
          ],
        });
        if (handle) {
          const file = await handle.getFile();
          const content = await file.text();
          const cleanName = normalizeNodePath(file.name);
          fileHandlesRef.current.set(cleanName, handle);
          setNodes((prev) => {
            const exists = prev.some((n) => n.path === cleanName);
            if (exists) {
              return prev.map((n) =>
                n.path === cleanName
                  ? { ...n, content, isDirty: false, updatedAt: Date.now() }
                  : n,
              );
            }
            return [
              ...prev,
              {
                id: makeId('file'),
                name: getFileBaseName(cleanName),
                path: cleanName,
                type: 'file',
                content,
                isDirty: false,
                updatedAt: Date.now(),
              },
            ];
          });
          ensureTabOpen(cleanName);
          setMobileDrawerOpen(false);
          showNotice(`Opened ${file.name}`);
          return;
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        // Fall through to <input type="file">
      }
    }
    fileInputRef.current?.click();
  }, [ensureTabOpen, showNotice]);

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const content = await file.text();
    const cleanName = normalizeNodePath(file.name);
    setNodes((prev) => {
      const exists = prev.some((n) => n.path === cleanName);
      if (exists) {
        return prev.map((n) =>
          n.path === cleanName
            ? { ...n, content, isDirty: false, updatedAt: Date.now() }
            : n,
        );
      }
      return [
        ...prev,
        {
          id: makeId('file'),
          name: getFileBaseName(cleanName),
          path: cleanName,
          type: 'file',
          content,
          isDirty: false,
          updatedAt: Date.now(),
        },
      ];
    });
    ensureTabOpen(cleanName);
    setMobileDrawerOpen(false);
    showNotice(`Opened ${file.name}`);
  };

  // Open entire local folder from disk
  const handleOpenLocalFolder = useCallback(async () => {
    const win = window as unknown as {
      showDirectoryPicker?: () => Promise<FileSystemDirectoryHandleLike>;
    };
    if (typeof win.showDirectoryPicker === 'function') {
      try {
        const dirHandle = await win.showDirectoryPicker();
        dirHandleRef.current = dirHandle;
        const collected: WorkspaceNode[] = [];
        const folderSet = new Set<string>();
        const newHandles = new Map<string, FileSystemFileHandleLike>();

        const walk = async (handle: unknown, prefix: string) => {
          const iterHandle = handle as {
            values(): AsyncIterable<FileSystemDirectoryHandleLike | FileSystemFileHandleLike>;
          };
          for await (const entry of iterHandle.values()) {
            if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
            const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
            if (entry.kind === 'directory') {
              folderSet.add(relPath);
              collected.push({
                id: makeId('folder'),
                name: entry.name,
                path: relPath,
                type: 'folder',
                updatedAt: Date.now(),
              });
              await walk(entry, relPath);
            } else if (entry.kind === 'file' && isSupportedSourceFile(entry.name)) {
              const file = await entry.getFile();
              const content = await file.text();
              newHandles.set(relPath, entry);
              collected.push({
                id: makeId('file'),
                name: entry.name,
                path: relPath,
                type: 'file',
                content,
                isDirty: false,
                updatedAt: Date.now(),
              });
            }
          }
        };

        await walk(dirHandle, '');
        if (collected.length > 0) {
          fileHandlesRef.current = newHandles;
          setWorkspaceName(dirHandle.name);
          setNodes(collected);
          setExpandedFolders(folderSet);
          const firstC =
            collected.find((n) => n.type === 'file' && n.name.toLowerCase().endsWith('.c')) ??
            collected.find((n) => n.type === 'file');
          if (firstC) {
            setOpenTabs([firstC.path]);
            setActivePath(firstC.path);
          } else {
            setOpenTabs([]);
            setActivePath(null);
          }
          setMobileDrawerOpen(false);
          showNotice(`Opened folder "${dirHandle.name}"`);
        } else {
          showNotice('No supported C/text files found in folder');
        }
        return;
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        // Fallback to webkitdirectory input (works in iframes & Android Chrome)
      }
    }
    folderInputRef.current?.click();
  }, [showNotice]);

  const handleFolderInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList);
    const firstRel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '';
    const rootName = firstRel.includes('/') ? firstRel.split('/')[0] : 'opened-folder';

    const collected: WorkspaceNode[] = [];
    const folderSet = new Set<string>();

    for (const file of files) {
      if (!isSupportedSourceFile(file.name)) continue;
      const rawRel =
        (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const stripped = rawRel.startsWith(`${rootName}/`)
        ? rawRel.slice(rootName.length + 1)
        : rawRel;
      const cleanPath = normalizeNodePath(stripped);
      if (!cleanPath) continue;

      for (const parent of collectParentFolders(cleanPath)) {
        if (!folderSet.has(parent)) {
          folderSet.add(parent);
          collected.push({
            id: makeId('folder'),
            name: getFileBaseName(parent),
            path: parent,
            type: 'folder',
            updatedAt: Date.now(),
          });
        }
      }

      const content = await file.text();
      collected.push({
        id: makeId('file'),
        name: getFileBaseName(cleanPath),
        path: cleanPath,
        type: 'file',
        content,
        isDirty: false,
        updatedAt: Date.now(),
      });
    }

    e.target.value = '';
    if (collected.length === 0) {
      showNotice('No .c or .h files found in that folder');
      return;
    }

    dirHandleRef.current = null;
    fileHandlesRef.current.clear();
    setWorkspaceName(rootName);
    setNodes(collected);
    setExpandedFolders(folderSet);
    const firstC =
      collected.find((n) => n.type === 'file' && n.name.toLowerCase().endsWith('.c')) ??
      collected.find((n) => n.type === 'file');
    if (firstC) {
      setOpenTabs([firstC.path]);
      setActivePath(firstC.path);
    }
    setActiveRustFile(null);
    setMobileDrawerOpen(false);
    showNotice(`Opened folder "${rootName}"`);
  };

  const renderRunResult = useCallback(
    (result: RunResultPayload, label: string) => {
      if (result.compileWarnings) {
        appendTerminal('warning', result.compileWarnings.trimEnd());
      }
      if (!result.compiled) {
        appendTerminal('stderr', result.compileError || 'Compilation failed.');
        appendTerminal('exit', `[${label}] exited with code ${result.exitCode ?? 1}`);
        return;
      }
      if (result.stdout) {
        appendTerminal('stdout', result.stdout.replace(/\n$/, ''));
      }
      if (result.stderr) {
        appendTerminal('stderr', result.stderr.replace(/\n$/, ''));
      }
      if (result.timedOut) {
        appendTerminal('warning', 'Execution timed out after 3 seconds.');
      }
      if (result.truncated) {
        appendTerminal('warning', 'Output truncated at 64 KB limit.');
      }
      appendTerminal(
        'exit',
        `[${label}] process exited with code ${result.exitCode ?? 0} (${result.runMs} ms)`,
      );
    },
    [appendTerminal],
  );

  const handleStopRun = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    const sid = activeSessionIdRef.current;
    if (sid) {
      activeSessionIdRef.current = null;
      void fetch('/api/run-c/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: sid }),
      }).catch(() => {});
      appendTerminal('warning', '^C (process terminated)');
    }
    interpreterCancelRef.current = true;
    if (interpreterInputResolverRef.current) {
      const resolve = interpreterInputResolverRef.current;
      interpreterInputResolverRef.current = null;
      resolve(null);
      appendTerminal('warning', '^C (process terminated)');
    }
    setIsRunning(false);
  }, [appendTerminal]);

  const handleSendInput = useCallback(
    (line: string) => {
      // Echo the typed input inline just like VS Code's integrated terminal
      appendStreamChunk('stdin', `${line}\n`);

      if (interpreterInputResolverRef.current) {
        const resolve = interpreterInputResolverRef.current;
        interpreterInputResolverRef.current = null;
        resolve(line);
        return;
      }

      const sid = activeSessionIdRef.current;
      if (sid) {
        void fetch('/api/run-c/input', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: sid, data: `${line}\n` }),
        }).catch(() => {
          appendTerminal('stderr', 'Failed to send input to running program.');
        });
      }
    },
    [appendStreamChunk, appendTerminal],
  );

  // Clean up any active SSE stream on unmount
  useEffect(() => {
    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, []);

  const runWithInterpreter = useCallback(
    async (source: string) => {
      interpreterCancelRef.current = false;
      setActiveEngine('interpreter');
      const result = await runCInterpreterInteractive(
        source,
        {
          onStdout: (chunk) => appendStreamChunk('stdout', chunk),
          onStderr: (chunk) => appendStreamChunk('stderr', chunk),
          requestInput: () =>
            new Promise<string | null>((resolve) => {
              if (interpreterCancelRef.current) {
                resolve(null);
                return;
              }
              interpreterInputResolverRef.current = resolve;
            }),
          isCancelled: () => interpreterCancelRef.current,
        },
        stdinValue ? `${stdinValue}\n` : '',
      );
      interpreterInputResolverRef.current = null;
      if (!result.compiled && result.compileError) {
        appendTerminal('stderr', result.compileError);
      }
      if (!interpreterCancelRef.current) {
        appendTerminal(
          'exit',
          `[interpreter] process exited with code ${result.exitCode ?? 0} (${result.runMs} ms)`,
        );
      }
      setIsRunning(false);
    },
    [appendStreamChunk, appendTerminal, stdinValue],
  );

  const runProgram = useCallback(
    async (targetPath?: string, extraCompileFiles?: string[]) => {
      // Stop any previous running process before launching a new one
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (activeSessionIdRef.current) {
        const oldSid = activeSessionIdRef.current;
        activeSessionIdRef.current = null;
        void fetch('/api/run-c/stop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: oldSid }),
        }).catch(() => {});
      }
      interpreterCancelRef.current = true;
      if (interpreterInputResolverRef.current) {
        const resolve = interpreterInputResolverRef.current;
        interpreterInputResolverRef.current = null;
        resolve(null);
      }

      const resolvedPath = targetPath ?? activePath;
      const targetNode = nodes.find((n) => n.path === resolvedPath && n.type === 'file');
      if (!targetNode) {
        setExternalTerminalOpen(true);
        appendTerminal('stderr', 'No active .c file selected to run.');
        return;
      }
      if (!targetNode.path.toLowerCase().endsWith('.c')) {
        setExternalTerminalOpen(true);
        appendTerminal('warning', `"${targetNode.name}" is not a .c source file.`);
        return;
      }

      setExternalTerminalOpen(true);
      setIsRunning(true);

      const cmdLabel =
        extraCompileFiles && extraCompileFiles.length > 0
          ? `gcc ${extraCompileFiles.join(' ')} -o program.out && ./program.out`
          : `gcc ${targetNode.path} -o program.out && ./program.out`;
      appendTerminal('command', `$ ${cmdLabel}`);

      const useInterpreterDirectly = engineMode === 'interpreter' || (!isOnline && engineMode === 'auto');
      if (useInterpreterDirectly) {
        if (!isOnline && engineMode === 'auto') {
          appendTerminal('info', 'Offline mode — executing with built-in C interpreter.');
        }
        await runWithInterpreter(targetNode.content ?? '');
        return;
      }

      try {
        const response = await fetch('/api/run-c/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            files: nodes
              .filter((n) => n.type === 'file')
              .map((n) => ({ path: n.path, content: n.content ?? '' })),
            activeFile: targetNode.path,
            compileFiles: extraCompileFiles,
            stdin: stdinValue,
            flags: ['-Wall', '-std=c11', '-lm'],
          }),
        });

        if (response.status === 503 && engineMode === 'auto') {
          appendTerminal(
            'info',
            'Server C compiler unavailable — switching to built-in C interpreter.',
          );
          await runWithInterpreter(targetNode.content ?? '');
          return;
        }

        const data = (await response.json()) as {
          ok: boolean;
          sessionId?: string;
          engine: string;
          compiled: boolean;
          compileError?: string;
          compileWarnings?: string;
          exitCode?: number | null;
          error?: string;
        };

        if (!response.ok || !data.ok) {
          throw new Error(data.error || 'Compiler request failed.');
        }

        setActiveEngine(data.engine as ActiveEngine);
        const engineLabel = data.engine.toUpperCase();

        if (!data.compiled || !data.sessionId) {
          appendTerminal('stderr', data.compileError || 'Compilation failed.');
          appendTerminal('exit', `[${engineLabel}] exited with code ${data.exitCode ?? 1}`);
          setIsRunning(false);
          return;
        }

        const sessionId = data.sessionId;
        activeSessionIdRef.current = sessionId;

        const es = new EventSource(`/api/run-c/stream/${encodeURIComponent(sessionId)}`);
        eventSourceRef.current = es;

        es.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data) as {
              type: 'stdout' | 'stderr' | 'warning' | 'exit';
              data?: string;
              exitCode?: number | null;
              timedOut?: boolean;
              runMs?: number;
            };

            if (payload.type === 'stdout' && payload.data) {
              appendStreamChunk('stdout', payload.data);
            } else if (payload.type === 'stderr' && payload.data) {
              appendStreamChunk('stderr', payload.data);
            } else if (payload.type === 'warning' && payload.data) {
              appendTerminal('warning', payload.data.trimEnd());
            } else if (payload.type === 'exit') {
              es.close();
              if (eventSourceRef.current === es) eventSourceRef.current = null;
              if (activeSessionIdRef.current === sessionId) activeSessionIdRef.current = null;
              if (payload.timedOut) {
                appendTerminal('warning', 'Execution timed out after 120 seconds.');
              }
              appendTerminal(
                'exit',
                `[${engineLabel}] process exited with code ${payload.exitCode ?? 0} (${payload.runMs ?? 0} ms)`,
              );
              setIsRunning(false);
            }
          } catch {
            // Ignore malformed SSE frames
          }
        };

        es.onerror = () => {
          if (eventSourceRef.current === es) {
            es.close();
            eventSourceRef.current = null;
          }
          if (activeSessionIdRef.current === sessionId) {
            activeSessionIdRef.current = null;
            appendTerminal('stderr', 'Lost connection to running process.');
            setIsRunning(false);
          }
        };
      } catch (err: unknown) {
        if (engineMode === 'auto') {
          appendTerminal(
            'info',
            'Compiler endpoint unreachable — running with built-in C interpreter fallback.',
          );
          await runWithInterpreter(targetNode.content ?? '');
        } else {
          appendTerminal('stderr', err instanceof Error ? err.message : 'Execution failed.');
          setIsRunning(false);
        }
      }
    },
    [
      activePath,
      nodes,
      engineMode,
      stdinValue,
      isOnline,
      appendTerminal,
      appendStreamChunk,
      runWithInterpreter,
    ],
  );

  const handleTerminalCommand = useCallback(
    (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      const parts = trimmed.split(/\s+/);
      const cmd = parts[0].toLowerCase();

      if (cmd === 'clear' || cmd === 'cls') {
        setTerminalEntries([]);
        return;
      }

      appendTerminal('command', `$ ${trimmed}`);

      if (cmd === 'help') {
        appendTerminal(
          'info',
          [
            'Available commands:',
            '  run                  Compile and run the active .c file',
            '  gcc <file.c> ...     Compile specified project .c files and run',
            '  ls                   List files in the current workspace',
            '  cat <file>           Print file contents',
            '  pwd                  Show workspace folder name',
            '  engine               Show active compiler/interpreter mode',
            '  clear                Clear terminal output',
          ].join('\n'),
        );
        return;
      }

      if (cmd === 'pwd') {
        appendTerminal('stdout', `/${workspaceName}`);
        return;
      }

      if (cmd === 'engine') {
        appendTerminal(
          'info',
          `Mode: ${engineMode} · Server compiler: ${detectedCompiler ?? 'none'} · Active: ${activeEngine}`,
        );
        return;
      }

      if (cmd === 'ls') {
        const list = nodes
          .slice()
          .sort((a, b) => a.path.localeCompare(b.path))
          .map((n) => (n.type === 'folder' ? `${n.path}/` : n.path))
          .join('\n');
        appendTerminal('stdout', list || '(empty workspace)');
        return;
      }

      if (cmd === 'cat') {
        const target = parts[1];
        if (!target) {
          appendTerminal('stderr', 'Usage: cat <path>');
          return;
        }
        const found = nodes.find((n) => n.type === 'file' && (n.path === target || n.name === target));
        if (!found) {
          appendTerminal('stderr', `cat: ${target}: No such file`);
          return;
        }
        appendTerminal('stdout', found.content ?? '');
        return;
      }

      if (cmd === 'run' || cmd === './a.out' || cmd === './program.out') {
        void runProgram();
        return;
      }

      if (cmd === 'gcc' || cmd === 'cc' || cmd === 'clang') {
        const cArgs = parts.slice(1).filter((a) => a.toLowerCase().endsWith('.c'));
        if (cArgs.length === 0) {
          void runProgram();
          return;
        }
        const matched: string[] = [];
        for (const arg of cArgs) {
          const found = nodes.find(
            (n) => n.type === 'file' && (n.path === arg || n.name === arg),
          );
          if (!found) {
            appendTerminal('stderr', `${cmd}: ${arg}: No such file or directory`);
            return;
          }
          matched.push(found.path);
        }
        void runProgram(matched[0], matched);
        return;
      }

      appendTerminal('stderr', `Unknown command: ${cmd}. Type "help" for available commands.`);
    },
    [appendTerminal, workspaceName, engineMode, detectedCompiler, activeEngine, nodes, runProgram],
  );

  // Drag-to-resize terminal height on desktop
  const handleStartTerminalResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = terminalHeight;

    const onMove = (ev: MouseEvent) => {
      const delta = startY - ev.clientY;
      const next = Math.max(120, Math.min(window.innerHeight - 180, startH + delta));
      setTerminalHeight(next);
      setTerminalMaximized(false);
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isMod = e.metaKey || e.ctrlKey;
      if (isMod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen((prev) => !prev);
      } else if (isMod && e.key === '`') {
        e.preventDefault();
        setTerminalOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleCopyRustFile = useCallback(
    async (file: RustProjectFile) => {
      try {
        await navigator.clipboard.writeText(file.content);
        setCopiedRustPath(file.path);
        showNotice(`Copied ${file.path}`);
        window.setTimeout(() => setCopiedRustPath(null), 1600);
      } catch {
        showNotice('Clipboard unavailable');
      }
    },
    [showNotice],
  );

  const handleActivityClick = (view: ActivityView) => {
    if (activityView === view && sidebarOpen) {
      setSidebarOpen(false);
    } else {
      setActivityView(view);
      setSidebarOpen(true);
    }
  };

  const renderSidebarContent = () => {
    if (activityView === 'search') {
      return (
        <SearchSidebar
          nodes={nodes}
          onJumpToMatch={(path, line) => {
            ensureTabOpen(path);
            setMobileDrawerOpen(false);
            requestAnimationFrame(() => editorRef.current?.jumpToLine(line));
          }}
        />
      );
    }
    if (activityView === 'rust') {
      return (
        <RustAndroidSidebar
          files={RUST_ANDROID_PROJECT_FILES}
          activeRustPath={activeRustFile?.path ?? null}
          onSelectRustFile={(file) => {
            setActiveRustFile(file);
            setMobileDrawerOpen(false);
          }}
          onDownloadZip={() => {
            exportRustProjectAsZip(RUST_ANDROID_PROJECT_FILES);
            showNotice('Downloaded Rust Android ZIP');
          }}
          onCopyFile={handleCopyRustFile}
          copiedPath={copiedRustPath}
        />
      );
    }
    return (
      <ExplorerSidebar
        workspaceName={workspaceName}
        nodes={nodes}
        activePath={activeRustFile ? null : activePath}
        expandedFolders={expandedFolders}
        onToggleFolder={(path) => {
          setExpandedFolders((prev) => {
            const next = new Set(prev);
            if (next.has(path)) next.delete(path);
            else next.add(path);
            return next;
          });
        }}
        onSelectFile={(path) => {
          ensureTabOpen(path);
          setMobileDrawerOpen(false);
        }}
        onCreateFile={handleCreateFile}
        onCreateFolder={handleCreateFolder}
        onRenameNode={handleRenameNode}
        onDeleteNode={handleDeleteNode}
        onDownloadFile={handleDownloadFile}
        onOpenLocalFile={handleOpenLocalFile}
        onOpenLocalFolder={handleOpenLocalFolder}
        onExportZip={handleExportWorkspaceZip}
        onCollapseAll={() => setExpandedFolders(new Set())}
        isNativeFolderLinked={dirHandleRef.current !== null}
      />
    );
  };

  const currentLanguage = activeRustFile
    ? getLanguageLabel(activeRustFile.path)
    : activeNode
      ? getLanguageLabel(activeNode.path)
      : 'Plain Text';

  const statusEngineLabel =
    activeEngine === 'checking'
      ? 'Checking compiler'
      : activeEngine === 'interpreter'
        ? 'C Interpreter'
        : activeEngine.toUpperCase();

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[#1e1e1e] text-[#d4d4d4]">
      {/* Hidden fallback pickers for mobile & iframe local file/folder opening */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".c,.h,.cpp,.hpp,.txt,.md"
        className="hidden"
        onChange={handleFileInputChange}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={handleFolderInputChange}
      />

      {/* Top Title / Action Bar */}
      <header className="flex h-11 md:h-9 shrink-0 items-center justify-between gap-4 border-b border-[#3c3c3c] bg-[#323233] px-2.5 md:px-3">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Open files drawer"
            className="flex h-9 w-9 md:hidden items-center justify-center rounded-sm text-[#cccccc] hover:bg-[#3c3c3c] shrink-0"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-sans text-[13px] font-semibold tracking-tight text-[#e7e7e7] whitespace-nowrap shrink-0">
            Mr.code
          </span>
        </div>

        <nav className="hidden md:flex items-center gap-5 text-[12px] text-[#bdbdbd] min-w-0 truncate">
          <span className="truncate font-mono text-[11.5px] text-[#a6a6a6]">
            {workspaceName}
            {activeRustFile
              ? ` / rust-android / ${activeRustFile.path}`
              : activeNode
                ? ` / ${activeNode.path}`
                : ''}
          </span>
        </nav>

        <div className="flex items-center gap-1.5 shrink-0">
          {!activeRustFile && activeNode && (
            <button
              type="button"
              onClick={() => void handleSaveActive()}
              title="Save file (Ctrl+S)"
              aria-label="Save active file"
              className="flex h-8 md:h-7 items-center gap-1.5 rounded-sm px-2.5 text-[12px] text-[#d4d4d4] whitespace-nowrap shrink-0 hover:bg-[#424244] transition-colors"
            >
              <Save className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Save</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowSymbolBar((s) => !s)}
            title="Toggle C coding symbol bar"
            aria-label="Toggle symbol bar"
            className={`hidden md:flex h-7 items-center rounded-sm px-2 font-mono text-[11.5px] whitespace-nowrap shrink-0 transition-colors ${
              showSymbolBar
                ? 'bg-[#3c3c3c] text-white'
                : 'text-[#bdbdbd] hover:bg-[#424244]'
            }`}
          >
            {'{ }'}
          </button>

          <PWAInstallButton compact />

          <button
            type="button"
            onClick={() => {
              setExternalTerminalOpen((open) => !open);
              if (terminalOpen) setTerminalOpen(false);
            }}
            title="Open external terminal window"
            aria-label="Open external terminal window"
            className={`flex h-8 w-8 md:h-7 md:w-7 items-center justify-center rounded-sm shrink-0 transition-colors ${
              externalTerminalOpen
                ? 'bg-[#3c3c3c] text-white'
                : 'text-[#bdbdbd] hover:bg-[#424244]'
            }`}
          >
            <ExternalLink className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setTerminalOpen((o) => !o)}
            title="Toggle docked terminal panel"
            aria-label="Toggle docked terminal panel"
            className={`hidden sm:flex h-7 w-7 items-center justify-center rounded-sm shrink-0 transition-colors ${
              terminalOpen
                ? 'bg-[#3c3c3c] text-white'
                : 'text-[#bdbdbd] hover:bg-[#424244]'
            }`}
          >
            <PanelBottom className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => void runProgram()}
            disabled={isRunning || !activeNode}
            title="Compile and run in external terminal window (Ctrl+Enter)"
            className="flex h-8 md:h-7 items-center gap-1.5 rounded-sm bg-[#007acc] px-3 text-[12px] font-medium text-white whitespace-nowrap shrink-0 hover:bg-[#1f8ad2] disabled:opacity-50 transition-colors"
          >
            <Play className="h-3.5 w-3.5 fill-current shrink-0" />
            <span>Run</span>
          </button>
        </div>
      </header>

      {/* Main Workbench Area */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {/* Desktop Activity Bar */}
        <aside
          aria-label="Primary views"
          className="hidden md:flex w-12 shrink-0 flex-col items-center justify-between border-r border-[#2b2b2b] bg-[#333333] py-1"
        >
          <div className="flex w-full flex-col items-center">
            <button
              type="button"
              onClick={() => handleActivityClick('explorer')}
              title="Explorer"
              aria-label="Explorer view"
              className={`relative flex h-12 w-full items-center justify-center transition-colors ${
                activityView === 'explorer' && sidebarOpen
                  ? 'text-white bg-[#2a2d2e]'
                  : 'text-[#858585] hover:text-white'
              }`}
            >
              <Files className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => handleActivityClick('search')}
              title="Search"
              aria-label="Search view"
              className={`relative flex h-12 w-full items-center justify-center transition-colors ${
                activityView === 'search' && sidebarOpen
                  ? 'text-white bg-[#2a2d2e]'
                  : 'text-[#858585] hover:text-white'
              }`}
            >
              <Search className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => handleActivityClick('rust')}
              title="Rust Android Project"
              aria-label="Rust Android project view"
              className={`relative flex h-12 w-full items-center justify-center transition-colors ${
                activityView === 'rust' && sidebarOpen
                  ? 'text-white bg-[#2a2d2e]'
                  : 'text-[#858585] hover:text-white'
              }`}
            >
              <Smartphone className="h-5 w-5" />
            </button>
          </div>
        </aside>

        {/* Desktop Sidebar */}
        {sidebarOpen && (
          <aside className="hidden md:flex w-[252px] shrink-0 flex-col border-r border-[#3c3c3c] bg-[#252526] overflow-hidden">
            {renderSidebarContent()}
          </aside>
        )}

        {/* Mobile Slide-Over Drawer */}
        {mobileDrawerOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div
              className="fixed inset-0 bg-black/60"
              onClick={() => setMobileDrawerOpen(false)}
              aria-hidden="true"
            />
            <div className="relative z-10 flex h-full w-[84vw] max-w-[320px] flex-col border-r border-[#3c3c3c] bg-[#252526]">
              <div className="flex h-11 shrink-0 items-center justify-between border-b border-[#3c3c3c] bg-[#333333] px-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setActivityView('explorer')}
                    className={`flex h-9 items-center gap-1.5 rounded-sm px-2.5 text-[12px] font-medium whitespace-nowrap ${
                      activityView === 'explorer'
                        ? 'bg-[#252526] text-white'
                        : 'text-[#a6a6a6]'
                    }`}
                  >
                    <Files className="h-4 w-4" />
                    <span>Files</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivityView('search')}
                    className={`flex h-9 items-center gap-1.5 rounded-sm px-2.5 text-[12px] font-medium whitespace-nowrap ${
                      activityView === 'search'
                        ? 'bg-[#252526] text-white'
                        : 'text-[#a6a6a6]'
                    }`}
                  >
                    <Search className="h-4 w-4" />
                    <span>Search</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivityView('rust')}
                    className={`flex h-9 items-center gap-1.5 rounded-sm px-2.5 text-[12px] font-medium whitespace-nowrap ${
                      activityView === 'rust'
                        ? 'bg-[#252526] text-white'
                        : 'text-[#a6a6a6]'
                    }`}
                  >
                    <Smartphone className="h-4 w-4" />
                    <span>Rust</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="Close drawer"
                  className="flex h-9 w-9 items-center justify-center text-[#cccccc]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-hidden">{renderSidebarContent()}</div>
              <div className="shrink-0 border-t border-[#3c3c3c] bg-[#1e1e1e] p-2.5">
                <PWAInstallButton fullWidth />
              </div>
            </div>
          </div>
        )}

        {/* Editor + Symbol Bar + Terminal Column */}
        <main className="flex flex-1 min-w-0 flex-col bg-[#1e1e1e] overflow-hidden">
          {/* Open Tabs Bar */}
          <div className="no-scrollbar flex h-9 shrink-0 items-center overflow-x-auto border-b border-[#2b2b2b] bg-[#252526]">
            {openTabs.map((tabPath) => {
              const node = nodes.find((n) => n.path === tabPath);
              if (!node) return null;
              const isSelected = !activeRustFile && activePath === tabPath;
              return (
                <div
                  key={tabPath}
                  onClick={() => {
                    setActiveRustFile(null);
                    setActivePath(tabPath);
                  }}
                  className={`group flex h-full shrink-0 cursor-pointer items-center gap-2 border-r border-[#2b2b2b] px-3 text-[12.5px] select-none transition-colors ${
                    isSelected
                      ? 'bg-[#1e1e1e] text-white border-t border-t-[#007acc]'
                      : 'bg-[#2d2d2d] text-[#969696] hover:bg-[#323233] hover:text-[#d4d4d4]'
                  }`}
                >
                  <FileCode2
                    className={`h-3.5 w-3.5 shrink-0 ${
                      tabPath.toLowerCase().endsWith('.h') ? 'text-[#a074c4]' : 'text-[#519aba]'
                    }`}
                  />
                  <span className="whitespace-nowrap">{node.name}</span>
                  {node.isDirty && (
                    <span className="text-[10px] text-[#e2c08d]" title="Unsaved changes">
                      ●
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCloseTab(tabPath);
                    }}
                    aria-label={`Close ${node.name}`}
                    className="rounded p-0.5 text-[#858585] hover:bg-[#3c3c3c] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}

            {activeRustFile && (
              <div className="flex h-full shrink-0 items-center gap-2 border-r border-[#2b2b2b] border-t border-t-[#dea584] bg-[#1e1e1e] px-3 text-[12.5px] text-white">
                <Smartphone className="h-3.5 w-3.5 shrink-0 text-[#dea584]" />
                <span className="whitespace-nowrap font-mono text-[12px]">
                  {activeRustFile.path.split('/').pop()}
                </span>
                <span className="text-[11px] text-[#858585]">read-only</span>
                <button
                  type="button"
                  onClick={() => setActiveRustFile(null)}
                  aria-label="Close Rust file preview"
                  className="rounded p-0.5 text-[#858585] hover:bg-[#3c3c3c] hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Rust preview banner or editor breadcrumb */}
          {activeRustFile ? (
            <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-[#2b2b2b] bg-[#252526]/70 px-3 text-[11.5px] text-[#a6a6a6]">
              <span className="truncate font-mono">
                mr-code-android-rust / {activeRustFile.path}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyRustFile(activeRustFile)}
                  className="flex items-center gap-1 rounded-sm px-2 py-0.5 text-[#cccccc] hover:bg-[#3c3c3c] hover:text-white whitespace-nowrap"
                >
                  <Copy className="h-3 w-3" />
                  <span>{copiedRustPath === activeRustFile.path ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportRustProjectAsZip(RUST_ANDROID_PROJECT_FILES);
                    showNotice('Downloaded Rust Android ZIP');
                  }}
                  className="flex items-center gap-1 rounded-sm bg-[#007acc] px-2 py-0.5 text-white hover:bg-[#1f8ad2] whitespace-nowrap"
                >
                  <Download className="h-3 w-3" />
                  <span>Download ZIP</span>
                </button>
              </div>
            </div>
          ) : activeNode ? (
            <div className="flex h-7 shrink-0 items-center justify-between gap-2 border-b border-[#2b2b2b] bg-[#1e1e1e] px-3 text-[11.5px] text-[#858585]">
              <span className="truncate font-mono">
                {workspaceName} / {activeNode.path.split('/').join(' / ')}
              </span>
              <button
                type="button"
                onClick={() => handleDownloadFile(activeNode.path)}
                className="flex items-center gap-1 text-[#9d9d9d] hover:text-white whitespace-nowrap shrink-0"
              >
                <Download className="h-3 w-3" />
                <span className="hidden sm:inline">Download</span>
              </button>
            </div>
          ) : null}

          {/* Code Editor Viewport */}
          <div className="flex-1 min-h-0 overflow-hidden">
            {activeRustFile ? (
              <CodeEditor
                value={activeRustFile.content}
                filename={activeRustFile.path}
                onChange={() => {}}
                onSave={() => {}}
                onRun={() => {}}
                onCursorChange={(line, col) => setCursor({ line, col })}
                readOnly
              />
            ) : activeNode ? (
              <CodeEditor
                ref={editorRef}
                value={activeNode.content ?? ''}
                filename={activeNode.name}
                onChange={handleUpdateActiveContent}
                onSave={() => void handleSaveActive()}
                onRun={() => void runProgram()}
                onCursorChange={(line, col) => setCursor({ line, col })}
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center text-[#858585]">
                <FileCode2 className="h-10 w-10 text-[#3c3c3c]" />
                <div>
                  <p className="text-[14px] font-medium text-[#cccccc]">No file open</p>
                  <p className="mt-1 text-[12px] text-[#858585]">
                    Create a new C program or open a local file or folder to start editing.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCreateFile('', 'main.c')}
                    className="rounded-sm bg-[#007acc] px-3.5 py-2 text-[12px] font-medium text-white hover:bg-[#1f8ad2]"
                  >
                    New main.c
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenLocalFile()}
                    className="rounded-sm border border-[#3c3c3c] bg-[#252526] px-3.5 py-2 text-[12px] text-[#d4d4d4] hover:bg-[#2d2d2d]"
                  >
                    Open File
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenLocalFolder()}
                    className="rounded-sm border border-[#3c3c3c] bg-[#252526] px-3.5 py-2 text-[12px] text-[#d4d4d4] hover:bg-[#2d2d2d]"
                  >
                    Open Folder
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Mobile / C Coding Symbol Bar */}
          {!activeRustFile && activeNode && showSymbolBar && (
            <MobileSymbolBar
              onInsert={(text, offset) => editorRef.current?.insertAtCursor(text, offset)}
            />
          )}

          {/* Resizable Terminal Panel */}
          {terminalOpen && (
            <>
              <div
                onMouseDown={handleStartTerminalResize}
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize terminal height"
                className="hidden md:block h-1 shrink-0 cursor-row-resize bg-transparent hover:bg-[#007acc] transition-colors"
              />
              <div
                className="shrink-0 overflow-hidden"
                style={{
                  height: terminalMaximized ? '52vh' : `${terminalHeight}px`,
                }}
              >
                <TerminalPanel
                  entries={terminalEntries}
                  isRunning={isRunning}
                  engineMode={engineMode}
                  detectedCompiler={detectedCompiler}
                  activeEngine={activeEngine}
                  stdinValue={stdinValue}
                  onStdinChange={setStdinValue}
                  onEngineModeChange={(mode) => {
                    setEngineMode(mode);
                    if (mode === 'interpreter') setActiveEngine('interpreter');
                    else if (detectedCompiler) setActiveEngine(detectedCompiler as ActiveEngine);
                  }}
                  onSubmitCommand={handleTerminalCommand}
                  onSendInput={handleSendInput}
                  onStopRun={handleStopRun}
                  onClear={() => setTerminalEntries([])}
                  onRunActive={() => void runProgram()}
                  onPopOut={() => {
                    setTerminalOpen(false);
                    setExternalTerminalOpen(true);
                  }}
                  onClose={() => setTerminalOpen(false)}
                  isMaximized={terminalMaximized}
                  onToggleMaximize={() => setTerminalMaximized((m) => !m)}
                />
              </div>
            </>
          )}
        </main>
      </div>

      {/* External Floating / Fullscreen Terminal Window */}
      {externalTerminalOpen && (
        <ExternalTerminalWindow
          entries={terminalEntries}
          activeFileName={activeNode?.name ?? null}
          isRunning={isRunning}
          engineMode={engineMode}
          detectedCompiler={detectedCompiler}
          activeEngine={activeEngine}
          stdinValue={stdinValue}
          onStdinChange={setStdinValue}
          onEngineModeChange={(mode) => {
            setEngineMode(mode);
            if (mode === 'interpreter') setActiveEngine('interpreter');
            else if (detectedCompiler) setActiveEngine(detectedCompiler as ActiveEngine);
          }}
          onSubmitCommand={handleTerminalCommand}
          onSendInput={handleSendInput}
          onStopRun={handleStopRun}
          onClear={() => setTerminalEntries([])}
          onRunActive={() => void runProgram()}
          onDock={() => {
            setExternalTerminalOpen(false);
            setTerminalOpen(true);
          }}
          onClose={() => setExternalTerminalOpen(false)}
        />
      )}

      {/* Authentic VS Code Dark+ Status Bar */}
      <footer className="flex h-[22px] shrink-0 items-center justify-between gap-4 bg-[#007acc] px-3 text-[11px] font-medium text-white select-none">
        <div className="flex items-center gap-3 min-w-0 truncate">
          <span className="truncate">{workspaceName}</span>
          <span aria-hidden="true" className="opacity-60">
            ·
          </span>
          <span className="whitespace-nowrap">{statusEngineLabel}</span>
          {!isOnline && (
            <>
              <span aria-hidden="true" className="opacity-60">
                ·
              </span>
              <span className="whitespace-nowrap text-[#ffe69c]">Offline</span>
            </>
          )}
          {toast && (
            <>
              <span aria-hidden="true" className="opacity-60">
                ·
              </span>
              <span className="truncate text-[#e6f4ff]">{toast}</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0 tabular-nums font-mono text-[11px]">
          <span>
            Ln {cursor.line}, Col {cursor.col}
          </span>
          <span className="hidden sm:inline font-sans">Spaces: 4</span>
          <span className="hidden sm:inline font-sans">UTF-8</span>
          <span className="font-sans">{currentLanguage}</span>
        </div>
      </footer>
    </div>
  );
}
