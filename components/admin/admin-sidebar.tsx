import Link from "next/link";
import { getSessionUser } from "@/lib/auth/session";
import { AdminNav } from "./admin-nav";

/**
 * The one admin sidebar every admin screen uses. Hiding a link is only a
 * convenience: each page and action still verifies the role on the server.
 */
export async function AdminSidebar() {
  const user = await getSessionUser();
  return (
    <aside className="admin-sidebar">
      <Link className="brand" href="/admin" aria-label="SFI administration">
        <span className="brand-mark">S</span>
        <span className="brand-copy"><strong>SAMUEL</strong><small>Administration</small></span>
      </Link>
      <AdminNav isPlatformAdmin={Boolean(user?.isPlatformAdmin)} />
      <div className="admin-sidebar-foot">
        <span className="secure-indicator" /> Staff session active
        <br />
        <small>Roles are verified on the server for every action.</small>
      </div>
    </aside>
  );
}
