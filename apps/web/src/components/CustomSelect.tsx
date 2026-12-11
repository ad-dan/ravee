'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
}

interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  ariaLabel?: string;
  className?: string;
}

export function CustomSelect({
  value,
  onChange,
  options,
  ariaLabel = 'Select option',
  className = '',
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);

  const selected = options.find((opt) => opt.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % options.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (prev <= 0 ? options.length - 1 : prev - 1));
      } else if (e.key === 'Enter' && activeIndex >= 0 && options[activeIndex]) {
        e.preventDefault();
        onChange(options[activeIndex].value);
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, activeIndex, options, onChange]);

  const toggleOpen = () => {
    setOpen((prev) => {
      if (!prev) {
        const idx = options.findIndex((o) => o.value === value);
        setActiveIndex(idx >= 0 ? idx : 0);
      }
      return !prev;
    });
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggleOpen}
        className={`w-full min-w-[164px] min-h-[38px] flex items-center justify-between gap-3 bg-[#0B0C0E] border px-3.5 py-2 text-[13px] text-[#F5F5F7] transition-[border-color,background-color] duration-150 cursor-pointer ${
          open
            ? 'border-[#FF7A00] bg-[#111317]'
            : 'border-white/[0.18] hover:border-white/40 hover:bg-[#111317]'
        }`}
      >
        <span className="truncate font-medium">{selected?.label ?? ''}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#A1A7B3] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-[#FF7A00]' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute right-0 mt-1 min-w-[220px] max-h-[290px] overflow-y-auto bg-[#0B0C0E] border border-white/[0.22] shadow-[0_16px_40px_rgba(0,0,0,0.8)] z-50 divide-y divide-white/[0.06]"
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === activeIndex;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-3.5 py-2.5 text-left text-[13px] flex items-center justify-between gap-3 transition-colors duration-100 cursor-pointer ${
                  isSelected
                    ? 'bg-[#111317] text-[#F5F5F7] font-semibold'
                    : isHighlighted
                      ? 'bg-[#F5F2EB] text-[#060607] font-medium'
                      : 'bg-[#0B0C0E] text-[#A1A7B3] hover:bg-[#F5F2EB] hover:text-[#060607]'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && <Check className="w-3.5 h-3.5 text-[#FF7A00] shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
