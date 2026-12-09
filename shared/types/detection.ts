import type { Side } from "./game";

export type DetectionMode = "off" | "staff" | "automatic";
export type DetectionBackend = "yolox" | "gemini";
export interface DetectorCapabilities {
  ready: boolean;
  backend: DetectionBackend;
  supported_modes: Exclude<DetectionMode, "off">[];
}
/** Normalized x, y, width, height within the main video frame. */
export type DetectionRoi = [number, number, number, number];
export interface DetectionSettings {
  mode: DetectionMode;
  roi: DetectionRoi;
}
export type DetectionStatus =
  | "connecting"
  | "waiting"
  | "detecting"
  | "proposed"
  | "stopped"
  | "unavailable"
  | "settled";
export interface DetectedCoin {
  side: Side;
  confidence: number | null;
  box: [number, number, number, number];
}
export interface DetectionEvidence {
  coins: DetectedCoin[];
  winner: Side;
  model: string;
  /** Absent on legacy YOLOX evidence. */
  backend?: DetectionBackend;
  model_name?: string;
  model_version?: string;
  captured_at?: number;
}
export interface DetectionAttempt {
  id: string;
  round_number: number;
  status: DetectionStatus;
  message: string;
  evidence: DetectionEvidence | null;
  settle_at: number | null;
}
export interface RoomDetection {
  settings: DetectionSettings;
  configured: boolean;
  capabilities: DetectorCapabilities | null;
  attempt: DetectionAttempt | null;
}
