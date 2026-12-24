export const modelPresets = {
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' },
  kimi: { label: 'Kimi（月之暗面）', baseUrl: 'https://api.moonshot.cn/v1', model: 'kimi-k3.1-pro' },
  glm: { label: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-5.1' },
  qwen: { label: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  custom: { label: '自定义', baseUrl: '', model: '' },
} as const;

export interface ModelService {
  provider: keyof typeof modelPresets;
  baseUrl: string;
  model: string;
}

export interface ModelServiceInput extends ModelService {
  /** Blank keeps the stored key only for the same provider and URL. */
  apiKey: string;
}
