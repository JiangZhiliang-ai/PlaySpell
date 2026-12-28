import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type RequestListener } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { CodexAppServer } from './codexAppServer.js';
import { listServiceModels, providerConfig, startModelBridge, testModelService, toChatRequest } from './modelBridge.js';
import { ModelServiceStore } from './modelServiceStore.js';
import { MEDIA_DYNAMIC_TOOLS } from './mediaToolBroker.js';

const cleanup: Array<() => unknown> = [];
afterEach(async () => { while (cleanup.length) await cleanup.pop()!(); });

async function directory() {
  const dir = await mkdtemp(join(tmpdir(), 'ps-model-'));
  cleanup.push(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

const apiKey = 'mock-sensitive-key-0123456789';
async function mockEndpoint(handler: RequestListener) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanup.push(() => { server.close(); server.closeAllConnections(); });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error();
  return { provider: 'custom' as const, baseUrl: 'http://127.0.0.1:' + address.port + '/v1', apiKey };
}

async function mockService(reply: (body: any) => unknown) {
  const service = await mockEndpoint(async (req, res) => {
    if (req.url !== '/v1/chat/completions' || req.headers.authorization !== 'Bearer ' + apiKey) {
      res.writeHead(401).end();
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const message = reply(JSON.parse(body));
    if (!message) return res.writeHead(403).end('Bearer ' + apiKey);
    res.end(JSON.stringify({ choices: [{ message, finish_reason: message ? 'stop' : 'length' }],
      usage: { prompt_tokens: 100, completion_tokens: 3, total_tokens: 103 } }));
  });
  return { ...service, model: 'test-local' };
}

it('requests only the model list without a model or saved settings and returns unique, usable IDs', async () => {
  const requests: string[] = [];
  const service = await mockEndpoint((req, res) => {
    requests.push(req.method + ' ' + req.url);
    if (req.headers.authorization !== 'Bearer ' + apiKey) return res.writeHead(401).end();
    const data = ['foo/chat:free', 'alpha-2.5', ' foo/chat:free ', 'bad id', apiKey, 'echo-' + apiKey,
      '<html>', 'a'.repeat(161), '', null, 5].map(id => ({ id, other: apiKey }));
    res.end(JSON.stringify({ data: [...data, null] }));
  });
  const store = new ModelServiceStore(join(await directory(), 'settings.json'), {
    isAvailable: () => false, seal: () => '', open: () => '',
  });
  const input = store.resolveConnection({ ...service, baseUrl: service.baseUrl + '/' });
  expect(await listServiceModels(input)).toEqual(['alpha-2.5', 'foo/chat:free']);
  expect(requests).toEqual(['GET /v1/models']);
  expect(store.current).toBeNull();
});

it('never follows redirects or exposes model-list errors, malformed replies or key echoes', async () => {
  const requests: string[] = [];
  const service = await mockEndpoint((req, res) => {
    requests.push(req.url!);
    if (requests.length === 1) return res.writeHead(302, { Location: '/other' }).end();
    if (requests.length === 2) return res.writeHead(403).end(apiKey);
    if (requests.length === 3) return res.end(apiKey);
    res.end(JSON.stringify({ data: [{ id: apiKey }] }));
  });
  for (const hint of ['手动填写', '拒绝访问', '手动填写', '没有返回']) {
    const error = await listServiceModels(service).catch(e => e);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain(hint);
    expect(error.message).not.toContain(apiKey);
  }
  expect(requests).toEqual(Array(4).fill('/v1/models'));
});

it('caps streamed model lists and aborts stalled requests', async () => {
  const service = await mockEndpoint((_req, res) => {
    res.write(' '.repeat(4 * 1024 ** 2));
    res.end(JSON.stringify({ data: [{ id: 'oversize' }] }));
  });
  await expect(listServiceModels(service)).rejects.toThrow('过大');
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
  try {
    await expect(listServiceModels(service)).rejects.toThrow('超时');
    expect(timeout).toHaveBeenCalledWith(10_000);
  } finally {
    timeout.mockRestore();
  }
});

it('runs bundled Codex against local Chat Completions including host tool round trip without login', async () => {
  const calls: any[] = [];
  const service = await mockService(body => {
    calls.push(body);
    if (calls.length === 1) return { role: 'assistant', content: null,
      tool_calls: [{ id: 'call_01', type: 'function', function: { name: 'playspell_asset_list', arguments: '{}' } }] };
    return { role: 'assistant', content: 'mock-completed' };
  });
  const cwd = await directory();
  const runtime = new CodexAppServer({ codexHome: await directory(), modelService: () => service });
  cleanup.push(() => runtime.stop());
  const diagnostics: string[] = [];
  runtime.on('diagnostic', msg => diagnostics.push(msg));
  runtime.on('serverRequest', req => {
    if (req.method === 'item/tool/call' && req.params.tool === 'playspell_asset_list') {
      runtime.respondToServerRequest(req.id, { success: true, contentItems: [{ type: 'inputText', text: 'mock-result' }] });
    } else runtime.rejectServerRequest(req.id, -32601, 'unexpected');
  });
  const status = await runtime.start();
  expect(status.account?.type).toBe('model-service');
  expect(status.models.map(m => m.model)).toEqual([service.model]);
  expect(status.capabilities.imageGeneration).toBe(false);
  const threadId = await runtime.startThread({ cwd, ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never',
    dynamicTools: MEDIA_DYNAMIC_TOOLS, model: 'obsolete-model' });
  const result = await runtime.runTurn({ threadId, prompt: 'List assets', timeoutMs: 15000, effort: 'high' });
  expect(result.text).toBe('mock-completed');
  expect(calls).toHaveLength(2);
  expect(calls[0].model).toBe(service.model);
  expect(calls[0].tools.some((t: any) => t.function.name === 'playspell_asset_list')).toBe(true);
  expect(calls[1].messages).toContainEqual(expect.objectContaining({ role: 'tool', tool_call_id: 'call_01',
    content: expect.stringContaining('mock-result') }));
  expect(JSON.stringify([diagnostics, result, status, calls, await runtime.readConfig()])).not.toContain(apiKey);
}, 30000);

it('generates Responses overrides without provider credentials, authenticates loopback and closes it', async () => {
  const service = await mockService(() => ({ role: 'assistant', content: 'OK' }));
  const bridge = await startModelBridge(service);
  cleanup.push(() => bridge.close());
  expect(bridge.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/v1$/u);
  expect(bridge.args).toEqual(providerConfig(bridge.baseUrl, service.model));
  expect(bridge.args.join(' ')).toContain('wire_api="responses"');
  expect(bridge.args.join(' ')).toContain('env_key="PLAYSPELL_BRIDGE_KEY"');
  expect(bridge.args.join(' ')).toContain('model_provider="playspell"');
  expect(JSON.stringify(bridge)).not.toContain(apiKey);
  const url = bridge.baseUrl + '/responses';
  expect((await fetch(url, { method: 'POST' })).status).toBe(403);
  const headers = { authorization: 'Bearer ' + bridge.env.PLAYSPELL_BRIDGE_KEY };
  expect((await fetch(url, { method: 'POST', headers: { ...headers, origin: 'https://example.org' } })).status).toBe(403);
  await testModelService(service);
  bridge.close();
  await expect(fetch(url)).rejects.toThrow();
});

it.each([false, true])('never forwards provider errors or key echoes (echo %s)', async echo => {
  const service = await mockService(() => echo ? { role: 'assistant', content: 'Got ' + apiKey } : null);
  const bridge = await startModelBridge(service);
  cleanup.push(() => bridge.close());
  const response = await fetch(bridge.baseUrl + '/responses', {
    method: 'POST', headers: { authorization: 'Bearer ' + bridge.env.PLAYSPELL_BRIDGE_KEY },
    body: JSON.stringify({ model: service.model, input: 'hello' }),
  });
  expect(response.status).toBe(400);
  expect(await response.text()).not.toContain(apiKey);
  await expect(testModelService(service)).rejects.toThrow(echo ? '有效' : '拒绝访问');
});

it('converts developer instructions, images and batched tool history', () => {
  const { messages, tools } = toChatRequest({
    input: [
      { role: 'developer', content: [{ type: 'input_text', text: 'rules' }] },
      { role: 'user', content: [{ type: 'input_image', image_url: 'data:image/png;base64,AAA' }] },
      { type: 'function_call', name: 'first', arguments: '{}', call_id: 'a' },
      { type: 'custom_tool_call', name: 'second', input: 'patch', call_id: 'b' },
      { type: 'function_call_output', call_id: 'a', output: 'one' },
      { type: 'custom_tool_call_output', call_id: 'b', output: 'two' },
    ],
    tools: [{ type: 'function', name: 'first' }, { type: 'custom', name: 'second' }, { type: 'web_search' }],
  });
  expect(messages[0]).toEqual({ role: 'system', content: 'rules' });
  expect(messages[1].content).toEqual([{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } }]);
  expect(messages[2].tool_calls?.map(call => call.id)).toEqual(['a', 'b']);
  expect(messages.slice(-2).map(item => item.tool_call_id)).toEqual(['a', 'b']);
  expect(tools).toHaveLength(2);
});

it('only persists the sealed key, refuses cleartext fallback, and binds reuse to the original URL', async () => {
  const file = join(await directory(), 'service.json');
  const codec = {
    isAvailable: () => true,
    seal: (s: string) => Buffer.from(s).toString('base64'),
    open: (s: string) => Buffer.from(s, 'base64').toString(),
  };
  const store = new ModelServiceStore(file, codec);
  const service = await mockService(() => null);
  await store.init();
  expect(store.current).toBeNull();
  await store.save(service);
  expect(await readFile(file, 'utf8')).not.toContain(apiKey);
  const reopened = new ModelServiceStore(file, codec);
  await reopened.init();
  expect(JSON.stringify(reopened.current)).not.toContain(apiKey);
  expect(reopened.resolve({ ...service, apiKey: '' })).toEqual(service);
  const connection = { provider: service.provider, baseUrl: service.baseUrl, apiKey: '' };
  expect(reopened.resolveConnection(connection)).toEqual({ ...connection, apiKey });
  expect(() => reopened.resolveConnection({ ...connection, baseUrl: 'https://other.example' })).toThrow('填写 API Key');
  expect(() => reopened.resolveConnection({ ...connection, provider: 'qwen' })).toThrow('自定义');
  expect(() => reopened.resolveConnection({ ...connection, apiKey, baseUrl: 'http://example.com' })).toThrow('HTTPS');
  expect(() => reopened.resolveConnection({ ...connection, apiKey, baseUrl: service.baseUrl + '/' + apiKey })).toThrow('密钥');
  expect(() => reopened.resolve({ ...service, baseUrl: 'https://other.example', apiKey: '' })).toThrow();
  expect(() => reopened.resolve({ ...service, baseUrl: 'http://example.com' })).toThrow();
  expect(() => reopened.resolve({ ...service, baseUrl: 'https://example.org?key=' + apiKey })).toThrow();
  expect(() => reopened.resolve({ ...service, provider: 'qwen' })).toThrow();
  const broken = new ModelServiceStore(file, { ...codec, seal: () => { throw new Error(apiKey); } });
  await expect(broken.save(service)).rejects.toThrow('密钥未保存');
  await expect(new ModelServiceStore(file, { ...codec, isAvailable: () => false }).save(service))
    .rejects.toThrow('密钥未保存');
  await reopened.save(null);
  expect(reopened.current).toBeNull();
  await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' });
});

it('passes planning, implementation and review through the real app-server with simulated replies', async () => {
  const { GameHarness } = await import('./gameHarness.js');
  const calls: any[] = [];
  const service = await mockService(body => {
    calls.push(body);
    return { role: 'assistant', content: calls.length === 1 ? 'mock-plan' : calls.length === 2 ? 'mock-built'
      : JSON.stringify({ verdict: 'pass', summary: 'mock review', findings: [] }) };
  });
  const runtime = new CodexAppServer({ codexHome: await directory(), modelService: () => service });
  cleanup.push(() => runtime.stop());
  const result = await new GameHarness(runtime).run({
    cwd: await directory(), projectId: 'local', prompt: 'mock task', imageGenerationRoute: 'configured-api',
    model: service.model, dynamicTools: MEDIA_DYNAMIC_TOOLS,
  });
  expect(result.review.verdict).toBe('pass');
  expect(calls.map(c => c.model)).toEqual([service.model, service.model, service.model]);
  expect(JSON.stringify(calls[1].messages)).toContain('mock-plan');
  expect(JSON.stringify(calls[2].messages)).toContain('mock-built');
  expect(calls[0].messages.filter((m: {role: string}) => m.role === 'system')).toHaveLength(1);
}, 30000);

it('keeps a rejected provider response out of app-server errors and diagnostics', async () => {
  const service = await mockService(() => null);
  const runtime = new CodexAppServer({ codexHome: await directory(), modelService: () => service });
  cleanup.push(() => runtime.stop());
  const logged: unknown[] = [];
  runtime.on('diagnostic', event => logged.push(event));
  runtime.on('notification', event => logged.push(event));
  const threadId = await runtime.startThread({ cwd: await directory(), ephemeral: true, sandbox: 'read-only',
    approvalPolicy: 'never' });
  const turn = await runtime.runTurn({ threadId, prompt: 'mock', timeoutMs: 10000 });
  expect(turn.status).toBe('failed');
  expect(JSON.stringify([turn, logged])).not.toContain(apiKey);
}, 20000);

it('keeps Kimi continuation fields in the matching thread only and off the Responses stream', async () => {
  const requests: any[] = [];
  const service = await mockService(body => {
    requests.push(body);
    return requests.length === 1 ? {
      role: 'assistant', content: 'checking', reasoning_content: 'opaque-test-field',
      tool_calls: [{ id: 'one', type: 'function', function: { name: 'list', arguments: '{}' } }],
    } : { role: 'assistant', content: 'OK' };
  });
  const bridge = await startModelBridge({ ...service, provider: 'kimi', model: 'kimi-k3.1-pro' });
  cleanup.push(() => bridge.close());
  const send = async (thread: string, input: unknown[]) => {
    const response = await fetch(bridge.baseUrl + '/responses', {
      method: 'POST', headers: { authorization: 'Bearer ' + bridge.env.PLAYSPELL_BRIDGE_KEY, 'thread-id': thread },
      body: JSON.stringify({ model: 'kimi-k3.1-pro', tools: [{ type: 'function', name: 'list' }], input }),
    });
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain('opaque-test-field');
  };
  const first = { role: 'user', content: 'Hi' };
  await send('a', [first]);
  const followUp = [first, { role: 'assistant', content: 'checking' },
    { type: 'function_call', call_id: 'one', name: 'list', arguments: '{}' },
    { type: 'function_call_output', call_id: 'one', output: 'result' }];
  await send('a', followUp);
  await send('b', followUp);
  expect(requests[0].thinking).toBeUndefined();
  expect(requests[1].messages).toHaveLength(3);
  expect(requests[1].messages[1].reasoning_content).toBe('opaque-test-field');
  expect(JSON.stringify(requests[2])).not.toContain('opaque-test-field');
});
