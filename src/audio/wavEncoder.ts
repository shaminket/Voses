import type { AmbientSoundId } from "../data/asmrPresets";
import { startAmbientSoundscape } from "./ambientEngine";

/**
 * Simple Hann-windowed Overlap-Add (OLA) time-stretcher to preserve natural vocal pitch
 * when exporting audio at custom reading speeds.
 */
function timeStretchBuffer(
  ctx: BaseAudioContext,
  input: AudioBuffer,
  rate: number
): AudioBuffer {
  if (Math.abs(rate - 1) < 0.015) {
    return input;
  }

  const channels = input.numberOfChannels;
  const sampleRate = input.sampleRate;
  const outLength = Math.max(1, Math.round(input.length / rate));
  const output = ctx.createBuffer(channels, outLength, sampleRate);

  const windowSize = 2048;
  const hopOut = windowSize / 4; // 512
  const hopIn = hopOut * rate;

  const hann = new Float32Array(windowSize);
  for (let i = 0; i < windowSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (windowSize - 1)));
  }

  for (let ch = 0; ch < channels; ch++) {
    const inData = input.getChannelData(ch);
    const outData = output.getChannelData(ch);
    const norm = new Float32Array(outLength);

    let inPos = 0;
    let outPos = 0;

    while (outPos + windowSize < outLength && inPos + windowSize < inData.length) {
      const inIdx = Math.floor(inPos);
      for (let i = 0; i < windowSize; i++) {
        const w = hann[i];
        outData[outPos + i] += inData[inIdx + i] * w;
        norm[outPos + i] += w;
      }
      inPos += hopIn;
      outPos += hopOut;
    }

    for (let i = 0; i < outLength; i++) {
      if (norm[i] > 1e-4) {
        outData[i] /= norm[i];
      }
    }
  }

  return output;
}

/**
 * Encodes a stereo/mono AudioBuffer to a 16-bit PCM WAV Blob with gentle soft clipping protection.
 */
export function encodeAudioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;
  const totalSize = 44 + dataSize;

  const arrayBuffer = new ArrayBuffer(totalSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 16-bit
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  const channelData: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channelData.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      // Gentle soft limiter to keep mixed audio silky without digital clipping
      const raw = channelData[ch][i];
      const limited = Math.abs(raw) > 0.92 ? Math.tanh(raw) : raw;
      const clamped = Math.max(-1, Math.min(1, limited));
      const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      view.setInt16(offset, Math.round(int16), true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

export interface MixRenderOptions {
  voiceBuffer: AudioBuffer;
  playbackRate: number;
  voiceVolume: number;
  ambientId: AmbientSoundId;
  ambientVolume: number;
}

/**
 * Renders the full ASMR studio mix (voice + ambient background with smooth fade in/out)
 * into a downloadable stereo 44.1kHz WAV file.
 */
export async function renderMixedWav(options: MixRenderOptions): Promise<Blob> {
  const sampleRate = 44100;
  const hasAmbient = options.ambientId !== "none" && options.ambientVolume > 0.005;
  const leadIn = hasAmbient ? 0.9 : 0.15;
  const tailOut = hasAmbient ? 2.4 : 0.4;

  const tempCtx = new OfflineAudioContext(2, sampleRate, sampleRate);
  const stretchedVoice = timeStretchBuffer(tempCtx, options.voiceBuffer, options.playbackRate);
  const totalDuration = leadIn + stretchedVoice.duration + tailOut;
  const totalSamples = Math.ceil(totalDuration * sampleRate);

  const offlineCtx = new OfflineAudioContext(2, totalSamples, sampleRate);

  // Voice path
  const voiceSource = offlineCtx.createBufferSource();
  voiceSource.buffer = stretchedVoice;
  const voiceGain = offlineCtx.createGain();
  voiceGain.gain.setValueAtTime(options.voiceVolume, 0);
  voiceSource.connect(voiceGain);
  voiceGain.connect(offlineCtx.destination);
  voiceSource.start(leadIn);

  // Ambient path with smooth studio fade-in and fade-out
  if (hasAmbient) {
    const ambientGain = offlineCtx.createGain();
    ambientGain.gain.setValueAtTime(0.0001, 0);
    ambientGain.gain.linearRampToValueAtTime(options.ambientVolume, Math.min(1.4, totalDuration * 0.25));
    const fadeOutStart = Math.max(leadIn, totalDuration - tailOut);
    ambientGain.gain.setValueAtTime(options.ambientVolume, fadeOutStart);
    ambientGain.gain.linearRampToValueAtTime(0.0001, totalDuration);

    ambientGain.connect(offlineCtx.destination);
    startAmbientSoundscape(offlineCtx, options.ambientId, ambientGain, 0);
  }

  const rendered = await offlineCtx.startRendering();
  return encodeAudioBufferToWav(rendered);
}
