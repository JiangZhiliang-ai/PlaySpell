import {
  ArrowRight,
  FolderOpen,
  Menu,
  Moon,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  Search,
  Settings,
  Share2,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import type {
  PipelineStage,
  ProjectRecord,
  ProjectStatus,
} from '../../shared/contracts';
import { ProjectIconImage } from './ProjectIcon';
import { projectContextMenuPosition } from './ProjectRail';
import './gameLibrary.css';

export type GameLibraryFilter = 'all' | 'playable' | 'building' | 'attention';
export type GameLibrarySort = 'recent' | 'created' | 'name';

export interface GameLibraryCounts {
  all: number;
  playable: number;
  building: number;
  attention: number;
}

const libraryScoreCache = new Map<string, number | null>();

export function classifyProjectLibraryCategory(
  status: ProjectStatus,
): Exclude<GameLibraryFilter, 'all'> {
  if (status === 'completed') return 'playable';
  if (status === 'running') return 'building';
  return 'attention';
}

export function countLibraryProjects(
  projects: readonly ProjectRecord[],
): GameLibraryCounts {
  let playable = 0;
  let building = 0;
  let attention = 0;
  for (const project of projects) {
    const category = classifyProjectLibraryCategory(project.status);
    if (category === 'playable') playable += 1;
    else if (category === 'building') building += 1;
    else attention += 1;
  }
  return {
    all: projects.length,
    playable,
    building,
    attention,
  };
}

export function filterAndSortLibraryProjects(
  projects: readonly ProjectRecord[],
  options: {
    filter?: GameLibraryFilter;
    query?: string;
    sort?: GameLibrarySort;
  } = {},
): ProjectRecord[] {
  const { filter = 'all', query = '', sort = 'recent' } = options;
  const normalizedQuery = query.trim().toLowerCase();

  const filtered = projects.filter((project) => {
    if (filter !== 'all' && classifyProjectLibraryCategory(project.status) !== filter) {
      return false;
    }
    if (!normalizedQuery) return true;
    const haystack = `${project.name}\n${project.idea}`.toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  return [...filtered].sort((left, right) => {
    const pinDiff = Number(Boolean(right.pinned)) - Number(Boolean(left.pinned));
    if (pinDiff !== 0) return pinDiff;
    if (sort === 'name') {
      return left.name.localeCompare(right.name, 'zh-CN');
    }
    if (sort === 'created') {
      return right.createdAt.localeCompare(left.createdAt);
    }
    return right.updatedAt.localeCompare(left.updatedAt);
  });
}

export function describeBuildingStage(stage: PipelineStage): {
  headline: string;
  hint: string;
} {
  switch (stage) {
    case 'brief':
      return {
        headline: '阶段 1/5：规划玩法方案',
        hint: '正在拆解规则与操作手感',
      };
    case 'scaffold':
    case 'gdd':
    case 'assets':
    case 'world':
    case 'code':
      return {
        headline: '阶段 2/5：制作画面与玩法',
        hint: '首版完成后即可抢先试玩',
      };
    case 'verify':
      return {
        headline: '阶段 3/5：自动试玩体检',
        hint: '正在检查按键响应与重开流程',
      };
    case 'complete':
      return {
        headline: '阶段 5/5：即将完成交付',
        hint: '正在整理最终可玩版本',
      };
  }
}

export function formatLibraryRelativeTime(value: string, nowMs = Date.now()): string {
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

function statusBadgeMeta(
  project: ProjectRecord,
  score: number | undefined,
): { label: string; toneClass: string } {
  const engineLabel = project.engine === 'godot' ? 'Godot' : 'Web';
  if (project.status === 'completed') {
    const prefix = typeof score === 'number' ? `${score}分` : '可直接玩';
    return {
      label: `${prefix} · ${engineLabel}`,
      toneClass: 'is-playable',
    };
  }
  if (project.status === 'running') {
    return {
      label: '制作中…',
      toneClass: 'is-building',
    };
  }
  if (project.status === 'failed') {
    return {
      label: `需处理 · ${engineLabel}`,
      toneClass: 'is-failed',
    };
  }
  if (project.status === 'waiting') {
    return {
      label: `待继续 · ${engineLabel}`,
      toneClass: 'is-attention',
    };
  }
  if (project.status === 'stopped') {
    return {
      label: `已暂停 · ${engineLabel}`,
      toneClass: 'is-attention',
    };
  }
  return {
    label: `待启动 · ${engineLabel}`,
    toneClass: 'is-attention',
  };
}

interface CardMenuState {
  project: ProjectRecord;
  top: number;
  left: number;
}

export interface GameLibraryProps {
  projects: readonly ProjectRecord[];
  theme?: 'light' | 'dark';
  covers?: Readonly<Record<string, string>>;
  scores?: Readonly<Record<string, number>>;
  initialFilter?: GameLibraryFilter;
  initialQuery?: string;
  initialSort?: GameLibrarySort;
  onPlayProject: (project: ProjectRecord) => void;
  onShareProject?: (project: ProjectRecord) => void;
  onEditProject?: (project: ProjectRecord) => void;
  onCreateNew: () => void;
  onOpenRail?: () => void;
  onToggleTheme?: () => void;
  onOpenSettings?: () => void;
  onTogglePinned?: (project: ProjectRecord) => void;
  onRename?: (project: ProjectRecord) => void;
  onReveal?: (project: ProjectRecord) => void;
  onDelete?: (project: ProjectRecord) => void;
}

const FILTER_OPTIONS: ReadonlyArray<{
  id: GameLibraryFilter;
  label: string;
}> = [
  { id: 'all', label: '全部' },
  { id: 'playable', label: '可直接玩' },
  { id: 'building', label: '制作中' },
  { id: 'attention', label: '需处理' },
];

export function GameLibrary({
  projects,
  theme = 'light',
  covers,
  scores,
  initialFilter = 'all',
  initialQuery = '',
  initialSort = 'recent',
  onPlayProject,
  onShareProject,
  onEditProject,
  onCreateNew,
  onOpenRail,
  onToggleTheme,
  onOpenSettings,
  onTogglePinned,
  onRename,
  onReveal,
  onDelete,
}: GameLibraryProps) {
  const [filter, setFilter] = useState<GameLibraryFilter>(initialFilter);
  const [query, setQuery] = useState(initialQuery);
  const [sort, setSort] = useState<GameLibrarySort>(initialSort);
  const [loadedScores, setLoadedScores] = useState<Record<string, number>>({});
  const [menu, setMenu] = useState<CardMenuState | null>(null);
  const firstMenuItemRef = useRef<HTMLButtonElement>(null);

  const hasCardMenu = Boolean(onTogglePinned || onRename || onReveal || onDelete);
  const counts = useMemo(() => countLibraryProjects(projects), [projects]);
  const visibleProjects = useMemo(
    () => filterAndSortLibraryProjects(projects, { filter, query, sort }),
    [filter, projects, query, sort],
  );

  useEffect(() => {
    if (!menu || typeof window === 'undefined') return undefined;
    const frame = window.requestAnimationFrame(() => firstMenuItemRef.current?.focus());
    const close = () => setMenu(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menu]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.playspell?.readProjectFile) return undefined;
    let alive = true;
    for (const project of visibleProjects) {
      if (project.status !== 'completed' || scores?.[project.id] !== undefined) continue;
      const cacheId = `${project.id}:${project.updatedAt}`;
      if (libraryScoreCache.has(cacheId)) {
        const cached = libraryScoreCache.get(cacheId);
        if (typeof cached === 'number') {
          setLoadedScores((prev) => (prev[project.id] === cached ? prev : { ...prev, [project.id]: cached }));
        }
        continue;
      }
      window.playspell
        .readProjectFile(project.id, 'artifacts/playtest/latest/report.json')
        .then((result) => {
          if (!alive) return;
          const parsed = JSON.parse(result.content) as { score?: unknown };
          const numeric = typeof parsed.score === 'number' && Number.isFinite(parsed.score)
            ? Math.round(Math.min(100, Math.max(0, parsed.score)))
            : null;
          libraryScoreCache.set(cacheId, numeric);
          if (numeric !== null) {
            setLoadedScores((prev) => ({ ...prev, [project.id]: numeric }));
          }
        })
        .catch(() => {
          libraryScoreCache.set(cacheId, null);
        });
    }
    return () => {
      alive = false;
    };
  }, [scores, visibleProjects]);

  function openCardMenu(project: ProjectRecord, trigger: HTMLButtonElement) {
    const rect = trigger.getBoundingClientRect();
    const pos = projectContextMenuPosition(
      rect.right - 214,
      rect.bottom + 6,
      window.innerWidth,
      window.innerHeight,
    );
    setMenu({ project, top: pos.y, left: pos.x });
  }

  function runMenuAction(action: ((project: ProjectRecord) => void) | undefined) {
    if (!menu || !action) return;
    const target = menu.project;
    setMenu(null);
    action(target);
  }

  function resetFilters() {
    setFilter('all');
    setQuery('');
  }

  return (
    <section className="game-library sp-library sp-theme" aria-labelledby="game-library-title">
      <header className="library-header">
        <div className="library-topbar">
          {onOpenRail ? (
            <button
              className="library-mobile-menu"
              type="button"
              aria-label="打开导航"
              onClick={onOpenRail}
            >
              <Menu size={18} />
            </button>
          ) : null}

          <div className="library-title-group">
            <h1 id="game-library-title">我的作品库</h1>
            <span className="library-total-count">({projects.length})</span>
          </div>

          <div className="library-search-box">
            <Search className="library-search-icon" size={15} aria-hidden="true" />
            <input
              type="search"
              value={query}
              placeholder="搜索游戏名或创意描述…"
              aria-label="搜索游戏名或创意描述"
              onChange={(event) => setQuery(event.target.value)}
            />
            {query ? (
              <button
                type="button"
                className="library-search-clear"
                aria-label="清空搜索词"
                onClick={() => setQuery('')}
              >
                <X size={14} />
              </button>
            ) : null}
          </div>

          <button
            type="button"
            className="library-create-btn"
            onClick={onCreateNew}
          >
            <Plus size={16} />
            <span>做个新游戏</span>
          </button>

          {onToggleTheme ? (
            <button
              type="button"
              className="library-icon-btn"
              aria-label="切换主题"
              title={theme === 'dark' ? '切换为浅色外观' : '切换为暗色外观'}
              onClick={onToggleTheme}
            >
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          ) : null}

          {onOpenSettings ? (
            <button
              type="button"
              className="library-icon-btn"
              aria-label="设置"
              title="设置"
              onClick={onOpenSettings}
            >
              <Settings size={17} />
            </button>
          ) : null}
        </div>

        <div className="library-filter-bar">
          <div className="library-filters" role="group" aria-label="按作品状态筛选">
            {FILTER_OPTIONS.map((option) => {
              const active = filter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  className={`library-filter-pill ${active ? 'is-active' : ''}`.trim()}
                  aria-pressed={active}
                  onClick={() => setFilter(option.id)}
                >
                  <span>{option.label}</span>
                  <span className="library-filter-count">{counts[option.id]}</span>
                </button>
              );
            })}
          </div>

          <label className="library-sort-control">
            <span>排序</span>
            <select
              aria-label="作品排序方式"
              value={sort}
              onChange={(event) => setSort(event.target.value as GameLibrarySort)}
            >
              <option value="recent">最近游玩</option>
              <option value="created">最新创建</option>
              <option value="name">名称排序</option>
            </select>
          </label>
        </div>
      </header>

      <div className="library-content">
        {projects.length === 0 ? (
          <div className="library-empty" role="status">
            <span className="library-empty-icon" aria-hidden="true">
              <Sparkles size={22} />
            </span>
            <h2>还没有任何游戏作品</h2>
            <p>用一句话描述玩法，或添加参考草图，创建第一款游戏。</p>
            <button type="button" className="library-create-btn" onClick={onCreateNew}>
              <Plus size={16} />
              <span>做个新游戏</span>
            </button>
          </div>
        ) : visibleProjects.length === 0 ? (
          <div className="library-empty" role="status">
            <span className="library-empty-icon" aria-hidden="true">
              <Search size={22} />
            </span>
            <h2>没有找到匹配的作品</h2>
            <p>试试换个关键词，或者切回“全部”查看所有游戏作品。</p>
            <button type="button" className="library-btn-secondary" onClick={resetFilters}>
              重置筛选与搜索
            </button>
          </div>
        ) : (
          <div className="library-grid" role="list" aria-label="游戏作品列表">
            {visibleProjects.map((project) => {
              const coverUrl = covers?.[project.id];
              const score = scores?.[project.id] ?? loadedScores[project.id];
              const badge = statusBadgeMeta(project, score);
              const category = classifyProjectLibraryCategory(project.status);
              const stageCopy = describeBuildingStage(project.stage);
              const editHandler = onEditProject ?? onPlayProject;

              return (
                <article key={project.id} className="library-card" role="listitem">
                  <button
                    type="button"
                    className={`library-card-cover ${category === 'building' ? 'is-running' : ''}`.trim()}
                    aria-label={`打开 ${project.name}`}
                    onClick={() => onPlayProject(project)}
                  >
                    <div className="library-cover-badges">
                      {project.pinned ? (
                        <span className="library-pin-badge">★ 已置顶</span>
                      ) : null}
                      <span className={`library-status-badge ${badge.toneClass}`}>
                        {badge.label}
                      </span>
                    </div>

                    {coverUrl ? (
                      <img
                        className="library-cover-shot"
                        src={coverUrl}
                        alt=""
                        draggable={false}
                      />
                    ) : category === 'building' ? (
                      <div className="library-building-cover">
                        <svg
                          className="library-building-svg"
                          viewBox="0 0 64 64"
                          fill="none"
                          aria-hidden="true"
                        >
                          <circle
                            className="library-pulse-ring"
                            cx="32"
                            cy="32"
                            r="24"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeDasharray="5 4"
                          />
                          <rect
                            x="18"
                            y="20"
                            width="28"
                            height="24"
                            rx="6"
                            stroke="currentColor"
                            strokeWidth="2.2"
                          />
                          <path
                            d="M28 27l10 5-10 5V27Z"
                            fill="currentColor"
                          />
                        </svg>
                        <strong>{stageCopy.headline}</strong>
                        <small>{stageCopy.hint}</small>
                      </div>
                    ) : (
                      <span className="library-cover-icon-badge">
                        <ProjectIconImage project={project} className="project-icon-img" />
                      </span>
                    )}
                    {(category === 'building' || (coverUrl && project.icon?.source === 'ai')) && (
                      <ProjectIconImage project={project} className="project-icon-overlay" />
                    )}
                  </button>

                  <div className="library-card-body">
                    <h3 className="library-card-title" title={project.name}>
                      {project.name}
                    </h3>
                    <p className="library-card-idea">
                      “{project.idea.trim() || '一句话灵感创作的独立小游戏'}”
                    </p>
                    <div className="library-card-meta">
                      <span>
                        {category === 'building'
                          ? '正在运行'
                          : formatLibraryRelativeTime(project.updatedAt)}
                      </span>
                      <span>{project.engine === 'godot' ? 'Godot' : '网页游戏'}</span>
                    </div>
                    {onReveal ? (
                      <button type="button" className="library-folder" title={project.root}
                        aria-label={`在访达中显示 ${project.name}：${project.root}`}
                        onClick={() => onReveal(project)}>
                        <FolderOpen size={14} aria-hidden="true" /><span>{project.root}</span>
                      </button>
                    ) : <span className="library-folder" title={project.root}>{project.root}</span>}

                    <div className="library-card-actions">
                      {category === 'playable' ? (
                        <>
                          <button
                            type="button"
                            className="library-btn-primary is-playable"
                            onClick={() => onPlayProject(project)}
                          >
                            <Play size={13} fill="currentColor" />
                            <span>立即开玩</span>
                          </button>
                          {onShareProject && (
                            <button type="button" className="library-btn-secondary library-btn-share"
                              title="自动发布到 here.now 并复制公开试玩链接，24 小时内可玩"
                              onClick={() => onShareProject(project)}>
                              <Share2 size={13} aria-hidden="true" />
                              <span>分享试玩</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="library-btn-secondary library-btn-edit"
                            onClick={() => editHandler(project)}
                          >
                            <span>改版</span>
                          </button>
                        </>
                      ) : category === 'building' ? (
                        <button
                          type="button"
                          className="library-btn-primary"
                          onClick={() => onPlayProject(project)}
                        >
                          <span>进入查看进度</span>
                          <ArrowRight size={14} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="library-btn-primary"
                          onClick={() => editHandler(project)}
                        >
                          <span>继续处理</span>
                          <ArrowRight size={14} />
                        </button>
                      )}

                      {hasCardMenu ? (
                        <button
                          type="button"
                          className="library-btn-more"
                          aria-label={`更多“${project.name}”操作`}
                          aria-haspopup="menu"
                          aria-expanded={menu?.project.id === project.id}
                          title="更多操作"
                          onClick={(event) => {
                            if (menu?.project.id === project.id) setMenu(null);
                            else openCardMenu(project, event.currentTarget);
                          }}
                        >
                          <MoreHorizontal size={16} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {menu && typeof document !== 'undefined' ? createPortal(
        <div className="project-menu-layer">
          <button
            className="project-menu-dismiss"
            type="button"
            aria-label="关闭作品操作菜单"
            onClick={() => setMenu(null)}
          />
          <div
            className="project-actions-menu sp-rail-menu sp-theme"
            role="menu"
            aria-label={`“${menu.project.name}”更多操作`}
            style={{ top: menu.top, left: menu.left }}
          >
            {onTogglePinned ? (
              <button
                ref={firstMenuItemRef}
                type="button"
                role="menuitem"
                onClick={() => runMenuAction(onTogglePinned)}
              >
                {menu.project.pinned ? <PinOff size={16} /> : <Pin size={16} />}
                <span>{menu.project.pinned ? '取消置顶' : '置顶'}</span>
              </button>
            ) : null}
            {onRename ? (
              <button
                ref={!onTogglePinned ? firstMenuItemRef : undefined}
                type="button"
                role="menuitem"
                onClick={() => runMenuAction(onRename)}
              >
                <Pencil size={16} />
                <span>重命名</span>
              </button>
            ) : null}
            {onReveal ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => runMenuAction(onReveal)}
              >
                <FolderOpen size={16} />
                <span>在访达中显示</span>
              </button>
            ) : null}
            {onDelete ? (
              <>
                {(onTogglePinned || onRename || onReveal) ? (
                  <div className="project-menu-separator" role="separator" />
                ) : null}
                <button
                  className="is-danger"
                  type="button"
                  role="menuitem"
                  onClick={() => runMenuAction(onDelete)}
                >
                  <Trash2 size={16} />
                  <span>删除</span>
                </button>
              </>
            ) : null}
          </div>
        </div>,
        document.body,
      ) : null}
    </section>
  );
}
