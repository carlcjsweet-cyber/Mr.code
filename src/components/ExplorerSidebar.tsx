import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileCode2,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderArchive,
  Pencil,
  Trash2,
  Upload,
  Check,
  X,
} from 'lucide-react';
import { WorkspaceNode } from '../types';
import { getParentPath } from '../lib/fileUtils';

interface ExplorerSidebarProps {
  workspaceName: string;
  nodes: WorkspaceNode[];
  activePath: string | null;
  expandedFolders: Set<string>;
  onToggleFolder: (path: string) => void;
  onSelectFile: (path: string) => void;
  onCreateFile: (parentPath: string, name: string) => void;
  onCreateFolder: (parentPath: string, name: string) => void;
  onRenameNode: (oldPath: string, newName: string) => void;
  onDeleteNode: (path: string) => void;
  onDownloadFile: (path: string) => void;
  onOpenLocalFile: () => void;
  onOpenLocalFolder: () => void;
  onExportZip: () => void;
  onCollapseAll: () => void;
  isNativeFolderLinked: boolean;
}

interface TreeNodeProps {
  node: WorkspaceNode;
  depth: number;
  allNodes: WorkspaceNode[];
  activePath: string | null;
  expandedFolders: Set<string>;
  renamingPath: string | null;
  renameDraft: string;
  confirmDeletePath: string | null;
  onToggleFolder: (path: string) => void;
  onSelectFile: (path: string) => void;
  onStartRename: (node: WorkspaceNode) => void;
  onChangeRenameDraft: (val: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  onAskDelete: (path: string) => void;
  onConfirmDelete: (path: string) => void;
  onCancelDelete: () => void;
  onDownloadFile: (path: string) => void;
  onStartNewChild: (parentPath: string, kind: 'file' | 'folder') => void;
}

const getFileIcon = (name: string) => {
  const lower = name.toLowerCase();
  if (lower.endsWith('.c')) return <FileCode2 className="h-4 w-4 shrink-0 text-[#519aba]" />;
  if (lower.endsWith('.h')) return <FileCode2 className="h-4 w-4 shrink-0 text-[#a074c4]" />;
  return <FileText className="h-4 w-4 shrink-0 text-[#858585]" />;
};

const TreeNodeItem: React.FC<TreeNodeProps> = ({
  node,
  depth,
  allNodes,
  activePath,
  expandedFolders,
  renamingPath,
  renameDraft,
  confirmDeletePath,
  onToggleFolder,
  onSelectFile,
  onStartRename,
  onChangeRenameDraft,
  onCommitRename,
  onCancelRename,
  onAskDelete,
  onConfirmDelete,
  onCancelDelete,
  onDownloadFile,
  onStartNewChild,
}) => {
  const isFolder = node.type === 'folder';
  const isExpanded = expandedFolders.has(node.path);
  const isActive = activePath === node.path;
  const isRenaming = renamingPath === node.path;
  const isDeleting = confirmDeletePath === node.path;

  const children = isFolder
    ? allNodes
        .filter((n) => getParentPath(n.path) === node.path)
        .sort((a, b) => {
          if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
          return a.name.localeCompare(b.name);
        })
    : [];

  return (
    <div>
      <div
        className={`group flex min-h-[30px] md:min-h-[26px] items-center gap-1 pr-2 text-[13px] cursor-pointer select-none transition-colors ${
          isActive
            ? 'bg-[#094771] text-white'
            : 'text-[#cccccc] hover:bg-[#2a2d2e]'
        }`}
        style={{ paddingLeft: `${8 + depth * 12}px` }}
        onClick={() => {
          if (isRenaming || isDeleting) return;
          if (isFolder) onToggleFolder(node.path);
          else onSelectFile(node.path);
        }}
      >
        {isFolder ? (
          <>
            {isExpanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#cccccc]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#cccccc]" />
            )}
            {isExpanded ? (
              <FolderOpen className="h-4 w-4 shrink-0 text-[#dcb67a]" />
            ) : (
              <Folder className="h-4 w-4 shrink-0 text-[#dcb67a]" />
            )}
          </>
        ) : (
          <>
            <span className="w-3.5 shrink-0" />
            {getFileIcon(node.name)}
          </>
        )}

        {isRenaming ? (
          <div className="flex flex-1 items-center gap-1 min-w-0" onClick={(e) => e.stopPropagation()}>
            <input
              autoFocus
              value={renameDraft}
              onChange={(e) => onChangeRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onCommitRename();
                if (e.key === 'Escape') onCancelRename();
              }}
              onBlur={onCommitRename}
              className="w-full min-w-0 bg-[#3c3c3c] px-1.5 py-0.5 text-[12px] text-white border border-[#007acc] outline-none"
            />
          </div>
        ) : (
          <span className="flex-1 truncate font-sans">{node.name}</span>
        )}

        {!isFolder && node.isDirty && !isRenaming && !isDeleting && (
          <span className="text-[11px] font-medium text-[#e2c08d] shrink-0" title="Unsaved changes">
            M
          </span>
        )}

