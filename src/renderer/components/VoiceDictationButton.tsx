import { Check, Mic, Square } from 'lucide-react';
import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';

export const VOICE_WAVEFORM_BAR_COUNT = 12;

const IDLE_WAVEFORM_BARS: readonly number[] = [
  0.22, 0.34, 0.48, 0.36, 0.62, 0.78, 0.72, 0.56, 0.42, 0.52, 0.32, 0.2,
];

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionConstructorLike = new () => SpeechRecognitionInstanceLike;

export function appendDictatedText(current: string, segment: string): string {
  const cleaned = segment.trim();
  if (!cleaned) return current;
  if (!current.trim()) return cleaned;

  const trimmedEnd = current.replace(/[ \t]+$/u, '');
  const lastChar = Array.from(trimmedEnd).at(-1) ?? '';
  const firstNext = Array.from(cleaned)[0] ?? '';

  if (/[\s，。！？；：、,.!?;:…—\-(\[（【“"']/u.test(lastChar)) {
    return `${trimmedEnd}${cleaned}`;
  }
  if (/^[A-Za-z0-9]$/u.test(lastChar) && /^[A-Za-z0-9]$/u.test(firstNext)) {
    return `${trimmedEnd} ${cleaned}`;
  }
  if (/[\p{Script=Han}]/u.test(lastChar) && /[\p{Script=Han}]/u.test(firstNext)) {
    return `${trimmedEnd}，${cleaned}`;
  }
  return `${trimmedEnd}${cleaned}`;
}

export function normalizeWaveformBars(
  samples: ArrayLike<number>,
  barCount = VOICE_WAVEFORM_BAR_COUNT,
): number[] {
  const count = Math.max(1, Math.trunc(barCount));
  if (!samples || samples.length === 0) {
    return Array.from({ length: count }, (_, idx) => IDLE_WAVEFORM_BARS[idx % IDLE_WAVEFORM_BARS.length]!);
  }

  const usefulLength = Math.max(1, Math.floor(samples.length * 0.65));
  const bars: number[] = [];
  for (let bar = 0; bar < count; bar += 1) {
    const start = Math.floor((bar * usefulLength) / count);
    const end = Math.max(start + 1, Math.floor(((bar + 1) * usefulLength) / count));
    let sum = 0;
    for (let index = start; index < end && index < samples.length; index += 1) {
      const raw = Number(samples[index] ?? 0);
      sum += Number.isFinite(raw) ? Math.min(255, Math.max(0, raw)) : 0;
    }
    const average = sum / Math.max(1, end - start);
    const centerDistance = Math.abs((bar + 0.5) / count - 0.5) * 2;
    const envelope = 1.08 - centerDistance * 0.28;
    const normalized = Math.min(1, Math.max(0.16, (average / 196) * envelope + 0.16));
    bars.push(Number(normalized.toFixed(3)));
  }
  return bars;
}

export function describeSpeechError(errorCode: string): {
  fallbackToSystemDictation: boolean;
  message: string;
} {
  switch (errorCode) {
    case 'not-allowed':
      return {
        fallbackToSystemDictation: false,
        message: '未获得麦克风权限，请在系统设置中允许访问麦克风，或直接打字输入。',
      };
    case 'audio-capture':
      return {
        fallbackToSystemDictation: false,
        message: '未检测到可用麦克风，请检查音频输入设备后重试。',
      };
    case 'no-speech':
      return {
        fallbackToSystemDictation: false,
        message: '暂时没听到声音，请靠近麦克风说出你的游戏点子。',
      };
    case 'network':
    case 'service-not-allowed':
    case 'language-not-supported':
      return {
        fallbackToSystemDictation: true,
        message: '麦克风已就绪：可连按两下 Fn 键启用系统听写，文字会直接落入输入框。',
      };
    default:
      return {
        fallbackToSystemDictation: true,
        message: '可直接对着输入框启用系统听写（连按两下 Fn），说完点击完成。',
      };
  }
}

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructorLike | null {
  if (typeof window === 'undefined') return null;
  const candidate = (
    window as unknown as {
      SpeechRecognition?: SpeechRecognitionConstructorLike;
      webkitSpeechRecognition?: SpeechRecognitionConstructorLike;
    }
  );
  return candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null;
}

export interface VoiceDictationController {
  listening: boolean;
  systemDictationFallback: boolean;
  interimText: string;
  notice: string;
  bars: readonly number[];
  toggle: () => void;
  stop: () => void;
  clearNotice: () => void;
}

export interface UseVoiceDictationOptions {
  currentValue?: string;
  disabled?: boolean;
  shortcutEnabled?: boolean;
  lang?: string;
  targetInputRef?: RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
  onTranscript: (segment: string) => void;
}

export function useVoiceDictation({
  currentValue = '',
  disabled = false,
  shortcutEnabled = false,
  lang = 'zh-CN',
  targetInputRef,
  onTranscript,
}: UseVoiceDictationOptions): VoiceDictationController {
  const [listening, setListening] = useState(false);
  const [systemDictationFallback, setSystemDictationFallback] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [notice, setNotice] = useState('');
  const [bars, setBars] = useState<readonly number[]>(IDLE_WAVEFORM_BARS);

  const onTranscriptRef = useRef(onTranscript);
  const interimRef = useRef('');
  const listeningRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  const stopAudioMeter = useCallback(() => {
    if (animationFrameRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => undefined);
      audioContextRef.current = null;
    }
    setBars(IDLE_WAVEFORM_BARS);
  }, []);

  const flushInterim = useCallback(() => {
    const pending = interimRef.current.trim();
    if (pending) {
      interimRef.current = '';
      setInterimText('');
      onTranscriptRef.current(pending);
    }
  }, []);

  const stop = useCallback(() => {
    listeningRef.current = false;
    setListening(false);
    setSystemDictationFallback(false);
    if (recognitionRef.current) {
      const instance = recognitionRef.current;
      recognitionRef.current = null;
      instance.onend = null;
      instance.onerror = null;
      instance.onresult = null;
      try {
        instance.stop();
      } catch {
        // Ignore already-stopped recognition instances.
      }
    }
    flushInterim();
    stopAudioMeter();
    targetInputRef?.current?.focus();
  }, [flushInterim, stopAudioMeter, targetInputRef]);

  const startAudioMeter = useCallback(async () => {
    if (
      typeof window === 'undefined'
      || typeof navigator === 'undefined'
      || !navigator.mediaDevices?.getUserMedia
    ) {
      return;
    }
    const AudioContextCtor = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!listeningRef.current) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      mediaStreamRef.current = stream;
      const context = new AudioContextCtor();
      audioContextRef.current = context;
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.74;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (!listeningRef.current) return;
        analyser.getByteFrequencyData(data);
        setBars(normalizeWaveformBars(data, VOICE_WAVEFORM_BAR_COUNT));
        animationFrameRef.current = window.requestAnimationFrame(tick);
      };
      animationFrameRef.current = window.requestAnimationFrame(tick);
    } catch {
      // Keep animated fallback bars even if raw audio meter isn't available.
    }
  }, []);

  const start = useCallback(() => {
    if (disabled || listeningRef.current) return;
    setNotice('');
    interimRef.current = '';
    setInterimText('');
    listeningRef.current = true;
    setListening(true);

    void startAudioMeter();

    const SpeechCtor = getSpeechRecognitionConstructor();
    if (!SpeechCtor) {
      setSystemDictationFallback(true);
      setNotice('请对着输入框说话（macOS 可连按两下 Fn 开启系统听写），说完点“完成”。');
      targetInputRef?.current?.focus();
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.lang = lang;
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onresult = (event) => {
        let nextInterim = '';
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          const piece = result?.[0]?.transcript ?? '';
          if (!piece) continue;
          if (result?.isFinal) {
            onTranscriptRef.current(piece);
          } else {
            nextInterim += piece;
          }
        }
        interimRef.current = nextInterim;
        setInterimText(nextInterim);
      };

      recognition.onerror = (event) => {
        if (event.error === 'aborted') return;
        const outcome = describeSpeechError(event.error);
        setNotice(outcome.message);
        if (outcome.fallbackToSystemDictation) {
          setSystemDictationFallback(true);
          targetInputRef?.current?.focus();
          return;
        }
        stop();
      };

      recognition.onend = () => {
        if (!listeningRef.current) return;
        flushInterim();
        // If browser ended speech session naturally without switching to system dictation, end cleanly.
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
          listeningRef.current = false;
          setListening(false);
          stopAudioMeter();
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setSystemDictationFallback(true);
      setNotice('请对着输入框说话（macOS 可连按两下 Fn 开启系统听写），说完点“完成”。');
      targetInputRef?.current?.focus();
    }
  }, [disabled, flushInterim, lang, startAudioMeter, stop, stopAudioMeter, targetInputRef]);

  const toggle = useCallback(() => {
    if (listeningRef.current) {
      stop();
    } else {
      start();
    }
  }, [start, stop]);

  useEffect(() => {
    if (disabled && listeningRef.current) {
      stop();
    }
  }, [disabled, stop]);

  useEffect(() => () => {
    listeningRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore cleanup errors.
      }
      recognitionRef.current = null;
    }
    stopAudioMeter();
  }, [stopAudioMeter]);

  useEffect(() => {
    if (!shortcutEnabled || typeof window === 'undefined') return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (disabled) return;
      if (event.altKey && !event.metaKey && !event.ctrlKey && event.code === 'Space') {
        if (listeningRef.current) {
          event.preventDefault();
          stop();
          return;
        }
        if (currentValue.trim().length === 0) {
          event.preventDefault();
          start();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentValue, disabled, shortcutEnabled, start, stop]);

  return {
    listening,
    systemDictationFallback,
    interimText,
    notice,
    bars,
    toggle,
    stop,
    clearNotice: () => setNotice(''),
  };
}

export interface VoiceWaveformBarProps {
  controller: VoiceDictationController;
  className?: string;
}

export function VoiceWaveformBar({ controller, className }: VoiceWaveformBarProps) {
  if (!controller.listening && !controller.notice) return null;

  return (
    <div
      className={`sp-voice-waveform-bar ${controller.listening ? 'is-listening' : 'is-notice'} ${className ?? ''}`.trim()}
      role="status"
      aria-live="polite"
    >
      {controller.listening ? (
        <>
          <div className="sp-voice-bars" aria-hidden="true">
            {controller.bars.map((height, index) => (
              <span
                key={index}
                className="sp-voice-bar"
                style={{
                  '--sp-bar-scale': String(height),
                  '--sp-bar-index': String(index),
                } as React.CSSProperties}
              />
            ))}
          </div>
          <div className="sp-voice-transcript">
            {controller.interimText ? (
              <span className="sp-voice-interim">{controller.interimText}</span>
            ) : (
              <span className="sp-voice-hint">
                {controller.notice || '正在聆听你的游戏点子，像平时聊天一样说出来…'}
              </span>
            )}
          </div>
          <button
            type="button"
            className="sp-voice-done-btn"
            onClick={controller.stop}
          >
            <Check size={14} />
            <span>说完了</span>
          </button>
        </>
      ) : (
        <div className="sp-voice-notice-row">
          <span>{controller.notice}</span>
          <button
            type="button"
            className="sp-voice-dismiss-btn"
            onClick={controller.clearNotice}
          >
            知道了
          </button>
        </div>
      )}
    </div>
  );
}

export interface VoiceDictationButtonProps {
  controller?: VoiceDictationController;
  currentValue?: string;
  disabled?: boolean;
  shortcutEnabled?: boolean;
  inlineWaveform?: boolean;
  compact?: boolean;
  className?: string;
  targetInputRef?: RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
  onTranscript?: (segment: string) => void;
}

export function VoiceDictationButton({
  controller: externalController,
  currentValue = '',
  disabled = false,
  shortcutEnabled = false,
  inlineWaveform = false,
  compact = false,
  className,
  targetInputRef,
  onTranscript,
}: VoiceDictationButtonProps) {
  const internalController = useVoiceDictation({
    currentValue,
    disabled: disabled || Boolean(externalController),
    shortcutEnabled: shortcutEnabled && !externalController,
    targetInputRef,
    onTranscript: onTranscript ?? (() => undefined),
  });
  const controller = externalController ?? internalController;

  return (
    <div className={`sp-voice-dictation ${inlineWaveform ? 'has-inline-waveform' : ''} ${className ?? ''}`.trim()}>
      <button
        type="button"
        className={`sp-voice-trigger ${controller.listening ? 'is-listening' : ''} ${compact ? 'is-compact' : ''}`.trim()}
        disabled={disabled}
        aria-pressed={controller.listening}
        aria-label={controller.listening ? '结束语音口述' : '语音口述游戏点子'}
        title={controller.listening ? '点击结束语音口述' : '用语音口述游戏点子（输入框为空时可按 ⌥Space）'}
        onClick={controller.toggle}
      >
        {controller.listening ? (
          <Square size={13} fill="currentColor" />
        ) : (
          <Mic size={15} />
        )}
        {!compact ? <span>{controller.listening ? '听写中' : '口述'}</span> : null}
      </button>
      {inlineWaveform ? <VoiceWaveformBar controller={controller} /> : null}
    </div>
  );
}
