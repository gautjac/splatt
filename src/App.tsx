import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { db, type World } from "./db";
import { generateWorld, tryCacheImage, imageCdn } from "./api";
import PanoViewer from "./components/PanoViewer";
import Onboarding from "./components/Onboarding";

export type Lang = "fr" | "en";

const IDEAS: Record<Lang, string[]> = {
  fr: [
    "une forêt boréale sous les aurores",
    "un souk marocain à midi",
    "une station spatiale en orbite basse",
    "un lac gelé au crépuscule",
    "une cathédrale engloutie",
    "un désert de dunes rouges, nuit étoilée",
    "un café parisien sous la pluie",
    "une serre tropicale abandonnée",
  ],
  en: [
    "a boreal forest under the northern lights",
    "a Moroccan souk at noon",
    "a space station in low orbit",
    "a frozen lake at dusk",
    "a sunken cathedral",
    "a desert of red dunes, starry night",
    "a Paris café in the rain",
    "an abandoned tropical greenhouse",
  ],
};

const LABELS = {
  fr: {
    subtitle: "observatoire d'environnements",
    help: "Aide",
    heroLead: "Décris un lieu.",
    heroAccent: "Tiens-toi dedans.",
    heroBody:
      "Écris quelques mots. Splatt génère un panorama 360° et te place en son centre — glisse pour regarder tout autour.",
    placeholder: "ex. une forêt boréale sous les aurores…",
    generate: "Générer",
    genHint: "génération ~20–50 s · reste dans l'onglet",
    worlds: "Tes mondes",
    emptyWorlds: "Aucun monde pour l'instant. Génère ton premier environnement ci-dessus.",
    enterWorld: "entrer ◉",
    delete: "Supprimer",
    footer: "Splatt · panorama génératif · local-first · pour Jac",
    errorNet: "Erreur réseau",
    errorImg: "Impossible de charger cette image.",
    back: "Observatoire",
    standingIn: "Tu te tiens dans",
    projecting: "Projection…",
    hideNarration: "Masquer la narration",
    showNarration: "Afficher la narration",
    gyroOn: "Gyroscope ●",
    gyroOff: "Gyroscope",
    lookHint: "glisse pour regarder · molette pour zoomer",
    loading: [
      "Composition de l'environnement…",
      "Cartographie de l'horizon…",
      "Tissage du panorama 360°…",
      "Affinage des détails (4×)…",
      "Assemblage de la sphère…",
      "Presque là, tu vas y être…",
    ],
  },
  en: {
    subtitle: "environment observatory",
    help: "Help",
    heroLead: "Describe a place.",
    heroAccent: "Stand inside it.",
    heroBody:
      "Type a few words. Splatt generates a 360° panorama and places you at its centre — drag to look all around.",
    placeholder: "e.g. a boreal forest under the northern lights…",
    generate: "Generate",
    genHint: "generating ~20–50 s · stay in this tab",
    worlds: "Your worlds",
    emptyWorlds: "No worlds yet. Generate your first environment above.",
    enterWorld: "enter ◉",
    delete: "Delete",
    footer: "Splatt · generative panorama · local-first · for Jac",
    errorNet: "Network error",
    errorImg: "Couldn't load this image.",
    back: "Observatory",
    standingIn: "You are standing in",
    projecting: "Projecting…",
    hideNarration: "Hide narration",
    showNarration: "Show narration",
    gyroOn: "Gyroscope ●",
    gyroOff: "Gyroscope",
    lookHint: "drag to look · scroll to zoom",
    loading: [
      "Composing the environment…",
      "Mapping the horizon…",
      "Weaving the 360° panorama…",
      "Sharpening the detail (4×)…",
      "Assembling the sphere…",
      "Almost there, you're about to arrive…",
    ],
  },
} as const;

