export const DESIGN_CARD_FIELDS = {
  gameplay: '玩法',
  controls: '操作',
  outcome: '胜负',
  visualStyle: '画风',
  mood: '氛围',
  difficulty: '难度',
  secondRun: '第二局变化',
} as const;

export type DesignCardField = keyof typeof DESIGN_CARD_FIELDS;
export type DesignCard = Record<DesignCardField, string>;
export const DESIGN_CARD_KEYS = Object.keys(DESIGN_CARD_FIELDS) as DesignCardField[];
export const DESIGN_CARD_MAX_LENGTH = 120;

export interface PendingDesignCard {
  id: string;
  projectId: string;
  card: DesignCard;
  deadline: number;
  editing: boolean;
}

export type DesignCardDecision =
  | { action: 'edit' }
  | { action: 'accept'; card: DesignCard }
  | { action: 'skip' };

export function validateDesignCard(value: unknown): DesignCard | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== DESIGN_CARD_KEYS.length) return null;

  const card = {} as DesignCard;
  for (const key of DESIGN_CARD_KEYS) {
    if (!Object.hasOwn(record, key)) return null;
    const field = record[key];
    if (typeof field !== 'string') return null;
    const normalized = field.replace(/\r\n?/gu, '\n').trim();
    if (
      !normalized ||
      normalized.length > DESIGN_CARD_MAX_LENGTH ||
      normalized.split('\n').length > 2 ||
      /[\u0000-\u0009\u000b-\u001f\u007f]/u.test(normalized)
    ) return null;
    card[key] = normalized;
  }
  return card;
}
