import React from 'react';

export function DemoModeToggle({ checked, disabled, onChange }: {
  checked: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  const explanation = '仅下次制作生效。自动采用设计方案，简化构思与配图，沿用已有图标。试玩后合并审查，并完成必要修复。';
  return (
    <label className="demo-mode-toggle" title={explanation}>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        aria-description={explanation}
        onChange={event => onChange(event.target.checked)}
      />
      快速出样
    </label>
  );
}
