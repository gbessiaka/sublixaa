import { NextResponse, type NextRequest } from "next/server";
import { getOwnerContextOrNull } from "@/lib/auth/session";
import { connectorPlatform, ensureProfile, isConnectorEnabled, startConnection } from "@/lib/connector/zernio";
import { newOAuthState, saveOAuthState } from "@/lib/oauth-state";
import { getPublisher, isPublisherConfigured } from "@/lib/publishers";
import { oauthRedirectUri } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";

// Démarre la connexion d'un compte social pour un client (F-09)
export async function GET(request: NextRequest, { params }: RouteContext<"/api/oauth/[network]">) {
  const { network } = await params;
  const clientId = request.nextUrl.searchParams.get("clientId") ?? "";
  const back = new URL(`/clients/${clientId}`, request.url);

  const ctx = await getOwnerContextOrNull();
  if (!ctx) return NextResponse.redirect(new URL("/login", request.url));

  const publisher = getPublisher(network);
  if (!publisher || !isPublisherConfigured(publisher)) {
    back.searchParams.set("oauth_error", "not_configured");
    back.searchParams.set("network", network);
    return NextResponse.redirect(back);
  }
  // Le client doit appartenir au propriétaire (RLS)
  const { data: client } = await ctx.supabase.from("clients").select("id, name, connector_profile_id").eq("id", clientId).maybeSingle();
  if (!client) return NextResponse.redirect(new URL("/clients", request.url));

  const { data, challenge } = newOAuthState(clientId, network);
  await saveOAuthState(data);

  // Connecteur unifié : écran de connexion hébergé (choix de la page compris)
  const platform = connectorPlatform(network);
  if (isConnectorEnabled() && platform) {
    try {
      const profileId = await ensureProfile(createAdminClient(), client);
      const { authUrl } = await startConnection({ platform, profileId, redirectUrl: await oauthRedirectUri(network) });
      return NextResponse.redirect(authUrl);
    } catch (error) {
      back.searchParams.set("oauth_error", "exchange");
      back.searchParams.set("message", (error instanceof Error ? error.message : "").slice(0, 200));
      return NextResponse.redirect(back);
    }
  }

  const url = publisher.oauth.authorizeUrl({
    state: data.state,
    redirectUri: await oauthRedirectUri(network),
    codeChallenge: publisher.oauth.usesPkce ? challenge : undefined,
  });
  return NextResponse.redirect(url);
}
