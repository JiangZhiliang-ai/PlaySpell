import { BRAND } from '../../shared/brand.js';
import {
  FolderKanban,
  FolderOpen,
  Gauge,
  LayoutGrid,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Settings,
  Sparkles,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';

import type { ProjectRecord, ProjectStatus, RuntimeStatus } from '../../shared/contracts';
import { BrandMark } from './BrandMark';
import { ProjectIconImage } from './ProjectIcon';
import type { SettingsSection } from './SettingsModal';
import './projectRail.css';

export type RailSection = 'home' | 'library' | 'project';

export interface ProjectRailProps {
  projects: readonly ProjectRecord[];
  selectedId?: string;
  activeSection?: RailSection;
  runtime: RuntimeStatus;
  open: boolean;
  collapsed: boolean;
  variant: 'dashboard' | 'workbench';
  onOpen: () => void;
  onClose: () => void;
  onToggleCollapse: () => void;
  onHome: () => void;
  onLibrary?: () => void;
  onSelect: (project: ProjectRecord) => void;
  onRename: (project: ProjectRecord) => void;
  onTogglePinned: (project: ProjectRecord) => void;
  onReveal?: (project: ProjectRecord) => void;
  onDelete: (project: ProjectRecord) => void;
  onCreate: () => void;
  onSettings: (section?: SettingsSection) => void;
}

interface ProjectMenuState {
  project: ProjectRecord;
  top: number;
  left: number;
}

const PROJECT_MENU_WIDTH = 214;
const PROJECT_MENU_HEIGHT = 146;

const RAIL_STATUS_LABELS: Readonly<Record<ProjectStatus, string>> = {
  draft: '待启动',
  running: '制作中',
  waiting: '待继续',
  completed: '可直接玩',
  failed: '需处理',
  stopped: '已暂停',
};

export function projectContextMenuPosition(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number,
): { x: number; y: number } {
  return {
    x: Math.max(8, Math.min(x, viewportWidth - PROJECT_MENU_WIDTH - 8)),
    y: Math.max(8, Math.min(y, viewportHeight - PROJECT_MENU_HEIGHT - 8)),
  };
}

export function formatRailRelativeTime(value: string, nowMs = Date.now()): string {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return '刚刚';
  const delta = Math.max(0, nowMs - time);
  if (delta < 60_000) return '刚刚';
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}分钟前`;
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}小时前`;
  const days = Math.floor(delta / 86_400_000);
  if (days === 1) return '昨天';
  return `${days}天前`;
}

function railRuntimeSummary(runtime: RuntimeStatus): { title: string; subtitle: string; section: SettingsSection; dot: string } {
  if (runtime.state === 'ready' && runtime.account) {
    if (!runtime.capabilities.imageGeneration && !runtime.capabilities.externalImageGeneration) {
      return { title: '请配置图像服务', subtitle: '点击打开图像与声音服务', section: 'media', dot: 'idle' };
    }
    return {
      title: '创作引擎已就绪',
      subtitle: runtime.modelService?.model ?? runtime.account.email ?? '账号已连接',
      section: runtime.modelService ? 'models' : 'environment',
      dot: 'ready',
    };
  }
  if (runtime.state === 'ready' && !runtime.account) {
    return {
      title: '选择模型服务',
      subtitle: 'ChatGPT 或 API Key',
      section: 'account',
      dot: 'idle',
    };
  }
  if (runtime.state === 'starting') {
    return {
      title: '正在启动创作引擎…',
      subtitle: '稍候即可开始创作',
      section: 'account',
      dot: runtime.state,
    };
  }
  if (runtime.state === 'error') {
    return {
      title: '创作引擎需要检查',
      subtitle: runtime.error ?? '点击查看运行环境',
      section: 'environment',
      dot: runtime.state,
    };
  }
  return {
    title: '创作引擎未启动',
    subtitle: '点击查看环境设置',
    section: 'environment',
    dot: runtime.state,
  };
}

