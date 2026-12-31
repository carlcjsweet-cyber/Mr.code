import { zipSync, strToU8 } from 'fflate';
import { RustProjectFile, WorkspaceNode } from '../types';

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, filename);
}

export function exportWorkspaceAsZip(workspaceName: string, nodes: WorkspaceNode[]): void {
  const entries: Record<string, Uint8Array> = {};
  const safeRoot = workspaceName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'c-project';

  for (const node of nodes) {
    if (node.type === 'file') {
      entries[`${safeRoot}/${node.path}`] = strToU8(node.content ?? '');
    }
  }

  const zipped = zipSync(entries, { level: 6 });
  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);
  const blob = new Blob([copy], { type: 'application/zip' });
  triggerDownload(blob, `${safeRoot}.zip`);
}

export function exportRustProjectAsZip(files: RustProjectFile[]): void {
  const entries: Record<string, Uint8Array> = {};
  for (const file of files) {
    entries[`ccode-studio-android-rust/${file.path}`] = strToU8(file.content);
  }
  const zipped = zipSync(entries, { level: 6 });
  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);
  const blob = new Blob([copy], { type: 'application/zip' });
  triggerDownload(blob, 'ccode-studio-android-rust.zip');
}

export function normalizeNodePath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .join('/');
}

export function collectParentFolders(filePath: string): string[] {
  const parts = filePath.split('/');
  const folders: string[] = [];
  for (let i = 0; i < parts.length - 1; i++) {
    folders.push(parts.slice(0, i + 1).join('/'));
  }
  return folders;
}

export function isSupportedSourceFile(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.endsWith('.c') ||
    lower.endsWith('.h') ||
    lower.endsWith('.cpp') ||
    lower.endsWith('.hpp') ||
    lower.endsWith('.txt') ||
    lower.endsWith('.md') ||
    lower === 'makefile'
  );
}

export function getFileBaseName(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1] || path;
}

export function getParentPath(path: string): string {
  const parts = path.split('/');
  if (parts.length <= 1) return '';
  return parts.slice(0, -1).join('/');
}
