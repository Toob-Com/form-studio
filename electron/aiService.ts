import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  GoogleGenAI,
  type GoogleGenAIInteraction,
  type Interactions,
} from '@google/genai';
import { z } from 'zod';
import type {
  AiAnalyzeMusicRequest,
  AiEditPlan,
  AiGenerateMusicRequest,
  AiGeneratePlanRequest,
  AiMusicAnalysis,
  AiSuggestMusicPromptRequest,
  AiSuggestVoiceoverRequest,
  AiSynthesizeSpeechRequest,
  AiTranscribeAudioFileRequest,
  AiTranscribeRequest,
  GeminiModelId,
  SubtitleCue,
  TimelineClip,
  TtsModelId,
} from '../shared/types';
import {
  extractAudioFilePreviewBase64,
  extractClipThumbnailsBase64,
  extractMergedAudioBase64,
  probeAudioFile,
} from './videoEngine';
import { getSubtitleMetrics } from '../shared/subtitleUtils';
import { SettingsStore } from './settingsStore';

const AiPlanSchema = z.object({
  title: z.string().catch('วิดีโอตัดต่อใหม่'),
  hookLine: z.string().catch(''),
  summary: z.string().catch(''),
  recommendedAspect: z.enum(['9:16', '16:9', '1:1', '4:5']).catch('9:16'),
  recommendedFitMode: z.enum(['pad-blur', 'crop', 'contain']).catch('pad-blur'),
  recommendedTransition: z
    .enum(['cut', 'fade', 'fadeblack', 'wipeleft', 'smoothleft', 'slideleft', 'zoomin'])
    .catch('fade'),
  musicMood: z.string().catch(''),
  clipPlan: z
    .array(
      z.object({
        clipIndex: z.coerce.number().int().min(1),
        clipName: z.string().catch(''),
        keep: z.boolean().catch(true),
        trimStartSec: z.coerce.number().catch(0),
        durationSec: z.coerce.number().catch(0),
        reason: z.string().catch(''),
      })
    )
    .catch([]),
  subtitles: z
    .array(
      z.object({
        startSec: z.coerce.number().catch(0),
        endSec: z.coerce.number().catch(0),
        text: z.string().catch(''),
      })
    )
    .catch([]),
  rawNotes: z.string().catch(''),
});

const SubtitlesResponseSchema = z.object({
  subtitles: z
    .array(
      z.object({
        startSec: z.coerce.number().catch(0),
        endSec: z.coerce.number().catch(0),
        text: z.string().catch(''),
      })
    )
    .catch([]),
});

const MusicAnalysisSchema = z.object({
  bpmEstimate: z.coerce.number().catch(100),
  mood: z.string().catch(''),
  summary: z.string().catch(''),
  recommendedSegments: z
    .array(
      z.object({
        label: z.string().catch('ช่วงแนะนำ'),
        startSec: z.coerce.number().catch(0),
        endSec: z.coerce.number().catch(1),
        energy: z.enum(['low', 'medium', 'high']).catch('medium'),
        reason: z.string().catch(''),
      })
    )
    .catch([]),
  beatMarkersSec: z.array(z.coerce.number()).catch([]),
});

const MUSIC_ANALYSIS_JSON_SCHEMA = {
  type: 'object',
  properties: {
    bpmEstimate: { type: 'number' },
    mood: { type: 'string' },
    summary: { type: 'string' },
    recommendedSegments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          startSec: { type: 'number' },
          endSec: { type: 'number' },
          energy: { type: 'string', enum: ['low', 'medium', 'high'] },
          reason: { type: 'string' },
        },
        required: ['label', 'startSec', 'endSec', 'energy', 'reason'],
      },
    },
    beatMarkersSec: {
      type: 'array',
      items: { type: 'number' },
    },
  },
  required: ['bpmEstimate', 'mood', 'summary', 'recommendedSegments', 'beatMarkersSec'],
};

const EDIT_PLAN_JSON_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    hookLine: { type: 'string' },
    summary: { type: 'string' },
    recommendedAspect: { type: 'string', enum: ['9:16', '16:9', '1:1', '4:5'] },
    recommendedFitMode: { type: 'string', enum: ['pad-blur', 'crop', 'contain'] },
    recommendedTransition: {
      type: 'string',
      enum: ['cut', 'fade', 'fadeblack', 'wipeleft', 'smoothleft', 'slideleft', 'zoomin'],
    },
    musicMood: { type: 'string' },
    clipPlan: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          clipIndex: { type: 'integer' },
          clipName: { type: 'string' },
          keep: { type: 'boolean' },
          trimStartSec: { type: 'number' },
          durationSec: { type: 'number' },
          reason: { type: 'string' },
        },
        required: ['clipIndex', 'clipName', 'keep', 'trimStartSec', 'durationSec', 'reason'],
      },
    },
    subtitles: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          startSec: { type: 'number' },
          endSec: { type: 'number' },
          text: { type: 'string' },
        },
        required: ['startSec', 'endSec', 'text'],
      },
    },
    rawNotes: { type: 'string' },
  },
  required: [
    'title',
    'hookLine',
    'summary',
    'recommendedAspect',
    'recommendedFitMode',
    'recommendedTransition',
    'musicMood',
    'clipPlan',
    'subtitles',
    'rawNotes',
  ],
};

const SUBTITLES_JSON_SCHEMA = {
  type: 'object',
  properties: {
    subtitles: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          startSec: { type: 'number' },
          endSec: { type: 'number' },
          text: { type: 'string' },
        },
        required: ['startSec', 'endSec', 'text'],
      },
    },
  },
  required: ['subtitles'],
};