const LANG_KEY = "splatt.lang";
function initialLang(): Lang {
  const saved = localStorage.getItem(LANG_KEY);
  if (saved === "fr" || saved === "en") return saved;
  return navigator.language?.toLowerCase().startsWith("en") ? "en" : "fr";
}

type Phase = "idle" | "generating" | "viewing";

// Prefer the durable local Blob (a light JPEG that survives FAL URL expiry);
// otherwise serve the remote panorama through the Netlify Image CDN so we get
// a same-origin, transcoded (~2 MB) JPEG rather than the raw ~12 MB PNG.
function imageSrc(w: World, urlCache: Map<number, string>): string {
  if (w.imageBlob && w.id != null) {
    let u = urlCache.get(w.id);
    if (!u) {
      u = URL.createObjectURL(w.imageBlob);
      urlCache.set(w.id, u);
    }
    return u;
  }
  return imageCdn(w.imageUrl);
}

const isTouch = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

export default function App() {
  const [lang, setLang] = useState<Lang>(initialLang);
  useEffect(() => {
    localStorage.setItem(LANG_KEY, lang);
  }, [lang]);
  const t = LABELS[lang];

  const [phase, setPhase] = useState<Phase>("idle");
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [worlds, setWorlds] = useState<World[]>([]);
  const [active, setActive] = useState<World | null>(null);
  const [imgReady, setImgReady] = useState(false);
  const [showCaption, setShowCaption] = useState(true);
  const [gyro, setGyro] = useState(false);
  const [onboard, setOnboard] = useState(() => !localStorage.getItem("splatt.seen"));
  const [loadingLabel, setLoadingLabel] = useState("");

  const urlCache = useRef(new Map<number, string>()).current;
  const inputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const all = await db.worlds.orderBy("createdAt").reverse().toArray();
    setWorlds(all);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // rotating loading labels while generating
  useEffect(() => {
    if (phase !== "generating") return;
    const labels = t.loading;
    let i = 0;
    setLoadingLabel(labels[0]);
    const id = setInterval(() => {
      i = (i + 1) % labels.length;
      setLoadingLabel(labels[i]);
    }, 3200);
    return () => clearInterval(id);
  }, [phase, t.loading]);

  const closeOnboard = useCallback(() => {
    localStorage.setItem("splatt.seen", "1");
    setOnboard(false);
    inputRef.current?.focus();
  }, []);

  const enter = useCallback((w: World) => {
    setActive(w);
    setError(null);
    setImgReady(false);
    setShowCaption(true);
    setGyro(false);
    setPhase("viewing");
  }, []);

  const generate = useCallback(
    async (text: string) => {
      const p = text.trim();
      if (!p || phase === "generating") return;
      setError(null);
      setPhase("generating");
      try {
        const result = await generateWorld(p, lang);
        const blob = await tryCacheImage(result.imageUrl);
        const world: World = {
          prompt: p,
          expandedPrompt: result.expandedPrompt,
          title: result.title,
          narration: result.narration,
          imageUrl: result.imageUrl,
          imageBlob: blob,
          createdAt: Date.now(),
        };
        const id = await db.worlds.add(world);
        world.id = id;
        await refresh();
        setPrompt("");
        enter(world);
      } catch (err) {
        setError(err instanceof Error ? err.message : t.errorNet);
        setPhase("idle");
      }
    },
    [phase, refresh, enter, lang, t.errorNet]
  );

  const remove = useCallback(
    async (w: World, e: React.MouseEvent) => {
      e.stopPropagation();
      if (w.id == null) return;
      await db.worlds.delete(w.id);
      const u = urlCache.get(w.id);
      if (u) {
        URL.revokeObjectURL(u);
        urlCache.delete(w.id);
      }
      if (active?.id === w.id) {
        setActive(null);
        setPhase("idle");
      }
      await refresh();
    },
    [active, refresh, urlCache]
  );

  const requestGyro = useCallback(async () => {
    // iOS 13+ requires a user-gesture permission request.
    interface DOE {
      requestPermission?: () => Promise<"granted" | "denied">;
    }
    const D = (window as unknown as { DeviceOrientationEvent?: DOE }).DeviceOrientationEvent;
    try {
      if (D?.requestPermission) {
        const state = await D.requestPermission();
        if (state !== "granted") {
          setGyro(false);
          return;
        }
      }
      setGyro((g) => !g);
    } catch {
      setGyro(false);
    }
  }, []);

  const activeSrc = useMemo(
    () => (active ? imageSrc(active, urlCache) : ""),
    [active, urlCache]
  );

  // cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      for (const u of urlCache.values()) URL.revokeObjectURL(u);
    };
  }, [urlCache]);

  return (
    <div className="relative z-10 min-h-full">
      {onboard && <Onboarding onClose={closeOnboard} lang={lang} />}

      {/* ================= VIEWER ================= */}
      {phase === "viewing" && active && (
        <div className="fixed inset-0 z-30 bg-void-900">
          <PanoViewer
            imageUrl={activeSrc}
            gyroEnabled={gyro}
            onLoaded={() => setImgReady(true)}
            onError={() => {
              setError(t.errorImg);
              setImgReady(true);
            }}
          />

          {/* loading veil while texture decodes */}
          {!imgReady && !error && (
            <div className="absolute inset-0 flex items-center justify-center bg-void-900/70 backdrop-blur-sm">
              <div className="flex flex-col items-center gap-3">
                <Orbit />
                <div className="font-mono text-xs uppercase tracking-[0.3em] text-aurora-cyan">
                  {t.projecting}
                </div>
              </div>
            </div>
          )}

          {/* image failed to load — don't leave a silent black void */}
          {error && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-void-900/85 p-6 backdrop-blur-sm">
              <div className="fadeup max-w-sm rounded-2xl border border-aurora-magenta/40 bg-void-800/80 p-6 text-center">
                <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-aurora-magenta/50 text-aurora-magenta">
                  !
                </div>
                <p className="text-sm text-ink-soft">{error}</p>
                <button
                  onClick={() => setPhase("idle")}
                  className="mt-4 rounded-full border border-void-line bg-void-800/70 px-4 py-2 text-xs text-ink-soft transition hover:border-aurora-cyan/60 hover:text-ink-bright"
                >
                  ← {t.back}
                </button>
              </div>
            </div>
          )}

          {/* top bar */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-3 bg-gradient-to-b from-void-900/80 to-transparent p-4 sm:p-5">
            <div className="pointer-events-auto">
              <button
                onClick={() => setPhase("idle")}
                className="flex items-center gap-2 rounded-full border border-void-line bg-void-800/70 px-4 py-2 text-sm text-ink-soft backdrop-blur transition hover:border-aurora-cyan/60 hover:text-ink-bright"
              >
                <span className="text-aurora-cyan">←</span> {t.back}
              </button>
            </div>
            <div className="pointer-events-auto max-w-[60%] text-right">
              <div className="font-mono text-[10px] uppercase tracking-[0.3em] text-aurora-cyan/80">
                {t.standingIn}
              </div>
              <h1 className="font-display text-lg font-bold leading-tight text-ink-bright drop-shadow sm:text-2xl">
                {active.title}
              </h1>
            </div>
          </div>

          {/* bottom controls + caption */}
          <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col gap-3 bg-gradient-to-t from-void-900/85 to-transparent p-4 sm:p-5">
            {showCaption && (
              <p className="fadeup mx-auto max-w-2xl rounded-xl border border-void-line/70 bg-void-800/60 p-4 text-center text-sm leading-relaxed text-ink-soft backdrop-blur">
                {active.narration}
              </p>
            )}
            <div className="flex items-center justify-center gap-2">
              <button
                onClick={() => setShowCaption((s) => !s)}
                className="rounded-full border border-void-line bg-void-800/70 px-4 py-2 text-xs text-ink-soft backdrop-blur transition hover:border-aurora-cyan/60 hover:text-ink-bright"
              >
                {showCaption ? t.hideNarration : t.showNarration}
              </button>
              {isTouch && (
                <button
                  onClick={requestGyro}
                  className={`rounded-full border px-4 py-2 text-xs backdrop-blur transition ${
                    gyro
                      ? "border-aurora-cyan bg-aurora-cyan/20 text-aurora-cyan shadow-glow"
                      : "border-void-line bg-void-800/70 text-ink-soft hover:text-ink-bright"
                  }`}
                >
                  {gyro ? t.gyroOn : t.gyroOff}
                </button>
              )}
              <div className="hidden font-mono text-[10px] uppercase tracking-[0.25em] text-ink-dim sm:block">
                {t.lookHint}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= HOME / COMPOSER ================= */}
      <main className="mx-auto flex min-h-full max-w-3xl flex-col px-5 py-8 sm:py-14">
        <header className="mb-8 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="relative flex h-10 w-10 items-center justify-center">
              <span className="absolute inset-0 rounded-full bg-aurora-cyan/20 blur-md" />
              <span className="relative h-8 w-8 rounded-full bg-gradient-to-br from-aurora-cyan via-aurora-blue to-aurora-violet shadow-glow" />
            </div>
            <div>
              <div className="font-display text-xl font-bold tracking-wide text-ink-bright">
                SPLATT
              </div>
              <div className="font-mono text-[10px] uppercase tracking-[0.28em] text-aurora-cyan/70">
                {t.subtitle}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex overflow-hidden rounded-full border border-void-line">
              {(["fr", "en"] as Lang[]).map((l) => (
                <button
                  key={l}
                  onClick={() => setLang(l)}
                  className={`px-2.5 py-1.5 font-mono text-[11px] uppercase tracking-[0.15em] transition ${
                    lang === l
                      ? "bg-aurora-cyan/20 text-aurora-cyan"
                      : "text-ink-dim hover:text-ink-soft"
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
            <button
              onClick={() => setOnboard(true)}
              className="rounded-full border border-void-line px-3 py-1.5 text-xs text-ink-dim transition hover:border-aurora-cyan/50 hover:text-ink-soft"
              aria-label={t.help}
            >
              ?
            </button>
          </div>
        </header>

        <section className="fadeup">
          <h1 className="font-display text-3xl font-bold leading-tight text-ink-bright sm:text-4xl">
            {t.heroLead}{" "}
            <span className="bg-gradient-to-r from-aurora-cyan to-aurora-violet bg-clip-text text-transparent">
              {t.heroAccent}
            </span>
          </h1>
          <p className="mt-3 max-w-xl text-ink-soft">
            {t.heroBody}
          </p>

          <form
            className="mt-6"
            onSubmit={(e) => {
              e.preventDefault();
              void generate(prompt);
            }}
          >
            <div className="group relative flex items-center gap-2 rounded-2xl border border-void-line bg-void-700/60 p-2 shadow-glow-lg backdrop-blur transition focus-within:border-aurora-cyan/70">
              <input
                ref={inputRef}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                disabled={phase === "generating"}
                placeholder={t.placeholder}
                className="min-w-0 flex-1 bg-transparent px-3 py-3 text-ink-bright placeholder:text-ink-dim focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={phase === "generating" || !prompt.trim()}
                className="flex flex-none items-center gap-2 rounded-xl bg-gradient-to-r from-aurora-blue to-aurora-cyan px-5 py-3 font-display text-sm font-semibold text-void-900 shadow-glow transition enabled:hover:brightness-110 enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {phase === "generating" ? "…" : t.generate}
              </button>
            </div>
          </form>

          {/* idea chips */}
          <div className="mt-4 flex flex-wrap gap-2">
            {IDEAS[lang].map((idea) => (
              <button
                key={idea}
                disabled={phase === "generating"}
                onClick={() => {
                  setPrompt(idea);
                  void generate(idea);
                }}
                className="rounded-full border border-void-line bg-void-800/50 px-3 py-1.5 text-xs text-ink-soft transition hover:border-aurora-violet/60 hover:text-ink-bright disabled:opacity-40"
              >
                {idea}
              </button>
            ))}
          </div>

          {error && (
            <div className="fadeup mt-4 rounded-xl border border-aurora-magenta/40 bg-aurora-magenta/10 px-4 py-3 text-sm text-aurora-magenta">
              {error}
            </div>
          )}
        </section>

        {/* generating panel */}
        {phase === "generating" && (
          <section className="fadeup mt-8 overflow-hidden rounded-2xl border border-void-line bg-void-700/50 p-6">
            <div className="flex items-center gap-4">
              <Orbit />
              <div>
                <div className="font-display font-semibold text-ink-bright">« {prompt || "…"} »</div>
                <div className="mt-1 text-sm text-ink-soft">{loadingLabel}</div>
              </div>
            </div>
            <div className="relative mt-5 h-1 overflow-hidden rounded-full bg-void-600">
              <div className="scan-line absolute inset-y-0 w-1/3 rounded-full bg-gradient-to-r from-transparent via-aurora-cyan to-transparent" />
            </div>
            <div className="mt-3 font-mono text-[10px] uppercase tracking-[0.25em] text-ink-dim">
              {t.genHint}
            </div>
          </section>
        )}

        {/* ============ GALLERY ============ */}
        <section className="mt-12 flex-1">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold uppercase tracking-[0.2em] text-ink-soft">
              {t.worlds}
            </h2>
            <span className="font-mono text-xs text-ink-dim">{worlds.length}</span>
          </div>

          {worlds.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-void-line/70 bg-void-800/30 p-10 text-center">
              <div className="mx-auto mb-3 h-10 w-10 rounded-full border border-void-line" />
              <p className="text-sm text-ink-dim">
                {t.emptyWorlds}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {worlds.map((w) => (
                <button
                  key={w.id}
                  onClick={() => enter(w)}
                  className="group relative aspect-video overflow-hidden rounded-xl border border-void-line bg-void-800 text-left transition hover:border-aurora-cyan/60 hover:shadow-glow"
                >
                  <img
                    src={imageSrc(w, urlCache)}
                    alt={w.title}
                    loading="lazy"
                    className="h-full w-full object-cover opacity-90 transition duration-500 group-hover:scale-105 group-hover:opacity-100"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-void-900/90 via-void-900/10 to-transparent" />
                  <div className="absolute inset-x-0 bottom-0 p-2.5">
                    <div className="font-display text-xs font-semibold leading-tight text-ink-bright line-clamp-2">
                      {w.title}
                    </div>
                  </div>
                  <span className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded-full bg-void-900/70 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-aurora-cyan opacity-0 backdrop-blur transition group-hover:opacity-100">
                    {t.enterWorld}
                  </span>
                  <span
                    onClick={(e) => remove(w, e)}
                    role="button"
                    aria-label={t.delete}
                    className="absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-void-900/70 text-ink-dim opacity-0 backdrop-blur transition hover:text-aurora-magenta group-hover:opacity-100"
                  >
                    ✕
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <footer className="mt-12 border-t border-void-line/50 pt-5 font-mono text-[10px] uppercase tracking-[0.2em] text-ink-dim">
          {t.footer}
        </footer>
      </main>
    </div>
  );
}

function Orbit() {
  return (
    <div className="relative h-10 w-10 flex-none">
      <div className="absolute inset-0 rounded-full border border-void-line" />
      <div className="orbit-ring absolute inset-0">
        <span className="absolute -top-0.5 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-aurora-cyan shadow-glow" />
      </div>
      <div className="absolute inset-[30%] rounded-full bg-gradient-to-br from-aurora-cyan/40 to-aurora-violet/40 blur-[2px]" />
    </div>
  );
}
