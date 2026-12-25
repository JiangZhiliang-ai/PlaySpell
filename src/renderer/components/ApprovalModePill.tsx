import { ChevronDown, LockKeyhole, ShieldCheck, Zap } from 'lucide-react';
import React, { useEffect, useId, useRef, useState } from 'react';

import type { ApprovalMode } from '../../shared/contracts';
import './composer.css';

const MODES = [
  { value: 'auto', label: '始终自动允许', short: '自动执行', icon: ShieldCheck, description: '自动允许已核实的项目内常规操作。' },
  { value: 'ask', label: '每次询问', short: '每次询问', icon: LockKeyhole, description: '每项需要审批的操作都由你确认。' },
  { value: 'run', label: '本轮都允许', short: '本轮免打扰', icon: Zap, description: '仅本轮自动允许常规操作，结束后恢复默认。' },
] as const;

export interface ApprovalModePillProps {
  mode: ApprovalMode;
  active: boolean;
  disabled?: boolean;
  onChange: (mode: ApprovalMode) => void;
  placement?: 'above' | 'below';
}

export function ApprovalModePill({ mode, active, disabled, onChange, placement = 'above' }: ApprovalModePillProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const current = MODES.find(option => option.value === mode) ?? MODES[0];
  const isOpen = open && !disabled;
  const CurrentIcon = current.icon;

  useEffect(() => {
    if (!isOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [isOpen]);

  return (
    <div
      className="sp-approval-mode"
      data-placement={placement}
      ref={root}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={event => {
        if (isOpen && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        className="sp-button sp-approval-mode__trigger"
        data-mode={mode}
        type="button"
        ref={trigger}
        aria-label={`权限模式：${current.label}`}
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        disabled={disabled}
        onClick={() => setOpen(value => !value)}
      >
        <CurrentIcon size={14} aria-hidden="true" /> {current.short} <ChevronDown size={12} aria-hidden="true" />
      </button>
      {isOpen && (
        <div className="sp-theme sp-approval-mode__panel" id={panelId} role="group" aria-label="选择权限模式">
          {MODES.filter(option => option.value !== 'run' || active).map(option => (
            <button
              className="sp-approval-mode__option"
              key={option.value}
              type="button"
              aria-pressed={option.value === mode}
              onClick={() => {
                setOpen(false);
                trigger.current?.focus();
                if (option.value !== mode) onChange(option.value);
              }}
            >
              <option.icon size={15} aria-hidden="true" />
              <span><strong>{option.label}</strong><small>{option.description}</small></span>
            </button>
          ))}
          <p>项目外文件读写、联网和范围不明的操作始终单独确认。</p>
        </div>
      )}
    </div>
  );
}
