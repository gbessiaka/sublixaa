"use client";

import type { Dictionary } from "@/lib/i18n";
import { FACEBOOK_REEL } from "@/lib/network-rules";
import type { FacebookOptions, TiktokOptions } from "@/lib/platform-options";

type VideoInfo = { vertical: boolean; durationSeconds: number | null } | null;

function Check({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className="flex items-start gap-3 text-sm">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 accent-[var(--color-sidebar)]"
      />
      <span className="flex flex-col">
        <span>{label}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}

// Facebook : Reel possible si la vidéo est verticale et dure de 3 à 90 secondes
export function reelEligible(video: VideoInfo): boolean {
  if (!video) return false;
  const d = video.durationSeconds;
  return video.vertical && d != null && d >= FACEBOOK_REEL.minSeconds && d <= FACEBOOK_REEL.maxSeconds;
}

export function FacebookOptionsFields({
  t,
  value,
  onChange,
  video,
  disabled,
}: {
  t: Dictionary;
  value: FacebookOptions;
  onChange: (v: FacebookOptions) => void;
  video: VideoInfo;
  disabled?: boolean;
}) {
  const v = t.video.facebook;
  const eligible = reelEligible(video);
  return (
    <fieldset className="flex flex-col gap-2 rounded-2xl border border-foreground/10 p-4">
      <legend className="px-1 text-sm font-medium">{v.title}</legend>
      <Check checked={value.reel && eligible} disabled={disabled || !eligible} onChange={(reel) => onChange({ ...value, reel })} label={v.reel} hint={eligible ? v.reelHint : v.reelUnavailable} />
    </fieldset>
  );
}

// TikTok : options à choisir soi-même (rien de coché d'avance) et confirmation de l'aperçu
export function TiktokOptionsFields({
  t,
  value,
  onChange,
  disabled,
}: {
  t: Dictionary;
  value: TiktokOptions;
  onChange: (v: TiktokOptions) => void;
  disabled?: boolean;
}) {
  const v = t.video.tiktok;
  const set = (patch: Partial<TiktokOptions>) => onChange({ ...value, ...patch });
  return (
    <fieldset className="flex flex-col gap-3 rounded-2xl border border-foreground/10 p-4">
      <legend className="px-1 text-sm font-medium">{v.title}</legend>
      <p className="text-xs text-muted-foreground">{v.intro}</p>
      <Check checked={value.allowComment} disabled={disabled} onChange={(allowComment) => set({ allowComment })} label={v.allowComment} />
      <Check checked={value.allowDuet} disabled={disabled} onChange={(allowDuet) => set({ allowDuet })} label={v.allowDuet} />
      <Check checked={value.allowStitch} disabled={disabled} onChange={(allowStitch) => set({ allowStitch })} label={v.allowStitch} />
      <Check checked={value.brandContent} disabled={disabled} onChange={(brandContent) => set({ brandContent })} label={v.brandContent} hint={v.brandHint} />
      <Check checked={value.consent} disabled={disabled} onChange={(consent) => set({ consent })} label={v.consent} />
    </fieldset>
  );
}
