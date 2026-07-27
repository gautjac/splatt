import type { Lang } from "./App";

export interface GenerateResult {
  imageUrl: string;
  narration: string;
  expandedPrompt: string;
  title: string;
}

// Localized error messages for the network/stream fallbacks.
const ERR = {
  fr: {
    http: (s: number) => `Erreur ${s}`,
    empty: "Réponse vide du serveur",
    incomplete: "Réponse incomplète du serveur",
  },
  en: {
    http: (s: number) => `Error ${s}`,
    empty: "Empty response from the server",
    incomplete: "Incomplete response from the server",
  },
} as const;

// Read an NDJSON stream and return the last non-empty JSON line's payload.
// The server wraps the result as {"result": ...} or {"error": "..."}.
export async function generateWorld(prompt: string, lang: Lang): Promise<GenerateResult> {
  const e = ERR[lang];
  const res = await fetch("/api/generate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt, lang }),
  });

  if (!res.body) {
    // Fallback: non-streamed error responses (400/405/500) arrive as plain JSON.
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || e.http(res.status));
    if (data.result) return data.result as GenerateResult;
    throw new Error(e.empty);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let last: unknown = null;

  const consume = (chunk: string) => {
    buf += chunk;
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue; // heartbeat
      try {
        last = JSON.parse(t);
      } catch {
        /* partial / non-JSON, ignore */
      }
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    consume(decoder.decode(value, { stream: true }));
  }
  consume(decoder.decode());

  const payload = last as { result?: GenerateResult; error?: string } | null;
  if (!payload) throw new Error(e.empty);
  if (payload.error) throw new Error(payload.error);
  if (!payload.result) throw new Error(e.incomplete);
  return payload.result;
}

// AuraSR upscales the 1440×720 base 4× → a huge ~5760px PNG (tens of MB), and
// it rounds the height to a tile boundary (→ ~2.045:1, not a clean 2:1). Serve
// it through the Netlify Image CDN: transcode to JPEG and force an exact
// 4096×2048 (fit=fill) — a crisp, mobile-safe (≤ WebGL MAX_TEXTURE_SIZE),
// geometrically-correct 2:1 equirectangular at ~1.7 MB. Same-origin + cached.
export function imageCdn(url: string): string {
  return `/.netlify/images?url=${encodeURIComponent(url)}&fm=jpg&q=82&w=4096&h=2048&fit=fill`;
}

// Cache the panorama as a durable Blob so the world survives FAL URL expiry.
// Fetched through the Image CDN so the stored blob is the light JPEG.
export async function tryCacheImage(url: string): Promise<Blob | undefined> {
  try {
    const res = await fetch(imageCdn(url));
    if (!res.ok) return undefined;
    const blob = await res.blob();
    if (blob.size === 0) return undefined;
    return blob;
  } catch {
    return undefined;
  }
}
