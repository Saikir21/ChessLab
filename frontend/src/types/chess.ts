export type GameMode = 'vs_computer' | 'free_play';
export type PlayMode = 'training' | 'rated';
export type BotStyle = 'cautious' | 'positional' | 'aggressive' | 'balanced';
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
  | 'history'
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

export interface BotProfile {
  id: string;
  name_ru: string;
  style: BotStyle;
  style_ru: string;
  level: number;
  strength_ru: string;
  description_ru: string;
}

export interface TimeControl {
  initial_seconds: number;
  increment_seconds: number;
}

export interface ClockState {
  initial_ms: number;
  increment_ms: number;
  white_ms: number;
  black_ms: number;
  running: PieceColor | null;
}

export interface BlunderWarning {
  move_san: string;
  severity: 'mate' | 'material';
  message_ru: string;
  threat_uci: string | null;
  squares: string[];
}

export interface HintResponse {
  uci: string;
  from_square: string;
  to_square: string;
  san_ru: string;
  explanation_ru: string;
  source: 'engine' | 'heuristic';
  hints_used: number;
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
  play_mode: PlayMode;
  bot: BotProfile | null;
  time_control: TimeControl | null;
  clock: ClockState | null;
  blunder_warning: BlunderWarning | null;
  hints_used: number;
  takebacks_used: number;
  rating_delta: number | null;
  player_rating_after: number | null;
  eco_code: string | null;
  opening_name_ru: string | null;
  archive_game_id: number | null;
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

export interface DatabaseHealth {
  available: boolean;
  db_path: string;
  journal_mode: string;
  foreign_keys: boolean;
  revision: string | null;
  player_rating: number;
}

export interface SystemHealthResponse {
  status: string;
  app: string;
  version: string;
  loopback_only: boolean;
  data_dir: string;
  database?: DatabaseHealth;
  engine: EngineStatus;
  llm: {
    configured: boolean;
    status_ru: string;
  };
}

// ---------------------------------------------------------------------------
// Этап 4: Профиль, Архив партий, Статистика и Бэкапы
// ---------------------------------------------------------------------------
export interface PlayerProfile {
  display_name: string;
  bot_rating_elo: number;
  puzzle_rating: number;
  streak_days: number;
  last_active_date: string | null;
  updated_at: string;
}

export interface RatingHistoryPoint {
  id: number;
  category: string;
  rating_before: number;
  rating_after: number;
  delta: number;
  reference_id: number | null;
  recorded_at: string;
}

export interface ArchiveGameSummary {
  id: number;
  public_id: string;
  source: string;
  external_game_url: string | null;
  status: string;
  player_color: string;
  opponent_name: string;
  opponent_elo: number | null;
  bot_id: string | null;
  is_rated: boolean;
  time_control: string | null;
  result: string | null;
  termination_reason: string | null;
  eco_code: string | null;
  opening_name_ru: string | null;
  ply_count: number;
  is_favorite: boolean;
  tags: string[];
  user_notes: string;
  started_at: string;
  finished_at: string | null;
}

export interface ArchiveGameMove {
  ply: number;
  move_uci: string;
  move_san: string;
  fen_before: string;
  fen_after: string;
  clock_remaining_ms: number | null;
  phase: string | null;
}

export interface ArchiveGameDetail extends ArchiveGameSummary {
  initial_fen: string;
  current_fen: string;
  pgn_text: string;
  moves: ArchiveGameMove[];
}

export interface ArchiveListResponse {
  total: number;
  items: ArchiveGameSummary[];
}

export interface ImportGamesResponse {
  imported_count: number;
  skipped_duplicates: number;
  failed_count: number;
  message_ru: string;
  imported_ids: number[];
}

export interface ColorPerformance {
  games: number;
  wins: number;
  draws: number;
  losses: number;
  win_rate_pct: number;
}

export interface OpeningStatItem {
  eco_code: string;
  opening_name_ru: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  win_rate_pct: number;
}

export interface DailyActivityPoint {
  date: string;
  games_count: number;
}

export interface StatsOverviewResponse {
  profile: PlayerProfile;
  total_games: number;
  completed_games: number;
  in_progress_games: number;
  rated_games: number;
  imported_games: number;
  overall: ColorPerformance;
  as_white: ColorPerformance;
  as_black: ColorPerformance;
  rating_history: RatingHistoryPoint[];
  top_openings: OpeningStatItem[];
  recent_activity: DailyActivityPoint[];
}

export interface BackupInfo {
  filename: string;
  created_at: string;
  size_bytes: number;
  games_count: number | null;
  alembic_revision: string | null;
}

export interface BackupCreateResponse {
  backup: BackupInfo;
  message_ru: string;
}

export interface BackupRestoreResponse {
  restored_filename: string;
  games_count: number;
  player_rating: number;
  message_ru: string;
}

// ---------------------------------------------------------------------------
// Тренажёр дебютов (Этап 6)
// ---------------------------------------------------------------------------

export interface OpeningListItem {
  id: string;
  name_ru: string;
  eco: string;
  description_ru: string;
  ideas_ru: string[];
  move_count: number;
  completed_plies: number;
  is_completed: boolean;
}

export interface OpeningMove {
  ply: number;
  san: string;
  from_square: string;
  to_square: string;
  explanation_ru: string;
  hint_ru: string;
}

export interface OpeningDetail {
  id: string;
  name_ru: string;
  eco: string;
  description_ru: string;
  ideas_ru: string[];
  moves: OpeningMove[];
  initial_fen: string;
  fens: string[];
  completed_plies: number;
  is_completed: boolean;
}

export interface CheckOpeningMoveResponse {
  correct: boolean;
  message_ru: string;
  expected_san: string | null;
  hint_ru: string;
  explanation_ru: string | null;
  completed_plies: number;
  is_finished: boolean;
}

export interface LegalMovesResponse {
  valid: boolean;
  turn: PieceColor | null;
  legal_dests: Record<string, string[]>;
  is_check: boolean;
  error_ru: string | null;
}

export interface OpeningProgress {
  opening_id: string;
  completed_plies: number;
  is_completed: boolean;
  attempts: number;
  updated_at: string;
}