const SKILL_GUIDELINES: Record<AiGeneratePlanRequest['skill'], string> = {
  'tiktok-reels':
    'เน้นจังหวะกระชับ (2-4 วินาทีต่อช็อต), เปิดด้วย Hook ที่ดึงดูดภายใน 2 วินาทีแรก, แนะนำสัดส่วน 9:16 และข้อความซับไทยอ่านง่าย',
  'product-review':
    'เรียงลำดับแบบ Hook ปัญหา/จุดเด่น -> โชว์ตัวสินค้า/การใช้งาน -> สรุปความคุ้มค่าและ Call to Action',
  'vlog-montage':
    'เล่าเรื่องไหลลื่นเชื่อมภาพนิ่งและคลิปเคลื่อนไหวด้วย fade transition, คุมจังหวะอารมณ์และการเปลี่ยนฉาก',
  'tutorial-16-9':
    'อธิบายทีละขั้นตอนชัดเจน ไม่ตัดเร็วเกินไป แนะนำสัดส่วน 16:9 และซับไตเติลสรุปหัวข้อย่อย',
  custom: 'วิเคราะห์จุดแข็งของแต่ละคลิปและออกแบบโครงสร้างวิดีโอให้ตรงกับเป้าหมายของผู้ใช้มากที่สุด',
};

function sanitizeJsonText(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  return trimmed;
}

export function normalizePlanToClips(
  plan: AiEditPlan,
  sourceClips: TimelineClip[]
): AiEditPlan {
  const normalizedClipPlan = plan.clipPlan
    .filter((item) => item.clipIndex >= 1 && item.clipIndex <= sourceClips.length)
    .map((item) => {
      const src = sourceClips[item.clipIndex - 1];
      if (!item.keep) {
        return {
          ...item,
          clipName: src.name,
          trimStartSec: 0,
          durationSec: 0,
        };
      }
      const rawDur = Number.isFinite(item.durationSec) && item.durationSec > 0 ? item.durationSec : 3;
      const rawTrim = Number.isFinite(item.trimStartSec) && item.trimStartSec > 0 ? item.trimStartSec : 0;
      if (src.kind === 'image') {
        return {
          ...item,
          clipName: src.name,
          trimStartSec: 0,
          durationSec: Math.max(1, Math.min(15, Number(rawDur.toFixed(1)))),
        };
      }
      const maxStart = Math.max(0, src.sourceDurationSec - 0.5);
      const trimStart = Math.max(0, Math.min(maxStart, Number(rawTrim.toFixed(2))));
      const remaining = Math.max(0.5, src.sourceDurationSec - trimStart);
      const duration = Math.max(0.5, Math.min(remaining, Number(rawDur.toFixed(2))));
      return {
        ...item,
        clipName: src.name,
        trimStartSec: trimStart,
        durationSec: duration,
      };
    });

  const normalizedSubs = plan.subtitles
    .filter((s) => s.text.trim().length > 0 && s.endSec > s.startSec)
    .map((s) => ({
      startSec: Number(Math.max(0, s.startSec).toFixed(2)),
      endSec: Number(Math.max(s.startSec + 0.3, s.endSec).toFixed(2)),
      text: s.text.trim(),
    }));

  return {
    ...plan,
    clipPlan: normalizedClipPlan,
    subtitles: normalizedSubs,
  };
}

export function parseRawAiEditPlan(rawJson: string, sourceClips: TimelineClip[]): AiEditPlan {
  const sanitized = sanitizeJsonText(rawJson);
  const parsed = AiPlanSchema.parse(JSON.parse(sanitized));
  return normalizePlanToClips(parsed, sourceClips);
}

export class AiService {
  constructor(private readonly settingsStore: SettingsStore) {}

  private async getClient(): Promise<GoogleGenAI> {
    const { key } = await this.settingsStore.resolveApiKey();
    if (!key) {
      throw new Error(
        'ยังไม่ได้ตั้งค่า GEMINI_API_KEY กรุณาใส่คีย์ในหน้า "ตั้งค่า Google AI" หรือในไฟล์ .env'
      );
    }
    return new GoogleGenAI({ apiKey: key });
  }

  private async getBetaClient(): Promise<GoogleGenAI> {
    const { key } = await this.settingsStore.resolveApiKey();
    if (!key) {
      throw new Error(
        'ยังไม่ได้ตั้งค่า GEMINI_API_KEY กรุณาใส่คีย์ในหน้า "ตั้งค่า Google AI" หรือในไฟล์ .env'
      );
    }
    return new GoogleGenAI({ apiKey: key, apiVersion: 'v1beta' });
  }

