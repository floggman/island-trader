export const BOT_DIFFICULTIES = ['easy', 'normal', 'hard'] as const;

export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];

export const BOT_DIFFICULTY_LABEL: Record<BotDifficulty, string> = {
  easy: 'Leicht',
  normal: 'Normal',
  hard: 'Schwer',
};

export const DEFAULT_BOT_DIFFICULTY: BotDifficulty = 'hard';

export function isBotDifficulty(v: unknown): v is BotDifficulty {
  return v === 'easy' || v === 'normal' || v === 'hard';
}
