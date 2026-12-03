/** Native Replay excerpts are PCM WAV, so no browser codec support is required. */
export function decodeReplayPcm(context: BaseAudioContext, bytes: ArrayBuffer): AudioBuffer {
  const view = new DataView(bytes);
  const tag = (at: number) => String.fromCharCode(...new Uint8Array(bytes, at, 4));
  if (bytes.byteLength < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE")
    throw new Error("The local audio excerpt is incomplete. Try Replay again.");
  let channels = 0, rate = 0, bits = 0, format = 0, dataAt = 0, length = 0;
  for (let at = 12; at + 8 <= bytes.byteLength;) {
    const size = view.getUint32(at + 4, true), end = at + 8 + size;
    if (end > bytes.byteLength) throw new Error("The local audio excerpt is incomplete.");
    if (tag(at) === "fmt " && size >= 16) {
      format = view.getUint16(at + 8, true);
      channels = view.getUint16(at + 10, true);
      rate = view.getUint32(at + 12, true);
      bits = view.getUint16(at + 22, true);
    }
    if (tag(at) === "data") { dataAt = at + 8; length = size; }
    at = end + (size % 2);
  }
  if (format !== 1 || bits !== 16 || channels < 1 || channels > 2 || rate < 8000 || rate > 96000 || !length)
    throw new Error("The local audio excerpt has an unsupported PCM format.");
  const frames = Math.floor(length / (channels * 2));
  const buffer = context.createBuffer(channels, frames, rate);
  for (let channel = 0; channel < channels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let frame = 0; frame < frames; frame++)
      samples[frame] = view.getInt16(dataAt + (frame * channels + channel) * 2, true) / 32768;
  }
  return buffer;
}
