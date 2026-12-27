import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getFreshAccount } from "@/lib/accounts";
import { getPost, isConnectorEnabled, legOutcome } from "@/lib/connector/zernio";
import { composeText, validatePost } from "@/lib/network-rules";
import type { PostStatus } from "@/lib/posts";
import { parsePlatformOptions } from "@/lib/platform-options";
import { getPublisher, publishesAutomatically, type PublishResult } from "@/lib/publishers";
import type { Database, Json } from "@/lib/supabase/database.types";

type Admin = SupabaseClient<Database>;

export type PublishOutcome =
  | { ok: true; url: string }
  | { ok: false; error: string }
  | { ok: false; skipped: true }
  | { ok: false; pending: true };

// Publie une publication. Règle 5 : la ligne passe d'abord en « publishing » par une mise à jour
// conditionnelle (verrou) ; si une autre exécution l'a déjà prise, on n'envoie rien.
// Aucune nouvelle tentative automatique (NF-09).
export async function publishPost(
  admin: Admin,
  params: { postId: string; ownerId: string; allowedFrom: readonly PostStatus[] },
): Promise<PublishOutcome> {
  const { data: current } = await admin
    .from("posts")
    .select("attempts")
    .eq("id", params.postId)
    .eq("owner_id", params.ownerId)
    .maybeSingle();
  if (!current) return { ok: false, skipped: true };

  const { data: post } = await admin
    .from("posts")
    .update({ status: "publishing", attempts: current.attempts + 1, error_message: null })
    .eq("id", params.postId)
    .eq("owner_id", params.ownerId)
    .in("status", [...params.allowedFrom])
    .select("*")
    .maybeSingle();
  if (!post) return { ok: false, skipped: true };

  const fail = async (error: string, result?: PublishResult) => {
    await admin.from("publish_logs").insert({
      post_id: post.id,
      request_summary: (result?.trace.request ?? { network: post.network }) as Json,
      response_status: result?.trace.status ?? null,
      response_body: result?.trace.body ?? null,
      success: false,
    });
    await admin.from("posts").update({ status: "failed", error_message: error }).eq("id", post.id);
    return { ok: false as const, error };
  };

  try {
    const publisher = getPublisher(post.network);
    if (!publisher || !publishesAutomatically(post.network)) return await fail("Ce réseau ne se publie pas automatiquement.");
    if (!post.social_account_id) return await fail("Aucun compte connecté pour cette publication. Connectez un compte puis réessayez.");

    const { data: accountRow } = await admin
      .from("social_accounts")
      .select("*")
      .eq("id", post.social_account_id)
      .eq("owner_id", params.ownerId)
      .maybeSingle();
    if (!accountRow) return await fail("Le compte de publication a été déconnecté. Reconnectez-le puis réessayez.");
    if (accountRow.status === "expired") return await fail("La connexion au compte a expiré. Reconnectez-le puis réessayez.");

    const { data: mediaRows } = await admin.from("post_media").select("*").eq("post_id", post.id).order("position");
    const issues = validatePost(post.network, post.body, post.hashtags, mediaRows ?? []);
    if (issues.length) return await fail(`Publication invalide : ${issues.map((i) => i.code).join(", ")}.`);

    const media = [];
    for (const m of mediaRows ?? []) {
      const { data: signed } = await admin.storage.from("post-media").createSignedUrl(m.storage_path, 24 * 3600);
      if (!signed) return await fail("Média introuvable dans le stockage.");
      media.push({
        url: signed.signedUrl,
        mimeType: m.mime_type,
        sizeBytes: m.size_bytes,
        bytes: async () => {
          const { data, error } = await admin.storage.from("post-media").download(m.storage_path);
          if (error || !data) throw new Error("Lecture du média impossible");
          return data.arrayBuffer();
        },
      });
    }

    const account = await getFreshAccount(admin, accountRow);
    const result = await publisher.publish({
      postId: post.id,
      attempt: post.attempts,
      text: composeText(post.body, post.hashtags),
      media,
      account,
      options: parsePlatformOptions(post.network, post.platform_options),
    });

    if (!result.ok) return await fail(result.error, result);

    // Connecteur : envoi accepté, résultat suivi par le planificateur (la ligne reste « publishing »)
    if (result.ok === "pending") {
      await admin.from("publish_logs").insert({
        post_id: post.id,
        request_summary: result.trace.request as Json,
        response_status: result.trace.status ?? null,
        response_body: result.trace.body ?? null,
        success: true,
      });
      await admin.from("posts").update({ external_post_id: result.externalId }).eq("id", post.id);
      return { ok: false, pending: true };
    }

    await admin.from("publish_logs").insert({
      post_id: post.id,
      request_summary: result.trace.request as Json,
      response_status: result.trace.status ?? null,
      response_body: result.trace.body ?? null,
      success: true,
    });
    await admin
      .from("posts")
      .update({
        status: "published",
        published_url: result.url,
        external_post_id: result.externalId,
        published_at: new Date().toISOString(),
        error_message: null,
      })
      .eq("id", post.id);
    return { ok: true, url: result.url };
  } catch (error) {
    // Erreur réseau ou délai dépassé : on ne sait pas si la plateforme a reçu la publication,
    // donc pas de relance automatique ; le message invite à vérifier avant de réessayer.
    const message = error instanceof Error ? error.message : String(error);
    return await fail(`Erreur pendant l'envoi : ${message}. Vérifiez sur le réseau avant de réessayer.`);
  }
}

// Suivi des envois acceptés par le connecteur (appelé par le planificateur toutes les 5 minutes).
// Une publication « publishing » avec un identifiant externe attend le résultat du connecteur.
export async function reconcilePendingPosts(admin: Admin) {
  const summary = { pending: 0, published: 0, failed: 0 };
  if (!isConnectorEnabled()) return summary;
  const { data: rows } = await admin
    .from("posts")
    .select("id, external_post_id, updated_at")
    .eq("status", "publishing")
    .not("external_post_id", "is", null)
    .limit(50);

  for (const row of rows ?? []) {
    const { res, post } = await getPost(row.external_post_id as string);
    const outcome = res.ok ? legOutcome(post) : { state: "pending" as const };
    const log = { post_id: row.id, request_summary: { connector: "zernio", check: row.external_post_id } as Json, response_status: res.status, response_body: res.text.slice(0, 4000) };
    if (outcome.state === "published") {
      summary.published++;
      await admin.from("publish_logs").insert({ ...log, success: true });
      await admin
        .from("posts")
        .update({
          status: "published",
          published_url: outcome.url || null,
          external_post_id: outcome.externalId,
          published_at: new Date().toISOString(),
          error_message: null,
        })
        .eq("id", row.id)
        .eq("status", "publishing");
    } else if (outcome.state === "failed") {
      summary.failed++;
      await admin.from("publish_logs").insert({ ...log, success: false });
      await admin.from("posts").update({ status: "failed", error_message: outcome.error }).eq("id", row.id).eq("status", "publishing");
    } else {
      summary.pending++;
    }
  }
  return summary;
}
