import type {
  AspectPreset,
  FitMode,
  IntroOptions,
  OutroOptions,
  ProjectFadeOptions,
  SubtitlePosition,
  SubtitleStylePreset,
  TransitionType,
} from '../../shared/types';

export interface BrandTemplate {
  id: string;
  name: string;
  savedAt: number;
  aspect: AspectPreset;
  fitMode: FitMode;
  transition: TransitionType;
  transitionDurationSec: number;
  subtitleFontSize: number;
  subtitleStyle: SubtitleStylePreset;
  subtitlePosition: SubtitlePosition;
  fades: ProjectFadeOptions;
  intro: IntroOptions;
  outro: OutroOptions;
}

const STORAGE_KEY = 'form-studio-brand-templates-v1';

export function loadBrandTemplates(): BrandTemplate[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as BrandTemplate[]) : [];
  } catch {
    return [];
  }
}

export function saveBrandTemplate(
  tpl: Omit<BrandTemplate, 'id' | 'savedAt'>
): BrandTemplate[] {
  const existing = loadBrandTemplates();
  const next: BrandTemplate = {
    ...tpl,
    id: `brand-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    savedAt: Date.now(),
  };
  const updated = [next, ...existing].slice(0, 12);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore storage quota errors
    }
  }
  return updated;
}

export function deleteBrandTemplate(id: string): BrandTemplate[] {
  const updated = loadBrandTemplates().filter((t) => t.id !== id);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
  }
  return updated;
}
