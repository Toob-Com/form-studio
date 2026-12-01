import {
  GoogleGenAI,
  type GoogleGenAIInteraction,
  type Interactions,
} from '@google/genai';
import { z } from 'zod';
import type {
  AiAnalyzeMusicRequest,
  AiEditPlan,
  AiGeneratePlanRequest,
  AiMusicAnalysis,
  AiTranscribeRequest,
  GeminiModelId,
  SubtitleCue,
  TimelineClip,
} from '../shared/types';
import {
  extractAudioFilePreviewBase64,
  extractClipThumbnailsBase64,
  extractMergedAudioBase64,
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

  private async createWithRetryAndFallback(
    client: GoogleGenAI,
    primaryModel: GeminiModelId,
    buildPayload: (
      model: GeminiModelId
    ) => Interactions.InteractionCreateParams.CreateModelInteractionParamsNonStreaming
  ): Promise<GoogleGenAIInteraction> {
    const candidates: GeminiModelId[] =
      primaryModel === 'gemini-4-hydrogen'
        ? ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-4-argon']
        : primaryModel === 'gemini-4-argon'
          ? ['gemini-4-argon', 'gemini-3.5-flash-lite']
          : [primaryModel, 'gemini-4-hydrogen'];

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
}
