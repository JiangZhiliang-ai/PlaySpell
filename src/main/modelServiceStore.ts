import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { modelPresets, type ModelService, type ModelServiceInput } from '../shared/modelService.js';
import type { MediaProviderSecretCodec } from './mediaProviderStore.js';

function normalize(input: ModelService): ModelService {
  const { provider, baseUrl, model } = input;
  if (typeof provider !== 'string' || !Object.hasOwn(modelPresets, provider)) throw new Error('请选择模型服务。');
  if (typeof model !== 'string' || !/^[\w.][\w./:@-]{0,159}$/u.test(model.trim())) {
    throw new Error('请填写服务商提供的模型名，例如 qwen-plus。');
  }
  const url = typeof baseUrl === 'string' && baseUrl.length < 2048 && URL.parse(baseUrl);
  if (!url || url.username || url.password || /[?#]/u.test(url.href) ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1'))) {
    throw new Error('请填写 HTTPS 地址，不要带账号、密钥或查询参数。本机可用 http://127.0.0.1。');
  }
  const root = url.href.replace(/\/+$/u, '');
  if (/\/(?:chat\/completions|responses)$/iu.test(root)) throw new Error('只填基础地址，去掉末尾的 /chat/completions 或 /responses。');
  if (provider !== 'custom' && root !== modelPresets[provider].baseUrl) throw new Error('要换地址，请选「自定义」。');
  return { provider, baseUrl: root, model: model.trim() };
}

function validateKey(key: unknown): string {
  if (typeof key !== 'string' || !/^[!-~]{1,4096}$/u.test(key)) throw new Error('请填写有效的 API Key。');
  return key;
}

// The public descriptor is safe for IPC. Only the main process opens the bound secret.
export class ModelServiceStore {
  #service: ModelService | null = null;
  #sealed = '';

  constructor(private file: string, private codec: MediaProviderSecretCodec) {}

  get current(): ModelService | null {
    return this.#service && { ...this.#service };
  }

  async init(): Promise<void> {
    try {
      const data = JSON.parse(await readFile(this.file, 'utf8'));
      if (typeof data.sealed !== 'string') throw new Error();
      this.#service = normalize(data);
      this.#sealed = data.sealed;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('模型设置文件损坏，无法读取。');
    }
  }

  resolve(input: ModelServiceInput | ModelService): ModelServiceInput {
    const service = normalize(input);
    if ('apiKey' in input && input.apiKey !== '') {
      const apiKey = validateKey(input.apiKey);
      if (apiKey.length >= 8 && (service.baseUrl.includes(apiKey) || service.model.includes(apiKey))) {
        throw new Error('请把密钥从地址或模型名里删掉。');
      }
      return { ...service, apiKey };
    }
    if (service.provider !== this.#service?.provider || service.baseUrl !== this.#service.baseUrl) {
      throw new Error('首次使用或换地址后，请填写 API Key。');
    }
    try {
      if (!this.codec.isAvailable()) throw new Error();
      const data = JSON.parse(this.codec.open(this.#sealed));
      if (data.provider !== service.provider || data.baseUrl !== service.baseUrl) throw new Error();
      return { ...service, apiKey: validateKey(data.apiKey) };
    } catch {
      throw new Error('读不到保存的 API Key，请重新填写。');
    }
  }

  async save(input: ModelServiceInput | null): Promise<void> {
    if (input === null) {
      await rm(this.file, { force: true });
      this.#sealed = '';
      this.#service = null;
      return;
    }
    const { apiKey, ...service } = this.resolve(input);
    let sealed: string;
    try {
      if (!this.codec.isAvailable()) throw new Error();
      sealed = this.codec.seal(JSON.stringify({ provider: service.provider, baseUrl: service.baseUrl, apiKey }));
      if (!sealed || sealed.startsWith('{')) throw new Error();
    } catch {
      throw new Error('系统安全存储不可用，密钥未保存。');
    }
    const temp = this.file + '.' + randomUUID();
    try {
      await writeFile(temp, JSON.stringify({ ...service, sealed }), { mode: 0o600, flag: 'wx' });
      await rename(temp, this.file);
    } finally {
      await rm(temp, { force: true }).catch(() => undefined);
    }
    this.#service = service;
    this.#sealed = sealed;
  }
}
