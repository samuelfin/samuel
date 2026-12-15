export function isSupabaseConfigured() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}

export function isEnterpriseSsoEnabled() {
  return process.env.NEXT_PUBLIC_SFI_ENTERPRISE_SSO_ENABLED === "true";
}
