import type { AmbientSoundId } from "../data/asmrPresets";

export interface AmbientGraphHandle {
  stop: () => void;
}

/**
 * Generates a deterministic pseudo-random generator so live and offline renders stay consistent.
 */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

/**
 * Creates a seamless looping stereo buffer with crossfaded edges to avoid any loop seam click.
 */
function createSeamlessNoiseBuffer(
  ctx: BaseAudioContext,
  durationSec: number,
  color: "white" | "pink" | "brown" | "velvet",
  seed: number
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const fadeSamples = Math.floor(sampleRate * 0.6);
  const totalGen = length + fadeSamples;
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const rng = createRng(seed);

  for (let ch = 0; ch < 2; ch++) {
    const raw = new Float32Array(totalGen);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    let lastBrown = 0;

    for (let i = 0; i < totalGen; i++) {
      const white = rng() * 2 - 1;

      if (color === "white") {
        raw[i] = white * 0.38;
      } else if (color === "pink" || color === "velvet") {
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;
        raw[i] = color === "velvet" ? pink * 0.72 + white * 0.12 : pink;
      } else {
        lastBrown = (lastBrown + 0.02 * white) / 1.02;
        raw[i] = lastBrown * 3.1;
      }
    }

    const out = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      if (i < fadeSamples) {
        const t = i / fadeSamples;
        const fadeIn = Math.sin(t * Math.PI * 0.5);
        const fadeOut = Math.cos(t * Math.PI * 0.5);
        out[i] = raw[i] * fadeIn + raw[length + i] * fadeOut;
      } else {
        out[i] = raw[i];
      }
    }
  }

  return buffer;
}

/**
 * Generates a delicate raindrop patter stereo loop for organic rain texture.
 */
function createRaindropBuffer(ctx: BaseAudioContext, durationSec: number): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const rng = createRng(98173);

  const dropCount = Math.floor(durationSec * 16);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  for (let d = 0; d < dropCount; d++) {
    const start = Math.floor(rng() * (length - 1200));
    const pan = rng();
    const amp = 0.04 + rng() * 0.09;
    const freq = 950 + rng() * 2400;
    const decay = 0.008 + rng() * 0.018;
    const dropLen = Math.min(Math.floor(sampleRate * decay * 4.5), length - start);

    const gainL = Math.cos(pan * Math.PI * 0.5) * amp;
    const gainR = Math.sin(pan * Math.PI * 0.5) * amp;

    for (let i = 0; i < dropLen; i++) {
      const t = i / sampleRate;
      const env = Math.exp(-t / decay) * (1 - Math.exp(-t / 0.0012));
      const sample = (Math.sin(2 * Math.PI * freq * t) * 0.65 + (rng() * 2 - 1) * 0.35) * env;
      left[start + i] += sample * gainL;
      right[start + i] += sample * gainR;
    }
  }

  return buffer;
}

/**
 * Generates a lush stereo reverb impulse response for calm ambient music.
 */
function createSoftReverbImpulse(ctx: BaseAudioContext, durationSec: number): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const impulse = ctx.createBuffer(2, length, sampleRate);
  const rng = createRng(44109);

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const progress = i / length;
      const decay = Math.pow(1 - progress, 2.8);
      const white = rng() * 2 - 1;
      lp = lp * 0.82 + white * 0.18;
      data[i] = lp * decay;
    }
  }

  return impulse;
}

/**
 * Builds and starts a procedural ambient soundscape connected to `destination`.
 * Works identically on both live AudioContext and OfflineAudioContext.
 */
