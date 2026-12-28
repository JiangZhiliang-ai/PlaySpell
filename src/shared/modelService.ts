function preset(label: string, baseUrl: string, ...models: string[]) {
  return { label, baseUrl, models, model: models[0] ?? '' };
}

// Suggestions only. The account's catalog and tool access can differ from the presets.
export const modelPresets = {
  deepseek: preset('DeepSeek', 'https://api.deepseek.com', 'deepseek-flash', 'deepseek-v4-pro'),
  kimi: preset('Kimi', 'https://api.moonshot.cn/v1', 'kimi-k3.1-pro', 'kimi-k3.2-flash'),
  glm: preset('智谱 GLM', 'https://open.bigmodel.cn/api/paas/v4', 'glm-5.1', 'glm-4.7', 'glm-4.7-flash'),
  qwen: preset('通义千问', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-plus', 'qwen-flash', 'qwen-max'),
  doubao: preset('豆包', 'https://ark.cn-beijing.volces.com/api/v3', 'doubao-seed-2-1-pro-260915', 'doubao-seed-2-1-lite-260915'),
  minimax: preset('MiniMax', 'https://api.minimax.cn/v1', 'MiniMax-M4', 'MiniMax-M3.1-Flash'),
  siliconflow: preset('硅基流动', 'https://api.siliconflow.cn/v1', 'Qwen/Qwen3.6-27B', 'deepseek-ai/DeepSeek-V4-Flash'),
  openai: preset('OpenAI', 'https://api.openai.com/v1', 'gpt-5.4-mini', 'gpt-5.4'),
  openrouter: preset('OpenRouter', 'https://openrouter.ai/api/v1', 'openai/gpt-5.4-mini', 'openai/gpt-5.4'),
  custom: preset('自定义', ''),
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

export type ModelServiceConnection = Omit<ModelServiceInput, 'model'>;
