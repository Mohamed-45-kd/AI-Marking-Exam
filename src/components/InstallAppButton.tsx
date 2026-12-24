import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

// Chrome, Edge and Samsung Internet fire this when the app can be installed; iPhone browsers never do.
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** "Install app" in the top bar. Hidden once Saxe runs as an installed app, or where it can't be installed. */
export const InstallAppButton: React.FC = () => {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(isStandalone);
  const [iosHelp, setIosHelp] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault(); // show our own button instead of the browser's banner
      setPrompt(e as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (installed || (!prompt && !isIos())) return null;

  const handleClick = async () => {
    if (!prompt) return setIosHelp((v) => !v);
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === 'accepted') setInstalled(true);
    setPrompt(null); // a prompt can be used once
  };

  return (
    <span className="relative">
      <button
        onClick={handleClick}
        aria-expanded={prompt ? undefined : iosHelp}
        className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 bg-emerald-100 hover:bg-emerald-200 px-3 py-1.5 rounded-full cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        Install app
      </button>
      {iosHelp && (
        <span
          role="dialog"
          aria-label="Install Saxe on iPhone or iPad"
          className="absolute right-0 top-full mt-2 w-64 z-50 bg-white text-slate-800 rounded-xl shadow-lg border border-slate-200 p-3 text-xs leading-relaxed"
        >
          <button
            onClick={() => setIosHelp(false)}
            className="absolute top-2 right-2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-3.5 h-3.5" />
          </button>
          <b className="block mb-1 text-slate-900">Add Saxe to your Home Screen</b>
          1. Tap <Share className="inline w-3.5 h-3.5 -mt-0.5" aria-label="Share" /> Share in the browser bar.
          <br />
          2. Choose <b>Add to Home Screen</b>, then <b>Add</b>.
        </span>
      )}
    </span>
  );
};
