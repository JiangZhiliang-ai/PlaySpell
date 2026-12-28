import { createHash, randomUUID } from 'node:crypto';
import { createServer, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { modelPresets, type ModelServiceConnection, type ModelServiceInput } from '../shared/modelService.js';
import { modelId } from './modelServiceStore.js';

type Item = Record<string, unknown>;
type Call = { id: string; type: 'function'; function: { name: string; arguments: string } };
type Message = { role: string; content: unknown; tool_calls?: Call[]; tool_call_id?: string; reasoning_content?: string };
type ChatRequest = { messages: Message[]; tools?: Item[] };
const LIMIT = 16 * 1024 ** 2;

function content(value: unknown): unknown {
  if (!Array.isArray(value)) return typeof value === 'string' ? value : JSON.stringify(value);
  const parts = value.map(part => part.type === 'input_image'
    ? { type: 'image_url', image_url: { url: part.image_url } }
    : { type: 'text', text: part.text ?? '' });
  return parts.every(part => part.type === 'text') ? parts.map(part => part.text).join('\n') : parts;
}

// Codex sends the full conversation over HTTP. Keep parallel calls in one assistant message.
export function toChatRequest(body: Item): ChatRequest {
  if (body.previous_response_id) throw new Error('Missing history');
  const messages: Message[] = [];
  if (body.instructions) messages.push({ role: 'system', content: body.instructions });
  const input = typeof body.input === 'string' ? [{ role: 'user', content: body.input }] : body.input;
  if (!Array.isArray(input)) throw new Error('Missing input');
  for (const item of input) {
    if (item.type === 'function_call' || item.type === 'custom_tool_call') {
      const call: Call = { id: item.call_id, type: 'function', function: {
        name: item.name, arguments: item.type === 'function_call' ? item.arguments : JSON.stringify({ input: item.input }),
      } };
      const last = messages.at(-1);
      if (last?.tool_calls) last.tool_calls.push(call);
      else messages.push({ role: 'assistant', content: null, tool_calls: [call] });
    } else if (item.type === 'function_call_output' || item.type === 'custom_tool_call_output') {
      messages.push({ role: 'tool', tool_call_id: item.call_id, content: content(item.output) });
    } else if (item.role) {
      const role = item.role === 'developer' ? 'system' : item.role;
      const text = content(item.content);
      const last = messages.at(-1);
      if (last && last.role === role && ['system', 'user'].includes(role) &&
          typeof last.content === 'string' && typeof text === 'string') {
        last.content += '\n\n' + text;
      } else {
        messages.push({ role, content: text });
      }
    }
  }
  const tools = Array.isArray(body.tools) ? body.tools
    .filter(t => t.type === 'function' || t.type === 'custom')
    .map(t => ({ type: 'function', function: {
      name: t.name, description: t.description, parameters: t.type === 'function' ? t.parameters
        : { type: 'object', properties: { input: { type: 'string' } }, required: ['input'] },
    } })) : [];
  return { messages, ...(tools.length ? { tools } : {}) };
}

class ServiceError extends Error {}

async function readServiceJson(response: Response, limit: number, tooLarge: string) {
  const reader = response.body!.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new ServiceError(tooLarge);
    }
    chunks.push(Buffer.from(value));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// Only query the selected account on demand. A listed ID does not imply tool support.
export async function listServiceModels(service: ModelServiceConnection): Promise<string[]> {
  const signal = AbortSignal.timeout(10_000);
  try {
    const response = await fetch(service.baseUrl + '/models', {
      method: 'GET', redirect: 'error', signal,
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + service.apiKey },
    });
    if (!response.ok) {
      await response.body?.cancel();
      if ([401, 403].includes(response.status)) throw new ServiceError('服务商拒绝访问，请检查 API Key 和模型权限。');
      if (response.status === 429) throw new ServiceError('请求太频繁，请稍后再试。');
      throw new ServiceError('未能获取模型列表（HTTP ' + response.status + '）。可以手动填写模型名。');
    }
    const result = await readServiceJson(response, 4 * 1024 ** 2, '模型列表过大，请手动填写模型名。');
    const models = new Set<string>();
    if (Array.isArray(result?.data)) {
      for (const item of result.data) {
        const id = modelId(item?.id);
        if (id && !id.includes(service.apiKey)) models.add(id);
        if (models.size > 4096) throw new ServiceError('模型列表过大，请手动填写模型名。');
      }
    }
    if (!models.size) throw new ServiceError('服务商没有返回可选的模型。可以手动填写模型名。');
    return [...models].sort();
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError(signal.aborted ? '获取模型列表超时，请稍后再试。'
      : '未能获取模型列表，请检查网络和基础地址。也可以手动填写模型名。');
  }
}

