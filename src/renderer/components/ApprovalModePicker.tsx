import { ShieldCheck } from 'lucide-react';
import React from 'react';
import type { ApprovalMode } from '../../shared/contracts';
import './approvalMode.css';

export const APPROVAL_LABELS = {
  ask: '每次询问',
  run: '本次允许全部',
  auto: '始终自动允许',
} satisfies Record<ApprovalMode, string>;

export function ApprovalModePicker({ mode, active, disabled, onChange }: {
  mode: ApprovalMode;
  active: boolean;
  disabled: boolean;
  onChange: (mode: ApprovalMode) => void;
}) {
  const hint = (active ? '切换当前生成的审批。' : '选择下一次生成的审批。')
    + '“本次允许全部”仅限一次生成，其他选项同时保存为默认值。仅自动允许可核实的项目内常规操作，越权和联网仍需确认。';
  return (
    <label className="approval-mode" title={hint}>
      <ShieldCheck size={13} aria-hidden="true" />
      <select
        aria-label="权限模式"
        aria-description={hint}
        value={mode}
        disabled={disabled}
        onChange={event => onChange(event.target.value as ApprovalMode)}
      >
        {Object.entries(APPROVAL_LABELS).map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
      </select>
    </label>
  );
}
