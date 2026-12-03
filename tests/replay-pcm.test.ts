import assert from "node:assert/strict";
import { decodeReplayPcm } from "../src/features/replay/pcm.ts";
const samples: Float32Array[] = [];
const context = { createBuffer(channels: number, frames: number, rate: number) {
  for (let i = 0; i < channels; i++) samples[i] = new Float32Array(frames);
  return { sampleRate: rate, numberOfChannels: channels, length: frames, getChannelData: (i: number) => samples[i] };
} } as unknown as BaseAudioContext;
const bytes = new ArrayBuffer(52), view = new DataView(bytes);
for (const [at, text] of [[0, "RIFF"], [8, "WAVE"], [12, "fmt "], [36, "data"]] as const)
  Array.from(text).forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)));
view.setUint32(4, 44, true); view.setUint32(16, 16, true);
view.setUint16(20, 1, true); view.setUint16(22, 2, true);
view.setUint32(24, 44100, true); view.setUint16(34, 16, true); view.setUint32(40, 8, true);
[-32768, 32767, 0, 16384].forEach((value, i) => view.setInt16(44 + i * 2, value, true));
const result = decodeReplayPcm(context, bytes);
assert.equal(result.sampleRate, 44100); assert.equal(result.numberOfChannels, 2);
assert.deepEqual(Array.from(samples[0]), [-1, 0]);
assert.deepEqual(Array.from(samples[1]), [32767 / 32768, .5]);
assert.throws(() => decodeReplayPcm(context, bytes.slice(0, 50)), /incomplete/);
assert.throws(() => decodeReplayPcm(context, new ArrayBuffer(4)), /incomplete/);
console.log("Replay PCM stereo samples and truncated payload checks passed.");
