import {
  isBotDifficulty,
  type BotDifficulty,
} from '../core/game/difficulty';
import { VP_TO_WIN_OPTIONS } from '../core/game/types';

const STORAGE_KEY = 'island-trader-game';
const DEFAULT_PLAYER_NAME = 'Spieler 1';
const MAX_PLAYER_NAME_LEN = 20;
const DEFAULT_DIFFICULTY: BotDifficulty = 'easy';
const DEFAULT_VP = 12;
const DEFAULT_TOTAL_PLAYERS = 2;

export const PLAYER_COLOR_CHOICES = [
  { hex: '#e8a317', label: 'Gold' },
  { hex: '#e63946', label: 'Rot' },
  { hex: '#2a9d8f', label: 'Türkis' },
  { hex: '#3d7ea6', label: 'Blau' },
  { hex: '#7b4bdb', label: 'Violett' },
  { hex: '#e76f51', label: 'Koralle' },
] as const;

export type BotPace = 'slow' | 'normal' | 'fast';

interface StoredSettings {
  difficulty?: unknown;
  vpToWin?: unknown;
  playerName?: unknown;
  playerColor?: unknown;
  totalPlayers?: unknown;
  botPace?: unknown;
  placementAid?: unknown;
  calmFirstRound?: unknown;
}

const PACE_MS: Record<BotPace, number> = { slow: 1200, normal: 700, fast: 250 };

function isPace(v: unknown): v is BotPace {
  return v === 'slow' || v === 'normal' || v === 'fast';
}

function isPlayerColor(v: unknown): v is string {
  return typeof v === 'string' && PLAYER_COLOR_CHOICES.some((c) => c.hex.toLowerCase() === v.toLowerCase());
}

function normalizePlayerName(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_PLAYER_NAME;
  const trimmed = value.trim().slice(0, MAX_PLAYER_NAME_LEN);
  return trimmed || DEFAULT_PLAYER_NAME;
}

function defaultPlacementAid(difficulty: BotDifficulty): boolean {
  return difficulty !== 'hard';
}

function readStored(): {
  difficulty: BotDifficulty;
  vpToWin: number;
  playerName: string;
  playerColor: string;
  totalPlayers: number;
  botPace: BotPace;
  placementAid: boolean | null;
  calmFirstRound: boolean;
} {
  const fallback = {
    difficulty: DEFAULT_DIFFICULTY,
    vpToWin: DEFAULT_VP,
    playerName: DEFAULT_PLAYER_NAME,
    playerColor: PLAYER_COLOR_CHOICES[0].hex,
    totalPlayers: DEFAULT_TOTAL_PLAYERS,
    botPace: 'normal' as BotPace,
    placementAid: null as boolean | null,
    calmFirstRound: false,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as StoredSettings;
    const difficulty = isBotDifficulty(parsed.difficulty) ? parsed.difficulty : DEFAULT_DIFFICULTY;
    const vp = Number(parsed.vpToWin);
    const vpToWin = (VP_TO_WIN_OPTIONS as readonly number[]).includes(vp) ? vp : DEFAULT_VP;
    const tp = Number(parsed.totalPlayers);
    const totalPlayers = tp === 2 || tp === 3 || tp === 4 ? tp : DEFAULT_TOTAL_PLAYERS;
    return {
      difficulty,
      vpToWin,
      playerName: normalizePlayerName(parsed.playerName),
      playerColor: isPlayerColor(parsed.playerColor) ? parsed.playerColor : PLAYER_COLOR_CHOICES[0].hex,
      totalPlayers,
      botPace: isPace(parsed.botPace) ? parsed.botPace : 'normal',
      placementAid: typeof parsed.placementAid === 'boolean' ? parsed.placementAid : null,
      calmFirstRound: parsed.calmFirstRound === true,
    };
  } catch {
    /* ignore */
  }
  return fallback;
}

const stored = readStored();
let difficulty: BotDifficulty = stored.difficulty;
let vpToWin = stored.vpToWin;
let playerName = stored.playerName;
let playerColor: string = stored.playerColor;
let totalPlayers: number = stored.totalPlayers;
let botPace: BotPace = stored.botPace;
let placementAid: boolean | null = stored.placementAid;
let calmFirstRound = stored.calmFirstRound;

function persist(): void {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        difficulty,
        vpToWin,
        playerName,
        playerColor,
        totalPlayers,
        botPace,
        placementAid,
        calmFirstRound,
      }),
    );
  } catch {
    /* ignore */
  }
}

export function getBotDifficulty(): BotDifficulty {
  return difficulty;
}

export function setBotDifficulty(next: BotDifficulty): void {
  difficulty = next;
  persist();
}

export function getVpToWin(): number {
  return vpToWin;
}

export function setVpToWin(next: number): void {
  const n = Math.round(next);
  vpToWin = (VP_TO_WIN_OPTIONS as readonly number[]).includes(n) ? n : DEFAULT_VP;
  persist();
}

export function getPlayerName(): string {
  return playerName;
}

export function setPlayerName(next: string): void {
  playerName = normalizePlayerName(next);
  persist();
}

export function getPlayerColor(): string {
  return playerColor;
}

export function setPlayerColor(next: string): void {
  if (!isPlayerColor(next)) return;
  playerColor = next;
  persist();
}

export function getTotalPlayers(): number {
  return totalPlayers;
}

export function setTotalPlayers(next: number): void {
  const n = Math.round(next);
  totalPlayers = n === 2 || n === 3 || n === 4 ? n : DEFAULT_TOTAL_PLAYERS;
  persist();
}

export function getBotPace(): BotPace {
  return botPace;
}

export function setBotPace(next: BotPace): void {
  botPace = next;
  persist();
}

export function botPaceMs(): number {
  return PACE_MS[botPace];
}

export function placementAidEnabled(): boolean {
  return placementAid ?? defaultPlacementAid(difficulty);
}

export function setPlacementAid(next: boolean): void {
  placementAid = next;
  persist();
}

export function getCalmFirstRound(): boolean {
  return calmFirstRound;
}

export function setCalmFirstRound(next: boolean): void {
  calmFirstRound = next;
  persist();
}
