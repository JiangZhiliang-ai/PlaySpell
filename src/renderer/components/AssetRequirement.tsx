import { AlertTriangle, CheckCircle2, ImagePlus } from 'lucide-react';
import React from 'react';

interface AssetRequirementProps {
  imageGenerationAvailable: boolean;
  variant?: 'full' | 'compact' | 'chip';
}

export function AssetRequirement({
  imageGenerationAvailable,
  variant = 'full',
}: AssetRequirementProps) {
  const StatusIcon = imageGenerationAvailable ? CheckCircle2 : AlertTriangle;

  return (
    <section
      className={`asset-requirement is-${variant}${imageGenerationAvailable ? ' is-ready' : ' is-blocked'}`}
      aria-label="游戏配图状态"
    >
      <span className="asset-requirement-icon" aria-hidden="true">
        <ImagePlus size={variant === 'full' ? 18 : 14} />
      </span>
      <span className="asset-requirement-copy">
        {variant !== 'chip' ? <small>游戏配图</small> : null}
        <strong>
          {variant === 'chip'
            ? (imageGenerationAvailable ? '图片生成就绪' : '暂时无法生成图片')
            : '游戏需要使用生成的图片'}
        </strong>
        {variant === 'full' ? (
          <span>外部模型需要单独配置图像服务。使用内置模型时，未配置图像服务可用 Codex 生图。生成的图片用到游戏中后，制作才能完成。</span>
        ) : null}
      </span>
      <span className="asset-requirement-status" title={imageGenerationAvailable ? '图像服务可用' : '外部图像服务和内置生图均不可用'}>
        <StatusIcon size={12} aria-hidden="true" />
        {variant !== 'chip' && (imageGenerationAvailable ? '就绪' : '待处理')}
      </span>
    </section>
  );
}
