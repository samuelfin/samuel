import { redirect } from "next/navigation";
import SignupForm from "@/components/signup-form";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata = { title: "Create account | Samuel Financial Intelligence" };

export default async function SignupPage() {
  const configured = isSupabaseConfigured();
  if (configured) {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    if (data?.claims?.sub) redirect("/terminal");
  }
  return <SignupForm configured={configured} />;
}
