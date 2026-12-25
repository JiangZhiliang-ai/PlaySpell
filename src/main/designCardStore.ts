import { randomUUID } from 'node:crypto';
import {
  validateDesignCard,
  type DesignCard,
  type DesignCardDecision,
  type PendingDesignCard,
} from '../shared/designCard.js';

const AUTO_CONFIRM_MS = 10_000;
const EDIT_WINDOW_MS = 60_000;

interface PendingRequest {
  snapshot: PendingDesignCard;
  schedule(ms: number): void;
  finish(card: DesignCard | null): void;
}

export class DesignCardStore {
  readonly #pending = new Map<string, PendingRequest>();

  constructor(
    private readonly onChanged: (projectId: string, pending: PendingDesignCard | null) => void,
  ) {}

  get(projectId: string): PendingDesignCard | null {
    return this.#pending.get(projectId)?.snapshot ?? null;
  }

  confirm(projectId: string, card: DesignCard, signal: AbortSignal): Promise<DesignCard | null> {
    if (signal.aborted) return Promise.resolve(null);
    if (this.#pending.has(projectId)) throw new Error('该项目已有待确认的设计卡。');

    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout>;
      const cancel = () => pending.finish(null);
      const pending: PendingRequest = {
        snapshot: {
          id: randomUUID(), projectId, card, deadline: Date.now() + AUTO_CONFIRM_MS, editing: false,
        },
        schedule: (ms) => {
          clearTimeout(timer);
          timer = setTimeout(() => pending.finish(card), ms);
        },
        finish: (confirmed) => {
          clearTimeout(timer);
          signal.removeEventListener('abort', cancel);
          this.#pending.delete(projectId);
          resolve(confirmed);
          this.onChanged(projectId, null);
        },
      };
      this.#pending.set(projectId, pending);
      signal.addEventListener('abort', cancel, { once: true });
      pending.schedule(AUTO_CONFIRM_MS);
      this.onChanged(projectId, pending.snapshot);
    });
  }

  decide(projectId: string, id: string, decision: DesignCardDecision): void {
    const pending = this.#pending.get(projectId);
    if (!pending || pending.snapshot.id !== id) throw new Error('这张设计卡已结束确认。');
    if (Date.now() >= pending.snapshot.deadline) {
      pending.finish(pending.snapshot.card);
      throw new Error('设计卡已到时，已采用原方案。');
    }
    switch (decision?.action) {
      case 'skip':
        pending.finish(pending.snapshot.card);
        return;
      case 'edit':
        if (pending.snapshot.editing) return;
        pending.snapshot = {
          ...pending.snapshot, editing: true, deadline: Date.now() + EDIT_WINDOW_MS,
        };
        pending.schedule(EDIT_WINDOW_MS);
        this.onChanged(projectId, pending.snapshot);
        return;
      case 'accept': {
        const card = validateDesignCard(decision.card);
        if (!card) throw new Error('请将七项内容各写成 1–2 行，每项最多 120 个字符。');
        pending.finish(card);
        return;
      }
      default:
        throw new Error('无效的设计卡操作。');
    }
  }
}
