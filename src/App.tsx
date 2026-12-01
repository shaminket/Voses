import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AudioLines,
  CloudRain,
  Download,
  Gauge,
  Headphones,
  Loader2,
  Music2,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Volume2,
  VolumeX,
  Wind,
} from "lucide-react";
import {
  AMBIENT_SOUNDS,
  SCRIPT_TEMPLATES,
  VOICE_STYLES,
  type AmbientSoundId,
  type ScriptTemplate,
  type VoiceStyleId,
} from "./data/asmrPresets";
import {
  startAmbientSoundscape,
  type AmbientGraphHandle,
} from "./audio/ambientEngine";
import { renderMixedWav } from "./audio/wavEncoder";
import { WaveformVisualizer } from "./components/WaveformVisualizer";
import { StudioFader } from "./components/StudioFader";

const MAX_CHARS = 4000;

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function getAmbientIcon(id: AmbientSoundId) {
  switch (id) {
    case "rain":
      return <CloudRain className="h-4 w-4" />;
    case "white-noise":
      return <AudioLines className="h-4 w-4" />;
    case "wind":
      return <Wind className="h-4 w-4" />;
    case "calm-music":
      return <Music2 className="h-4 w-4" />;
    case "none":
      return <VolumeX className="h-4 w-4" />;
  }
}