  private async createWithRetryAndFallback(
    client: GoogleGenAI,
    primaryModel: GeminiModelId,
    buildPayload: (
      model: GeminiModelId
    ) => Interactions.InteractionCreateParams.CreateModelInteractionParamsNonStreaming
  ): Promise<GoogleGenAIInteraction> {
    const normalizedPrimary: GeminiModelId =
      (primaryModel as string) === 'gemini-4-argon' ? 'gemini-4-carbon' : primaryModel;
    const candidates: GeminiModelId[] =
      normalizedPrimary === 'gemini-4-hydrogen'
        ? ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-4-carbon']
        : normalizedPrimary === 'gemini-4-carbon'
          ? ['gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']
          : [normalizedPrimary, 'gemini-4-hydrogen'];

    let lastError: unknown;
    for (let i = 0; i < candidates.length; i++) {
      const model = candidates[i];
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          return await client.interactions.create({
            ...buildPayload(model),
            stream: false,
          });
        } catch (err) {
          lastError = err;
          const msg = (err as Error)?.message ?? String(err);
          const isModelUnavailable = /\b(404|not found|no longer available)\b/i.test(msg);
          if (isModelUnavailable) {
            break;
          }
          const isTransient = /\b(429|503|504|unavailable|high demand|overloaded)\b/i.test(msg);
          if (!isTransient) {
            throw err;
          }
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 700));
          }
        }
      }
    }
    throw lastError;
  }

  async generateEditPlan(request: AiGeneratePlanRequest): Promise<AiEditPlan> {
    if (request.clips.length === 0) {
      throw new Error('กรุณาเพิ่มคลิปวิดีโอหรือรูปภาพลงในไทม์ไลน์ก่อนขอคำแนะนำจาก AI');
    }

    const client = await this.getClient();
    const clipSummary = request.clips
      .map(
        (c, i) =>
          `${i + 1}. "${c.name}" | ชนิด: ${c.kind === 'image' ? 'ภาพนิ่ง' : 'วิดีโอ'} | ` +
          `ขนาด: ${c.width}x${c.height} | ความยาวต้นฉบับ: ${c.sourceDurationSec}s | ` +
          `ความยาวที่เลือกไว้: ${c.durationSec}s (เริ่ม ${c.trimStartSec}s) | มีเสียง: ${c.hasAudio ? 'ใช่' : 'ไม่มี'}`
      )
      .join('\n');

    const inputItems: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; data: string; mime_type: 'image/jpeg' }
    > = [];

    if (request.includeThumbnails) {
      const thumbs = await extractClipThumbnailsBase64(request.clips, 6);
      for (const thumb of thumbs) {
        inputItems.push({
          type: 'text',
          text: `ภาพตัวอย่างของไฟล์ลำดับที่ ${thumb.clipIndex} (${thumb.clipName}):`,
        });
        inputItems.push({
          type: 'image',
          data: thumb.base64Jpeg,
          mime_type: 'image/jpeg',
        });
      }
    }

    const subMetrics = getSubtitleMetrics(request.targetAspect, '1080p', 24);
    const langLabel = request.language === 'th' ? 'ภาษาไทยเป็นธรรมชาติ' : 'English';
    const prompt = [
      `เป้าหมายของผู้ใช้: ${request.goal || 'สร้างวิดีโอที่น่าสนใจและกระชับ'}`,
      `สกิล/สไตล์การตัดต่อ: ${request.skill} (${SKILL_GUIDELINES[request.skill]})`,
      `อัตราส่วนเป้าหมายปัจจุบัน: ${request.targetAspect}`,
      `ภาษาที่ต้องการสำหรับคำแนะนำและคำบรรยาย: ${langLabel}`,
      '',
      'รายการสื่อในไทม์ไลน์:',
      clipSummary,
      '',
      'โปรดวางแผนการตัดต่อเป็น JSON ตามสคีมา โดย:',
      '- เรียงลำดับ clipPlan ด้วย clipIndex (1-based) ที่แนะนำให้นำมาใช้จริง (สามารถสลับลำดับหรือตั้ง keep:false ได้)',
      '- กำหนด trimStartSec และ durationSec ให้ไม่เกินความยาวต้นฉบับของไฟล์นั้น (สำหรับภาพนิ่งให้ trimStartSec=0 และ durationSec ระหว่าง 2-6 วินาที)',
      `- เขียน hookLine, summary, และสร้าง subtitles พร้อม startSec / endSec ที่สอดคล้องกับความยาวรวมหลังตัดต่อ โดยแต่ละบรรทัดซับไตเติลควรสั้นกระชับไม่เกิน ${subMetrics.maxCharsPerLine} ตัวอักษร (สูงสุด 2 บรรทัดต่อช่วง) เพื่อไม่ให้ล้นขอบจอ ${request.targetAspect}`,
    ].join('\n');

    inputItems.push({ type: 'text', text: prompt });

    const interaction = await this.createWithRetryAndFallback(
      client,
      request.model,
      (model) => ({
        model,
        system_instruction:
          'คุณคือผู้กำกับและนักตัดต่อวิดีโอมืออาชีพที่เชี่ยวชาญการตัดต่อคลิปแนวตั้ง (TikTok/Reels/Shorts) และแนวนอน (YouTube) รองรับภาษาไทยอย่างเป็นธรรมชาติ ตอบเป็น JSON ที่ถูกต้องตามสคีมาเท่านั้น',
        input: [
          {
            type: 'user_input',
            content: inputItems,
          },
        ],
        generation_config: {
          thinking_level: 'medium',
          max_output_tokens: 8192,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: EDIT_PLAN_JSON_SCHEMA,
        },
        store: false,
      })
    );

    const rawText = sanitizeJsonText(interaction.output_text ?? '');
    if (!rawText) {
      throw new Error('Gemini ไม่ได้ส่งข้อความตอบกลับ');
    }

    return parseRawAiEditPlan(rawText, request.clips);
  }

  async transcribeSubtitles(request: AiTranscribeRequest): Promise<SubtitleCue[]> {
    const audioResult = await extractMergedAudioBase64(request.clips, {
      globalSpeed: request.globalSpeed,
      transition: request.transition,
      transitionDurationSec: request.transitionDurationSec,
    });
    if (!audioResult) {
      throw new Error('ไม่พบเสียงพูดในคลิปที่เลือก (คลิปทั้งหมดเป็นภาพนิ่งหรือปิดเสียงอยู่)');
    }

    const client = await this.getClient();
    const targetLang = request.language === 'th' ? 'ภาษาไทย (Thai)' : 'English';

    // Step 1: Try gemini-3.5-transcribe for accurate ASR transcript
    let rawTranscript = '';
    try {
      const asr = await client.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'user_input',
            content: [
              {
                type: 'audio',
                data: audioResult.base64Mp3,
                mime_type: 'audio/mp3',
              },
              {
                type: 'text',
                text: `Transcribe the spoken audio accurately in ${targetLang} with sentence boundaries and timestamps.`,
              },
            ],
          },
        ],
        store: false,
      });
      rawTranscript = (asr.output_text ?? '').trim();
    } catch {
      rawTranscript = '';
    }

    // Step 2: Structure into clean timed Thai SRT cues with Gemini
    const structured = await this.createWithRetryAndFallback(
      client,
      'gemini-4-hydrogen',
      (model) => ({
        model,
        system_instruction:
          'คุณคือผู้เชี่ยวชาญการทำซับไตเติลภาษาไทยและอังกฤษ แบ่งประโยคให้สั้นกระชับ (ไม่เกิน 1-2 บรรทัดต่อช่วงเวลา 1.5-4.5 วินาที) เวลาต้องเรียงต่อเนื่องและไม่เกินความยาวรวมของเสียง',
        input: [
          {
            type: 'user_input',
            content: [
              {
                type: 'audio',
                data: audioResult.base64Mp3,
                mime_type: 'audio/mp3',
              },
              {
                type: 'text',
                text: [
                  `ความยาวเสียงรวม: ${audioResult.totalDurationSec.toFixed(2)} วินาที`,
                  `ภาษาหลัก: ${targetLang}`,
                  rawTranscript ? `ข้อความถอดเสียงอ้างอิงจาก ASR:\n${rawTranscript}` : '',
                  'กรุณาสร้างรายการซับไตเติลเป็น JSON ตามสคีมา (startSec, endSec, text) โดยให้ startSec และ endSec อยู่ในช่วง 0 ถึงความยาวเสียงรวม',
                ]
                  .filter(Boolean)
                  .join('\n\n'),
              },
            ],
          },
        ],
        generation_config: {
          thinking_level: 'low',
          max_output_tokens: 8192,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: SUBTITLES_JSON_SCHEMA,
        },
        store: false,
      })
    );

    const jsonText = sanitizeJsonText(structured.output_text ?? '');
    if (!jsonText) {
      throw new Error('ไม่สามารถสร้างซับไตเติลจากเสียงได้');
    }

    const parsed = SubtitlesResponseSchema.parse(JSON.parse(jsonText));
    return parsed.subtitles
      .filter((c) => c.text.trim().length > 0 && c.endSec > c.startSec)
      .map((c, idx) => ({
        id: `sub-${Date.now()}-${idx}`,
        startSec: Number(Math.max(0, Math.min(audioResult.totalDurationSec, c.startSec)).toFixed(2)),
        endSec: Number(
          Math.max(
            Math.min(audioResult.totalDurationSec, c.startSec + 0.4),
            Math.min(audioResult.totalDurationSec, c.endSec)
          ).toFixed(2)
        ),
        text: c.text.trim(),
      }));
  }

  async analyzeMusicBeats(request: AiAnalyzeMusicRequest): Promise<AiMusicAnalysis> {
    if (!request.audioPath) {
      throw new Error('กรุณาเลือกไฟล์เพลงประกอบก่อนให้ AI วิเคราะห์จังหวะ');
    }

    const preview = await extractAudioFilePreviewBase64(request.audioPath, 180);
    const client = await this.getClient();
    const targetDur = Math.max(3, Number(request.videoDurationSec || 15));
    const langLabel = request.language === 'th' ? 'ภาษาไทยเป็นธรรมชาติ' : 'English';

    const clipBrief =
      request.clips.length > 0
        ? request.clips
            .slice(0, 8)
            .map((c, idx) => `#${idx + 1} ${c.name} (${c.durationSec}s)`)
            .join(', ')
        : 'ยังไม่มีคลิปในไทม์ไลน์';

    const prompt = [
      `ชื่อไฟล์เพลง: ${request.audioName}`,
      `ความยาวเพลงที่ส่งให้ฟัง: ${preview.durationSec.toFixed(1)} วินาที`,
      `ความยาววิดีโอเป้าหมาย: ${targetDur.toFixed(1)} วินาที`,
      `คลิปในไทม์ไลน์: ${clipBrief}`,
      request.goal ? `อารมณ์/เป้าหมายของคลิป: ${request.goal}` : '',
      `ภาษาที่ต้องการสำหรับคำอธิบาย: ${langLabel}`,
      '',
      'โปรดฟังเพลงนี้แล้ววิเคราะห์เป็น JSON ตามสคีมา:',
      '- bpmEstimate: ประมาณการจังหวะ BPM ของเพลง',
      '- mood: อารมณ์และสไตล์ของเพลงนี้',
      '- summary: คำแนะนำสั้นๆ ว่าควรวางจุดเริ่มเพลงอย่างไรให้เข้ากับวิดีโอนี้',
      `- recommendedSegments: แนะนำ 3–4 ช่วงเวลา (startSec ถึง endSec โดยแต่ละช่วงยาวใกล้เคียงความยาววิดีโอ ${targetDur.toFixed(1)}s และอยู่ในช่วง 0 ถึง ${preview.durationSec.toFixed(1)}s) เช่น ท่อนอินโทรนุ่มๆ, ท่อนจังหวะชัด, ท่อนฮุก/บีตพีค พร้อมระบุ energy (low/medium/high) และ reason`,
      '- beatMarkersSec: จุดเปลี่ยนจังหวะหรือบีตเด่นสำคัญ 4–10 จุด (หน่วยวินาทีภายในไฟล์เพลง)',
    ]
      .filter(Boolean)
      .join('\n');

    const interaction = await this.createWithRetryAndFallback(client, request.model, (model) => ({
      model,
      system_instruction:
        'คุณคือผู้เชี่ยวชาญด้านดนตรีและตัดต่อวิดีโอ (Music Editor) ในโปรแกรม FORM Studio ฟังเพลงจริงแล้วเลือกท่อนเพลงที่เข้ากับจังหวะการตัดต่อวิดีโอ ตอบเป็น JSON ตามสคีมาเท่านั้น',
      input: [
        {
          type: 'user_input',
          content: [
            {
              type: 'audio',
              data: preview.base64Mp3,
              mime_type: 'audio/mp3',
            },
            {
              type: 'text',
              text: prompt,
            },
          ],
        },
      ],
      generation_config: {
        thinking_level: 'low',
        max_output_tokens: 4096,
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: MUSIC_ANALYSIS_JSON_SCHEMA,
      },
      store: false,
    }));

    const jsonText = sanitizeJsonText(interaction.output_text ?? '');
    if (!jsonText) {
      throw new Error('AI ไม่ได้ส่งผลการวิเคราะห์จังหวะเพลงกลับมา');
    }

    const parsed = MusicAnalysisSchema.parse(JSON.parse(jsonText));
    const maxSec = preview.durationSec;

    return {
      bpmEstimate: Math.max(40, Math.min(240, Math.round(parsed.bpmEstimate || 100))),
      mood: parsed.mood,
      summary: parsed.summary,
      recommendedSegments: parsed.recommendedSegments.slice(0, 5).map((seg) => {
        const start = Number(Math.max(0, Math.min(Math.max(0, maxSec - 1), seg.startSec)).toFixed(1));
        const end = Number(Math.max(start + 1, Math.min(maxSec, seg.endSec)).toFixed(1));
        return {
          ...seg,
          startSec: start,
          endSec: end,
        };
      }),
      beatMarkersSec: parsed.beatMarkersSec
        .filter((t) => Number.isFinite(t) && t >= 0 && t <= maxSec)
        .map((t) => Number(t.toFixed(1)))
        .sort((a, b) => a - b),
    };
  }

  async askCopilot(
    question: string,
    clips: TimelineClip[],
    model: GeminiModelId
  ): Promise<string> {
    const client = await this.getClient();
    const clipList =
      clips.length === 0
        ? 'ยังไม่มีไฟล์ในไทม์ไลน์'
        : clips
            .map(
              (c, i) =>
                `${i + 1}. ${c.name} (${c.kind}, ${c.width}x${c.height}, ${c.durationSec}s)`
            )
            .join('\n');

    const interaction = await this.createWithRetryAndFallback(client, model, (activeModel) => ({
      model: activeModel,
      system_instruction:
        'คุณคือผู้ช่วยตัดต่อวิดีโอภาษาไทยในแอป FORM Studio (ในเครือ FORM TTM) ตอบกระชับ ชัดเจน นำไปปรับใช้ได้ทันที',
      input: `รายการสื่อปัจจุบัน:\n${clipList}\n\nคำถามจากผู้ใช้:\n${question}`,
      generation_config: {
        thinking_level: 'low',
        max_output_tokens: 4096,
      },
      store: false,
    }));

    return (interaction.output_text ?? '').trim() || 'ไม่ได้รับข้อความตอบกลับจาก AI';
  }

  async synthesizeSpeech(
    request: AiSynthesizeSpeechRequest,
    outputDir: string,
    fileId?: string,
    signal?: AbortSignal
  ): Promise<{
    id: string;
    path: string;
    name: string;
    durationSec: number;
    mimeType: string;
  }> {
    const textToSpeak = (request.speechText?.trim() || request.script || '').trim();
    if (!textToSpeak) {
      throw new Error('กรุณาพิมพ์บทพากย์ก่อนสังเคราะห์เสียง');
    }
    if (textToSpeak.length > 2500) {
      throw new Error('บทพากย์ยาวเกิน 2,500 ตัวอักษร กรุณาแบ่งเป็นหลายท่อนเพื่อให้เสียงคมชัด');
    }

    const client = await this.getBetaClient();
    const candidates: TtsModelId[] =
      request.model === 'gemini-3.8-flash-lite-tts'
        ? ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts']
        : ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];

    let interaction: GoogleGenAIInteraction | null = null;
    let lastError: unknown;
    const perAttemptTimeoutMs = 45_000;

    for (const model of candidates) {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (signal?.aborted) {
          throw new Error('ยกเลิกการสังเคราะห์เสียงพากย์แล้ว');
        }
        const attemptController = new AbortController();
        let timedOut = false;
        const onOuterAbort = () => attemptController.abort();
        signal?.addEventListener('abort', onOuterAbort, { once: true });
        const timer = setTimeout(() => {
          timedOut = true;
          attemptController.abort();
        }, perAttemptTimeoutMs);

        try {
          const payload = buildTtsInteractionPayload(request, model);
          interaction = await client.interactions.create(
            {
              ...payload,
              store: false,
              stream: false,
            },
            {
              signal: attemptController.signal,
              timeout: perAttemptTimeoutMs,
            }
          );
          break;
        } catch (err) {
          if (signal?.aborted) {
            throw new Error('ยกเลิกการสังเคราะห์เสียงพากย์แล้ว');
          }
          if (timedOut) {
            lastError = new Error(
              'การสังเคราะห์เสียงพากย์ใช้เวลานานเกินกำหนด กรุณาลองใหม่หรือเปลี่ยนเป็นรุ่น Flash Lite TTS'
            );
            // Try fallback model on timeout instead of retrying same slow model twice
            break;
          }
          lastError = err;
          const msg = (err as Error)?.message ?? String(err);
          const isTransient = /\b(429|503|504|unavailable|high demand|overloaded|timeout)\b/i.test(
            msg
          );
          if (!isTransient) throw err;
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 700));
          }
        } finally {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onOuterAbort);
        }
      }
      if (interaction) break;
    }

    if (!interaction) {
      throw lastError instanceof Error ? lastError : new Error('สังเคราะห์เสียงไม่สำเร็จ');
    }

    const outputAudio = interaction.output_audio;
    if (!outputAudio?.data) {
      throw new Error('Gemini TTS ไม่ได้ส่งข้อมูลไฟล์เสียงกลับมา กรุณาลองใหม่อีกครั้ง');
    }

    const rawBytes = Buffer.from(outputAudio.data, 'base64');
    const wavBytes = ensureWavBuffer(rawBytes, outputAudio.mime_type);
    const id = fileId || `gen-vo-${crypto.randomUUID()}`;
    await fs.mkdir(outputDir, { recursive: true });
    const savedPath = path.join(outputDir, `${id}.wav`);
    await fs.writeFile(savedPath, wavBytes);

    const probed = await probeAudioFile(savedPath);
    if (!probed.hasAudioStream) {
      await fs.unlink(savedPath).catch(() => {});
      throw new Error('ไฟล์เสียงที่สังเคราะห์ไม่สามารถถอดรหัสได้ กรุณาลองใหม่');
    }

    const previewLabel = request.script.trim().replace(/\s+/g, ' ').slice(0, 28);
    const name = previewLabel ? `VO: ${previewLabel}.wav` : `${id}.wav`;

    return {
      id,
      path: savedPath,
      name,
      durationSec: probed.durationSec,
      mimeType: 'audio/wav',
    };
  }

  async suggestVoiceoverScript(request: AiSuggestVoiceoverRequest): Promise<string> {
    const client = await this.getClient();
    const targetDur = Math.max(4, Number(request.videoDurationSec || 15));
    const { targetChars, minChars, maxChars, charsPerSec } = computeVoiceoverCharTarget(
      targetDur,
      request.language,
      request.pacingStyle
    );
    const langLabel = request.language === 'en' ? 'English' : 'ภาษาไทยที่เป็นธรรมชาติ อ่านออกเสียงลื่นหู';

    const clipSummary =
      request.clips.length > 0
        ? request.clips
            .slice(0, 8)
            .map((c, idx) => `#${idx + 1} ${c.name} (${c.kind}, ${c.durationSec.toFixed(1)}s)`)
            .join('\n')
        : 'ยังไม่มีคลิปในไทม์ไลน์';

    const existingSubs =
      request.subtitles.length > 0
        ? request.subtitles
            .slice(0, 12)
            .map((s) => `[${s.startSec}s-${s.endSec}s] ${s.text}`)
            .join('\n')
        : 'ไม่มีซับไตเติลเดิม';

    const formatGuide =
      request.speakerMode === 'dialogue'
        ? 'เขียนเป็นบทสนทนา 2 คน โดยขึ้นต้นแต่ละบรรทัดด้วย "A: " และ "B: " สลับกันอย่างเป็นธรรมชาติ ไม่มีคำอธิบายนอกบท'
        : 'เขียนเป็นบทพากย์สำหรับผู้พูด 1 คน ต่อเนื่องอ่านออกเสียงได้ทันที ไม่มีวงเล็บกำกับเสียง ไม่มีสัญลักษณ์มาร์กดาวน์ และไม่ต้องใส่ชื่อผู้พูด';

    const existingScript = request.existingScript?.trim();
    const taskLine = existingScript
      ? `ปรับความยาวของบทพากย์เดิมด้านล่าง (ขยายรายละเอียดหรือกระชับคำตามเหมาะสม) โดยคงใจความหลักและน้ำเสียงเดิมไว้ เพื่อให้ความยาวรวมอยู่ในช่วง ${minChars}–${maxChars} ตัวอักษร (เป้าหมาย ~${targetChars} ตัวอักษร) พอดีกับคลิปยาว ${targetDur.toFixed(1)} วินาที`
      : `เขียนบทพากย์ใหม่ให้ความยาวรวมอยู่ในช่วง ${minChars}–${maxChars} ตัวอักษร (เป้าหมาย ~${targetChars} ตัวอักษร, อัตราการพูดประมาณ ${charsPerSec.toFixed(1)} ตัวอักษร/วินาที) เพื่อให้พากย์ได้พอดีตลอดคลิปยาว ${targetDur.toFixed(1)} วินาที ห้ามเขียนสั้นเกินไปจนเหลือช่องว่างท้ายคลิปยาว`;

    const prompt = [
      `ความยาวคลิปเป้าหมาย: ${targetDur.toFixed(1)} วินาที`,
      `เป้าหมายความยาวบทพากย์: ${minChars}–${maxChars} ตัวอักษร (เป้าหมาย ~${targetChars} ตัวอักษร)`,
      `ภาษา: ${langLabel}`,
      request.pacingStyle?.trim() ? `สไตล์น้ำเสียง/จังหวะ: ${request.pacingStyle.trim()}` : '',
      request.goal?.trim() ? `เป้าหมาย/หัวข้อคลิป: ${request.goal.trim()}` : '',
      existingScript ? `บทพากย์เดิมที่ต้องปรับความยาว (ปัจจุบัน ${existingScript.length} ตัวอักษร):\n"""\n${existingScript}\n"""` : '',
      `คลิปในไทม์ไลน์:\n${clipSummary}`,
      `ซับไตเติลที่มีอยู่:\n${existingSubs}`,
      '',
      taskLine,
      formatGuide,
    ]
      .filter(Boolean)
      .join('\n');

    const interaction = await this.createWithRetryAndFallback(client, request.model, (model) => ({
      model,
      system_instruction: VOICEOVER_SCRIPT_SYSTEM_INSTRUCTION,
      input: prompt,
      generation_config: {
        thinking_level: 'low',
        max_output_tokens: 2048,
      },
      store: false,
    }));

    return (interaction.output_text ?? '').trim();
  }

  async transcribeAudioFile(request: AiTranscribeAudioFileRequest): Promise<SubtitleCue[]> {
    const preview = await extractAudioFilePreviewBase64(request.audioPath, 180);
    const client = await this.getClient();
    const targetLang = request.language === 'th' ? 'ภาษาไทย (Thai)' : 'English';
    const offset = Math.max(0, Number(request.offsetSec) || 0);

    let rawTranscript = '';
    try {
      const transcribeRes = await client.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'user_input',
            content: [
              { type: 'audio', data: preview.base64Mp3, mime_type: 'audio/mp3' },
              {
                type: 'text',
                text: `Transcribe the spoken audio accurately in ${targetLang} with sentence boundaries.`,
              },
            ],
          },
        ],
        store: false,
        stream: false,
      });
      rawTranscript = (transcribeRes.output_text ?? '').trim();
    } catch {
      rawTranscript = '';
    }

    const timingRes = await this.createWithRetryAndFallback(client, 'gemini-4-hydrogen', (model) => ({
      model,
      system_instruction:
        'คุณคือผู้เชี่ยวชาญสร้างซับไตเติลภาษาไทย/อังกฤษสำหรับวิดีโอ ฟังไฟล์เสียงพากย์แล้วแบ่งประโยคเป็นช่วงเวลาที่แม่นยำตาม JSON Schema',
      input: [
        {
          type: 'user_input',
          content: [
            { type: 'audio', data: preview.base64Mp3, mime_type: 'audio/mp3' },
            {
              type: 'text',
              text: [
                `ความยาวเสียงพากย์: ${preview.durationSec.toFixed(2)} วินาที`,
                `ภาษา: ${targetLang}`,
                rawTranscript ? `ข้อความอ้างอิงจากการถอดเสียง:\n${rawTranscript}` : '',
                'แบ่งเป็นซับไตเติลช่วงละ 1.5–4 วินาที ข้อความสั้นอ่านง่ายใน 1–2 บรรทัด ส่งกลับเฉพาะ JSON ตามสคีมาเท่านั้น',
              ]
                .filter(Boolean)
                .join('\n\n'),
            },
          ],
        },
      ],
      generation_config: {
        thinking_level: 'low',
        max_output_tokens: 4096,
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: SUBTITLES_JSON_SCHEMA,
      },
      store: false,
    }));

    const jsonText = sanitizeJsonText(timingRes.output_text ?? '');
    if (!jsonText) return [];
    const parsed = SubtitlesResponseSchema.parse(JSON.parse(jsonText));

    return parsed.subtitles
      .filter((c) => c.text.trim().length > 0 && c.endSec > c.startSec)
      .map((c, idx) => {
        const localStart = Math.max(0, Math.min(preview.durationSec, c.startSec));
        const localEnd = Math.max(
          Math.min(preview.durationSec, localStart + 0.4),
          Math.min(preview.durationSec, c.endSec)
        );
        return {
          id: `vo-sub-${Date.now()}-${idx}`,
          startSec: Number((offset + localStart).toFixed(2)),
          endSec: Number((offset + localEnd).toFixed(2)),
          text: c.text.trim(),
        };
      });
  }

  async generateMusicTrack(
    request: AiGenerateMusicRequest,
    outputDir: string,
    fileId?: string
  ): Promise<{
    id: string;
    path: string;
    name: string;
    durationSec: number;
    mimeType: string;
  }> {
    const prompt = buildMusicPrompt(request);
    if (!request.prompt.trim()) {
      throw new Error('กรุณาอธิบายสไตล์เพลงที่ต้องการก่อนกดสร้างเพลง');
    }

    const client = await this.getBetaClient();
    let interaction: GoogleGenAIInteraction;
    try {
      interaction = await client.interactions.create({
        model: 'lyria-3.5',
        input: prompt,
        response_format: { type: 'audio' },
        store: false,
        stream: false,
      });
    } catch (err) {
      const msg = (err as Error)?.message ?? String(err);
      if (/limit:\s*0|free tier/i.test(msg)) {
        throw new Error(
          'โมเดลสร้างเพลง Lyria 3.5 ต้องใช้ Gemini API Key ระดับ Paid Tier (Free Tier ไม่รองรับ) กรุณาเปิด Billing ที่ Google AI Studio แล้วลองใหม่'
        );
      }
      throw err;
    }

    const outputAudio = interaction.output_audio;
    if (!outputAudio?.data) {
      throw new Error('Lyria 3.5 ไม่ได้ส่งไฟล์เพลงกลับมา กรุณาลองใหม่อีกครั้ง');
    }

    const mime = (outputAudio.mime_type || 'audio/mpeg').toLowerCase();
    const rawBytes = Buffer.from(outputAudio.data, 'base64');
    const isWav = mime.includes('wav') || mime.includes('l16') || mime.includes('pcm');
    const finalBytes = isWav ? ensureWavBuffer(rawBytes, mime) : rawBytes;
    const ext = isWav ? '.wav' : '.mp3';
    const finalMime = isWav ? 'audio/wav' : 'audio/mpeg';

    const id = fileId || `gen-bgm-${crypto.randomUUID()}`;
    await fs.mkdir(outputDir, { recursive: true });
    const savedPath = path.join(outputDir, `${id}${ext}`);
    await fs.writeFile(savedPath, finalBytes);

    const probed = await probeAudioFile(savedPath);
    if (!probed.hasAudioStream) {
      await fs.unlink(savedPath).catch(() => {});
      throw new Error('ไฟล์เพลงที่สังเคราะห์ไม่สามารถถอดรหัสได้ กรุณาลองใหม่');
    }

    const label = (request.styleLabel || request.prompt).trim().replace(/\s+/g, ' ').slice(0, 28);
    const name = label ? `AI BGM: ${label}${ext}` : `${id}${ext}`;

    return {
      id,
      path: savedPath,
      name,
      durationSec: probed.durationSec,
      mimeType: finalMime,
    };
  }

  async suggestMusicPrompt(request: AiSuggestMusicPromptRequest): Promise<string> {
    const client = await this.getClient();
    const clipSummary =
      request.clips.length > 0
        ? request.clips
            .slice(0, 8)
            .map((c, idx) => `#${idx + 1} ${c.name} (${c.kind}, ${c.durationSec.toFixed(1)}s)`)
            .join(', ')
        : 'ยังไม่มีคลิปในไทม์ไลน์';
    const subSummary =
      request.subtitles.length > 0
        ? request.subtitles
            .slice(0, 6)
            .map((s) => s.text)
            .join(' | ')
        : '';

    const interaction = await this.createWithRetryAndFallback(client, request.model, (model) => ({
      model,
      system_instruction:
        'คุณคือผู้กำกับดนตรี (Music Director) ช่วยเขียนพรอมต์สั้นๆ 1–2 ประโยคสำหรับโมเดลสร้างเพลง Lyria 3.5 ระบุอารมณ์ เครื่องดนตรี และจังหวะ BPM ให้เหมาะกับวิดีโอ ตอบเฉพาะตัวพรอมต์ภาษาอังกฤษเท่านั้น ไม่มีคำอธิบายอื่น',
      input: [
        `คลิปในไทม์ไลน์: ${clipSummary}`,
        subSummary ? `ข้อความซับไตเติล: ${subSummary}` : '',
        request.goal?.trim() ? `เป้าหมาย/อารมณ์ที่ต้องการ: ${request.goal.trim()}` : '',
        'เขียนพรอมต์สำหรับสร้างเพลงประกอบวิดีโอ (BGM) ที่ไพเราะและเข้ากับคลิปนี้',
      ]
        .filter(Boolean)
        .join('\n'),
      generation_config: {
        thinking_level: 'low',
        max_output_tokens: 512,
      },
      store: false,
    }));

    return (interaction.output_text ?? '').trim();
  }
}

