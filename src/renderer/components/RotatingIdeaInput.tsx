import React, {
  forwardRef,
  type ChangeEventHandler,
  type ClipboardEventHandler,
  type FocusEventHandler,
  type KeyboardEventHandler,
} from 'react';

import { useRotatingPrompt } from '../useRotatingPrompt';

interface RotatingIdeaInputProps {
  id?: string;
  className?: string;
  value: string;
  busy: boolean;
  disabled?: boolean;
  onChange: ChangeEventHandler<HTMLTextAreaElement>;
  onKeyDown: KeyboardEventHandler<HTMLTextAreaElement>;
  onPaste?: ClipboardEventHandler<HTMLTextAreaElement>;
  onFocus?: FocusEventHandler<HTMLTextAreaElement>;
  onBlur?: FocusEventHandler<HTMLTextAreaElement>;
}

export const RotatingIdeaInput = forwardRef<HTMLTextAreaElement, RotatingIdeaInputProps>(
  function RotatingIdeaInput(
    {
      id,
      className,
      value,
      busy,
      disabled = false,
      onChange,
      onKeyDown,
      onPaste,
      onFocus,
      onBlur,
    },
    ref,
  ) {
    const prompt = useRotatingPrompt({ paused: value.length > 0 || busy || disabled });
    return (
      <textarea
        ref={ref}
        id={id}
        className={className}
        value={value}
        rows={4}
        maxLength={12_000}
        disabled={disabled}
        aria-label="描述你想制作的游戏"
        placeholder={prompt.text}
        onChange={onChange}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onFocus={onFocus}
        onBlur={onBlur}
      />
    );
  },
);
