-- View functions run with the caller's EXECUTE privileges. The server needs
-- the same two read-only checks already available to anonymous visitors.
grant execute on function public.public_company_statements(uuid) to service_role;
grant execute on function public.is_displayable_source(uuid) to service_role;