export default function App() {
  const initialTemplate = SCRIPT_TEMPLATES[0];

  // Script & Studio configuration state
  const [script, setScript] = useState<string>(initialTemplate.content);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(
    initialTemplate.id
  );
  const [voiceStyle, setVoiceStyle] = useState<VoiceStyleId>(
    initialTemplate.recommendedVoice
  );
  const [ambientId, setAmbientId] = useState<AmbientSoundId>(
    initialTemplate.recommendedAmbient
  );
  const [readingSpeed, setReadingSpeed] = useState<number>(
    initialTemplate.recommendedSpeed
  );
  const [voiceVolume, setVoiceVolume] = useState<number>(0.88);
  const [ambientVolume, setAmbientVolume] = useState<number>(0.34);

  // Playback & synthesis state
  const [isSynthesizing, setIsSynthesizing] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isVoicePlaying, setIsVoicePlaying] = useState<boolean>(false);
  const [isAmbientPreviewing, setIsAmbientPreviewing] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [synthesizedKey, setSynthesizedKey] = useState<string | null>(null);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);

  // Audio graph & DOM refs
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const voiceGainRef = useRef<GainNode | null>(null);
  const ambientGainRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const ambientHandleRef = useRef<AmbientGraphHandle | null>(null);
  const activeAmbientIdRef = useRef<AmbientSoundId>("none");
  const voiceBufferRef = useRef<AudioBuffer | null>(null);
  const voiceObjectUrlRef = useRef<string | null>(null);
  const isAmbientPreviewingRef = useRef<boolean>(false);
  const readingSpeedRef = useRef<number>(readingSpeed);

  useEffect(() => {
    isAmbientPreviewingRef.current = isAmbientPreviewing;
  }, [isAmbientPreviewing]);

  useEffect(() => {
    readingSpeedRef.current = readingSpeed;
  }, [readingSpeed]);

  const currentSynthesisKey = useMemo(
    () => `${voiceStyle}::${script.trim()}`,
    [voiceStyle, script]
  );

  const hasReadyAudio =
    synthesizedKey !== null &&
    synthesizedKey === currentSynthesisKey &&
    voiceBufferRef.current !== null;

  const isDirtySinceLastGen =
    synthesizedKey !== null && synthesizedKey !== currentSynthesisKey;

  const scriptMetrics = useMemo(() => {
    const trimmed = script.trim();
    const cleanForWords = trimmed.replace(/<[^>]+>/g, " ");
    const words = cleanForWords ? cleanForWords.split(/\s+/).filter(Boolean).length : 0;
    const chars = script.length;
    // ASMR speech averages ~105 words per minute at 1.0x speed
    const estSeconds = words > 0 ? Math.round((words / (105 * readingSpeed)) * 60) : 0;
    return { words, chars, estSeconds };
  }, [script, readingSpeed]);

  /**
   * Lazily creates and wires the Web Audio API studio mixer graph.
   */
  const ensureAudioGraph = useCallback((): AudioContext => {
    let ctx = audioCtxRef.current;
    if (!ctx) {
      const AudioContextCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      ctx = new AudioContextCtor();
      audioCtxRef.current = ctx;

      const voiceGain = ctx.createGain();
      voiceGain.gain.value = voiceVolume;
      voiceGainRef.current = voiceGain;

      const ambientGain = ctx.createGain();
      ambientGain.gain.value = 0;
      ambientGainRef.current = ambientGain;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.85;
      analyserRef.current = analyser;
      setAnalyserNode(analyser);

      voiceGain.connect(analyser);
      ambientGain.connect(analyser);
      analyser.connect(ctx.destination);

      const audioEl = new Audio();
      audioEl.preload = "auto";
      audioEl.crossOrigin = "anonymous";
      audioEl.playbackRate = readingSpeedRef.current;
      audioEl.preservesPitch = true;

      const mediaSource = ctx.createMediaElementSource(audioEl);
      mediaSource.connect(voiceGain);

      audioEl.addEventListener("timeupdate", () => {
        setCurrentTime(audioEl.currentTime);
      });

      audioEl.addEventListener("loadedmetadata", () => {
        if (Number.isFinite(audioEl.duration)) {
          setDuration(audioEl.duration);
        }
      });

      audioEl.addEventListener("ended", () => {
        setIsVoicePlaying(false);
        setCurrentTime(0);
        audioEl.currentTime = 0;
      });

      audioElRef.current = audioEl;
    }

    if (ctx.state === "suspended") {
      void ctx.resume();
    }

    return ctx;
  }, [voiceVolume]);

  /**
   * Synchronize ambient soundscape playback cleanly with voice playback & preview state.
   */
  const shouldRunAmbient =
    (isVoicePlaying || isAmbientPreviewing) && ambientId !== "none";

  useEffect(() => {
    const ctx = audioCtxRef.current;
    const ambientGain = ambientGainRef.current;
    if (!ctx || !ambientGain) return;

    const now = ctx.currentTime;

    if (!shouldRunAmbient) {
      ambientGain.gain.cancelScheduledValues(now);
      ambientGain.gain.setTargetAtTime(0.0001, now, 0.14);

      const timer = window.setTimeout(() => {
        if (!isVoicePlaying && !isAmbientPreviewingRef.current) {
          ambientHandleRef.current?.stop();
          ambientHandleRef.current = null;
          activeAmbientIdRef.current = "none";
        }
      }, 450);

      return () => window.clearTimeout(timer);
    }

    if (ctx.state === "suspended") {
      void ctx.resume();
    }

    if (activeAmbientIdRef.current !== ambientId || !ambientHandleRef.current) {
      ambientHandleRef.current?.stop();
      ambientHandleRef.current = startAmbientSoundscape(ctx, ambientId, ambientGain, now);
      activeAmbientIdRef.current = ambientId;
    }

    ambientGain.gain.cancelScheduledValues(now);
    ambientGain.gain.setTargetAtTime(Math.max(0.0001, ambientVolume), now, 0.12);
  }, [shouldRunAmbient, ambientId, ambientVolume, isVoicePlaying]);

  // Smoothly update voice volume in real time
  useEffect(() => {
    const ctx = audioCtxRef.current;
    const voiceGain = voiceGainRef.current;
    if (!ctx || !voiceGain) return;
    voiceGain.gain.setTargetAtTime(voiceVolume, ctx.currentTime, 0.04);
  }, [voiceVolume]);

  // Smoothly update pitch-preserved reading speed in real time
  useEffect(() => {
    const audioEl = audioElRef.current;
    if (!audioEl) return;
    audioEl.preservesPitch = true;
    (audioEl as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch =
      true;
    audioEl.playbackRate = readingSpeed;
  }, [readingSpeed]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      ambientHandleRef.current?.stop();
      if (audioElRef.current) {
        audioElRef.current.pause();
      }
      if (voiceObjectUrlRef.current) {
        URL.revokeObjectURL(voiceObjectUrlRef.current);
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close();
      }
    };
  }, []);

  /**
   * Calls server-side /api/tts to synthesize ASMR voice audio and caches decoded buffer + object URL.
   */
  const synthesizeVoice = useCallback(async (): Promise<AudioBuffer | null> => {
    const trimmed = script.trim();
    if (!trimmed) {
      setErrorMessage("Escribe o pega un guion antes de generar el audio.");
      return null;
    }

    if (trimmed.length > MAX_CHARS) {
      setErrorMessage(
        `El guion supera el máximo de ${MAX_CHARS} caracteres. Reduce un poco el texto.`
      );
      return null;
    }

    const ctx = ensureAudioGraph();
    setErrorMessage(null);
    setStatusMessage("Sintetizando voz en estudio...");
    setIsSynthesizing(true);

    try {
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: trimmed,
          voiceStyle,
        }),
      });

      const payload = (await response.json()) as {
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      };

      if (!response.ok || !payload.audioBase64) {
        throw new Error(
          payload.error || "No se pudo generar la voz. Inténtalo nuevamente."
        );
      }

      const bytes = base64ToUint8Array(payload.audioBase64);
      const mimeType = payload.mimeType || "audio/wav";
      const wavBlob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });

      // Decode a copy into AudioBuffer for high-precision offline mix export
      const arrayBufferCopy = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength
      ) as ArrayBuffer;
      const decodedBuffer = await ctx.decodeAudioData(arrayBufferCopy);
      voiceBufferRef.current = decodedBuffer;
      setDuration(decodedBuffer.duration);

      if (voiceObjectUrlRef.current) {
        URL.revokeObjectURL(voiceObjectUrlRef.current);
      }
      const nextUrl = URL.createObjectURL(wavBlob);
      voiceObjectUrlRef.current = nextUrl;

      const audioEl = audioElRef.current;
      if (audioEl) {
        audioEl.pause();
        audioEl.src = nextUrl;
        audioEl.currentTime = 0;
        audioEl.preservesPitch = true;
        audioEl.playbackRate = readingSpeedRef.current;
        audioEl.load();
      }

      setCurrentTime(0);
      setSynthesizedKey(`${voiceStyle}::${trimmed}`);
      setStatusMessage(null);
      return decodedBuffer;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Ocurrió un error inesperado al generar el audio.";
      setErrorMessage(msg);
      setStatusMessage(null);
      return null;
    } finally {
      setIsSynthesizing(false);
    }
  }, [ensureAudioGraph, script, voiceStyle]);

  const handlePlayPause = useCallback(async () => {
    setErrorMessage(null);
    const ctx = ensureAudioGraph();
    if (ctx.state === "suspended") {
      await ctx.resume();
    }

    const audioEl = audioElRef.current;
    if (!audioEl) return;

    if (isVoicePlaying) {
      audioEl.pause();
      setIsVoicePlaying(false);
      return;
    }

    if (!hasReadyAudio) {
      const buffer = await synthesizeVoice();
      if (!buffer) return;
    }

    try {
      audioEl.preservesPitch = true;
      audioEl.playbackRate = readingSpeedRef.current;
      await audioEl.play();
      setIsVoicePlaying(true);
    } catch {
      setErrorMessage(
        "El navegador bloqueó la reproducción automática. Pulsa reproducir una vez más."
      );
    }
  }, [ensureAudioGraph, hasReadyAudio, isVoicePlaying, synthesizeVoice]);

  const handleStop = useCallback(() => {
    const audioEl = audioElRef.current;
    if (audioEl) {
      audioEl.pause();
      audioEl.currentTime = 0;
    }
    setCurrentTime(0);
    setIsVoicePlaying(false);
  }, []);

  const handleSeek = useCallback((nextTime: number) => {
    const audioEl = audioElRef.current;
    if (!audioEl || !Number.isFinite(nextTime)) return;
    audioEl.currentTime = nextTime;
    setCurrentTime(nextTime);
  }, []);

  const handleToggleAmbientPreview = useCallback(async () => {
    if (ambientId === "none") return;
    const ctx = ensureAudioGraph();
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    setIsAmbientPreviewing((prev) => !prev);
  }, [ambientId, ensureAudioGraph]);

  const handleSelectTemplate = useCallback((template: ScriptTemplate) => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    setIsVoicePlaying(false);
    setCurrentTime(0);
    setErrorMessage(null);
    setScript(template.content);
    setActiveTemplateId(template.id);
    setVoiceStyle(template.recommendedVoice);
    setAmbientId(template.recommendedAmbient);
    setReadingSpeed(template.recommendedSpeed);
  }, []);

  const handleSelectAmbient = useCallback(
    async (id: AmbientSoundId) => {
      setAmbientId(id);
      if (id === "none") {
        setIsAmbientPreviewing(false);
        return;
      }
      // If user is already listening to ambient preview or voice, keep audio context awake
      if (isAmbientPreviewing || isVoicePlaying) {
        const ctx = ensureAudioGraph();
        if (ctx.state === "suspended") {
          await ctx.resume();
        }
      }
    },
    [ensureAudioGraph, isAmbientPreviewing, isVoicePlaying]
  );

  const handleInsertCue = useCallback((cue: string) => {
    const el = textareaRef.current;
    if (!el) {
      setScript((prev) => `${prev}${prev.endsWith(" ") || !prev ? "" : " "}${cue}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    setScript((prev) => {
      const next = prev.slice(0, start) + cue + prev.slice(end);
      return next.slice(0, MAX_CHARS);
    });
    setActiveTemplateId(null);
    requestAnimationFrame(() => {
      el.focus();
      const caret = Math.min(start + cue.length, MAX_CHARS);
      el.setSelectionRange(caret, caret);
    });
  }, []);

  const handleDownload = useCallback(async () => {
    if (isExporting || isSynthesizing) return;
    setErrorMessage(null);

    let buffer = hasReadyAudio ? voiceBufferRef.current : null;
    if (!buffer) {
      buffer = await synthesizeVoice();
      if (!buffer) return;
    }

    setIsExporting(true);
    setStatusMessage("Renderizando mezcla estéreo WAV...");

    try {
      const wavBlob = await renderMixedWav({
        voiceBuffer: buffer,
        playbackRate: readingSpeed,
        voiceVolume,
        ambientId,
        ambientVolume,
      });

      const url = URL.createObjectURL(wavBlob);
      const link = document.createElement("a");
      const ambientSlug = ambientId === "none" ? "voz" : ambientId;
      link.href = url;
      link.download = `susurro-${voiceStyle}-${ambientSlug}.wav`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setStatusMessage("Mezcla descargada en formato WAV.");
      window.setTimeout(() => setStatusMessage(null), 3200);
    } catch {
      setErrorMessage("No se pudo exportar la mezcla de audio. Inténtalo de nuevo.");
      setStatusMessage(null);
    } finally {
      setIsExporting(false);
    }
  }, [
    ambientId,
    ambientVolume,
    hasReadyAudio,
    isExporting,
    isSynthesizing,
    readingSpeed,
    synthesizeVoice,
    voiceStyle,
    voiceVolume,
  ]);

  const effectiveDuration =
    duration > 0 ? duration / readingSpeed : scriptMetrics.estSeconds;
  const effectiveCurrent = currentTime / readingSpeed;
  const progressPercent =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="min-h-screen bg-[#0B0C10] text-[#ECEAE4] flex flex-col">
      {/* Top Bar — Clean 3-Zone Contract */}
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#0B0C10]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-8 px-6 py-4">
          <a
            href="#guion"
            className="font-serif text-[26px] font-medium leading-none tracking-tight text-[#ECEAE4] whitespace-nowrap shrink-0"
          >
            Susurro
          </a>

          <nav
            aria-label="Secciones del estudio"
            className="hidden md:flex items-center gap-7 text-sm text-[#9B9994]"
          >
            <a
              href="#guion"
              className="hover:text-[#ECEAE4] transition-colors whitespace-nowrap shrink-0"
            >
              Guion
            </a>
            <a
              href="#reproductor"
              className="hover:text-[#ECEAE4] transition-colors whitespace-nowrap shrink-0"
            >
              Reproductor
            </a>
            <a
              href="#voz"
              className="hover:text-[#ECEAE4] transition-colors whitespace-nowrap shrink-0"
            >
              Estilo de voz
            </a>
            <a
              href="#ambiente"
              className="hover:text-[#ECEAE4] transition-colors whitespace-nowrap shrink-0"
            >
              Ambiente
            </a>
            <a
              href="#mezclador"
              className="hover:text-[#ECEAE4] transition-colors whitespace-nowrap shrink-0"
            >
              Mezclador
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleDownload}
              disabled={isExporting || isSynthesizing || !script.trim()}
              className="inline-flex items-center gap-2 rounded-lg border border-[#D4A574]/40 bg-[#D4A574]/10 px-4 py-2 text-xs font-medium text-[#ECEAE4] hover:bg-[#D4A574]/20 hover:border-[#D4A574]/65 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A574]"
            >
              {isExporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D4A574]" />
              ) : (
                <Download className="h-3.5 w-3.5 text-[#D4A574]" />
              )}
              <span>{isExporting ? "Exportando..." : "Descargar WAV"}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <main className="mx-auto w-full max-w-[1320px] flex-1 px-6 py-8 lg:py-10">
        {/* Quiet editorial intro */}
        <section className="mb-8 flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <h1
              className="font-serif text-3xl sm:text-4xl font-medium tracking-tight text-[#F3F1EB]"
              style={{ textWrap: "balance" }}
            >
              Estudio de grabación ASMR
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-[#9B9994] leading-relaxed">
              Escribe un guion sereno, elige un estilo vocal íntimo y mezcla el sonido ambiental en tiempo real.
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs text-[#7E7C77]">
            <Headphones className="h-3.5 w-3.5 text-[#D4A574]/80" />
            <span>Recomendado con auriculares</span>
          </div>
        </section>

        {/* Two-Column Acoustic Studio Grid */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          {/* LEFT COLUMN: Script Desk + Live Acoustic Transport */}
          <div className="lg:col-span-7 flex flex-col rounded-xl border border-white/[0.07] bg-[#12141A]">
            {/* Script Templates Header */}
            <section
              id="guion"
              className="border-b border-white/[0.07] px-6 py-5 scroll-mt-24"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-medium text-[#ECEAE4]">
                  Plantillas rápidas de guion
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    handleStop();
                    setScript("");
                    setActiveTemplateId(null);
                    setErrorMessage(null);
                  }}
                  disabled={!script}
                  className="inline-flex items-center gap-1.5 text-xs text-[#8D8B86] hover:text-[#ECEAE4] disabled:opacity-35 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Limpiar texto</span>
                </button>
              </div>

              <div
                role="group"
                aria-label="Plantillas rápidas de guion"
                className="mt-3.5 flex flex-wrap items-center gap-2"
              >
                {SCRIPT_TEMPLATES.map((template) => {
                  const isActive = activeTemplateId === template.id;
                  return (
                    <button
                      key={template.id}
                      type="button"
                      onClick={() => handleSelectTemplate(template)}
                      className={`rounded-lg px-4 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A574] ${
                        isActive
                          ? "bg-[#D4A574]/18 text-[#F5EFE6] border border-[#D4A574]/50"
                          : "bg-[#181B23] text-[#A8A59E] border border-white/[0.06] hover:text-[#ECEAE4] hover:border-white/[0.14]"
                      }`}
                    >
                      {template.label}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Script Textarea */}
            <div className="px-6 py-5">
              <label htmlFor="asmr-script" className="sr-only">
                Guion ASMR
              </label>
              <textarea
                id="asmr-script"
                ref={textareaRef}
                value={script}
                maxLength={MAX_CHARS}
                onChange={(e) => {
                  setScript(e.target.value);
                  setActiveTemplateId(null);
                  setErrorMessage(null);
                }}
                placeholder="Escribe o pega aquí tu guion ASMR... Usa puntos suspensivos (...) o saltos de línea para pausas suaves."
                className="min-h-[270px] lg:min-h-[310px] w-full resize-y bg-transparent text-[15px] leading-[1.75] text-[#ECEAE4] placeholder:text-[#63615C] focus:outline-none"
              />

              {/* Unboxed quiet metadata + gentle cue inserters */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4 text-xs text-[#8D8B86]">
                <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                  <span>{scriptMetrics.words} palabras</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {scriptMetrics.chars}/{MAX_CHARS}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>~{formatTime(scriptMetrics.estSeconds)} est.</span>
                </div>

                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => handleInsertCue("... ")}
                    className="text-xs text-[#9B9994] hover:text-[#D4A574] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    + Pausa breve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleInsertCue(" <breath> ")}
                    className="text-xs text-[#9B9994] hover:text-[#D4A574] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    + Respiración
                  </button>
                </div>
              </div>
            </div>

            {/* Playback & Live Acoustic Waveform Console */}
            <section
              id="reproductor"
              className="border-t border-white/[0.07] bg-[#0F1117] px-6 py-6 rounded-b-xl scroll-mt-24"
            >
              <WaveformVisualizer
                analyser={analyserNode}
                isActive={isVoicePlaying || isAmbientPreviewing}
                isSynthesizing={isSynthesizing}
              />

              {/* Scrubbable Progress Bar */}
              <div className="mt-4 space-y-1.5">
                <div className="relative flex items-center">
                  <div className="pointer-events-none absolute inset-x-0 h-[3px] rounded-full bg-white/[0.09]" />
                  <div
                    className="pointer-events-none absolute left-0 h-[3px] rounded-full bg-[#D4A574]"
                    style={{ width: `${progressPercent}%` }}
                  />
                  <input
                    type="range"
                    aria-label="Progreso de reproducción"
                    min={0}
                    max={duration || 1}
                    step={0.1}
                    value={Math.min(currentTime, duration || 1)}
                    disabled={!hasReadyAudio || duration <= 0}
                    onChange={(e) => handleSeek(parseFloat(e.target.value))}
                    className="studio-slider relative z-10 disabled:opacity-40"
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#8D8B86]">
                  <span>{formatTime(effectiveCurrent)}</span>
                  <span className="font-sans text-[#9B9994]">
                    {statusMessage
                      ? statusMessage
                      : isDirtySinceLastGen
                        ? "Guion o estilo modificado · Pulsa reproducir para actualizar"
                        : isVoicePlaying
                          ? "Reproduciendo sesión"
                          : hasReadyAudio
                            ? "Voz lista en memoria"
                            : "Pulsa reproducir para sintetizar"}
                  </span>
                  <span>{formatTime(effectiveDuration)}</span>
                </div>
              </div>

              {/* Error feedback */}
              {errorMessage && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-400/25 bg-red-950/25 px-3.5 py-2.5 text-xs text-red-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* Primary Transport Controls */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handlePlayPause}
                    disabled={isSynthesizing || !script.trim()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2.5 rounded-lg bg-[#D4A574] px-6 py-2.5 text-sm font-semibold text-[#121317] hover:bg-[#DFB689] active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A574]"
                  >
                    {isSynthesizing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Generando voz...</span>
                      </>
                    ) : isVoicePlaying ? (
                      <>
                        <Pause className="h-4 w-4 fill-current" />
                        <span>Pausar</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4 fill-current" />
                        <span>{hasReadyAudio && currentTime > 0 ? "Reanudar" : "Reproducir"}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleStop}
                    disabled={!hasReadyAudio && !isVoicePlaying}
                    title="Reiniciar desde el principio"
                    aria-label="Reiniciar reproducción"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/[0.08] bg-[#181B23] px-3.5 text-[#C7C4BC] hover:text-[#ECEAE4] hover:border-white/[0.18] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={isExporting || isSynthesizing || !script.trim()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-white/[0.1] bg-transparent px-4 py-2 text-xs font-medium text-[#D6D3CB] hover:border-[#D4A574]/50 hover:text-[#ECEAE4] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {isExporting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D4A574]" />
                  ) : (
                    <Download className="h-3.5 w-3.5 text-[#D4A574]" />
                  )}
                  <span>
                    {isExporting ? "Mezclando WAV..." : "Descargar audio"}
                  </span>
                </button>
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN: Acoustic Rack (Voice Style, Ambient & Independent Faders) */}
          <div className="lg:col-span-5 flex flex-col rounded-xl border border-white/[0.07] bg-[#12141A]">
            {/* Voice Style Selector */}
            <section
              id="voz"
              className="border-b border-white/[0.07] px-6 py-5 scroll-mt-24"
            >
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-medium text-[#ECEAE4]">
                  Estilo de voz
                </h2>
                <span className="text-xs text-[#7E7C77]">
                  Síntesis vocal ASMR
                </span>
              </div>

              <div
                role="radiogroup"
                aria-label="Selector de estilo de voz"
                className="mt-3.5 space-y-2"
              >
                {VOICE_STYLES.map((style) => {
                  const selected = voiceStyle === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        if (style.id !== voiceStyle) {
                          if (isVoicePlaying && audioElRef.current) {
                            audioElRef.current.pause();
                            setIsVoicePlaying(false);
                          }
                          setVoiceStyle(style.id);
                          setErrorMessage(null);
                        }
                      }}
                      className={`w-full rounded-lg border px-4 py-3 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A574] ${
                        selected
                          ? "border-[#D4A574]/55 bg-[#D4A574]/10"
                          : "border-white/[0.06] bg-[#161921] hover:border-white/[0.14]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span
                          className={`text-sm font-medium ${
                            selected ? "text-[#F5EFE6]" : "text-[#D6D3CB]"
                          }`}
                        >
                          {style.label}
                        </span>
                        <span className="text-[11px] text-[#8D8B86]">
                          {style.timbre}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#8D8B86]">
                        {style.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Ambient Soundscape Selector */}
            <section
              id="ambiente"
              className="border-b border-white/[0.07] px-6 py-5 scroll-mt-24"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-medium text-[#ECEAE4]">
                  Sonido ambiental de fondo
                </h2>
                <button
                  type="button"
                  onClick={handleToggleAmbientPreview}
                  disabled={ambientId === "none"}
                  className={`text-xs font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed ${
                    isAmbientPreviewing
                      ? "text-[#D4A574]"
                      : "text-[#9B9994] hover:text-[#ECEAE4]"
                  }`}
                >
                  {isAmbientPreviewing ? "Detener ambiente" : "Escuchar ambiente"}
                </button>
              </div>

              <div
                role="radiogroup"
                aria-label="Selector de sonido ambiental"
                className="mt-3.5 grid grid-cols-2 gap-2"
              >
                {AMBIENT_SOUNDS.map((sound) => {
                  const selected = ambientId === sound.id;
                  const spanFull = sound.id === "none";
                  return (
                    <button
                      key={sound.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => void handleSelectAmbient(sound.id)}
                      className={`flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A574] ${
                        spanFull ? "col-span-2" : ""
                      } ${
                        selected
                          ? "border-[#D4A574]/55 bg-[#D4A574]/10 text-[#F5EFE6]"
                          : "border-white/[0.06] bg-[#161921] text-[#A8A59E] hover:border-white/[0.14] hover:text-[#ECEAE4]"
                      }`}
                    >
                      <span
                        className={
                          selected ? "text-[#D4A574]" : "text-[#7E7C77]"
                        }
                      >
                        {getAmbientIcon(sound.id)}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">
                          {sound.label}
                        </div>
                        <div className="text-[11px] text-[#7E7C77] truncate">
                          {sound.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Independent Mixing Faders */}
            <section id="mezclador" className="px-6 py-5 space-y-5 scroll-mt-24">
              <h2 className="text-sm font-medium text-[#ECEAE4]">
                Controles independientes
              </h2>

              <StudioFader
                id="reading-speed"
                label="Velocidad de lectura"
                value={readingSpeed}
                min={0.65}
                max={1.35}
                step={0.05}
                displayValue={`${readingSpeed.toFixed(2)}×`}
                minLabel="Muy lenta (0.65×)"
                maxLabel="Fluida (1.35×)"
                icon={<Gauge className="h-4 w-4" />}
                onChange={setReadingSpeed}
                showReset={Math.abs(readingSpeed - 1.0) > 0.01}
                onReset={() => setReadingSpeed(1.0)}
              />

              <StudioFader
                id="voice-volume"
                label="Volumen de voz"
                value={voiceVolume}
                min={0}
                max={1}
                step={0.01}
                displayValue={`${Math.round(voiceVolume * 100)}%`}
                icon={<Volume2 className="h-4 w-4" />}
                onChange={setVoiceVolume}
              />

              <StudioFader
                id="ambient-volume"
                label="Volumen ambiental"
                value={ambientVolume}
                min={0}
                max={1}
                step={0.01}
                displayValue={
                  ambientId === "none"
                    ? "0%"
                    : `${Math.round(ambientVolume * 100)}%`
                }
                icon={getAmbientIcon(ambientId)}
                disabled={ambientId === "none"}
                onChange={setAmbientVolume}
              />
            </section>
          </div>
        </div>
      </main>

      {/* Quiet Studio Footer */}
      <footer className="border-t border-white/[0.06] py-5">
        <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-4 px-6 text-xs text-[#6F6D68]">
          <span>Susurro · Estudio ASMR</span>
          <span>
            La descarga WAV combina la voz a la velocidad elegida con el sonido ambiental activo.
          </span>
        </div>
      </footer>
    </div>
  );
}
