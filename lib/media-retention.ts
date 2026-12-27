import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type Admin = SupabaseClient<Database>;

// Les vidéos restent en ligne sur les réseaux : on libère le stockage 30 jours après la publication
export const VIDEO_RETENTION_DAYS = 30;

export async function purgePublishedVideos(admin: Admin) {
  const cutoff = new Date(Date.now() - VIDEO_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data: rows } = await admin
    .from("post_media")
    .select("id, storage_path, posts!inner(status, published_at)")
    .like("mime_type", "video/%")
    .in("posts.status", ["published", "published_manually"])
    .lt("posts.published_at", cutoff)
    .limit(200);

  const summary = { videosDeleted: 0, errors: 0 };
  if (!rows?.length) return summary;
  const { error } = await admin.storage.from("post-media").remove(rows.map((r) => r.storage_path));
  if (error) {
    summary.errors++;
    return summary;
  }
  await admin.from("post_media").delete().in("id", rows.map((r) => r.id));
  summary.videosDeleted = rows.length;
  return summary;
}
