// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Atharva Patil, P4inz Interactive Labs.

import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check } from 'lucide-react';

interface CustomToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  isDark: boolean;
  title?: string;
}

export function CustomToggle({ checked, onChange, isDark, title }: CustomToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      title={title}
      onClick={() => onChange(!checked)}
      className={`w-8 h-4.5 rounded-full p-0.5 transition-colors duration-150 cursor-pointer shrink-0 flex items-center ${
        checked
          ? 'bg-emerald-500'
          : isDark
          ? 'bg-zinc-800 border border-zinc-700'
          : 'bg-zinc-300 border border-zinc-300'
      }`}
    >
      <span
        className={`w-3.5 h-3.5 rounded-full bg-white shadow-xs transition-transform duration-150 ${
          checked ? 'translate-x-3.5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
}

interface CustomSelectProps<T extends string | number> {
  value: T;
  options: SelectOption<T>[];
  onChange: (val: T) => void;
  isDark: boolean;
  fullWidth?: boolean;
}

export function CustomSelect<T extends string | number>({
  value,
  options,
  onChange,
  isDark,
  fullWidth = false,
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [open]);

  const currentLabel = options.find(o => o.value === value)?.label ?? String(value);

  return (
    <div ref={containerRef} className={`relative ${fullWidth ? 'w-full' : 'shrink-0'}`}>
      <button
        type="button"
        onClick={() => setOpen(prev => !prev)}
        className={`flex items-center justify-between gap-2 border rounded-md px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
          fullWidth ? 'w-full' : 'min-w-[116px]'
        } ${
          isDark
            ? 'bg-zinc-950 border-zinc-800 text-zinc-100 hover:border-zinc-700'
            : 'bg-zinc-50 border-zinc-200 text-zinc-900 hover:border-zinc-300'
        }`}
      >
        <span className="truncate">{currentLabel}</span>
        <ChevronDown className={`w-3 h-3 opacity-60 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          className={`absolute right-0 mt-1 min-w-full w-44 rounded-lg border shadow-xl z-50 py-1 repose-modal-in ${
            isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-zinc-200'
          }`}
        >
          {options.map(opt => {
            const active = opt.value === value;
            return (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-2.5 py-1.5 text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  active
                    ? isDark
                      ? 'bg-zinc-800 text-white font-medium'
                      : 'bg-zinc-100 text-black font-medium'
                    : isDark
                    ? 'text-zinc-300 hover:bg-zinc-800/60'
                    : 'text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {active && <Check className="w-3 h-3 text-emerald-500 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
