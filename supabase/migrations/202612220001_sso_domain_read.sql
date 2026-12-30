-- The platform-admin Organisations page lists domains through the server client.
-- Domain changes continue through the audited functions only.
revoke all on public.organisation_sso_domains from service_role;
grant select on public.organisation_sso_domains to service_role;
