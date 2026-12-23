/** Bound native/media work without allowing a late result to block the UI. */
export async function withReplayTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), Math.max(1, ms)); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
