export type GameMode = 'vs_computer' | 'free_play';
export type PlayerColorChoice = 'white' | 'black' | 'random';
export type PieceColor = 'white' | 'black';
export type DifficultyId = 'beginner' | 'amateur' | 'club' | 'strong' | 'maximum';
export type GameStatus = 'active' | 'finished';
export type NotationFormat = 'figurine' | 'ru' | 'san';
export type AnimationSpeed = 'fast' | 'normal' | 'smooth';
export type PromotionRole = 'q' | 'r' | 'b' | 'n';

export type NavSectionId =
  | 'home'
  | 'play'
  | 'puzzles'
  | 'lessons'
  | 'openings'
  | 'analysis'
  | 'coach'
  | 'stats'
  | 'archive'
  | 'settings';

export interface DifficultyPreset {
  id: DifficultyId;
  title_ru: string;
  subtitle_ru: string;
  description_ru: string;
}

export interface MoveRecord {
  ply: number;
  move_number: number;
  color: PieceColor;
  uci: string;
  san: string;
  san_ru: string;
  san_figurine: string;
  from_square: string;
  to_square: string;
  fen_after: string;
  is_capture: boolean;
  is_check: boolean;
  check_square: string | null;
  is_checkmate: boolean;
  is_castling: boolean;
  promotion: string | null;
}

export interface MaterialState {
  captured_by_white: string[];
  captured_by_black: string[];
  white_advantage: number;
}

export interface GameResult {
  result_pgn: '1-0' | '0-1' | '1/2-1/2' | '*';
  winner: PieceColor | null;
  reason_code: string;
  reason_ru: string;
  title_ru: string;
}

export interface GameState {
  game_id: string;
  version: number;
  mode: GameMode;
  player_color: PieceColor;
  difficulty: DifficultyId;
  difficulty_title_ru: string;
  opponent_name_ru: string;
  status: GameStatus;
  initial_fen: string;
  fen: string;
  turn: PieceColor;
  ply_count: number;
  fullmove_number: number;
  is_check: boolean;
  check_square: string | null;
  last_move: [string, string] | null;
  legal_dests: Record<string, string[]>;
  promotion_dests: string[];
  moves: MoveRecord[];
  material: MaterialState;
  result: GameResult | null;
  pgn: string;
  awaiting_engine: boolean;
  can_undo: boolean;
  draw_warning_ru: string | null;
  can_claim_draw: boolean;
}

export interface EngineStatus {
  available: boolean;
  engine_name: string | null;
  resolved_path: string | null;
  custom_path: string | null;
  threads: number;
  hash_mb: number;
  error_ru: string | null;
  install_hint_ru: string;
}

export interface EngineLine {
  multipv: number;
  eval_cp: number | null;
  eval_mate: number | null;
  win_percent_white: number;
  pv_uci: string[];
  pv_san: string[];
  pv_figurine: string[];
  pv_ru: string[];
}

export interface EvaluatePositionResponse {
  fen: string;
  engine_name: string;
  eval_cp: number | null;
  eval_mate: number | null;
  win_percent_white: number;
  lines: EngineLine[];
}

export interface SystemHealthResponse {
  status: string;
  app: string;
  version: string;
  loopback_only: boolean;
  data_dir: string;
  engine: EngineStatus;
  llm: {
    configured: boolean;
    status_ru: string;
  };
}

export interface ArchiveItem {
  game_id: string;
  source: 'played' | 'imported';
  created_at: string;
  updated_at: string;
  mode: string;
  player_color: PieceColor;
  difficulty: string;
  status: string;
  result_pgn: string;
  reason_ru: string | null;
  white: string;
  black: string;
  ply_count: number;
}

export interface ArchiveDetail extends ArchiveItem {
  initial_fen: string;
  moves: MoveRecord[];
  pgn: string;
}

export interface StatsResponse {
  total_games: number;
  finished_games: number;
  wins: number;
  draws: number;
  losses: number;
  unfinished: number;
  avg_plies: number;
  by_difficulty: Record<string, { wins: number; draws: number; losses: number }>;
}