async function chat(service: ModelServiceInput, request: ChatRequest, signal: AbortSignal) {
  try {
    const response = await fetch(service.baseUrl + '/chat/completions', {
      method: 'POST', redirect: 'error', signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + service.apiKey },
      body: JSON.stringify({
        model: service.model, stream: false, ...request,
        ...(service.provider === 'deepseek' ||
          (service.provider === 'glm' && modelPresets.glm.models.includes(service.model))
          ? { thinking: { type: 'disabled' } } : {}),
        ...(service.provider === 'kimi' && service.model.startsWith('kimi-k3') ? { reasoning_effort: 'low' } : {}),
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new ServiceError([401, 403].includes(response.status)
        ? '服务商拒绝访问，请检查 API Key 和模型权限。'
        : '模型服务返回 HTTP ' + response.status + '，请检查地址、模型名和额度。');
    }
    const result = await readServiceJson(response, LIMIT, '模型回复太长，请缩短这次任务。');
    const choice = result?.choices?.[0];
    const message: Message = choice?.message;
    if (choice?.finish_reason === 'length') throw new ServiceError('模型回复被截断，请缩短这次任务。');
    const hasText = typeof message?.content === 'string' && message.content.trim();
    const hasCalls = request.tools?.length && Array.isArray(message?.tool_calls) && message.tool_calls.length;
    if ((!hasText && !hasCalls) || JSON.stringify(message).includes(JSON.stringify(service.apiKey).slice(1, -1))) {
      throw new ServiceError('没有收到有效的模型回复，请检查模型名和接口格式。');
    }
    return { message, usage: result.usage };
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError(signal.aborted ? '连接超时，请稍后再试。' : '未能读取模型回复，请检查网络和 Chat Completions 地址。');
  }
}

export async function testModelService(service: ModelServiceInput): Promise<void> {
  await chat(service, { messages: [{ role: 'user', content: 'Reply only OK.' }] }, AbortSignal.timeout(30_000));
}

function sendEvents(res: ServerResponse, body: Item, { message, usage }: Awaited<ReturnType<typeof chat>>) {
  const output: Item[] = [];
  if (typeof message.content === 'string' && message.content) {
    output.push({ id: 'msg_' + randomUUID(), type: 'message', status: 'completed', role: 'assistant',
      content: [{ type: 'output_text', text: message.content, annotations: [] }] });
  }
  for (const call of message.tool_calls ?? []) {
    const tool = Array.isArray(body.tools) && body.tools.find(t => t.name === call.function.name);
    if (!tool || !['function', 'custom'].includes(tool.type) || !call.id || typeof call.function.arguments !== 'string') throw new Error('Invalid call');
    const base = { id: 'fc_' + randomUUID(), status: 'completed', call_id: call.id, name: call.function.name };
    output.push(tool.type === 'custom'
      ? { ...base, type: 'custom_tool_call', input: JSON.parse(call.function.arguments).input }
      : { ...base, type: 'function_call', arguments: call.function.arguments });
  }
  let sequence = 0;
  function emit(type: string, fields: Item) {
    res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, sequence_number: sequence++, ...fields }) + '\n\n');
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
  const response = { id: 'resp_' + randomUUID(), object: 'response', model: body.model };
  emit('response.created', { response: { ...response, status: 'in_progress', output: [] } });
  output.forEach((item, output_index) => {
    emit('response.output_item.added', { output_index, item: { ...item, status: 'in_progress',
      ...(item.type === 'message' ? { content: [] } : item.type === 'function_call' ? { arguments: '' } : { input: '' }),
    } });
    if (item.type === 'message') {
      emit('response.output_text.delta', { item_id: item.id, output_index, content_index: 0, delta: message.content });
    }
    emit('response.output_item.done', { output_index, item });
  });
  const tokens = Number.isSafeInteger(usage?.total_tokens) && Number.isSafeInteger(usage.prompt_tokens)
    && Number.isSafeInteger(usage.completion_tokens)
    ? { input_tokens: usage.prompt_tokens, output_tokens: usage.completion_tokens, total_tokens: usage.total_tokens }
    : undefined;
  emit('response.completed', { response: { ...response, output, status: 'completed', usage: tokens } });
  res.end();
}