        {isDeleting ? (
          <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => onConfirmDelete(node.path)}
              title="Confirm delete"
              aria-label={`Confirm delete ${node.name}`}
              className="rounded p-0.5 text-[#f48771] hover:bg-[#3c3c3c]"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onCancelDelete}
              title="Cancel"
              aria-label="Cancel delete"
              className="rounded p-0.5 text-[#cccccc] hover:bg-[#3c3c3c]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : !isRenaming ? (
          <div
            className={`flex items-center gap-0.5 shrink-0 ${
              isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
            } transition-opacity`}
            onClick={(e) => e.stopPropagation()}
          >
            {isFolder && (
              <button
                type="button"
                onClick={() => onStartNewChild(node.path, 'file')}
                title="New file in folder"
                aria-label={`New file in ${node.name}`}
                className="rounded p-0.5 text-[#cccccc] hover:bg-[#3c3c3c] hover:text-white"
              >
                <FilePlus className="h-3.5 w-3.5" />
              </button>
            )}
            {!isFolder && (
              <button
                type="button"
                onClick={() => onDownloadFile(node.path)}
                title="Download file"
                aria-label={`Download ${node.name}`}
                className="rounded p-0.5 text-[#cccccc] hover:bg-[#3c3c3c] hover:text-white"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onStartRename(node)}
              title="Rename"
              aria-label={`Rename ${node.name}`}
              className="rounded p-0.5 text-[#cccccc] hover:bg-[#3c3c3c] hover:text-white"
            >
              <Pencil className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => onAskDelete(node.path)}
              title="Delete"
              aria-label={`Delete ${node.name}`}
              className="rounded p-0.5 text-[#cccccc] hover:bg-[#3c3c3c] hover:text-[#f48771]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}
      </div>

      {isFolder && isExpanded && (
        <div>
          {children.map((child) => (
            <TreeNodeItem
              key={child.id}
              node={child}
              depth={depth + 1}
              allNodes={allNodes}
              activePath={activePath}
              expandedFolders={expandedFolders}
              renamingPath={renamingPath}
              renameDraft={renameDraft}
              confirmDeletePath={confirmDeletePath}
              onToggleFolder={onToggleFolder}
              onSelectFile={onSelectFile}
              onStartRename={onStartRename}
              onChangeRenameDraft={onChangeRenameDraft}
              onCommitRename={onCommitRename}
              onCancelRename={onCancelRename}
              onAskDelete={onAskDelete}
              onConfirmDelete={onConfirmDelete}
              onCancelDelete={onCancelDelete}
              onDownloadFile={onDownloadFile}
              onStartNewChild={onStartNewChild}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const ExplorerSidebar: React.FC<ExplorerSidebarProps> = ({
  workspaceName,
  nodes,
  activePath,
  expandedFolders,
  onToggleFolder,
  onSelectFile,
  onCreateFile,
  onCreateFolder,
  onRenameNode,
  onDeleteNode,
  onDownloadFile,
  onOpenLocalFile,
  onOpenLocalFolder,
  onExportZip,
  onCollapseAll,
  isNativeFolderLinked,
}) => {
  const [creating, setCreating] = useState<{ parentPath: string; kind: 'file' | 'folder' } | null>(null);
  const [createDraft, setCreateDraft] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);

  const rootNodes = nodes
    .filter((n) => getParentPath(n.path) === '')
    .sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

  const fileCount = nodes.filter((n) => n.type === 'file').length;

  const commitCreate = () => {
    const trimmed = createDraft.trim();
    if (!creating || !trimmed) {
      setCreating(null);
      setCreateDraft('');
      return;
    }
    if (creating.kind === 'file') {
      const normalized = trimmed.includes('.') ? trimmed : `${trimmed}.c`;
      onCreateFile(creating.parentPath, normalized);
    } else {
      onCreateFolder(creating.parentPath, trimmed);
    }
    setCreating(null);
    setCreateDraft('');
  };

  const commitRename = () => {
    const trimmed = renameDraft.trim();
    if (renamingPath && trimmed) {
      onRenameNode(renamingPath, trimmed);
    }
    setRenamingPath(null);
    setRenameDraft('');
  };

  return (
    <div className="flex h-full flex-col bg-[#252526] text-[#cccccc]">
      <div className="flex h-9 shrink-0 items-center justify-between px-3 border-b border-[#2b2b2b]">
        <span className="text-[12px] font-semibold tracking-wide text-[#cccccc]">Explorer</span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => {
              setCreating({ parentPath: '', kind: 'file' });
              setCreateDraft('');
            }}
            title="New C file"
            aria-label="New C file"
            className="flex h-7 w-7 items-center justify-center rounded hover:bg-[#3c3c3c] text-[#cccccc] hover:text-white"
          >
            <FilePlus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCreating({ parentPath: '', kind: 'folder' });
              setCreateDraft('');
            }}
            title="New folder"
            aria-label="New folder"
            className="flex h-7 w-7 items-center justify-center rounded hover:bg-[#3c3c3c] text-[#cccccc] hover:text-white"
          >
            <FolderPlus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onCollapseAll}
            title="Collapse folders"
            aria-label="Collapse all folders"
            className="flex h-7 w-7 items-center justify-center rounded hover:bg-[#3c3c3c] text-[#cccccc] hover:text-white"
          >
            <Folder className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Quick Open / Export actions */}
      <div className="grid grid-cols-2 gap-1.5 px-2.5 py-2 border-b border-[#2b2b2b]">
        <button
          type="button"
          onClick={onOpenLocalFile}
          className="flex h-8 items-center justify-center gap-1.5 rounded-sm border border-[#3c3c3c] bg-[#2d2d2d] px-2 text-[12px] text-[#cccccc] whitespace-nowrap hover:bg-[#3a3d41] hover:text-white transition-colors"
        >
          <Upload className="h-3.5 w-3.5 shrink-0" />
          <span>Open File</span>
        </button>
        <button
          type="button"
          onClick={onOpenLocalFolder}
          className="flex h-8 items-center justify-center gap-1.5 rounded-sm border border-[#3c3c3c] bg-[#2d2d2d] px-2 text-[12px] text-[#cccccc] whitespace-nowrap hover:bg-[#3a3d41] hover:text-white transition-colors"
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0" />
          <span>Open Folder</span>
        </button>
      </div>

      {/* Workspace root section */}
      <div className="flex items-center justify-between px-3 py-1.5 text-[11px] font-semibold tracking-wide text-[#bbbbbb] border-b border-[#2b2b2b]">
        <span className="truncate">{workspaceName}</span>
        <span className="text-[#858585] font-normal tabular-nums shrink-0 ml-2">
          {fileCount} {fileCount === 1 ? 'file' : 'files'}
          {isNativeFolderLinked ? ' · disk' : ''}
        </span>
      </div>

      {/* Inline create input */}
      {creating && (
        <div className="flex items-center gap-1.5 px-3 py-1.5 bg-[#2a2d2e] border-b border-[#3c3c3c]">
          {creating.kind === 'folder' ? (
            <Folder className="h-4 w-4 shrink-0 text-[#dcb67a]" />
          ) : (
            <FileCode2 className="h-4 w-4 shrink-0 text-[#519aba]" />
          )}
          <input
            autoFocus
            value={createDraft}
            onChange={(e) => setCreateDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitCreate();
              if (e.key === 'Escape') {
                setCreating(null);
                setCreateDraft('');
              }
            }}
            onBlur={commitCreate}
            placeholder={creating.kind === 'folder' ? 'folder-name' : 'program.c'}
            className="w-full min-w-0 bg-[#3c3c3c] px-1.5 py-0.5 text-[12px] text-white border border-[#007acc] outline-none"
          />
        </div>
      )}

