import type { Config } from "@netlify/functions";
import { forcedToolJSON, ndjsonStream, FAST } from "./lib/anthropic.ts";

// -------- Prompt expansion + narration via Claude (FAST) --------

interface Expanded {
  title: string;
  expandedPrompt: string;
  narration: string;
}

const EXPAND_SYSTEM = `Tu es un concepteur d'environnements 360° pour un planétarium immersif. On te donne une courte description d'un lieu, et tu produis trois choses :

1. "title" : un titre court et évocateur du lieu, en français (2 à 5 mots, sans guillemets).

2. "expandedPrompt" : une consigne d'image DÉTAILLÉE, EN ANGLAIS, pour générer un panorama 360°×180° ÉQUIRECTANGULAIRE. Cette consigne est CRITIQUE et doit TOUJOURS contenir ces contraintes techniques, intégrées naturellement :
   - "equirectangular 360x180 panorama", "full spherical panorama", "VR 360 environment map"
   - "seamless left and right edges that wrap perfectly", "no seam", "continuous horizontal wrap"
   - "a single natural continuous horizon line across the middle"
   - "no people in the foreground, no large figures front and center"
   - "immersive, photographic, highly detailed, natural lighting, wide dynamic range"
   Développe l'ambiance, la lumière, les matières, la météo, l'heure, les couleurs, la profondeur — riche et cinématographique. Décris une scène cohérente sur 360 degrés. Évite tout texte ou watermark dans l'image.

3. "narration" : UN SEUL paragraphe évocateur EN FRANÇAIS (3 à 5 phrases) qui plante le décor comme si on s'y tenait déjà, à la deuxième personne ("tu"). Sensoriel, poétique mais sobre, à la manière d'un cinéaste québécois. Pas de listes, pas de titres.`;

const schema = {
  type: "object" as const,
  properties: {
    title: { type: "string", description: "Titre court et évocateur du lieu, en français." },
    expandedPrompt: {
      type: "string",
      description:
        "Consigne d'image détaillée EN ANGLAIS pour un panorama équirectangulaire 360x180, avec toutes les contraintes techniques.",
    },
    narration: {
      type: "string",
      description: "Un paragraphe évocateur en français, à la deuxième personne.",
    },
  },
  required: ["title", "expandedPrompt", "narration"],
};

// -------- FAL flux/dev image generation --------

async function generatePanorama(prompt: string): Promise<string> {
  const key = process.env.FAL_API_KEY;
  if (!key) throw new Error("Server missing FAL_API_KEY");

  const sizes = [
    { width: 1024, height: 512 }, // preferred 2:1 equirectangular
    { width: 1216, height: 640 },
    { width: 1024, height: 576 },
  ];

  let lastErr = "";
  for (const image_size of sizes) {
    const res = await fetch("https://fal.run/fal-ai/flux/dev", {
      method: "POST",
      headers: {
        Authorization: `Key ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        prompt,
        image_size,
        num_inference_steps: 28,
        guidance_scale: 3.5,
        num_images: 1,
        enable_safety_checker: false,
      }),
    });

    if (!res.ok) {
      lastErr = `FAL ${res.status}: ${await res.text()}`;
      // Only retry with a different size on a 4xx that looks size-related.
      if (res.status >= 400 && res.status < 500) continue;
      throw new Error(lastErr);
    }

    const data = (await res.json()) as { images?: { url?: string }[] };
    const url = data?.images?.[0]?.url;
    if (!url) {
      lastErr = "FAL returned no image URL";
      continue;
    }
    return url;
  }
  throw new Error(lastErr || "FAL image generation failed");
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  let body: { prompt?: string };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), { status: 400 });
  }
  const prompt = (body.prompt ?? "").trim();
  if (!prompt) {
    return new Response(JSON.stringify({ error: "prompt requis" }), { status: 400 });
  }

  // Slow (Claude + FAL image, ~10–40s) → keep the connection alive with ndjson heartbeats.
  return ndjsonStream(async () => {
    const expanded = await forcedToolJSON<Expanded>({
      model: FAST,
      system: EXPAND_SYSTEM,
      messages: [
        {
          role: "user",
          content: `Lieu demandé par Jac : « ${prompt} »\n\nProduis le titre, la consigne d'image équirectangulaire et la narration.`,
        },
      ],
      toolName: "composer_environnement",
      toolDescription:
        "Renvoie le titre, la consigne d'image équirectangulaire 360 et la narration en français.",
      schema,
      maxTokens: 900,
    });

    const imageUrl = await generatePanorama(expanded.expandedPrompt);

    return {
      imageUrl,
      narration: expanded.narration,
      expandedPrompt: expanded.expandedPrompt,
      title: expanded.title,
    };
  });
}

export const config: Config = { path: "/api/generate" };
