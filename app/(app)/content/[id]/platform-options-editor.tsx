"use client";

import { useState, useTransition } from "react";
import type { ActionState } from "@/components/form-status";
import { FacebookOptionsFields, TiktokOptionsFields } from "@/components/platform-options-fields";
import { Button } from "@/components/ui/button";
import type { Dictionary } from "@/lib/i18n";
import { readFacebookOptions, readTiktokOptions } from "@/lib/platform-options";

// Options propres au réseau, modifiables tant que la publication n'est pas partie
export function PlatformOptionsEditor({
  t,
  network,
  initial,
  video,
  locked,
  save,
}: {
  t: Dictionary;
  network: "tiktok" | "facebook";
  initial: unknown;
  video: { vertical: boolean; durationSeconds: number | null } | null;
  locked: boolean;
  save: (options: unknown) => Promise<ActionState>;
}) {
  const [tiktok, setTiktok] = useState(() => readTiktokOptions(initial));
  const [facebook, setFacebook] = useState(() => readFacebookOptions(initial));
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSave() {
    setMessage(null);
    startTransition(async () => {
      const result = await save(network === "tiktok" ? tiktok : facebook);
      setMessage(result?.error ?? result?.message ?? null);
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {network === "tiktok" ? (
        <TiktokOptionsFields t={t} value={tiktok} onChange={setTiktok} disabled={locked || pending} />
      ) : (
        <FacebookOptionsFields t={t} value={facebook} onChange={setFacebook} video={video} disabled={locked || pending} />
      )}
      {!locked && (
        <Button type="button" variant="outline" size="sm" onClick={onSave} disabled={pending} className="self-start">
          {pending ? t.common.pending : t.common.save}
        </Button>
      )}
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
    </div>
  );
}
