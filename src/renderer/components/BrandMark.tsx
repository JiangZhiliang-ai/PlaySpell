import React from 'react';
import { BRAND_MARK_URL } from '../../shared/brandMark.js';

interface BrandMarkProps {
  size?: number | string;
  className?: string;
  label?: string;
}

export function BrandMark({ size = 32, className, label }: BrandMarkProps) {
  return (
    <img
      src={BRAND_MARK_URL}
      alt={label ?? ''}
      width={size}
      height={size}
      className={className}
      aria-hidden={label ? undefined : true}
      draggable={false}
    />
  );
}