export function startAmbientSoundscape(
  ctx: BaseAudioContext,
  soundId: AmbientSoundId,
  destination: AudioNode,
  startTime = 0
): AmbientGraphHandle {
  if (soundId === "none") {
    return { stop: () => {} };
  }

  const stopFns: Array<() => void> = [];
  const startAt = Math.max(ctx.currentTime, startTime);

  if (soundId === "rain") {
    // Warm steady rain bed
    const bedSource = ctx.createBufferSource();
    bedSource.buffer = createSeamlessNoiseBuffer(ctx, 12, "pink", 104729);
    bedSource.loop = true;

    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 160;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1550;
    lp.Q.value = 0.55;

    const bedGain = ctx.createGain();
    bedGain.gain.value = 0.62;

    // Gentle rain ebb-and-flow LFO
    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = 0.08;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 260;
    lfo.connect(lfoGain);
    lfoGain.connect(lp.frequency);

    bedSource.connect(hp);
    hp.connect(lp);
    lp.connect(bedGain);
    bedGain.connect(destination);

    // Subtle raindrop detail layer
    const dropSource = ctx.createBufferSource();
    dropSource.buffer = createRaindropBuffer(ctx, 10);
    dropSource.loop = true;

    const dropFilter = ctx.createBiquadFilter();
    dropFilter.type = "bandpass";
    dropFilter.frequency.value = 2100;
    dropFilter.Q.value = 0.7;

    const dropGain = ctx.createGain();
    dropGain.gain.value = 0.55;

    dropSource.connect(dropFilter);
    dropFilter.connect(dropGain);
    dropGain.connect(destination);

    bedSource.start(startAt);
    dropSource.start(startAt);
    lfo.start(startAt);

    stopFns.push(() => {
      try {
        bedSource.stop();
        dropSource.stop();
        lfo.stop();
      } catch {
        // Already stopped
      }
      bedGain.disconnect();
      dropGain.disconnect();
    });
  } else if (soundId === "white-noise") {
    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = createSeamlessNoiseBuffer(ctx, 10, "velvet", 224737);
    noiseSource.loop = true;

    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 65;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 4600;
    lp.Q.value = 0.5;

    const shelf = ctx.createBiquadFilter();
    shelf.type = "highshelf";
    shelf.frequency.value = 2600;
    shelf.gain.value = -5;

    const outGain = ctx.createGain();
    outGain.gain.value = 0.42;

    noiseSource.connect(hp);
    hp.connect(lp);
    lp.connect(shelf);
    shelf.connect(outGain);
    outGain.connect(destination);

    noiseSource.start(startAt);
    stopFns.push(() => {
      try {
        noiseSource.stop();
      } catch {
        // Already stopped
      }
      outGain.disconnect();
    });
  } else if (soundId === "wind") {
    const windNoise = ctx.createBufferSource();
    windNoise.buffer = createSeamlessNoiseBuffer(ctx, 14, "brown", 319993);
    windNoise.loop = true;

    const midNoise = ctx.createBufferSource();
    midNoise.buffer = createSeamlessNoiseBuffer(ctx, 14, "pink", 611953);
    midNoise.loop = true;

    // Deep low breeze
    const lowLp = ctx.createBiquadFilter();
    lowLp.type = "lowpass";
    lowLp.frequency.value = 185;
    const lowGain = ctx.createGain();
    lowGain.gain.value = 0.5;

    windNoise.connect(lowLp);
    lowLp.connect(lowGain);
    lowGain.connect(destination);

    // Sweeping nocturnal gusts
    const bp1 = ctx.createBiquadFilter();
    bp1.type = "bandpass";
    bp1.frequency.value = 310;
    bp1.Q.value = 2.4;

    const lfo1 = ctx.createOscillator();
    lfo1.type = "sine";
    lfo1.frequency.value = 0.065;
    const lfo1Gain = ctx.createGain();
    lfo1Gain.gain.value = 140;
    lfo1.connect(lfo1Gain);
    lfo1Gain.connect(bp1.frequency);

    const gustGain = ctx.createGain();
    gustGain.gain.value = 0.46;

    const ampLfo = ctx.createOscillator();
    ampLfo.type = "sine";
    ampLfo.frequency.value = 0.048;
    const ampLfoGain = ctx.createGain();
    ampLfoGain.gain.value = 0.16;
    ampLfo.connect(ampLfoGain);
    ampLfoGain.connect(gustGain.gain);

    midNoise.connect(bp1);
    bp1.connect(gustGain);
    gustGain.connect(destination);

    windNoise.start(startAt);
    midNoise.start(startAt);
    lfo1.start(startAt);
    ampLfo.start(startAt);

    stopFns.push(() => {
      try {
        windNoise.stop();
        midNoise.stop();
        lfo1.stop();
        ampLfo.stop();
      } catch {
        // Already stopped
      }
      lowGain.disconnect();
      gustGain.disconnect();
    });
  } else if (soundId === "calm-music") {
    // Lush warm Dmaj9 ambient breathing sound bath
    const masterPad = ctx.createGain();
    masterPad.gain.value = 0.48;

    const warmthLp = ctx.createBiquadFilter();
    warmthLp.type = "lowpass";
    warmthLp.frequency.value = 780;
    warmthLp.Q.value = 0.5;

    const convolver = ctx.createConvolver();
    convolver.buffer = createSoftReverbImpulse(ctx, 3.6);

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.45;
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.72;

    masterPad.connect(warmthLp);
    warmthLp.connect(dryGain);
    warmthLp.connect(convolver);
    convolver.connect(wetGain);
    dryGain.connect(destination);
    wetGain.connect(destination);

    const voices: Array<{
      freq: number;
      detune: number;
      type: OscillatorType;
      level: number;
      lfoRate: number;
      pan: number;
    }> = [
      { freq: 73.42, detune: -3, type: "sine", level: 0.24, lfoRate: 0.035, pan: -0.15 }, // D2
      { freq: 110.0, detune: 2, type: "sine", level: 0.2, lfoRate: 0.047, pan: 0.15 }, // A2
      { freq: 146.83, detune: -4, type: "triangle", level: 0.13, lfoRate: 0.061, pan: -0.35 }, // D3
      { freq: 185.0, detune: 3, type: "sine", level: 0.14, lfoRate: 0.053, pan: 0.35 }, // F#3
      { freq: 220.0, detune: -2, type: "sine", level: 0.11, lfoRate: 0.072, pan: -0.25 }, // A3
      { freq: 277.18, detune: 4, type: "sine", level: 0.07, lfoRate: 0.041, pan: 0.4 }, // C#4
      { freq: 329.63, detune: -3, type: "sine", level: 0.055, lfoRate: 0.058, pan: -0.45 }, // E4
    ];

    const oscs: OscillatorNode[] = [];
    for (const v of voices) {
      const osc = ctx.createOscillator();
      osc.type = v.type;
      osc.frequency.value = v.freq;
      osc.detune.value = v.detune;

      const voiceGain = ctx.createGain();
      voiceGain.gain.value = v.level * 0.65;

      const breathLfo = ctx.createOscillator();
      breathLfo.type = "sine";
      breathLfo.frequency.value = v.lfoRate;

      const breathDepth = ctx.createGain();
      breathDepth.gain.value = v.level * 0.35;

      breathLfo.connect(breathDepth);
      breathDepth.connect(voiceGain.gain);

      if (typeof ctx.createStereoPanner === "function") {
        const panner = ctx.createStereoPanner();
        panner.pan.value = v.pan;
        osc.connect(voiceGain);
        voiceGain.connect(panner);
        panner.connect(masterPad);
      } else {
        osc.connect(voiceGain);
        voiceGain.connect(masterPad);
      }

      osc.start(startAt);
      breathLfo.start(startAt);
      oscs.push(osc, breathLfo);
    }

    stopFns.push(() => {
      for (const osc of oscs) {
        try {
          osc.stop();
        } catch {
          // Already stopped
        }
      }
      dryGain.disconnect();
      wetGain.disconnect();
    });
  }

  return {
    stop: () => {
      for (const fn of stopFns) fn();
    },
  };
}
