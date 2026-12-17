import React, { useEffect, useRef, useState } from 'react';
import { Check, Moon, Palette, Sun } from 'lucide-react';
import type { PitchAccent, PitchTheme } from '../types/pitch';
import { PrecisionGemIcon } from './PitchIcons';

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
    desc: 'Daylight editorial glass',
    previewBg: 'linear-gradient(135deg, #ffffff 0%, #dbeafe 100%)',
  },
  {
    id: 'midnight',
    label: 'Midnight',
    desc: 'Floodlight tactical navy',
    previewBg: 'linear-gradient(135deg, #071124 0%, #132957 100%)',
  },
  {
    id: 'obsidian-gold',
    label: 'Obsidian Gold',
    desc: 'Executive box charcoal',
    previewBg: 'linear-gradient(135deg, #09090b 0%, #3a2d12 100%)',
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
    window.addEventListener('mousedown', handleClick);
    return () => window.removeEventListener('mousedown', handleClick);
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-2 px-3 min-h-[44px] rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-border)] transition-colors cursor-pointer"
        style={{ background: 'var(--card-bg)' }}
        aria-label="Customize theme and accent colour"
      >
        {theme === 'frost-sky' ? (
          <Sun className="w-4 h-4 text-[var(--accent)]" />
        ) : theme === 'obsidian-gold' ? (
          <PrecisionGemIcon className="w-4 h-4 text-amber-400" />
        ) : (
          <Moon className="w-4 h-4 text-[var(--accent)]" />
        )}
        <span className="hidden sm:inline">Appearance</span>
        <span
          className="w-2.5 h-2.5 rounded-full border border-white/40"
          style={{ backgroundColor: ACCENTS.find((a) => a.id === accent)?.swatch }}
        />
      </button>

      {open && (
        <div
          className="pitch-animate-up absolute right-0 mt-2 w-72 rounded-2xl border border-[var(--card-border)] shadow-2xl p-4 z-50 space-y-4"
          style={{ background: 'var(--sheet-bg)', backdropFilter: 'blur(20px)' }}
        >
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              <Palette className="w-3.5 h-3.5 text-[var(--accent)]" />
              Atmosphere
            </div>
            <div className="space-y-1.5">
              {THEMES.map((t) => {
                const active = theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onChangeTheme(t.id)}
                    className={`w-full flex items-center gap-3 px-2.5 py-2 min-h-[44px] rounded-xl border text-left transition-all cursor-pointer ${
                      active
                        ? 'border-[var(--accent)]'
                        : 'border-[var(--border-subtle)] hover:border-[var(--accent-border)]'
                    }`}
                    style={{ background: active ? 'var(--accent-soft)' : 'var(--surface-subtle)' }}
                  >
                    <span
                      className="w-7 h-7 rounded-lg border border-black/10 shrink-0"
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

          <div className="pt-2 border-t border-[var(--border-subtle)]">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Accent Ink
            </div>
            <div className="grid grid-cols-5 gap-2">
              {ACCENTS.map((a) => {
                const active = accent === a.id;
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onChangeAccent(a.id)}
                    className={`flex flex-col items-center gap-1 p-1.5 min-h-[44px] rounded-xl border transition-all cursor-pointer ${
                      active
                        ? 'border-[var(--accent)] scale-105'
                        : 'border-transparent hover:border-[var(--border-subtle)]'
                    }`}
                    style={{ background: active ? 'var(--accent-soft)' : 'transparent' }}
                    title={a.label}
                  >
                    <span
                      className="w-6 h-6 rounded-full shadow-xs border border-white/40 flex items-center justify-center"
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
