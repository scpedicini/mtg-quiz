/**
 * Load and decode an image, failing on error, abort or timeout.
 * @param url - Image URL.
 * @param timeoutMs - Give up after this long.
 * @param signal - Optional external abort (e.g. the round was abandoned).
 * @returns The decoded image.
 */
export function loadImage(url: string, timeoutMs: number, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Image load aborted", "AbortError"));
      return;
    }
    const img = new Image();
    // Scryfall's CDN sends CORS headers; anonymous mode keeps the canvas readable.
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (error) {
        img.removeAttribute("src");
        reject(error);
      } else {
        resolve(img);
      }
    };
    const onAbort = () => finish(new DOMException("Image load aborted", "AbortError"));
    const timer = setTimeout(() => finish(new Error(`Timed out loading ${url}`)), timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    img.onerror = () => finish(new Error(`Failed to load ${url}`));
    img.src = url;
    img.decode().then(
      () => finish(),
      () => finish(new Error(`Failed to decode ${url}`)),
    );
  });
}
