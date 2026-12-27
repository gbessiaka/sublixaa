import { NextResponse } from "next/server";
import { refreshAllAccounts } from "@/lib/accounts";
import { isCronAuthorized } from "@/lib/cron-auth";
import { purgePublishedVideos } from "@/lib/media-retention";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

// F-10, F-11 : tâche quotidienne de renouvellement des jetons et de mise à jour des états,
// puis suppression des vidéos publiées depuis plus de 30 jours (stockage)
async function handle(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = createAdminClient();
  const summary = await refreshAllAccounts(admin);
  const media = await purgePublishedVideos(admin);
  return NextResponse.json({ ...summary, media });
}

export const GET = handle;
export const POST = handle;
