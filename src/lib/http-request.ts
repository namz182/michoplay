/** Covers both the transfer and body decoding, even if a native fetch ignores abort. */
export async function requestJson(
  fetcher: typeof fetch, url: string, init: RequestInit, timeoutMs = 20_000,
): Promise<{ ok: boolean; status: number; payload: unknown }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new Error("request_timeout")); }, timeoutMs);
  });
  try {
    return await Promise.race([
      (async () => {
        const response = await fetcher(url, { ...init, signal: controller.signal });
        const payload: unknown = response.status === 204 ? null : await response.json().catch(() => null);
        return { ok: response.ok, status: response.status, payload };
      })(), deadline,
    ]);
  } finally { clearTimeout(timer!); }
}
