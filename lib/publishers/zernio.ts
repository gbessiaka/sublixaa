import "server-only";
import { connectorPlatform, createPost, getPost, legOutcome } from "@/lib/connector/zernio";
import type { NetworkId } from "@/lib/network-rules";
import { readFacebookOptions, readTiktokOptions } from "@/lib/platform-options";
import type { PublishInput, PublishResult, Publisher } from "./types";

// Adaptateur « connecteur » : publie sur Facebook, Instagram, LinkedIn, X et TikTok via Zernio.
// La connexion des comptes passe par l'écran hébergé du connecteur (voir app/api/oauth),
// donc pas d'échange OAuth ni de jeton ici.

const POLL_DELAYS_MS = [1500, 2500, 4000];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function mediaType(mime: string): "image" | "video" {
  return mime.startsWith("video/") ? "video" : "image";
}

// Options envoyées au connecteur selon le réseau (noms de champs de la doc Zernio v2)
function platformOptionsFor(network: NetworkId, input: PublishInput): Record<string, unknown> {
  const hasVideo = input.media.some((m) => m.mimeType.startsWith("video/"));
  if (network === "tiktok") {
    const o = readTiktokOptions(input.options);
    return {
      privacyLevel: "PUBLIC_TO_EVERYONE",
      allowComment: o.allowComment,
      allowDuet: o.allowDuet,
      allowStitch: o.allowStitch,
      // Consentement donné dans Sublixaa (aperçu vu, options choisies) : vérifié avant la programmation
      contentPreviewConfirmed: o.consent,
      expressConsentGiven: o.consent,
      ...(o.brandContent ? { commercialContentType: "brand_organic" } : {}),
    };
  }
  if (network === "facebook" && hasVideo && readFacebookOptions(input.options).reel) return { contentType: "reel" };
  if (network === "instagram" && hasVideo) return { shareToFeed: true };
  return {};
}

async function publish(network: NetworkId, input: PublishInput): Promise<PublishResult> {
  const platform = connectorPlatform(network);
  const request = { connector: "zernio", network, accountId: input.account.externalId, media: input.media.length, attempt: input.attempt };
  if (!platform) return { ok: false, error: "Réseau non pris en charge par le connecteur.", trace: { request } };

  const { res, post } = await createPost({
    postId: input.postId,
    attempt: input.attempt,
    platform,
    accountId: input.account.externalId,
    content: input.text,
    media: input.media.map((m) => ({ type: mediaType(m.mimeType), url: m.url, mimeType: m.mimeType })),
    platformOptions: platformOptionsFor(network, input),
  });
  const trace = { request, status: res.status, body: res.text.slice(0, 4000) };
  if (!res.ok || !post) {
    const detail = (res.json as { error?: { message?: string; code?: string } })?.error;
    const message =
      res.status === 402
        ? "Solde ou forfait du connecteur insuffisant pour ce réseau."
        : res.status === 409
          ? "Contenu identique déjà publié sur ce compte dans les dernières 24 h."
          : (detail?.message ?? `Envoi refusé (code ${res.status}).`);
    return { ok: false, error: message, trace };
  }

  // L'envoi est asynchrone : on attend quelques secondes le résultat, sinon le planificateur le suivra
  let outcome = legOutcome(post);
  for (const delay of POLL_DELAYS_MS) {
    if (outcome.state !== "pending") break;
    await wait(delay);
    const latest = await getPost(post.id);
    if (latest.res.ok) outcome = legOutcome(latest.post);
  }
  if (outcome.state === "published") return { ok: true, url: outcome.url, externalId: outcome.externalId, trace };
  if (outcome.state === "failed") return { ok: false, error: outcome.error, trace };
  return { ok: "pending", externalId: post.id, trace };
}

function makePublisher(network: NetworkId): Publisher {
  return {
    network,
    requiredEnv: ["ZERNIO_API_KEY"],
    oauth: {
      usesPkce: false,
      authorizeUrl() {
        throw new Error("Connexion gérée par le connecteur");
      },
      async exchange() {
        throw new Error("Connexion gérée par le connecteur");
      },
    },
    canRefresh: () => false,
    publish: (input) => publish(network, input),
  };
}

export const zernioPublishers: Publisher[] = (["facebook", "instagram", "linkedin_person", "linkedin_page", "x", "tiktok"] as const).map(makePublisher);
