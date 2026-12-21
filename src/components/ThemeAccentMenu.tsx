import React, { useEffect, useRef, useState } from 'react';
import { Check, Palette, Settings } from 'lucide-react';
import type { PitchAccent, PitchTheme } from '../types/pitch';

interface ThemeAccentMenuProps {
  theme: PitchTheme;
  accent: PitchAccent;
  onChangeTheme: (theme: PitchTheme) => void;
  onChangeAccent: (accent: PitchAccent) => void;
}

const THEMES: Array<{
  id: PitchTheme;
  label: string;
  desc: string;
  previewBg: string;
}> = [
  {
    id: 'frost-sky',
    label: 'Frost Sky',
    desc: 'Light daylight tone',
    previewBg: 'linear-gradient(135deg, #f8fbff 0%, #c8dcf5 100%)',
  },
  {
    id: 'midnight',
    label: 'Midnight',
    desc: 'Balanced navy atmosphere',
    previewBg: 'linear-gradient(135deg, #071124 0%, #152b57 100%)',
  },
  {
    id: 'panther-black',
    label: 'Panther Black',
    desc: 'Pure matte charcoal & silver',
    previewBg: 'linear-gradient(135deg, #050506 0%, #27272a 100%)',
  },
];

const ACCENTS: Array<{ id: PitchAccent; label: string; swatch: string }> = [
  { id: 'blue', label: 'Blue', swatch: '#2563eb' },
  { id: 'violet', label: 'Violet', swatch: '#7c3aed' },
  { id: 'rose', label: 'Rose', swatch: '#e11d48' },
  { id: 'amber', label: 'Amber', swatch: '#d97706' },
  { id: 'teal', label: 'Teal', swatch: '#0891b2' },
];

export const ThemeAccentMenu: React.FC<ThemeAccentMenuProps> = ({
  theme,
  accent,
  onChangeTheme,
  onChangeAccent,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', handleClick);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleClick);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-11 h-11 rounded-xl flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
        style={{ background: open ? 'var(--surface-subtle)' : 'transparent' }}
        aria-label="Appearance settings"
        aria-expanded={open}
      >
        <Settings className={`w-5 h-5 transition-transform duration-200 ${open ? 'rotate-45' : ''}`} />
      </button>

      {open && (
        <div
          className="pitch-animate-up pitch-glass-overlay absolute right-0 mt-2 w-72 rounded-2xl p-4 z-50 space-y-4"
        >
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              <Palette className="w-3.5 h-3.5 text-[var(--accent)]" />
              Theme
            </div>
            <div className="space-y-1.5">
              {THEMES.map((t) => {
                const active = theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onChangeTheme(t.id)}
                    className="w-full flex items-center gap-3 px-3 py-2.5 min-h-[44px] rounded-xl text-left transition-colors cursor-pointer"
                    style={{ background: active ? 'var(--accent-soft)' : 'var(--surface-subtle)' }}
                  >
                    <span
                      className="w-7 h-7 rounded-lg shrink-0 shadow-xs"
                      style={{ background: t.previewBg }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[var(--text-primary)]">{t.label}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">{t.desc}</div>
                    </div>
                    {active && <Check className="w-4 h-4 text-[var(--accent)] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Accent
            </div>
            <div className="grid grid-cols-5 gap-2">
              {ACCENTS.map((a) => {
                const active = accent === a.id;
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onChangeAccent(a.id)}
                    className={`flex flex-col items-center gap-1 p-1.5 min-h-[44px] rounded-xl transition-transform cursor-pointer ${
                      active ? 'scale-105' : ''
                    }`}
                    style={{ background: active ? 'var(--accent-soft)' : 'transparent' }}
                    title={a.label}
                  >
                    <span
                      className="w-6 h-6 rounded-full shadow-xs flex items-center justify-center"
                      style={{ backgroundColor: a.swatch }}
                    >
                      {active && <Check className="w-3.5 h-3.5 text-white" />}
                    </span>
                    <span className="text-[10px] font-semibold text-[var(--text-secondary)]">
                      {a.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
