import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigin = Deno.env.get("ALLOWED_ORIGIN") ?? "https://feature-web-first-standalone.wanger-couples.pages.dev";
const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function response(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (request: Request) => {
  if (!allowedOrigin) return response(503, { error: "account_deletion_unavailable" });

  const origin = request.headers.get("origin");
  if (origin !== allowedOrigin) return response(403, { error: "origin_not_allowed" });
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") return response(405, { error: "method_not_allowed" });
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return response(415, { error: "content_type_not_supported" });
  }
  let confirmation: unknown;
  try {
    const body = await request.json();
    confirmation = body?.confirmation;
  } catch {
    return response(400, { error: "invalid_request" });
  }
  if (confirmation !== "DELETE") return response(400, { error: "explicit_confirmation_required" });

  const authorization = request.headers.get("authorization") ?? "";
  const match = authorization.match(/^Bearer\s+([^\s]+)$/i);
  if (!match) return response(401, { error: "authentication_required" });

  const projectUrl = Deno.env.get("PROJECT_URL") ?? Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!projectUrl || !serviceRoleKey) {
    return response(503, { error: "account_deletion_unavailable" });
  }

  const admin = createClient(projectUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await admin.auth.getUser(match[1]);
  const user = userData.user;
  if (userError || !user) return response(401, { error: "invalid_session" });

  // Remove every object under the user's UUID folder before deleting the Auth user.
  // This is idempotent: a retry after a partial failure simply finds fewer objects.
  for (let page = 0; page < 10; page += 1) {
    const { data: objects, error: listError } = await admin.storage
      .from("profile-photos")
      .list(user.id, { limit: 100, offset: 0 });
    if (listError) {
      return response(502, { error: "profile_photo_cleanup_failed" });
    }
    const names = (objects ?? []).filter((item) => item.id).map((item) => user.id + "/" + item.name);
    if (names.length === 0) break;
    const { error: removeError } = await admin.storage.from("profile-photos").remove(names);
    if (removeError) return response(502, { error: "profile_photo_cleanup_failed" });
    if (names.length < 100) break;
    if (page === 9) return response(502, { error: "profile_photo_cleanup_incomplete" });
  }

  // Separation revokes both partners' grants and pending invitations.
  // The Auth deletion then cascades owned private data, anonymizes shared diary
  // authors, and removes the account's profile/membership rows.
  const { error: prepareError } = await admin.rpc("prepare_account_deletion", {
    p_user: user.id,
  });
  if (prepareError) {
    return response(500, { error: "account_deletion_prepare_failed" });
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
  if (deleteError) {
    return response(500, { error: "account_deletion_failed_retry_allowed" });
  }

  return response(200, { deleted: true });
});
