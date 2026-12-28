import React, { useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { modelPresets, type ModelService } from '../../shared/modelService';
import type { RuntimeStatus } from '../../shared/contracts';
import './modelService.css';

interface Props {
  runtime: RuntimeStatus;
  busy: boolean;
  startExternal?: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onRuntime: (runtime: RuntimeStatus) => void;
  onMessage: (message: string) => void;
  onAccount: () => void;
  onMedia: () => void;
}

type Provider = ModelService['provider'];
const providers = Object.keys(modelPresets) as Provider[];

function initialDraft(provider: Provider, saved?: ModelService | null): ModelService {
  const { model, baseUrl } = modelPresets[provider];
  return saved?.provider === provider ? saved : { provider, model, baseUrl };
}

export function ModelServiceSettings({
  runtime, busy, startExternal, run, onRuntime, onMessage, onAccount, onMedia,
}: Props) {
  const saved = runtime.modelService;
  const [external, setExternal] = useState(Boolean(saved || startExternal));
  const [draft, setDraft] = useState(() => initialDraft(saved?.provider ?? 'deepseek', saved));
  const [key, setKey] = useState('');
  const [pending, setPending] = useState<'list' | 'test' | 'save' | null>(null);
  const [catalog, setCatalog] = useState<string[] | null>(null);
  const [query, setQuery] = useState('');
  const [manual, setManual] = useState(!modelPresets[draft.provider].models.includes(draft.model));
  const { provider, baseUrl, model } = draft;
  const preset = modelPresets[provider];
  const hasKey = saved?.provider === provider && saved.baseUrl === baseUrl;
  const canRequest = Boolean((key || hasKey) && baseUrl.trim());
  const choices = catalog ?? preset.models;
  const filtered = choices.filter(id => id.toLowerCase().includes(query.trim().toLowerCase()));
  const ready = canRequest && Boolean(model.trim()) && (manual || filtered.includes(model));
  const unchanged = hasKey && !key && saved.model === model;

  function resetList() {
    setQuery('');
    setCatalog(null);
    if (catalog) setManual(!preset.models.includes(model));
  }

  function changeProvider(id: Provider) {
    const next = initialDraft(id, saved);
    setKey('');
    setCatalog(null);
    setQuery('');
    setManual(!modelPresets[id].models.includes(next.model));
    setDraft(next);
  }

  function perform(action: NonNullable<typeof pending>) {
    void run(async () => {
      setPending(action);
      try {
        if (action === 'list') {
          const ids = await window.playspell.listServiceModels({ provider, baseUrl, apiKey: key });
          setCatalog(ids);
          setQuery('');
          setManual(false);
          if (!ids.includes(model)) onMessage('请选择服务商返回的模型，或手动填写模型名。');
        } else if (action === 'test') {
          await window.playspell.testModelService({ ...draft, apiKey: key });
          onMessage('收到模型的文字回复。工具调用和游戏制作还没测。');
        } else {
          const status = await window.playspell.saveModelService(external ? { ...draft, apiKey: key } : null);
          setKey('');
          onRuntime(status);
          if (status.modelService) setDraft(status.modelService);
          else { setDraft(initialDraft('deepseek')); setManual(false); }
          onMessage(status.state !== 'ready' ? '已保存，但引擎没启动。请查看「账户与运行环境」。'
            : external ? '已保存，下次创作会用这个模型。' : '已切回内置 Codex，已清除外部密钥。');
        }
      } finally {
        setPending(null);
      }
    });
  }

  return (
    <section className="sp-model-service">
      <header className="settings-page-heading">
        <h3>模型服务</h3>
        <p>当前使用 {saved ? modelPresets[saved.provider].label + ' · ' + saved.model : '内置 Codex'}
          {(external ? !unchanged : saved) && '，保存后切换'}</p>
      </header>
      <fieldset className="sp-model-form" disabled={busy} onChange={() => onMessage('')} aria-label="创作模型">
        <div className="sp-settings__choices">
          <label>
            <input type="radio" name="service" value="builtin" checked={!external}
              onChange={() => { setExternal(false); setKey(''); resetList(); }} />
            <span>内置 Codex<small>用 ChatGPT 账户登录</small></span>
          </label>
          <label>
            <input type="radio" name="service" value="external" checked={external} onChange={() => setExternal(true)} />
            <span>外部 API<small>无需登录 ChatGPT · 实验性，真实模型未实测</small></span>
          </label>
        </div>
        {external ? <>
          <div className="sp-model-block">
            <div className="sp-model-row">
              <strong>服务商</strong>
              {provider !== 'custom' && <small>{baseUrl}</small>}
            </div>
            <div role="radiogroup" aria-label="服务商" className="sp-model-providers">
              {providers.map(id => (
                <label key={id}>
                  <input type="radio" name="provider" value={id} checked={provider === id}
                    onChange={() => changeProvider(id)} />
                  {modelPresets[id].label}
                </label>
              ))}
            </div>
            {provider === 'custom' && <label className="sp-model-address">基础地址（Base URL）
              <input className="sp-input" value={baseUrl} placeholder="https://example.com/v1" spellCheck={false}
                onChange={event => { setDraft({ ...draft, baseUrl: event.target.value }); setKey(''); resetList(); }} />
              <small>仅填写你信任的 Chat Completions 兼容地址，去掉末尾的 /chat/completions。</small>
            </label>}
          </div>
          <div className="sp-model-block">
            <label htmlFor="sp-model-key">API Key</label>
            <div className="sp-model-key">
              <input id="sp-model-key" className="sp-input" type="password" autoComplete="new-password" value={key}
                placeholder={hasKey ? '已加密保存，留空沿用' : '粘贴' + (provider === 'custom' ? '服务商' : ' ' + preset.label + ' ') + '提供的密钥'}
                onChange={event => { setKey(event.target.value.trim()); resetList(); }} />
              <button type="button" className="sp-button" disabled={!canRequest} onClick={() => perform('list')}>
                <RefreshCw size={14} aria-hidden="true" className={pending === 'list' ? 'spin' : ''} />
                {pending === 'list' ? '获取中…' : '获取模型'}
              </button>
            </div>
          </div>
          <div className="sp-model-block">
            <div className="sp-model-row">
              <strong>模型</strong>
              <small>{manual ? '请填写完整模型名' : catalog ? '服务商返回 ' + catalog.length + ' 个模型' : '常用预设'}</small>
              {!!choices.length && <button type="button" className="sp-model-link"
                onClick={() => { setManual(!manual); setQuery(''); onMessage(''); }}>
                {manual ? '从列表选择' : '手动填写'}
              </button>}
            </div>
            {manual ? <input aria-label="模型名" className="sp-input" value={model} spellCheck={false}
              placeholder="输入模型名，或先获取模型" onChange={event => setDraft({ ...draft, model: event.target.value })} />
              : catalog ? <div className="sp-model-catalog">
                {catalog.length > 6 && <input className="sp-input" type="search" aria-label="搜索模型" placeholder="搜索模型"
                  value={query} onChange={event => setQuery(event.target.value)} />}
                <select className="sp-input" aria-label="选择模型" value={filtered.includes(model) ? model : ''}
                  onChange={event => { setDraft({ ...draft, model: event.target.value }); setQuery(''); }}>
                  <option value="" disabled>{filtered.length ? '请选择模型' : '没有匹配项，可手动填写'}</option>
                  {filtered.map(id => <option key={id} value={id}>{id}</option>)}
                </select>
              </div>
              : <div className="sp-model-presets" role="radiogroup" aria-label="常用模型">
                {choices.map(id => (
                  <label key={id}>
                    <input type="radio" name="model" value={id} checked={model === id}
                      onChange={() => setDraft({ ...draft, model: id })} />
                    {model === id && <Check size={14} aria-hidden="true" />}{id}
                  </label>
                ))}
              </div>}
          </div>
          <div className="sp-model-notes">
            <p>选支持工具调用的对话模型。测试连接只发一条短消息，可能计费。</p>
            <p>制作时会把指令、项目内容和工具结果发给服务商。仅加密保存当前服务的密钥。</p>
            <p>外部模型还需要图像 API。{saved && unchanged
              ? <button className="sp-model-link" type="button" onClick={onMedia}>配置图像与声音服务</button>
              : '保存后请到「图像与声音服务」配置。'}</p>
          </div>
          <div className="sp-model-actions">
            <button className="sp-button" type="button" disabled={!ready} onClick={() => perform('test')}>
              {pending === 'test' ? '测试中…' : '测试连接'}
            </button>
            <button className="sp-button sp-button--primary" type="button" disabled={!ready} onClick={() => perform('save')}>
              {pending === 'save' ? '保存中…' : '保存并使用'}
            </button>
          </div>
        </> : saved ? <div className="sp-model-actions">
          <small>切回内置服务会清除本机保存的外部密钥。</small>
          <button className="sp-button sp-button--primary" type="button" onClick={() => perform('save')}>切回内置服务</button>
        </div> : <div className="sp-model-notes">
          <p>内置 Codex 使用 ChatGPT 账户的额度。<button className="sp-model-link" type="button" onClick={onAccount}>
            {runtime.account ? '查看账户' : '去登录 ChatGPT'}
          </button></p>
          <p>有 DeepSeek、Kimi、通义千问等服务的密钥？选择「外部 API」即可设置。</p>
        </div>}
      </fieldset>
    </section>
  );
}
