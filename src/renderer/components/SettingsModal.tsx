import { ModelServiceSettings } from './ModelServiceSettings';
import { BrandMark } from './BrandMark';
import { BRAND } from '../../shared/brand.js';
import {
  Cable, ChevronDown, ExternalLink, FileText, FolderOpen, Image, KeyRound,
  LogIn, LogOut, Monitor, RefreshCw, Save, Settings2,
} from 'lucide-react';
import React, { useEffect, useRef, useState, type ReactNode } from 'react';

import type { AppSettings, DefaultApprovalMode, LoginStartResult, RuntimeStatus } from '../../shared/contracts';
import { toMessage } from '../ui';
import { Modal } from './Modal';
import { EnvironmentSettings } from './EnvironmentSettings';
import { effortDisplayLabel } from './ModelPicker';
import {
  McpSettings, MediaApiSettings, PromptSettings, SkillsSettings, useExtensionSettings,
} from './SettingsExtensions';
import './settings.css';

export type SettingsSection = 'account' | 'environment' | 'models' | 'external' | 'media' | 'defaults' | 'skills' | 'mcp' | 'prompts' | 'appearance';

interface SettingsModalProps {
  value: AppSettings;
  runtime: RuntimeStatus;
  initialSection?: SettingsSection;
  onClose: () => void;
  onSaved: (settings: AppSettings) => void;
  onRuntime: (runtime: RuntimeStatus) => void;
}

const GENERAL = [
  { id: 'account', label: '账户与运行环境', icon: KeyRound },
  { id: 'models', label: '模型服务', icon: Monitor },
  { id: 'defaults', label: '创作与权限偏好', icon: Settings2 },
  { id: 'media', label: '图像与声音服务', icon: Image },
] as const;

const ADVANCED = [
  { id: 'extensions', label: '扩展能力', icon: Cable },
  { id: 'prompts', label: '提示词', icon: FileText },
] as const;

const DEFAULT_MODES = [
  { value: 'auto', label: '始终自动允许（推荐）', description: '自动允许已核实的项目内常规操作，越权和联网仍会询问。' },
  { value: 'ask', label: '每次询问', description: '每项需要审批的操作都由你确认。' },
] as const;

type Page = (typeof GENERAL)[number]['id'] | (typeof ADVANCED)[number]['id'];
type Preferences = Pick<AppSettings,
  'defaultWorkspace' | 'projectLocationMode' | 'showGodotRecommendation' | 'defaultModel' | 'defaultEffort' | 'theme'
>;

function resolvePage(section: SettingsSection): Page {
  switch (section) {
    case 'skills': case 'mcp': return 'extensions';
    case 'defaults': case 'appearance': return 'defaults';
    case 'external': return 'models';
    case 'models': case 'media': case 'prompts': return section;
    default: return 'account';
  }
}