export function ProjectRail({
  projects,
  selectedId,
  activeSection,
  runtime,
  open,
  collapsed,
  variant,
  onOpen,
  onClose,
  onToggleCollapse,
  onHome,
  onLibrary,
  onSelect,
  onRename,
  onTogglePinned,
  onReveal,
  onDelete,
  onCreate,
  onSettings,
}: ProjectRailProps) {
  const [menu, setMenu] = useState<ProjectMenuState | null>(null);
  const firstMenuItemRef = useRef<HTMLButtonElement>(null);
  const collapsedWorkbench = variant === 'workbench' && !open;
  const resolvedSection: RailSection = activeSection
    ?? (selectedId ? 'project' : variant === 'dashboard' ? 'home' : 'project');
  const runtimeInfo = railRuntimeSummary(runtime);

  useEffect(() => {
    if (!menu) return;
    const frame = requestAnimationFrame(() => firstMenuItemRef.current?.focus());
    const close = () => setMenu(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menu]);

  function openProjectMenuAt(project: ProjectRecord, x: number, y: number) {
    const position = projectContextMenuPosition(x, y, window.innerWidth, window.innerHeight);
    setMenu({ project, top: position.y, left: position.x });
  }

  function openProjectMenu(project: ProjectRecord, trigger: HTMLButtonElement) {
    const rect = trigger.getBoundingClientRect();
    openProjectMenuAt(project, rect.right - PROJECT_MENU_WIDTH, rect.bottom + 6);
  }

  function openContextMenu(event: ReactMouseEvent, project: ProjectRecord) {
    event.preventDefault();
    openProjectMenuAt(project, event.clientX, event.clientY);
  }

  function choose(action: (project: ProjectRecord) => void) {
    if (!menu) return;
    const project = menu.project;
    setMenu(null);
    action(project);
  }

  function handleLibraryClick() {
    if (onLibrary) {
      onLibrary();
    } else {
      onHome();
    }
  }

  return (
    <>
      <button
        className={`rail-scrim ${open ? 'is-visible' : ''}`}
        type="button"
        aria-label="关闭项目导航"
        tabIndex={open ? 0 : -1}
        onClick={onClose}
      />
      <aside className={`project-rail sp-rail sp-theme mode-${variant}${collapsed ? ' is-collapsed' : ''} ${open ? 'is-open' : ''}`}>
        <div className="rail-brand-row">
          {variant === 'workbench' ? (
            collapsedWorkbench ? (
              <button
                className="brand compact-brand-toggle"
                type="button"
                aria-label="打开项目列表"
                title={`${BRAND.about.title} · 打开项目列表`}
                aria-expanded={open}
                onClick={onOpen}
              >
                <BrandMark size={38} className="rail-brand-mark" />
              </button>
            ) : (
              <div className="brand is-static" aria-label={`${BRAND.chineseName} ${BRAND.productName}`}>
                <BrandMark size={36} className="rail-brand-mark" />
                <span className="brand-copy">
                  <strong>
                    {BRAND.chineseName}
                    <em>{BRAND.productName}</em>
                  </strong>
                  <small>{BRAND.slogan}</small>
                </span>
              </div>
            )
          ) : (
            <button
              className="brand"
              type="button"
              aria-label={collapsed ? '展开首页侧栏' : '返回首页'}
              title={collapsed ? '展开首页侧栏' : '返回首页'}
              onClick={collapsed ? onToggleCollapse : onHome}
            >
              <BrandMark size={collapsed ? 38 : 36} className="rail-brand-mark" />
              <span className="brand-copy">
                <strong>
                  {BRAND.chineseName}
                  <em>{BRAND.productName}</em>
                </strong>
                <small>{BRAND.slogan}</small>
              </span>
            </button>
          )}
          {variant === 'dashboard' && !collapsed ? (
            <button
              className="rail-collapse"
              type="button"
              aria-label="收起首页侧栏"
              title="收起首页侧栏"
              onClick={onToggleCollapse}
            >
              <PanelLeftClose size={17} strokeWidth={1.7} />
            </button>
          ) : null}
          <button
            className="icon-button rail-close"
            type="button"
            aria-label="关闭项目导航"
            title="收起项目列表"
            onClick={onClose}
          >
            <PanelLeftClose size={17} />
          </button>
        </div>

        <nav className="rail-primary-navigation" aria-label={`${BRAND.chineseName} 导航`}>
          <button
            className={resolvedSection === 'home' ? 'is-active' : ''}
            type="button"
            onClick={onHome}
          >
            <Sparkles size={16} />
            <span>开始创作</span>
          </button>
          <button
            className={resolvedSection === 'library' ? 'is-active' : ''}
            type="button"
            onClick={handleLibraryClick}
          >
            <LayoutGrid size={16} />
            <span>我的作品库</span>
            <strong className="rail-nav-count">{projects.length}</strong>
          </button>
        </nav>

        <div className="rail-section-heading">
          <span>最近作品</span>
          <strong>{projects.length}</strong>
        </div>

        <nav className="project-list" aria-label="游戏作品">
          {projects.length ? (
            projects.map((project) => (
              <div
                key={project.id}
                className={`project-item-row ${project.id === selectedId ? 'is-active' : ''} ${menu?.project.id === project.id ? 'has-open-menu' : ''}`}
                onContextMenu={(event) => openContextMenu(event, project)}
              >
                <button
                  type="button"
                  className={`project-item ${project.id === selectedId ? 'is-active' : ''}`}
                  onClick={() => onSelect(project)}
                >
                  <span className="rail-project-thumb">
                    <ProjectIconImage project={project} className="project-icon-img" />
                    <i className={`status-dot status-${project.status}`} />
                  </span>
                  <span className="project-item-copy">
                    <strong>{project.name}</strong>
                    <small>{project.engine === 'godot' ? '3D 游戏' : '网页游戏'} · {RAIL_STATUS_LABELS[project.status]}</small>
                  </span>
                  <span className="project-item-meta">
                    {project.pinned ? <Pin className="project-pin" size={11} aria-label="已置顶" /> : null}
                    <time dateTime={project.updatedAt}>{formatRailRelativeTime(project.updatedAt)}</time>
                  </span>
                </button>
                <button
                  className="project-item-more"
                  type="button"
                  aria-label={`打开“${project.name}”的项目菜单`}
                  aria-haspopup="menu"
                  aria-expanded={menu?.project.id === project.id}
                  title="作品操作"
                  onClick={(event) => {
                    event.stopPropagation();
                    if (menu?.project.id === project.id) setMenu(null);
                    else openProjectMenu(project, event.currentTarget);
                  }}
                >
                  <MoreHorizontal size={16} />
                </button>
              </div>
            ))
          ) : (
            <div className="project-empty">
              <FolderKanban size={22} />
              <strong>还没有游戏作品</strong>
              <span>说出一句玩法点子，马上开始第一盘。</span>
            </div>
          )}
        </nav>

        <nav className="compact-project-list" aria-label="快速切换作品">
          <button
            className={`compact-create ${resolvedSection === 'home' ? 'is-active' : ''}`.trim()}
            type="button"
            title={variant === 'dashboard' ? '开始创作' : '新建游戏'}
            aria-label={variant === 'dashboard' ? '开始创作' : '新建游戏'}
            onClick={variant === 'dashboard' ? onHome : onCreate}
          >
            {variant === 'dashboard' ? <Sparkles size={17} /> : <Plus size={18} />}
          </button>
          <button
            className={`compact-library ${resolvedSection === 'library' ? 'is-active' : ''}`.trim()}
            type="button"
            title={`我的作品库（${projects.length}）`}
            aria-label="我的作品库"
            onClick={handleLibraryClick}
          >
            <LayoutGrid size={17} />
          </button>
          {projects.slice(0, 8).map((project) => (
            <button
              key={project.id}
              type="button"
              className={project.id === selectedId ? 'is-active' : ''}
              title={`${project.name} · ${RAIL_STATUS_LABELS[project.status]}`}
              aria-label={`打开 ${project.name}`}
              onClick={() => onSelect(project)}
              onContextMenu={(event) => openContextMenu(event, project)}
            >
              <ProjectIconImage project={project} className="project-icon-img" />
              <i className={`status-dot status-${project.status}`} />
            </button>
          ))}
        </nav>

        <div className="rail-footer">
          <button
            type="button"
            className="runtime-mini"
            title={runtimeInfo.title}
            onClick={() => onSettings(runtimeInfo.section)}
          >
            <Gauge size={15} />
            <span>
              <strong>{runtimeInfo.title}</strong>
              <small>{runtimeInfo.subtitle}</small>
            </span>
            <i className={`runtime-dot state-${runtimeInfo.dot}`} />
          </button>
          <button className="rail-settings" type="button" title="设置" onClick={() => onSettings()}>
            <Settings size={15} />
            <span>设置</span>
          </button>
        </div>
      </aside>

      {menu && typeof document !== 'undefined' ? createPortal(
        <div className="project-menu-layer">
          <button
            className="project-menu-dismiss"
            type="button"
            aria-label="关闭项目菜单"
            onClick={() => setMenu(null)}
          />
          <div
            className="project-actions-menu sp-rail-menu sp-theme"
            role="menu"
            aria-label={`“${menu.project.name}”作品操作`}
            style={{ top: menu.top, left: menu.left }}
          >
            <button ref={firstMenuItemRef} type="button" role="menuitem" onClick={() => choose(onRename)}>
              <Pencil size={16} />
              <span>重命名</span>
            </button>
            <button type="button" role="menuitem" onClick={() => choose(onTogglePinned)}>
              {menu.project.pinned ? <PinOff size={16} /> : <Pin size={16} />}
              <span>{menu.project.pinned ? '取消置顶' : '置顶'}</span>
            </button>
            {onReveal ? (
              <button type="button" role="menuitem" onClick={() => choose(onReveal)}>
                <FolderOpen size={16} />
                <span>在访达中显示</span>
              </button>
            ) : null}
            <div className="project-menu-separator" role="separator" />
            <button className="is-danger" type="button" role="menuitem" onClick={() => choose(onDelete)}>
              <Trash2 size={16} />
              <span>删除</span>
            </button>
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
