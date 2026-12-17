import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const requestedPath = request.nextUrl.searchParams.get("next") ?? "/";
  const isLocalPath = requestedPath.startsWith("/") &&
    !requestedPath.startsWith("//") &&
    !requestedPath.includes("\\");
  const nextPath = isLocalPath ? requestedPath : "/";

  if (code) {
    const supabase = await createClient();
    const { data } = await supabase.auth.exchangeCodeForSession(code);

    if (data.user) {
      const identities = data.user.identities ?? [];
      const isSso = identities.some((i) => i.provider.startsWith("sso:"));
      if (isSso) {
        const admin = createAdminClient();
        if (admin) {
          await admin.rpc("sso_auto_join", { p_user: data.user.id });
        }
      }
    }
  }

  return NextResponse.redirect(new URL(nextPath, request.nextUrl.origin));
}
