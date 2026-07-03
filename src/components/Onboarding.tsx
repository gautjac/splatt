interface Props {
  onClose: () => void;
}

const STEPS = [
  {
    icon: "✦",
    title: "Décris un lieu",
    body: "Un mot ou une phrase — « une forêt boréale sous les aurores », « un souk à midi ». Splatt s'occupe du reste.",
  },
  {
    icon: "◉",
    title: "Tiens-toi dedans",
    body: "Quelques secondes plus tard, tu es au centre d'un panorama 360°. Glisse pour regarder autour de toi.",
  },
  {
    icon: "❈",
    title: "Garde tes mondes",
    body: "Chaque environnement est sauvegardé sur ton appareil. Reviens y flâner quand tu veux.",
  },
];

export default function Onboarding({ onClose }: Props) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-void-900/85 backdrop-blur-md">
      <div className="fadeup relative mx-4 w-full max-w-md overflow-hidden rounded-2xl border border-void-line bg-void-700/90 p-7 shadow-glow-lg">
        <div className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-aurora-cyan/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-16 -left-16 h-40 w-40 rounded-full bg-aurora-violet/10 blur-2xl" />

        <div className="relative">
          <div className="mb-1 font-mono text-[11px] uppercase tracking-[0.3em] text-aurora-cyan">
            Planétarium
          </div>
          <h2 className="font-display text-3xl font-bold text-ink-bright">Splatt</h2>
          <p className="mt-1 text-sm text-ink-soft">
            Décris un lieu. Tiens-toi dedans. Regarde autour.
          </p>

          <ul className="mt-6 space-y-4">
            {STEPS.map((s) => (
              <li key={s.title} className="flex gap-3">
                <span className="mt-0.5 flex h-8 w-8 flex-none items-center justify-center rounded-full border border-aurora-cyan/40 bg-void-600 text-aurora-cyan">
                  {s.icon}
                </span>
                <div>
                  <div className="font-display text-sm font-semibold text-ink-bright">{s.title}</div>
                  <div className="text-sm leading-snug text-ink-soft">{s.body}</div>
                </div>
              </li>
            ))}
          </ul>

          <button
            onClick={onClose}
            className="mt-7 w-full rounded-xl bg-gradient-to-r from-aurora-blue to-aurora-cyan py-3 font-display text-sm font-semibold text-void-900 shadow-glow transition hover:brightness-110 active:scale-[0.99]"
          >
            Entrer dans l'observatoire
          </button>
          <button
            onClick={onClose}
            className="mt-2 w-full py-1 text-center text-xs text-ink-dim transition hover:text-ink-soft"
          >
            passer
          </button>
        </div>
      </div>
    </div>
  );
}
