import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { modelPresets, type ModelService } from '../../shared/modelService';
import type { RuntimeStatus } from '../../shared/contracts';
import { ModelServiceSettings } from './ModelServiceSettings';

function settings(modelService: ModelService | null, startExternal = false) {
  return renderToStaticMarkup(createElement(ModelServiceSettings, {
    runtime: { modelService, account: null } as RuntimeStatus,
    startExternal, busy: false, run: async () => {}, onMessage() {}, onRuntime() {}, onAccount() {}, onMedia() {},
  }));
}

describe('model setup', () => {
  it('keeps Codex as the default and offers API setup without an account', () => {
    const builtin = settings(null);
    expect(builtin).toContain('去登录 ChatGPT');
    expect(builtin).toContain('外部 API');
    expect(builtin).not.toContain('type="password"');
    const external = settings(null, true);
    expect(external).toContain('获取模型');
    expect(external).toContain('真实模型未实测');
    expect(external).toContain('图像 API');
    expect(external).toContain('type="password"');
    for (const preset of Object.values(modelPresets)) expect(external).toContain(preset.label);
  });

  it('shows distinct, selectable models for each preset and restores the saved choice', () => {
    for (const provider of Object.keys(modelPresets) as ModelService['provider'][]) {
      if (provider === 'custom') continue;
      const { models, baseUrl } = modelPresets[provider];
      expect(new Set(models).size).toBeGreaterThan(1);
      const selected = models[1];
      const page = settings({ provider, model: selected, baseUrl });
      expect(page).toContain(baseUrl);
      expect(page).toContain('配置图像与声音服务');
      expect(page).toContain('已加密保存，留空沿用');
      for (const model of models) {
        const option = page.split('<input').find(chunk => chunk.split('>')[0].includes('value="' + model + '"'));
        expect(option).toBeDefined();
        expect(option!.split('>')[0].includes('checked=""')).toBe(model === selected);
      }
    }
  });

  it('keeps a non-preset ID editable for custom addresses and for known services', () => {
    for (const provider of ['custom', 'qwen'] as const) {
      const baseUrl = modelPresets[provider].baseUrl || 'https://example.org/v1';
      const page = settings({ provider, baseUrl, model: 'vendor/my-model:latest' });
      expect(page).toContain('aria-label="模型名"');
      expect(page).toContain('value="vendor/my-model:latest"');
      expect(page.includes('基础地址（Base URL）')).toBe(provider === 'custom');
    }
  });
});
