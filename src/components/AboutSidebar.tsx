import React from 'react';
import { Code2, Cpu, Keyboard, Smartphone, TerminalSquare, User } from 'lucide-react';

export const AboutSidebar: React.FC = () => {
  return (
    <div className="flex h-full flex-col bg-[#252526] text-[#cccccc]">
      <div className="flex h-9 shrink-0 items-center justify-between px-3 border-b border-[#2b2b2b]">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#bbbbbb]">
          About
        </span>
        <span className="font-mono text-[11px] text-[#858585]">v0.2</span>
      </div>

      <div className="flex-1 overflow-y-auto px-3.5 py-4 space-y-4">
        {/* App identity header */}
        <div className="flex items-center gap-3">
          <img
            src="/icon.svg"
            alt="Mr.code icon"
            className="h-11 w-11 shrink-0 rounded-sm border border-[#3c3c3c]"
          />
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight text-[#f0f0f0] leading-tight">
              Mr.code
            </h2>
            <p className="mt-0.5 text-[11.5px] text-[#9d9d9d]">
              C Editor &amp; Interactive Terminal
            </p>
          </div>
        </div>

        {/* Description */}
        <p className="text-[12.5px] leading-[1.6] text-[#bdbdbd]">
          A lightweight, dark VS Code-style C programming environment built for Android phones and
          desktop. Write, organize, compile, and run your C programs and algorithms anywhere with a
          fast editor and an interactive terminal.
        </p>

        {/* Developer card */}
        <div className="rounded-sm border border-[#3c3c3c] bg-[#1e1e1e] p-3">
          <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#858585]">
            <User className="h-3.5 w-3.5 text-[#007acc]" />
            <span>Developer</span>
          </div>
          <p className="mt-1.5 text-[14px] font-semibold text-[#f0f0f0]">
            Mohamed Felouat
          </p>
          <p className="mt-0.5 text-[11.5px] text-[#9d9d9d]">
            Creator &amp; Maintainer of Mr.code
          </p>
        </div>

        {/* Key features */}
        <div className="space-y-2">
          <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#858585]">
            Features
          </h3>
          <ul className="space-y-2 text-[12px] text-[#c7c7c7]">
            <li className="flex items-start gap-2.5">
              <Code2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#569cd6]" />
              <span>C syntax highlighting, line numbers, and multi-tab file &amp; folder editing.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <TerminalSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4ec9b0]" />
              <span>
                External terminal with live keyboard input for <code className="font-mono text-[#d4d4d4]">scanf()</code>,{' '}
                <code className="font-mono text-[#d4d4d4]">getchar()</code>, and{' '}
                <code className="font-mono text-[#d4d4d4]">fgets()</code>.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Cpu className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#ce9178]" />
              <span>Hybrid execution with server GCC compilation and built-in offline C interpreter.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <Keyboard className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#dcdcaa]" />
              <span>Mobile-friendly C symbol toolbar for fast coding on touchscreens.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9cdcfe]" />
              <span>Local file/folder import, ZIP export, and Android 7.0+ (32-bit &amp; 64-bit) support.</span>
            </li>
          </ul>
        </div>

        {/* Version details */}
        <div className="border-t border-[#3c3c3c] pt-3 space-y-1.5 text-[11.5px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#858585]">Version</span>
            <span className="font-mono text-[#d4d4d4]">0.2</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#858585]">Compatibility</span>
            <span className="text-[#d4d4d4]">Android 7.0+ · Desktop</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#858585]">Architectures</span>
            <span className="font-mono text-[#d4d4d4]">arm64 · armv7</span>
          </div>
        </div>
      </div>
    </div>
  );
};
