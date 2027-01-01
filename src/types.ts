export type NodeType = 'file' | 'folder';

export interface WorkspaceNode {
  id: string;
  name: string;
  path: string;
  type: NodeType;
  content?: string;
  isDirty?: boolean;
  updatedAt: number;
}

export type ActivityView = 'explorer' | 'search' | 'rust';

export type EngineMode = 'auto' | 'gcc' | 'interpreter';

export type ActiveEngine = 'gcc' | 'cc' | 'clang' | 'interpreter' | 'checking';

export interface TerminalEntry {
  id: string;
  kind: 'command' | 'stdout' | 'stderr' | 'stdin' | 'info' | 'warning' | 'exit';
  text: string;
  timestamp: number;
  inline?: boolean;
}

export interface RunResultPayload {
  ok: boolean;
  engine: string;
  compiled: boolean;
  compileError: string;
  compileWarnings: string;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  truncated: boolean;
  compileMs: number;
  runMs: number;
}

export interface RustProjectFile {
  path: string;
  language: 'rust' | 'toml' | 'json' | 'markdown' | 'shell';
  description: string;
  content: string;
}

export interface FileSystemDirectoryHandleLike {
  name: string;
  kind: 'directory';
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileSystemFileHandleLike>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FileSystemDirectoryHandleLike>;
}

export interface FileSystemFileHandleLike {
  name: string;
  kind: 'file';
  getFile(): Promise<File>;
  createWritable(): Promise<{
    write(data: string): Promise<void>;
    close(): Promise<void>;
  }>;
}
