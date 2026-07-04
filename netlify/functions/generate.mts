import type { Config } from "@netlify/functions";
import { forcedToolJSON, ndjsonStream, FAST } from "./lib/anthropic.ts";

// -------- Prompt expansion + narration via Claude (FAST) --------

type Lang = "fr" | "en";

interface Expanded {
  title: string;
  expandedPrompt: string;
  narration: string;
}

const EXPAND_SYSTEM_FR = `Tu es un concepteur d'environnements 360° pour un planétarium immersif. On te donne une courte description d'un lieu, et tu produis trois choses :

1. "title" : un titre court et évocateur du lieu, en français (2 à 5 mots, sans guillemets).

2. "expandedPrompt" : une consigne d'image DÉTAILLÉE, EN ANGLAIS, pour générer un panorama 360°×180° ÉQUIRECTANGULAIRE. Cette consigne est CRITIQUE et doit TOUJOURS contenir ces contraintes techniques, intégrées naturellement :
   - "equirectangular 360x180 panorama", "full spherical panorama", "VR 360 environment map"
   - "seamless left and right edges that wrap perfectly", "no seam", "continuous horizontal wrap"
   - "a single natural continuous horizon line across the middle"
   - "no people in the foreground, no large figures front and center"
   - "immersive, photographic, highly detailed, natural lighting, wide dynamic range"
   Développe l'ambiance, la lumière, les matières, la météo, l'heure, les couleurs, la profondeur — riche et cinématographique. Décris une scène cohérente sur 360 degrés. Évite tout texte ou watermark dans l'image.

3. "narration" : UN SEUL paragraphe évocateur EN FRANÇAIS (3 à 5 phrases) qui plante le décor comme si on s'y tenait déjà, à la deuxième personne ("tu"). Sensoriel, poétique mais sobre, à la manière d'un cinéaste québécois. Pas de listes, pas de titres.`;

const EXPAND_SYSTEM_EN = `You are a 360° environment designer for an immersive planetarium. You are given a short description of a place, and you produce three things:

1. "title": a short, evocative title for the place, in English (2 to 5 words, no quotation marks).

2. "expandedPrompt": a DETAILED image instruction, IN ENGLISH, to generate a 360°×180° EQUIRECTANGULAR panorama. This instruction is CRITICAL and must ALWAYS contain these technical constraints, woven in naturally:
   - "equirectangular 360x180 panorama", "full spherical panorama", "VR 360 environment map"
   - "seamless left and right edges that wrap perfectly", "no seam", "continuous horizontal wrap"
   - "a single natural continuous horizon line across the middle"
   - "no people in the foreground, no large figures front and center"
   - "immersive, photographic, highly detailed, natural lighting, wide dynamic range"
   Develop the mood, the light, the materials, the weather, the time of day, the colours, the depth — rich and cinematic. Describe a scene coherent across all 360 degrees. Avoid any text or watermark in the image.

3. "narration": ONE evocative paragraph IN ENGLISH (3 to 5 sentences) that sets the scene as if you were already standing in it, in the second person ("you"). Sensory, poetic yet restrained, in the manner of a Québécois filmmaker. No lists, no headings.`;

const schemaFR = {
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

const schemaEN = {
  type: "object" as const,
  properties: {
    title: { type: "string", description: "Short, evocative title for the place, in English." },
    expandedPrompt: {
      type: "string",
      description:
        "Detailed image instruction IN ENGLISH for a 360x180 equirectangular panorama, with all the technical constraints.",
    },
    narration: {
      type: "string",
      description: "An evocative paragraph in English, in the second person.",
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

  let body: { prompt?: string; lang?: Lang };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), { status: 400 });
  }
  const prompt = (body.prompt ?? "").trim();
  if (!prompt) {
    return new Response(JSON.stringify({ error: "prompt requis" }), { status: 400 });
  }
  const lang: Lang = body.lang === "en" ? "en" : "fr";

  const userContent =
    lang === "en"
      ? `Place requested by Jac: “${prompt}”\n\nProduce the title, the equirectangular image instruction and the narration.`
      : `Lieu demandé par Jac : « ${prompt} »\n\nProduis le titre, la consigne d'image équirectangulaire et la narration.`;

  // Slow (Claude + FAL image, ~10–40s) → keep the connection alive with ndjson heartbeats.
  return ndjsonStream(async () => {
    const expanded = await forcedToolJSON<Expanded>({
      model: FAST,
      system: lang === "en" ? EXPAND_SYSTEM_EN : EXPAND_SYSTEM_FR,
      messages: [
        {
          role: "user",
          content: userContent,
        },
      ],
      toolName: "composer_environnement",
      toolDescription:
        lang === "en"
          ? "Return the title, the 360 equirectangular image instruction and the narration in English."
          : "Renvoie le titre, la consigne d'image équirectangulaire 360 et la narration en français.",
      schema: lang === "en" ? schemaEN : schemaFR,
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
