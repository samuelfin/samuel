import type { ReactNode } from "react";
import Link from "next/link";
import { signOut } from "@/app/auth/actions";
import { getSessionUser } from "@/lib/auth/session";
import { ThemeToggle } from "@/components/theme-toggle";
import { AdminSidebar } from "./admin-sidebar";

/** Full admin frame (sidebar and top bar) for desks that render their own content. */
export async function AdminShell({ title, children }: { title: string; children: ReactNode }) {
  const user = await getSessionUser();
  const name = user?.name ?? "Staff";
  return (
    <main className="admin-shell">
      <AdminSidebar />
      <section className="admin-main">
        <header className="admin-topbar">
          <div><Link href="/admin">Administration</Link><b>/</b><strong>{title}</strong></div>
          <div className="admin-user">
            <span className="admin-avatar">{name.slice(0, 1).toUpperCase()}</span>
            <span>{name}</span>
            {user?.mode === "authenticated" && <form action={signOut}><button>Sign out</button></form>}
          </div>
          <ThemeToggle />
        </header>
        <div className="admin-content">{children}</div>
      </section>
    </main>
  );
}