      {/* File tree list */}
      <div className="flex-1 overflow-y-auto py-1">
        {rootNodes.length === 0 ? (
          <div className="px-4 py-6 text-center text-[12px] text-[#858585]">
            <p className="mb-3">No files in this folder yet.</p>
            <button
              type="button"
              onClick={() => {
                setCreating({ parentPath: '', kind: 'file' });
                setCreateDraft('main.c');
              }}
              className="rounded-sm bg-[#007acc] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#1f8ad2]"
            >
              Create main.c
            </button>
          </div>
        ) : (
          rootNodes.map((node) => (
            <TreeNodeItem
              key={node.id}
              node={node}
              depth={0}
              allNodes={nodes}
              activePath={activePath}
              expandedFolders={expandedFolders}
              renamingPath={renamingPath}
              renameDraft={renameDraft}
              confirmDeletePath={confirmDeletePath}
              onToggleFolder={onToggleFolder}
              onSelectFile={onSelectFile}
              onStartRename={(n) => {
                setRenamingPath(n.path);
                setRenameDraft(n.name);
              }}
              onChangeRenameDraft={setRenameDraft}
              onCommitRename={commitRename}
              onCancelRename={() => {
                setRenamingPath(null);
                setRenameDraft('');
              }}
              onAskDelete={(p) => setConfirmDeletePath(p)}
              onConfirmDelete={(p) => {
                onDeleteNode(p);
                setConfirmDeletePath(null);
              }}
              onCancelDelete={() => setConfirmDeletePath(null)}
              onDownloadFile={onDownloadFile}
              onStartNewChild={(parentPath, kind) => {
                setCreating({ parentPath, kind });
                setCreateDraft('');
                if (!expandedFolders.has(parentPath)) onToggleFolder(parentPath);
              }}
            />
          ))
        )}
      </div>

      {/* Export folder footer */}
      <div className="shrink-0 border-t border-[#2b2b2b] p-2.5">
        <button
          type="button"
          onClick={onExportZip}
          className="flex h-8 w-full items-center justify-center gap-2 rounded-sm border border-[#3c3c3c] bg-[#2d2d2d] text-[12px] font-medium text-[#d4d4d4] hover:bg-[#3a3d41] hover:text-white transition-colors"
        >
          <FolderArchive className="h-3.5 w-3.5" />
          <span>Export Folder (.zip)</span>
        </button>
      </div>
    </div>
  );
};
