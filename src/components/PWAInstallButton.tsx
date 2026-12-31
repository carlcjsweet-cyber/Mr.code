import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  fullWidth?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  fullWidth = false,
}) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title="Install CCode Studio on your Android phone or desktop"
        aria-label="Install app"
        className={`flex items-center justify-center gap-1.5 rounded-sm border border-[#3c3c3c] bg-[#2d2d2d] text-[12px] font-medium text-[#d4d4d4] whitespace-nowrap shrink-0 hover:bg-[#3a3d41] hover:text-white transition-colors ${
          fullWidth ? 'h-9 w-full px-3' : compact ? 'h-8 px-2' : 'h-8 md:h-7 px-2.5'
        }`}
      >
        {isInstallable ? (
          <Download className="h-3.5 w-3.5 shrink-0 text-[#4ec9b0]" />
        ) : (
          <Smartphone className="h-3.5 w-3.5 shrink-0 text-[#4ec9b0]" />
        )}
        <span className={compact ? 'hidden sm:inline' : ''}>Install App</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-sm border border-[#3c3c3c] bg-[#252526] text-[#d4d4d4]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#3c3c3c] bg-[#323233] px-4 py-2.5">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-white">
                <Smartphone className="h-4 w-4 text-[#007acc]" />
                <span>Install CCode Studio</span>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="rounded p-1 text-[#a6a6a6] hover:bg-[#3c3c3c] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-4 text-[13px] leading-relaxed">
              {isIOS ? (
                <div className="space-y-2">
                  <p className="font-medium text-white">iPhone / iPad (Safari)</p>
                  <ol className="list-decimal space-y-1.5 pl-5 text-[#cccccc]">
                    <li>Open this app directly in Safari.</li>
                    <li>Tap the Share button in the browser toolbar.</li>
                    <li>Choose Add to Home Screen, then tap Add.</li>
                  </ol>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="font-medium text-white">
                    {isAndroid ? 'Android Phone (Chrome)' : 'Android Phone (Chrome / Edge)'}
                  </p>
                  <ol className="list-decimal space-y-1.5 pl-5 text-[#cccccc]">
                    <li>Open this app URL directly in Chrome on your Android phone (outside preview frames).</li>
                    <li>Tap the three-dot menu in the top-right corner of Chrome.</li>
                    <li>Tap Install app or Add to Home screen, then confirm Install.</li>
                  </ol>
                </div>
              )}

              <div className="border-t border-[#3c3c3c] pt-3 text-[12px] text-[#9d9d9d]">
                Once installed, CCode Studio launches fullscreen in standalone dark mode, stores your C files locally, and runs simple C programs offline via the built-in interpreter. For a native APK built with Rust, open the Rust Android view in the sidebar and download the ZIP package.
              </div>
            </div>

            <div className="flex justify-end border-t border-[#3c3c3c] bg-[#1e1e1e] px-4 py-2.5">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-sm bg-[#007acc] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#1f8ad2]"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