export function buildMusicPrompt(request: AiGenerateMusicRequest): string {
  const parts: string[] = [request.prompt.trim()];
  if (request.targetDurationSec && request.targetDurationSec > 0) {
    const dur = Math.max(15, Math.min(180, Math.round(request.targetDurationSec)));
    parts.push(`Target length approximately ${dur} seconds.`);
  }
  if (request.bpmHint && request.bpmHint >= 40 && request.bpmHint <= 200) {
    parts.push(`Tempo around ${Math.round(request.bpmHint)} BPM.`);
  }
  if (request.instrumental) {
    parts.push('Completely instrumental background music, no vocals, no singing, no spoken words.');
  }
  return parts.filter(Boolean).join(' ');
}

export function computeVoiceoverCharTarget(
  videoDurationSec: number,
  language: 'th' | 'en',
  pacingStyle?: string
): { targetChars: number; minChars: number; maxChars: number; charsPerSec: number } {
  const safeDur = Math.max(2, Number.isFinite(videoDurationSec) ? videoDurationSec : 15);
  const styleText = (pacingStyle ?? '').toLowerCase();
  const isSlow = /(slow|calm|soothing|gentle|spa|unhurried|นุ่ม|ช้า|สปา)/i.test(styleText);
  const isFast = /(upbeat|crisp|fast|energetic|reels|tiktok|กระชับ|เร็ว|สดใส)/i.test(styleText);

  let charsPerSec = language === 'en' ? 14.0 : 11.2;
  if (isSlow && !isFast) {
    charsPerSec = language === 'en' ? 12.5 : 10.0;
  } else if (isFast && !isSlow) {
    charsPerSec = language === 'en' ? 15.5 : 12.5;
  }

  const targetChars = Math.max(24, Math.round(safeDur * charsPerSec));
  const minChars = Math.max(20, Math.round(targetChars * 0.9));
  const maxChars = Math.max(minChars + 10, Math.round(targetChars * 1.08));
  return { targetChars, minChars, maxChars, charsPerSec };
}

