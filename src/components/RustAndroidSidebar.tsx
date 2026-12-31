import React from 'react';
import { Copy, Download, FileCode2, FileJson, FileText, TerminalSquare } from 'lucide-react';
import { RustProjectFile } from '../types';

interface RustAndroidSidebarProps {
  files: RustProjectFile[];
  activeRustPath: string | null;
  onSelectRustFile: (file: RustProjectFile) => void;
  onDownloadZip: () => void;
  onCopyFile: (file: RustProjectFile) => void;
  copiedPath: string | null;
}

const getRustIcon = (lang: RustProjectFile['language']) => {
  if (lang === 'rust') return <FileCode2 className="h-4 w-4 shrink-0 text-[#dea584]" />;
  if (lang === 'json') return <FileJson className="h-4 w-4 shrink-0 text-[#cbcb41]" />;
  if (lang === 'shell') return <TerminalSquare className="h-4 w-4 shrink-0 text-[#89e051]" />;
  return <FileText className="h-4 w-4 shrink-0 text-[#858585]" />;
};

export const RustAndroidSidebar: React.FC<RustAndroidSidebarProps> = ({
  files,
  activeRustPath,
  onSelectRustFile,
  onDownloadZip,
  onCopyFile,
  copiedPath,
}) => {
  return (
    <div className="flex h-full flex-col bg-[#252526] text-[#cccccc]">
      <div className="flex h-9 shrink-0 items-center px-3 border-b border-[#2b2b2b]">
        <span className="text-[12px] font-semibold tracking-wide text-[#cccccc]">Rust Android</span>
      </div>

      <div className="px-3 py-3 border-b border-[#2b2b2b] text-[12px] leading-relaxed text-[#a6a6a6]">
        Native Android build powered by Rust and Tauri v2. Inspect each backend module below or download the complete package to build your APK locally.
      </div>

      <div className="flex-1 overflow-y-auto py-1">
        {files.map((file) => {
          const isActive = activeRustPath === file.path;
          const fileName = file.path.split('/').pop() || file.path;
          const dirName = file.path.includes('/')
            ? file.path.slice(0, file.path.lastIndexOf('/'))
            : 'root';

          return (
            <div
              key={file.path}
              onClick={() => onSelectRustFile(file)}
              className={`group flex cursor-pointer items-start gap-2 px-3 py-2 border-b border-[#2b2b2b]/50 transition-colors ${
                isActive ? 'bg-[#094771] text-white' : 'hover:bg-[#2a2d2e] text-[#cccccc]'
              }`}
            >
              <div className="mt-0.5">{getRustIcon(file.language)}</div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-[12px] font-medium">{fileName}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCopyFile(file);
                    }}
                    title="Copy source"
                    aria-label={`Copy ${fileName}`}
                    className="shrink-0 rounded p-0.5 text-[#a6a6a6] hover:bg-[#3c3c3c] hover:text-white"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className={`text-[11px] truncate ${isActive ? 'text-[#d4e8f7]' : 'text-[#858585]'}`}>
                  {dirName}
                  {copiedPath === file.path ? ' · Copied' : ''}
                </div>
                <div className={`mt-0.5 text-[11px] leading-snug ${isActive ? 'text-[#dcecf8]' : 'text-[#9d9d9d]'}`}>
                  {file.description}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="shrink-0 border-t border-[#2b2b2b] p-2.5">
        <button
          type="button"
          onClick={onDownloadZip}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-sm bg-[#007acc] text-[12px] font-medium text-white hover:bg-[#1f8ad2] transition-colors"
        >
          <Download className="h-4 w-4" />
          <span>Download Rust Android ZIP</span>
        </button>
      </div>
    </div>
  );
};