export function providerConfig(baseUrl: string, model: string): string[] {
  return [
    'model_provider="playspell"', 'model=' + JSON.stringify(model),
    'model_providers.playspell={name="PlaySpell",base_url=' + JSON.stringify(baseUrl) +
      ',env_key="PLAYSPELL_BRIDGE_KEY",wire_api="responses",request_max_retries=0,stream_max_retries=0}',
    'web_search="disabled"',
  ].flatMap(option => ['-c', option]);
}

// Some providers require the original assistant fields alongside tool results.
// Keep those fields local to this bridge and thread. Never emit them to Codex or the UI.
class AssistantHistory {
  private entries = new Map<string, Message>();
  private bytes = 0;

  private key(thread: string, message: Message) {
    const id = message.tool_calls?.map(call => call.id) ?? message.content;
    return createHash('sha256').update(JSON.stringify([thread, id])).digest('hex');
  }

  remember(thread: string, message: Message) {
    if (!thread || !message.reasoning_content) return;
    const key = this.key(thread, message);
    const old = this.entries.get(key);
    if (old) this.bytes -= Buffer.byteLength(JSON.stringify(old));
    this.entries.set(key, message);
    this.bytes += Buffer.byteLength(JSON.stringify(message));
    while (this.bytes > LIMIT || this.entries.size > 512) {
      const [first, entry] = this.entries.entries().next().value!;
      this.bytes -= Buffer.byteLength(JSON.stringify(entry));
      this.entries.delete(first);
    }
  }

  restore(thread: string, messages: Message[]) {
    for (let i = messages.length - 1; i >= 0; i--) {
      const item = messages[i];
      if (item.role !== 'assistant') continue;
      const original = this.entries.get(this.key(thread, item));
      if (!original) continue;
      messages[i] = original;
      // A single Chat reply can be split into a text item and a group of calls.
      if (item.tool_calls && original.content && messages[i - 1]?.role === 'assistant' &&
          messages[i - 1].content === original.content) messages.splice(--i, 1);
    }
  }
}

export async function startModelBridge(service: ModelServiceInput) {
  const history = new AssistantHistory();
  const token = randomUUID();
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/responses' || req.headers.origin ||
        req.headers.authorization !== 'Bearer ' + token) {
      res.writeHead(403).end();
      return;
    }
    const abort = new AbortController();
    res.once('close', () => abort.abort());
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        if ((size += chunk.length) > LIMIT) {
          res.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (body.model !== service.model) throw new Error('Unexpected model');
      const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(180_000)]);
      const thread = String(req.headers['thread-id'] ?? body.prompt_cache_key ?? '');
      const request = toChatRequest(body);
      history.restore(thread, request.messages);
      const result = await chat(service, request, signal);
      history.remember(thread, result.message);
      sendEvents(res, body, result);
    } catch (error) {
      if (res.headersSent || res.destroyed) return res.end();
      const message = error instanceof ServiceError ? error.message : '模型请求或工具回复格式不兼容。';
      res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message } }));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('无法启动本机模型服务。');
  const baseUrl = 'http://127.0.0.1:' + address.port + '/v1';
  return {
    modelOption: {
      id: service.model, model: service.model, displayName: service.model,
      description: modelPresets[service.provider].label + '（实验性）',
      isDefault: true, defaultEffort: '', efforts: [] as string[],
    },
    baseUrl, args: providerConfig(baseUrl, service.model), env: { PLAYSPELL_BRIDGE_KEY: token },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