export const VOICEOVER_SCRIPT_SYSTEM_INSTRUCTION =
  'คุณคือนักเขียนบทพากย์วิดีโอสำหรับธุรกิจสุขภาพ สปา และการนวดแผนไทย (FORM MASSAGE / FORM TTM) ' +
  'เขียนบทพูดภาษาไทย/อังกฤษที่เป็นธรรมชาติ กระชับ อ่านออกเสียงลื่นหู เหมาะกับวิดีโอโซเชียล ' +
  'ข้อห้ามสำคัญด้านกฎหมายโฆษณาสถานพยาบาล: ห้ามใช้คำกล่าวอ้างทางการแพทย์เกินจริง เช่น "รักษาหายขาด", "หาย 100%", "การันตีผลลัพธ์", "รักษาโรค" ' +
  'ให้ใช้ถ้อยคำที่เหมาะสม เช่น "ช่วยผ่อนคลาย", "บรรเทาอาการตึงเมื่อย", "ดูแลสมดุลร่างกาย" แทน';

export interface DialogueTurn {
  speaker: 'A' | 'B';
  text: string;
}

export function parseDialogueTurns(rawScript: string): DialogueTurn[] {
  const lines = rawScript
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const turns: DialogueTurn[] = [];
  let nextFallback: 'A' | 'B' = 'A';

  for (const line of lines) {
    const matchA = /^(?:A|ผู้พูด\s*1|คน(?:ที่)?\s*1|Speaker\s*1)\s*[:：-]\s*(.+)$/i.exec(line);
    const matchB = /^(?:B|ผู้พูด\s*2|คน(?:ที่)?\s*2|Speaker\s*2)\s*[:：-]\s*(.+)$/i.exec(line);
    if (matchA) {
      turns.push({ speaker: 'A', text: matchA[1].trim() });
      nextFallback = 'B';
    } else if (matchB) {
      turns.push({ speaker: 'B', text: matchB[1].trim() });
      nextFallback = 'A';
    } else {
      turns.push({ speaker: nextFallback, text: line });
      nextFallback = nextFallback === 'A' ? 'B' : 'A';
    }
  }
  return turns.filter((t) => t.text.length > 0);
}

