import React, { useMemo, useState } from 'react';
import { FileCode2, Search, X } from 'lucide-react';
import { WorkspaceNode } from '../types';

interface SearchSidebarProps {
  nodes: WorkspaceNode[];
  onJumpToMatch: (path: string, line: number) => void;
}

interface SearchMatch {
  path: string;
  name: string;
  line: number;
  preview: string;
}

export const SearchSidebar: React.FC<SearchSidebarProps> = ({ nodes, onJumpToMatch }) => {
  const [query, setQuery] = useState('');

  const results = useMemo<SearchMatch[]>(() => {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const lower = trimmed.toLowerCase();
    const matches: SearchMatch[] = [];

    for (const node of nodes) {
      if (node.type !== 'file' || !node.content) continue;
      const lines = node.content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].toLowerCase().includes(lower)) {
          matches.push({
            path: node.path,
            name: node.name,
            line: i + 1,
            preview: lines[i].trim(),
          });
          if (matches.length >= 120) return matches;
        }
      }
    }
    return matches;
  }, [nodes, query]);

  const groupedCount = useMemo(() => {
    const fileSet = new Set(results.map((r) => r.path));
    return fileSet.size;
  }, [results]);

  return (
    <div className="flex h-full flex-col bg-[#252526] text-[#cccccc]">
      <div className="flex h-9 shrink-0 items-center px-3 border-b border-[#2b2b2b]">
        <span className="text-[12px] font-semibold tracking-wide text-[#cccccc]">Search</span>
      </div>

      <div className="p-2.5 border-b border-[#2b2b2b]">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#858585]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search across files..."
            aria-label="Search workspace files"
            className="h-8 w-full rounded-sm border border-[#3c3c3c] bg-[#3c3c3c]/70 pl-8 pr-7 text-[12px] text-[#f0f0f0] placeholder-[#858585] outline-none focus:border-[#007acc]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-1.5 rounded p-0.5 text-[#858585] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {query.trim().length > 0 && (
          <div className="mt-2 text-[11px] text-[#858585] tabular-nums">
            {results.length} {results.length === 1 ? 'result' : 'results'} · {groupedCount}{' '}
            {groupedCount === 1 ? 'file' : 'files'}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto py-1">
        {query.trim().length === 0 ? (
          <div className="px-4 py-6 text-[12px] text-[#858585]">
            Type a variable, function, or keyword to jump straight to that line.
          </div>
        ) : results.length === 0 ? (
          <div className="px-4 py-6 text-[12px] text-[#858585]">
            No matches found for &ldquo;{query.trim()}&rdquo;.
          </div>
        ) : (
          results.map((match, idx) => (
            <button
              key={`${match.path}-${match.line}-${idx}`}
              type="button"
              onClick={() => onJumpToMatch(match.path, match.line)}
              className="flex w-full flex-col gap-0.5 px-3 py-1.5 text-left hover:bg-[#2a2d2e] border-b border-[#2b2b2b]/60 transition-colors"
            >
              <div className="flex items-center gap-1.5 text-[12px] text-[#d4d4d4]">
                <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#519aba]" />
                <span className="truncate font-medium">{match.name}</span>
                <span className="text-[11px] text-[#858585] font-mono tabular-nums ml-auto shrink-0">
                  :{match.line}
                </span>
              </div>
              <div className="truncate pl-5 font-mono text-[11px] text-[#9d9d9d]">
                {match.preview}
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
};
