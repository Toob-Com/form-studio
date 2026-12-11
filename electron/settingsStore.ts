import dotenv from 'dotenv';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AiSettings, GeminiModelId } from '../shared/types';

interface StoredSettings {
  apiKey?: string;
  defaultModel?: GeminiModelId;
}

const VALID_MODELS = new Set<GeminiModelId>([
  'gemini-4-hydrogen',
  'gemini-4-carbon',
  'gemini-3.5-flash-lite',
]);

function maskKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••••${trimmed.slice(-4)}`;
}

export class SettingsStore {
  private readonly filePath: string;

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'thai-edit-ai-settings.json');
  }

  private async readStored(): Promise<StoredSettings> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      return JSON.parse(raw) as StoredSettings;
    } catch {
      return {};
    }
  }

  async resolveApiKey(): Promise<{ key: string; source: 'settings' | 'env' | 'none' }> {
    const stored = await this.readStored();
    if (stored.apiKey && stored.apiKey.trim().length > 0) {
      return { key: stored.apiKey.trim(), source: 'settings' };
    }
    let envKey = (process.env.GEMINI_API_KEY ?? '').trim();
    if (!envKey || envKey === 'YOUR_GEMINI_API_KEY_HERE') {
      dotenv.config({ path: path.resolve(__dirname, '..', '..', '.env'), override: true });
      dotenv.config({ path: path.resolve(process.cwd(), '.env'), override: true });
      envKey = (process.env.GEMINI_API_KEY ?? '').trim();
    }
    if (envKey.length > 0 && envKey !== 'YOUR_GEMINI_API_KEY_HERE') {
      return { key: envKey, source: 'env' };
    }
    return { key: '', source: 'none' };
  }

  async getPublicSettings(): Promise<AiSettings> {
    const stored = await this.readStored();
    const resolved = await this.resolveApiKey();
    const rawModel = stored.defaultModel as string | undefined;
    const migratedModel = (rawModel === 'gemini-4-argon' ? 'gemini-4-carbon' : rawModel) as
      | GeminiModelId
      | undefined;
    const defaultModel =
      migratedModel && VALID_MODELS.has(migratedModel)
        ? migratedModel
        : 'gemini-4-hydrogen';

    return {
      hasApiKey: resolved.key.length > 0,
      maskedApiKey: resolved.key ? maskKey(resolved.key) : '',
      apiKeySource: resolved.source,
      defaultModel,
    };
  }

  async saveSettings(input: { apiKey?: string; defaultModel?: GeminiModelId }): Promise<AiSettings> {
    const current = await this.readStored();
    const next: StoredSettings = { ...current };

    if (typeof input.apiKey === 'string') {
      const trimmed = input.apiKey.trim();
      if (trimmed.length === 0) {
        delete next.apiKey;
      } else {
        next.apiKey = trimmed;
      }
    }

    if (input.defaultModel && VALID_MODELS.has(input.defaultModel)) {
      next.defaultModel = input.defaultModel;
    }

    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, JSON.stringify(next, null, 2), 'utf8');
    return this.getPublicSettings();
  }
}
