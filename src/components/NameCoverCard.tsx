import React from 'react';
import { EyeOff } from 'lucide-react';
import { COVER_LABEL, MAX_COVER, MIN_COVER, NameCover } from '../utils/nameCover';

/** A photo with the cover drawn over it, exactly where it is painted before the photo is sent. */
export const CoveredPhoto: React.FC<{ src: string; alt: string; percent: number; className?: string }> = ({ src, alt, percent, className = '' }) => (
  <div className={`relative overflow-hidden ${className}`}>
    <img src={src} alt={alt} className="block w-full h-auto" />
    {percent > 0 && (
      <div
        className="absolute inset-x-0 top-0 bg-slate-700 text-white text-[10px] font-semibold flex items-center justify-center overflow-hidden"
        style={{ height: `${percent}%` }}
      >
        <span className="truncate px-1">{COVER_LABEL}</span>
      </div>
    )}
  </div>
);

/** Switches the name cover on and sets how much of the page it hides. */
export const NameCoverCard: React.FC<{ cover: NameCover; onChange: (cover: NameCover) => void; disabled?: boolean }> = ({ cover, onChange, disabled }) => (
  <section aria-label="Student privacy" className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs space-y-3">
    <label className="flex items-start gap-3 cursor-pointer">
      <input
        type="checkbox"
        checked={cover.on}
        disabled={disabled}
        onChange={(e) => onChange({ ...cover, on: e.target.checked })}
        className="mt-0.5 w-5 h-5 accent-emerald-600 cursor-pointer"
      />
      <span>
        <span className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
          <EyeOff className="w-4 h-4 text-emerald-600" /> Hide student names from the AI
        </span>
        <span className="block text-xs text-slate-600 mt-0.5">
          Covers the top of each page before it is sent. You still see the name here, and you type it in yourself.
        </span>
      </span>
    </label>
    {cover.on && (
      <div className="space-y-3 pt-3 border-t border-slate-100">
        <label className="block text-xs font-semibold text-slate-800">
          Cover the top {cover.percent}% of the page
          <input
            type="range"
            min={MIN_COVER}
            max={MAX_COVER}
            value={cover.percent}
            disabled={disabled}
            onChange={(e) => onChange({ ...cover, percent: Number(e.target.value) })}
            className="block w-full mt-2 accent-emerald-600 cursor-pointer"
          />
        </label>
        <div className="flex flex-wrap gap-2 text-xs" role="group" aria-label="Pages to cover">
          {[true, false].map((every) => (
            <button
              key={String(every)}
              type="button"
              disabled={disabled}
              aria-pressed={cover.everyPage === every}
              onClick={() => onChange({ ...cover, everyPage: every })}
              className={`px-3 py-2 rounded-lg border font-semibold cursor-pointer ${
                cover.everyPage === every ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {every ? 'Every page' : 'Only page 1'}
            </button>
          ))}
        </div>
        <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          Check every photo below: the name and roll number must be hidden, and no answer may be. A name written lower down the page is not covered.
        </p>
      </div>
    )}
  </section>
);
