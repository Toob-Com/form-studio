import { describe, expect, it } from 'vitest';
import type { AiEditPlan, TimelineClip } from '../shared/types';
import {
  buildMusicPrompt,
  buildTtsInteractionPayload,
  computeVoiceoverCharTarget,
  ensureWavBuffer,
  normalizePlanToClips,
  parseDialogueTurns,
  parseRawAiEditPlan,
  VOICEOVER_SCRIPT_SYSTEM_INSTRUCTION,
} from '../electron/aiService';

describe('aiService plan normalization', () => {
  it('clamps AI clip trim bounds safely for both videos and still images', () => {
    const clips: TimelineClip[] = [
      {
        id: '1',
        assetId: 'a1',
        path: 'v1.mp4',
        name: 'v1.mp4',
        kind: 'video',
        sourceDurationSec: 6,
        trimStartSec: 0,
        durationSec: 6,
        width: 1920,
        height: 1080,
        fps: 30,
        hasAudio: true,
        mediaUrl: 'ttm-media://asset/1',
      },
      {
        id: '2',
        assetId: 'a2',
        path: 'img.png',
        name: 'img.png',
        kind: 'image',
        sourceDurationSec: 4,
        trimStartSec: 0,
        durationSec: 4,
        width: 1080,
        height: 1080,
        fps: 30,
        hasAudio: false,
        mediaUrl: 'ttm-media://asset/2',
      },
    ];

    const rawPlan: AiEditPlan = {
      title: 'Test Plan',
      hookLine: 'ลองดูคลิปนี้!',
      summary: 'สรุปแผน',
      recommendedAspect: '9:16',
      recommendedFitMode: 'pad-blur',
      recommendedTransition: 'fade',
      musicMood: 'Upbeat',
      clipPlan: [
        {
          clipIndex: 1,
          clipName: 'wrong',
          keep: true,
          trimStartSec: 4,
          durationSec: 10, // exceeds remaining 2s
          reason: 'เปิดคลิป',
        },
        {
          clipIndex: 2,
          clipName: 'wrong',
          keep: true,
          trimStartSec: 3, // should reset to 0 for images
          durationSec: 3,
          reason: 'ปิดท้ายด้วยภาพนิ่ง',
        },
      ],
      subtitles: [
        { startSec: 0, endSec: 2, text: '  สวัสดีครับ  ' },
        { startSec: 2, endSec: 2, text: 'invalid' },
      ],
      rawNotes: '',
    };

    const normalized = normalizePlanToClips(rawPlan, clips);
    expect(normalized.clipPlan[0].clipName).toBe('v1.mp4');
    expect(normalized.clipPlan[0].trimStartSec).toBe(4);
    expect(normalized.clipPlan[0].durationSec).toBe(2);
    expect(normalized.clipPlan[1].trimStartSec).toBe(0);
    expect(normalized.clipPlan[1].durationSec).toBe(3);
    expect(normalized.subtitles).toHaveLength(1);
    expect(normalized.subtitles[0].text).toBe('สวัสดีครับ');
  });

  it('parses Gemini edit plans cleanly when dropped clips (keep: false) have durationSec: 0', () => {
    const clips: TimelineClip[] = [
      {
        id: '1',
        assetId: 'a1',
        path: 'v1.mp4',
        name: 'v1.mp4',
        kind: 'video',
        sourceDurationSec: 10,
        trimStartSec: 0,
        durationSec: 10,
        width: 1080,
        height: 1920,
        fps: 30,
        hasAudio: true,
        mediaUrl: 'ttm-media://asset/1',
      },
      {
        id: '2',
        assetId: 'a2',
        path: 'v2.mp4',
        name: 'v2.mp4',
        kind: 'video',
        sourceDurationSec: 8,
        trimStartSec: 0,
        durationSec: 8,
        width: 1080,
        height: 1920,
        fps: 30,
        hasAudio: false,
        mediaUrl: 'ttm-media://asset/2',
      },
    ];

    const geminiJson = JSON.stringify({
      title: 'แผนตัดต่อ',
      hookLine: 'เปิดคลิปดึงดูด',
      summary: 'คัดเฉพาะช็อตเด็ด',
      recommendedAspect: '9:16',
      recommendedFitMode: 'crop',
      recommendedTransition: 'fade',
      musicMood: 'ผ่อนคลาย',
      clipPlan: [
        { clipIndex: 1, clipName: 'v1.mp4', keep: true, trimStartSec: 1, durationSec: 3, reason: 'ช็อตสวย' },
        { clipIndex: 2, clipName: 'v2.mp4', keep: false, trimStartSec: 0, durationSec: 0, reason: 'ตัดออก ภาพสั่น' },
      ],
      subtitles: [{ startSec: 0, endSec: 3, text: 'ผ่อนคลายสบายตัว' }],
      rawNotes: '',
    });

    const parsed = parseRawAiEditPlan(geminiJson, clips);
    expect(parsed.clipPlan).toHaveLength(2);
    expect(parsed.clipPlan[0].keep).toBe(true);
    expect(parsed.clipPlan[0].durationSec).toBe(3);
    expect(parsed.clipPlan[1].keep).toBe(false);
    expect(parsed.clipPlan[1].durationSec).toBe(0);
  });

  it('builds Gemini 3.8 TTS payloads for single-speaker and 2-speaker dialogue with speech_metadata and WAV header safety', () => {
    // Dialogue parsing
    const turns = parseDialogueTurns(
      'A: สวัสดีค่ะ\nB: ยินดีต้อนรับครับ\nผู้พูด 1: ปวดบ่ามากเลยค่ะ\nผู้พูด 2: แวะมาผ่อนคลายนะครับ'
    );
    expect(turns).toEqual([
      { speaker: 'A', text: 'สวัสดีค่ะ' },
      { speaker: 'B', text: 'ยินดีต้อนรับครับ' },
      { speaker: 'A', text: 'ปวดบ่ามากเลยค่ะ' },
      { speaker: 'B', text: 'แวะมาผ่อนคลายนะครับ' },
    ]);

    // Single-speaker with pronunciation override
    const singlePayload = buildTtsInteractionPayload(
      {
        script: 'ติดต่อ www.form-ttm.com',
        speechText: 'ติดต่อ ฟอร์ม ขีด ที ที เอ็ม ดอท คอม',
        speakerMode: 'single',
        voice: 'Kore',
        style: 'warm, calm',
        language: 'th',
        model: 'gemini-3.8-flash-tts',
      },
      'gemini-3.8-flash-tts'
    );
    expect(singlePayload.model).toBe('gemini-3.8-flash-tts');
    expect(singlePayload.response_format).toEqual({ type: 'audio', mime_type: 'audio/wav' });
    expect(singlePayload.generation_config?.speech_config).toEqual([
      { voice: 'Kore', language: 'th-TH' },
    ]);
    const singleInput = singlePayload.input as Array<{
      content: Array<{ text: string; annotations?: Array<{ type: string; style?: string }> }>;
    }>;
    expect(singleInput[0].content[0].text).toBe('ติดต่อ ฟอร์ม ขีด ที ที เอ็ม ดอท คอม');
    expect(singleInput[0].content[0].annotations?.[0]).toEqual({
      type: 'speech_metadata',
      style: 'warm, calm',
    });

    // 2-speaker dialogue payload attaches speaker on every turn
    const dialoguePayload = buildTtsInteractionPayload(
      {
        script: 'A: ประโยคแรก\nB: ประโยคสอง',
        speakerMode: 'dialogue',
        voice: 'Kore',
        voiceB: 'Puck',
        language: 'th',
        model: 'gemini-3.8-flash-tts',
      },
      'gemini-3.8-flash-tts'
    );
    expect(dialoguePayload.generation_config?.speech_config).toEqual([
      { speaker: 'A', voice: 'Kore', language: 'th-TH' },
      { speaker: 'B', voice: 'Puck', language: 'th-TH' },
    ]);
    const dialogueInput = dialoguePayload.input as Array<{
      content: Array<{ text: string; annotations?: Array<{ speaker?: string }> }>;
    }>;
    expect(dialogueInput[0].content).toHaveLength(2);
    expect(dialogueInput[0].content[0].annotations?.[0]?.speaker).toBe('A');
    expect(dialogueInput[0].content[1].annotations?.[0]?.speaker).toBe('B');

    // Headerless PCM (audio/l16) gets wrapped into a valid 44-byte RIFF WAVE header
    const rawPcm = Buffer.alloc(100, 1);
    const wrapped = ensureWavBuffer(rawPcm, 'audio/l16');
    expect(wrapped.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wrapped.subarray(8, 12).toString('ascii')).toBe('WAVE');
    expect(wrapped.length).toBe(144);

    // Already-valid RIFF WAV stays untouched
    expect(ensureWavBuffer(wrapped, 'audio/wav')).toBe(wrapped);

    // Healthcare advertising guardrail present in script suggestion prompt
    expect(VOICEOVER_SCRIPT_SYSTEM_INSTRUCTION).toContain('รักษาหายขาด');
  });

  it('builds Lyria 3.5 music prompts with instrumental steering, BPM hint, and duration clamping', () => {
    const instrumentalPrompt = buildMusicPrompt({
      prompt: 'Warm Thai spa acoustic guitar and gentle flute',
      instrumental: true,
      targetDurationSec: 30,
      bpmHint: 78,
    });
    expect(instrumentalPrompt).toContain('Warm Thai spa acoustic guitar and gentle flute');
    expect(instrumentalPrompt.toLowerCase()).toContain('completely instrumental');
    expect(instrumentalPrompt.toLowerCase()).toContain('no vocals');
    expect(instrumentalPrompt).toContain('78 BPM');
    expect(instrumentalPrompt).toContain('30 seconds');

    const clampedPrompt = buildMusicPrompt({
      prompt: 'Upbeat wellness clinic background music',
      instrumental: false,
      targetDurationSec: 500, // should clamp to 180
    });
    expect(clampedPrompt.toLowerCase()).not.toContain('no vocals');
    expect(clampedPrompt).toContain('180 seconds');
  });

  it('calibrates voiceover target character counts by duration, language, and pacing style', () => {
    const spaThai = computeVoiceoverCharTarget(15, 'th', 'warm, calm, soothing Thai spa clinic narration');
    const reelsThai = computeVoiceoverCharTarget(15, 'th', 'upbeat, crisp short-form social video narration');
    expect(spaThai.charsPerSec).toBe(10.0);
    expect(spaThai.targetChars).toBe(150);
    expect(reelsThai.charsPerSec).toBe(12.5);
    expect(reelsThai.targetChars).toBeGreaterThan(spaThai.targetChars);
    expect(spaThai.minChars).toBeLessThan(spaThai.targetChars);
    expect(spaThai.maxChars).toBeGreaterThan(spaThai.targetChars);
  });
});