export function buildTtsInteractionPayload(
  request: AiSynthesizeSpeechRequest,
  model: TtsModelId
): Interactions.InteractionCreateParams.CreateModelInteractionParamsNonStreaming {
  const textToSpeak = (request.speechText?.trim() || request.script || '').trim();
  const langCode = request.language === 'en' ? 'en-US' : 'th-TH';
  const style = request.style?.trim();

  if (request.speakerMode === 'dialogue') {
    const turns = parseDialogueTurns(textToSpeak);
    const safeTurns =
      turns.length > 0 ? turns : [{ speaker: 'A' as const, text: textToSpeak }];
    const voiceB = request.voiceB || 'Puck';
    return {
      model,
      input: [
        {
          type: 'user_input',
          content: safeTurns.map((turn) => ({
            type: 'text' as const,
            text: turn.text,
            annotations: [
              {
                type: 'speech_metadata' as const,
                speaker: turn.speaker,
                ...(style ? { style } : {}),
              },
            ],
          })),
        },
      ],
      generation_config: {
        speech_config: [
          { speaker: 'A', voice: request.voice, language: langCode },
          { speaker: 'B', voice: voiceB, language: langCode },
        ],
      },
      response_format: {
        type: 'audio',
        mime_type: 'audio/wav',
      },
    };
  }

  return {
    model,
    input: [
      {
        type: 'user_input',
        content: [
          {
            type: 'text',
            text: textToSpeak,
            ...(style
              ? {
                  annotations: [
                    {
                      type: 'speech_metadata' as const,
                      style,
                    },
                  ],
                }
              : {}),
          },
        ],
      },
    ],
    generation_config: {
      speech_config: [{ voice: request.voice, language: langCode }],
    },
    response_format: {
      type: 'audio',
      mime_type: 'audio/wav',
    },
  };
}

/**
 * Ensures audio bytes have a valid RIFF WAV header.
 * If Gemini returns raw headerless PCM (`audio/l16`), wraps it as 24kHz 16-bit mono WAV.
 */
export function ensureWavBuffer(raw: Buffer, mimeType?: string): Buffer {
  if (raw.length >= 12 && raw.subarray(0, 4).toString('ascii') === 'RIFF') {
    return raw;
  }
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.includes('l16') || mime.includes('pcm') || !mime.includes('mp3')) {
    const sampleRate = 24000;
    const numChannels = 1;
    const bitsPerSample = 16;
    const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
    const blockAlign = (numChannels * bitsPerSample) / 8;
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + raw.length, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20); // PCM
    header.writeUInt16LE(numChannels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitsPerSample, 34);
    header.write('data', 36);
    header.writeUInt32LE(raw.length, 40);
    return Buffer.concat([header, raw]);
  }
  return raw;
}