export function SettingsModal({
  value, runtime, initialSection = 'account', onClose, onSaved, onRuntime,
}: SettingsModalProps) {
  const [page, setPage] = useState(() => resolvePage(initialSection));
  const [startExternal, setStartExternal] = useState(initialSection === 'external');
  const [advanced, setAdvanced] = useState(() => page === 'extensions' || page === 'prompts');
  const [draft, setDraft] = useState<Partial<Preferences>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [login, setLogin] = useState<LoginStartResult | null>(null);
  const [promptDirty, setPromptDirty] = useState(false);
  const [promptBusy, setPromptBusy] = useState(false);
  const environmentRef = useRef<HTMLDivElement>(null);
  const extensions = useExtensionSettings(setMessage);

  useEffect(() => {
    if (initialSection !== 'environment') return;
    const frame = requestAnimationFrame(() => environmentRef.current?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [initialSection]);

  const preferences = { ...value, ...draft };
  const selectedModel = runtime.models.find(item => item.model === preferences.defaultModel);
  const efforts = selectedModel?.efforts.length ? selectedModel.efforts : ['minimal', 'low', 'medium', 'high', 'xhigh'];

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (error) {
      setMessage(toMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function saveDefaultMode(mode: DefaultApprovalMode) {
    if (mode === value.defaultApprovalMode) return;
    void run(async () => {
      onSaved(await window.playspell.saveSettings({ defaultApprovalMode: mode }));
      setMessage('默认权限已保存，下次制作生效。');
    });
  }

  function savePreferences() {
    void run(async () => {
      onSaved(await window.playspell.saveSettings(draft));
      setDraft({});
      setMessage('创作偏好已保存。');
    });
  }

  function canLeave(): boolean {
    return !promptBusy && (!promptDirty || window.confirm('提示词有未保存更改，确定放弃这些更改？'));
  }

  function changePage(next: Page, showExternal = false) {
    if (next === page || !canLeave()) return;
    setPromptDirty(false);
    setStartExternal(showExternal);
    setPage(next);
    setMessage('');
  }

  const navButton = (item: (typeof GENERAL)[number] | (typeof ADVANCED)[number]) => (
    <button type="button" key={item.id} data-section={item.id} aria-current={page === item.id ? 'page' : undefined}
      disabled={busy || promptBusy} onClick={() => changePage(item.id)}>
      <item.icon size={16} aria-hidden="true" /> {item.label}
    </button>
  );

  return (
    <Modal
      eyebrow=""
      title="设置"
      className="sp-theme sp-settings"
      backdropClassName="sp-settings-backdrop"
      onClose={busy || promptBusy ? undefined : () => { if (canLeave()) onClose(); }}
      footer={(
        <>
          <span role="status">{message}</span>
          {page === 'defaults' && (
            <button className="sp-button sp-button--primary" type="button"
              disabled={busy || !Object.keys(draft).length} onClick={savePreferences}>
              <Save size={15} aria-hidden="true" /> 保存创作偏好
            </button>
          )}
        </>
      )}
    >
      <div className="sp-settings__layout">
        <nav className="sp-settings__nav" aria-label="设置分类">
          <div>常规</div>
          {GENERAL.map(navButton)}
          <button type="button" className="sp-settings__advanced" aria-expanded={advanced} aria-controls="sp-settings-advanced"
            onClick={() => setAdvanced(open => !open)}>
            <ChevronDown size={15} aria-hidden="true" /> 高级 / 开发者
          </button>
          <div id="sp-settings-advanced" hidden={!advanced}>{ADVANCED.map(navButton)}</div>
          <small className="sp-settings__version">{BRAND.productName} v{BRAND.version}</small>
        </nav>

        <div className="sp-settings__page" key={page}>
          {page === 'account' && (
            <>
              <AccountSettings runtime={runtime} login={login} busy={busy}
                onOpenModels={() => changePage('models', true)}
                onRefresh={() => void run(async () => {
                  onRuntime(await window.playspell.refreshRuntime());
                  setMessage('创作引擎状态已刷新。');
                })}
                onLogin={() => void run(async () => {
                  setLogin(await window.playspell.startLogin());
                  setMessage('请在浏览器中完成登录。');
                })}
                onLogout={() => void run(async () => {
                  onRuntime(await window.playspell.logout());
                  setLogin(null);
                  setMessage('已退出账户。');
                })}
              />
              <div ref={environmentRef}><EnvironmentSettings onMessage={setMessage} /></div>
            </>
          )}

          {page === 'models' && (
            <ModelServiceSettings runtime={runtime} busy={busy} run={run} onRuntime={onRuntime} onMessage={setMessage}
              startExternal={startExternal} onAccount={() => changePage('account')} onMedia={() => changePage('media')} />
          )}

          {page === 'media' && <MediaApiSettings controller={extensions} externalModel={Boolean(runtime.modelService)} />}

          {page === 'defaults' && (
            <section>
              <SettingsHeading title="创作与权限偏好" />
              <fieldset disabled={busy} className="sp-settings__group">
                <legend>默认权限模式</legend>
                <div className="sp-settings__choices">
                  {DEFAULT_MODES.map(mode => (
                    <label key={mode.value}>
                      <input name="sp-default-approval" type="radio" checked={value.defaultApprovalMode === mode.value}
                        onChange={() => saveDefaultMode(mode.value)} />
                      <span><strong>{mode.label}</strong><small>{mode.description}</small></span>
                    </label>
                  ))}
                </div>
                <p>切换后即时保存，下次制作生效。本轮免打扰可在制作中的输入框启用。</p>
                <details>
                  <summary>哪些操作需要本人确认？</summary>
                  <ul>
                    <li>访问、修改或删除项目目录外的文件，以及通过链接访问项目外的位置。</li>
                    <li>联网、扩大访问权限或执行范围无法核实的操作。</li>
                    <li>需要你选择或回答的创作问题。</li>
                  </ul>
                </details>
              </fieldset>

              <fieldset disabled={busy} className="sp-settings__group">
                <legend>游戏默认保存位置</legend>
                <div className="sp-settings__choices">
                  {(['default', 'ask'] as const).map(mode => (
                    <label key={mode}>
                      <input name="sp-location-mode" value={mode} type="radio" checked={preferences.projectLocationMode === mode}
                        onChange={() => setDraft(current => ({ ...current, projectLocationMode: mode }))} />
                      <span>{mode === 'ask' ? '每次创建时询问' : '使用默认位置'}</span>
                    </label>
                  ))}
                </div>
                <div className="sp-settings__path">
                  <input className="sp-input" aria-label="游戏默认保存位置" value={preferences.defaultWorkspace}
                    onChange={event => setDraft(current => ({ ...current, defaultWorkspace: event.target.value }))} />
                  <button className="sp-button" type="button" onClick={() => void run(async () => {
                    const path = await window.playspell.chooseDirectory();
                    if (path) setDraft(current => ({ ...current, defaultWorkspace: path }));
                  })}>
                    <FolderOpen size={14} aria-hidden="true" /> 选择目录
                  </button>
                </div>
              </fieldset>

              <fieldset disabled={busy} className="sp-settings__group">
                <legend>游戏类型</legend>
                <div className="sp-settings__choices">
                  <label>
                    <input name="sp-godot-recommendation" type="checkbox" checked={preferences.showGodotRecommendation}
                      onChange={event => setDraft(current => ({ ...current, showGodotRecommendation: event.target.checked }))} />
                    <span>自动选中 Godot 但没装好时提醒我</span>
                  </label>
                </div>
              </fieldset>

              <fieldset disabled={busy} className="sp-settings__group">
                <legend>界面外观</legend>
                <div className="sp-settings__choices">
                  {(['light', 'dark'] as const).map(theme => (
                    <label key={theme}>
                      <input name="sp-theme-choice" type="radio" checked={preferences.theme === theme}
                        onChange={() => setDraft(current => ({ ...current, theme }))} />
                      <span>{theme === 'light' ? '清透浅色' : '深邃暗色'}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              {!runtime.modelService && <fieldset disabled={busy} className="sp-settings__group">
                <legend>默认模型与推理强度</legend>
                <div className="sp-settings__path">
                  <select className="sp-input" aria-label="默认模型" value={preferences.defaultModel ?? ''}
                    onChange={event => {
                      const model = runtime.models.find(item => item.model === event.target.value);
                      setDraft(current => ({
                        ...current, defaultModel: event.target.value || null,
                        defaultEffort: model?.defaultEffort ?? preferences.defaultEffort,
                      }));
                    }}>
                    <option value="">使用推荐模型</option>
                    {runtime.models.map(item => <option value={item.model} key={item.id}>{item.displayName}</option>)}
                  </select>
                  <select className="sp-input" aria-label="默认推理强度" value={preferences.defaultEffort}
                    onChange={event => setDraft(current => ({ ...current, defaultEffort: event.target.value }))}>
                    {[...new Set([...efforts, preferences.defaultEffort])].map(effort => (
                      <option value={effort} key={effort}>{effortDisplayLabel(effort)}</option>
                    ))}
                  </select>
                </div>
              </fieldset>}
            </section>
          )}

          {page === 'extensions' && (
            <>
              <SkillsSettings controller={extensions} />
              <McpSettings controller={extensions} />
            </>
          )}

          {page === 'prompts' && (
            <PromptSettings controller={extensions} onDirtyChange={setPromptDirty} onBusyChange={setPromptBusy} />
          )}
        </div>
      </div>
    </Modal>
  );
}

function AccountSettings({
  runtime,
  login,
  busy,
  onOpenModels,
  onRefresh,
  onLogin,
  onLogout,
}: {
  runtime: RuntimeStatus;
  login: LoginStartResult | null;
  busy: boolean;
  onOpenModels: () => void;
  onRefresh: () => void;
  onLogin: () => void;
  onLogout: () => void;
}) {
  return (
    <section>
      <SettingsHeading
        title="账户与运行环境"
        description={runtime.modelService ? `${BRAND.about.title} 正在使用外部模型。要用 ChatGPT，请先在「模型服务」切回内置服务。`
          : `在 ${BRAND.about.title} 中创作，可以登录支持 Codex 的 ChatGPT 账户，也可以使用自己的 API Key。`}
        action={
          <button className="secondary-button compact" type="button" disabled={busy} onClick={onRefresh}>
            <RefreshCw size={13} className={busy ? 'spin' : ''} /> 刷新
          </button>
        }
      />

      {!runtime.modelService && <div className="account-card">
        <BrandMark size={44} label={BRAND.about.title} />
        <div className="account-copy">
          <span>ChatGPT 账户</span>
          <strong>{runtime.account ? runtime.account.email ?? 'ChatGPT' : '尚未登录'}</strong>
          <small>{runtime.account ? '已登录' : '在浏览器中登录'}</small>
        </div>
        {runtime.account ? (
          <button className="secondary-button compact" type="button" disabled={busy} onClick={onLogout}>
            <LogOut size={13} /> 退出
          </button>
        ) : (
          <button className="primary-button compact" type="button" disabled={busy} onClick={onLogin}>
            <LogIn size={13} /> 登录 ChatGPT
          </button>
        )}
      </div>}
      <div className="account-card">
        <span className="sp-settings__key-icon"><KeyRound size={22} aria-hidden="true" /></span>
        <div className="account-copy">
          <span>外部模型 · 实验性</span>
          <strong title={runtime.modelService?.model}>{runtime.modelService?.model ?? '选择服务商和模型'}</strong>
          <small>无需登录 ChatGPT，需另配图像服务。真实模型未实测。</small>
        </div>
        <button className="secondary-button compact" type="button" disabled={busy} onClick={onOpenModels}>
          {runtime.modelService ? '更换模型服务' : '使用 API Key'}
        </button>
      </div>

      {runtime.state !== 'ready' && (
        <p className="sp-settings__notice" role="status">
          {runtime.state === 'starting' ? '创作引擎正在启动…' : '创作引擎未就绪，请检查下方运行环境。'}
        </p>
      )}
      {runtime.error && <details><summary>查看引擎错误详情</summary><p>{runtime.error}</p></details>}
      {login && !runtime.modelService && !runtime.account ? (
        <div className="login-instructions">
          <Monitor size={17} />
          <div>
            <strong>在官方页面完成登录</strong>
            {login.userCode ? <code>{login.userCode}</code> : null}
            {login.verificationUrl || login.authUrl ? (
              <a href={login.verificationUrl ?? login.authUrl} target="_blank" rel="noreferrer">
                打开验证页面 <ExternalLink size={12} />
              </a>
            ) : (
              <span>系统浏览器已打开，请在那里完成授权。</span>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function SettingsHeading({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <header className="settings-page-heading">
      <div><h3>{title}</h3>{description && <p>{description}</p>}</div>
      {action}
    </header>
  );
}
