import { z } from "zod";

// Options propres à un réseau, enregistrées dans posts.platform_options (utilisable client et serveur).

// TikTok exige que la personne choisisse elle-même les interactions (rien de coché d'avance)
// et confirme avoir vu l'aperçu avant l'envoi (règles de son API de publication).
export const tiktokOptionsSchema = z.object({
  allowComment: z.boolean().default(false),
  allowDuet: z.boolean().default(false),
  allowStitch: z.boolean().default(false),
  // Contenu promotionnel de la marque du client (et non partenariat payé)
  brandContent: z.boolean().default(false),
  consent: z.boolean().default(false),
});
export type TiktokOptions = z.infer<typeof tiktokOptionsSchema>;

// Facebook : publier la vidéo en Reel (verticale, 3 à 90 secondes)
export const facebookOptionsSchema = z.object({ reel: z.boolean().default(false) });
export type FacebookOptions = z.infer<typeof facebookOptionsSchema>;

export function readTiktokOptions(value: unknown): TiktokOptions {
  const parsed = tiktokOptionsSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : tiktokOptionsSchema.parse({});
}

export function readFacebookOptions(value: unknown): FacebookOptions {
  const parsed = facebookOptionsSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : facebookOptionsSchema.parse({});
}

// Valide les options reçues pour un réseau ; {} pour les réseaux sans option
export function parsePlatformOptions(network: string, value: unknown): Record<string, unknown> {
  if (network === "tiktok") return readTiktokOptions(value);
  if (network === "facebook") return readFacebookOptions(value);
  return {};
}
