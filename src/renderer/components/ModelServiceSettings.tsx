import React, { useState } from 'react';
import { modelPresets, type ModelService } from '../../shared/modelService';
import type { RuntimeStatus } from '../../shared/contracts';
import './modelService.css';

interface Props {
  runtime: RuntimeStatus;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onRuntime: (runtime: RuntimeStatus) => void;
  onMessage: (message: string) => void;
}

export function ModelServiceSettings({ runtime, busy, run, onRuntime, onMessage }: Props) {
  const saved = runtime.modelService;
  const [external, setExternal] = useState(Boolean(saved));
  const [draft, setDraft] = useState<ModelService>(saved ?? {
    provider: 'deepseek', baseUrl: modelPresets.deepseek.baseUrl, model: modelPresets.deepseek.model,
  });
  const [key, setKey] = useState('');
  const [testing, setTesting] = useState(false);
  const hasKey = saved?.provider === draft.provider && saved.baseUrl === draft.baseUrl;

  function choose(provider: ModelService['provider']) {
    const { model, baseUrl } = modelPresets[provider];
    setDraft(saved?.provider === provider ? saved : { provider, model, baseUrl });
    setKey('');
  }

  function test() {
    void run(async () => {
      setTesting(true);
      try {
        await window.playspell.testModelService({ ...draft, apiKey: key });
        onMessage('收到模型的文字回复。工具调用和游戏制作还没测。');
      } finally {
        setTesting(false);
      }
    });
  }

  function save() {
    void run(async () => {
      const status = await window.playspell.saveModelService(external ? { ...draft, apiKey: key } : null);
      setKey('');
      onRuntime(status);
      if (status.modelService) setDraft(status.modelService);
      onMessage(status.state !== 'ready' ? '已保存，但引擎没启动。请查看「账户与运行环境」。'
        : external ? '已保存。下次创作会用这个模型。' : '已切回 Codex，已清除外部密钥。');
    });
  }

  return (
    <section className="sp-model-service">
      <header className="settings-page-heading">
        <div><h3>模型服务</h3><p>当前使用 {saved ? modelPresets[saved.provider].label + ' · ' + saved.model : 'Codex 登录（内置）'}</p></div>
      </header>
      <fieldset className="sp-settings__group" disabled={busy} onChange={() => onMessage('')}>
        <legend>用哪个服务做游戏？</legend>
        <div className="sp-settings__choices">
          <label><input type="radio" name="service" checked={!external} onChange={() => { setExternal(false); setKey(''); }} />
            <span>Codex 登录（内置）<small>在账户页登录 ChatGPT</small></span></label>
          <label><input type="radio" name="service" checked={external} onChange={() => setExternal(true)} />
            <span>自定义/国内模型<small>实验性，真实模型未实测</small></span></label>
        </div>
        {external ? <>
          <div className="sp-model-fields">
            <label>服务商
              <select className="sp-input" value={draft.provider}
                onChange={event => choose(event.target.value as ModelService['provider'])}>
                {Object.entries(modelPresets).map(([id, preset]) =>
                  <option key={id} value={id}>{preset.label}</option>)}
              </select>
            </label>
            <label>模型名
              <input className="sp-input" value={draft.model} placeholder="填写完整模型名"
                onChange={event => setDraft({ ...draft, model: event.target.value })} />
            </label>
            <label>基础地址（Base URL）
              <input className="sp-input" value={draft.baseUrl} readOnly={draft.provider !== 'custom'}
                placeholder="https://example.com/v1"
                onChange={event => { setDraft({ ...draft, baseUrl: event.target.value }); setKey(''); }} />
            </label>
            <label>API Key
              <input className="sp-input" type="password" autoComplete="new-password" value={key}
                placeholder={hasKey ? '已加密保存，留空沿用' : '粘贴服务商提供的密钥'}
                onChange={event => setKey(event.target.value.trim())} />
            </label>
          </div>
          <p>使用兼容 OpenAI 的 Chat Completions 接口。测试会发一条短消息，服务商可能收费。</p>
          <p>制作时，服务商会收到你的指令、项目内容和工具结果。只填写你信任的地址。保存后只保留当前服务的密钥。</p>
          <p>模型需要能调用工具。做游戏还要在「图像与声音服务」里单独配置图像 API。</p>
        </> : saved && <p>切回内置服务会清除本机保存的外部密钥。</p>}
        <div className="sp-model-actions">
          {external && <button className="sp-button" type="button" onClick={test}>{testing ? '测试中…' : '测试连接'}</button>}
          {(external || saved) && <button className="sp-button sp-button--primary" type="button" onClick={save}>
            {external ? '保存并使用' : '切回内置服务'}
          </button>}
        </div>
      </fieldset>
    </section>
  );
}
