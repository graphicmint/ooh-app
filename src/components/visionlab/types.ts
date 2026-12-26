export type QuadPoint = [number, number];

export interface VisionLabArtwork {
  id: string;
  name: string;
  isPdf: boolean;
  width: number;
  height: number;
  data_url: string;
}

export interface AoiBox {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AoiMetric {
  id?: string;
  label: string;
  attention_pct: number;
  within_billboard_pct?: number;
  poly_norm?: QuadPoint[];
}

export interface VisionLabCritique {
  source?: string;
  overall_score: number;
  executive_summary: string;
  note?: string;
  environmental_cut_through_score: number;
  environmental_cut_through_verdict: string;
  glance_comprehension_score: number;
  glance_comprehension_verdict: string;
  estimated_word_count: number;
  copy_brevity_flagged: boolean;
  copy_brevity_verdict: string;
  contrast_resilience_score: number;
  contrast_resilience_verdict: string;
  recommendations?: string[];
}

export interface VisionLabOverlays {
  mockup: string;
  heatmap: string;
  heatmap_lut: string;
  gaze_path: string;
  distance_blur: string;
  [key: string]: string;
}

export interface VisionLabContext {
  filename?: string;
  ooh_format?: string;
  environment_preset?: string;
  viewing_distance?: string;
  is_studio?: boolean;
}

export interface VisionLabResult {
  context: VisionLabContext;
  overlays: VisionLabOverlays;
  aoi_metrics?: AoiMetric[];
  billboard_capture_share?: number;
  critique: VisionLabCritique;
}

export interface CampaignItem extends VisionLabResult {
  id: string;
}
