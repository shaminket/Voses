import { useEffect, useRef } from "react";

interface WaveformVisualizerProps {
  analyser: AnalyserNode | null;
  isActive: boolean;
  isSynthesizing: boolean;
}

export function WaveformVisualizer({
  analyser,
  isActive,
  isSynthesizing,
}: WaveformVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let rafId = 0;
    let phase = 0;
    const bufferLength = analyser ? analyser.fftSize : 256;
    const dataArray = new Uint8Array(bufferLength);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const width = rect.width;
      const height = rect.height;
      const midY = height / 2;

      ctx.clearRect(0, 0, width, height);

      // Subtle center acoustic reference line
      ctx.strokeStyle = "rgba(236, 234, 228, 0.06)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();

      phase += isSynthesizing ? 0.045 : 0.018;

      if (analyser && isActive && !prefersReducedMotion) {
        analyser.getByteTimeDomainData(dataArray);

        // Compute gentle RMS energy for soft glow intensity
        let sumSq = 0;
        for (let i = 0; i < bufferLength; i++) {
          const normalized = (dataArray[i] - 128) / 128;
          sumSq += normalized * normalized;
        }
        const rms = Math.sqrt(sumSq / bufferLength);
        const boost = Math.min(2.6, 1.15 + rms * 2.5);

        // Secondary soft shadow wave
        ctx.strokeStyle = "rgba(212, 165, 116, 0.22)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        const step = Math.max(1, Math.floor(bufferLength / 140));
        const points = Math.floor(bufferLength / step);
        for (let p = 0; p < points; p++) {
          const idx = p * step;
          const x = (p / (points - 1)) * width;
          const edgeFade = Math.sin((p / (points - 1)) * Math.PI);
          const v = ((dataArray[idx] - 128) / 128) * boost * edgeFade;
          const y = midY + v * (height * 0.42);
          if (p === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        // Primary crisp acoustic wave
        const gradient = ctx.createLinearGradient(0, 0, width, 0);
        gradient.addColorStop(0, "rgba(212, 165, 116, 0.12)");
        gradient.addColorStop(0.2, "rgba(212, 165, 116, 0.85)");
        gradient.addColorStop(0.5, "rgba(236, 234, 228, 0.92)");
        gradient.addColorStop(0.8, "rgba(212, 165, 116, 0.85)");
        gradient.addColorStop(1, "rgba(212, 165, 116, 0.12)");

        ctx.strokeStyle = gradient;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let p = 0; p < points; p++) {
          const idx = p * step;
          const x = (p / (points - 1)) * width;
          const edgeFade = Math.sin((p / (points - 1)) * Math.PI);
          const v = ((dataArray[idx] - 128) / 128) * boost * edgeFade;
          const y = midY + v * (height * 0.36);
          if (p === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else {
        // Serene resting / synthesizing wave
        const amp = prefersReducedMotion ? 0 : isSynthesizing ? height * 0.14 : height * 0.045;
        const gradient = ctx.createLinearGradient(0, 0, width, 0);
        gradient.addColorStop(0, "rgba(212, 165, 116, 0.05)");
        gradient.addColorStop(
          0.5,
          isSynthesizing ? "rgba(212, 165, 116, 0.72)" : "rgba(212, 165, 116, 0.34)"
        );
        gradient.addColorStop(1, "rgba(212, 165, 116, 0.05)");

        ctx.strokeStyle = gradient;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        const segments = 96;
        for (let i = 0; i <= segments; i++) {
          const t = i / segments;
          const x = t * width;
          const env = Math.sin(t * Math.PI);
          const wave =
            Math.sin(t * Math.PI * (isSynthesizing ? 6 : 3) + phase) * 0.7 +
            Math.sin(t * Math.PI * 5 - phase * 0.7) * 0.3;
          const y = midY + wave * amp * env;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      if (!prefersReducedMotion) {
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [analyser, isActive, isSynthesizing]);

  return (
    <div className="relative h-20 w-full overflow-hidden rounded-lg bg-[#0E1015] border border-white/[0.06]">
      <canvas
        ref={canvasRef}
        className="block h-full w-full"
        aria-hidden="true"
      />
    </div>
  );
}
