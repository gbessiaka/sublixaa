import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NetworkId } from "@/lib/network-rules";
import { apiMessage, http, truncate, type HttpResult } from "@/lib/publishers/http";
import type { Database } from "@/lib/supabase/database.types";

// Connecteur unifié Zernio (https://docs.zernio.com, API v2).
// Il détient les autorisations des plateformes : aucun jeton de réseau n'est stocké chez nous.
// Appels côté serveur uniquement ; la clé d'API n'est jamais envoyée au navigateur.

const BASE = "https://api.zernio.com/v2";
export const CONNECTOR = "zernio";

type Admin = SupabaseClient<Database>;

// Nos identifiants de réseau → identifiants de plateforme chez Zernio
const PLATFORMS: Partial<Record<NetworkId, string>> = {
  facebook: "facebook",
  instagram: "instagram",
  linkedin_person: "linkedin",
  linkedin_page: "linkedin",
  x: "twitter",
  tiktok: "tiktok",
};

export function isConnectorEnabled(): boolean {
  return Boolean(process.env.ZERNIO_API_KEY);
}

export function connectorPlatform(network: string): string | null {
  return PLATFORMS[network as NetworkId] ?? null;
}

export class ConnectorError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(message);
  }
}

async function call(path: string, init: RequestInit & { idempotencyKey?: string } = {}): Promise<HttpResult> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${process.env.ZERNIO_API_KEY ?? ""}`,
    Accept: "application/json",
  };
  if (init.body) headers["Content-Type"] = "application/json";
  if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;
  return http(`${BASE}${path}`, { ...init, headers });
}

function fail(res: HttpResult, fallback: string): never {
  throw new ConnectorError(apiMessage(res.json, fallback), res.status, truncate(res.text));
}

// ---------------------------------------------------------------------------
// Profils : un profil Zernio par client
// ---------------------------------------------------------------------------

export async function ensureProfile(admin: Admin, client: { id: string; name: string; connector_profile_id: string | null }) {
  if (client.connector_profile_id) return client.connector_profile_id;
  const res = await call("/profiles", {
    method: "POST",
    idempotencyKey: `profile-${client.id}`,
    // Les noms doivent être uniques : on ajoute le début de l'identifiant du client
    body: JSON.stringify({ name: `${client.name} · ${client.id.slice(0, 8)}`, externalId: client.id }),
  });
  if (!res.ok) fail(res, "Création du profil impossible");
  const id = (res.json as { id?: string })?.id;
  if (!id) fail(res, "Réponse inattendue lors de la création du profil");
  await admin.from("clients").update({ connector_profile_id: id }).eq("id", client.id);
  return id;
}

// ---------------------------------------------------------------------------
// Connexion d'un compte (écran hébergé par Zernio, choix de la page inclus)
// ---------------------------------------------------------------------------

export async function startConnection(params: { platform: string; profileId: string; redirectUrl: string }) {
  const res = await call("/connections", {
    method: "POST",
    body: JSON.stringify({
      platform: params.platform,
      profileId: params.profileId,
      redirectUrl: params.redirectUrl,
      hostedSelection: true,
      scopes: ["posting"],
    }),
  });
  if (!res.ok) fail(res, "Connexion impossible");
  const data = res.json as { id?: string; authUrl?: string };
  if (!data?.authUrl) fail(res, "Réponse inattendue lors de la connexion");
  return { connectionId: data.id ?? null, authUrl: data.authUrl };
}

type Connection = { id: string; profileId: string; status: string; accountIds?: string[]; error?: unknown };

export async function getConnection(connectionId: string): Promise<Connection> {
  const res = await call(`/connections/${encodeURIComponent(connectionId)}`);
  if (!res.ok) fail(res, "Connexion introuvable");
  return res.json as Connection;
}

export type ConnectorAccount = {
  id: string;
  platform: string;
  profileId: string;
  username?: string | null;
  displayName?: string | null;
  profileUrl?: string | null;
  status?: string;
};

export async function listAccounts(profileId: string): Promise<ConnectorAccount[]> {
  const res = await call(`/accounts?profileId=${encodeURIComponent(profileId)}`);
  if (!res.ok) fail(res, "Lecture des comptes impossible");
  return ((res.json as { data?: ConnectorAccount[] })?.data ?? []).filter((a) => a && a.id);
}

export async function deleteAccount(accountId: string) {
  const res = await call(`/accounts/${encodeURIComponent(accountId)}`, { method: "DELETE" });
  if (!res.ok && res.status !== 404) fail(res, "Déconnexion impossible");
}

// ---------------------------------------------------------------------------
// Publications
// ---------------------------------------------------------------------------

export type ConnectorLeg = {
  accountId?: string;
  platform?: string;
  status?: string;
  platformPostId?: string | null;
  platformPostUrl?: string | null;
  publishedUrl?: string | null;
  error?: { message?: string } | string | null;
};

export type ConnectorPost = { id: string; status: string; platforms?: ConnectorLeg[] };

export async function createPost(params: {
  postId: string;
  attempt: number;
  platform: string;
  accountId: string;
  content: string;
  media: { type: "image" | "video"; url: string; mimeType: string }[];
  platformOptions?: Record<string, unknown>;
}): Promise<{ res: HttpResult; post: ConnectorPost | null }> {
  const res = await call("/posts", {
    method: "POST",
    // Clé anti-doublon : notre identifiant de publication et son numéro de tentative (règle 5)
    idempotencyKey: `${params.postId}-${params.attempt}`,
    body: JSON.stringify({
      content: params.content,
      platforms: [
        {
          platform: params.platform,
          accountId: params.accountId,
          ...(params.platformOptions && Object.keys(params.platformOptions).length ? { platformOptions: params.platformOptions } : {}),
        },
      ],
      mediaItems: params.media.map((m) => ({ type: m.type, url: m.url, mimeType: m.mimeType })),
      publishNow: true,
      externalId: params.postId,
    }),
  });
  const json = res.json as { post?: ConnectorPost } & Partial<ConnectorPost>;
  const post = json?.id ? (json as ConnectorPost) : (json?.post ?? null);
  return { res, post };
}

export async function getPost(id: string): Promise<{ res: HttpResult; post: ConnectorPost | null }> {
  const res = await call(`/posts/${encodeURIComponent(id)}`);
  const json = res.json as { post?: ConnectorPost } & Partial<ConnectorPost>;
  const post = json?.id ? (json as ConnectorPost) : (json?.post ?? null);
  return { res, post };
}

// État d'une publication chez le connecteur, ramené à trois cas
export type LegOutcome =
  | { state: "published"; url: string; externalId: string }
  | { state: "failed"; error: string }
  | { state: "pending" };

export function legOutcome(post: ConnectorPost | null): LegOutcome {
  if (!post) return { state: "pending" };
  const leg = post.platforms?.[0];
  const legStatus = leg?.status ?? post.status;
  if (legStatus === "published" || post.status === "published") {
    const url = leg?.platformPostUrl ?? leg?.publishedUrl ?? "";
    return { state: "published", url, externalId: leg?.platformPostId ?? post.id };
  }
  if (legStatus === "failed" || legStatus === "cancelled" || post.status === "failed" || post.status === "cancelled") {
    const err = leg?.error;
    const message = typeof err === "string" ? err : (err?.message ?? "la plateforme a refusé la publication");
    return { state: "failed", error: message };
  }
  return { state: "pending" };
}
