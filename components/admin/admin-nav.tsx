"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

interface NavItem {
  href: string;
  label: string;
  /** SVG path, 24×24 line icon. */
  icon: string;
  adminOnly?: boolean;
}

const GROUPS: readonly { label: string; items: readonly NavItem[] }[] = [
  {
    label: "Control room",
    items: [
      { href: "/admin", label: "Overview", icon: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z" },
      { href: "/admin/users", label: "User access", icon: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 20a6 6 0 0 1 12 0M17 8v6M14 11h6", adminOnly: true },
      { href: "/admin/organisations", label: "Organisations", icon: "M4 20h16M6 20V8l6-4 6 4v12M10 20v-5h4v5", adminOnly: true },
    ],
  },
  {
    label: "Research desk",
    items: [
      { href: "/admin/documents", label: "Document review", icon: "M7 3h7l4 4v14H7zM14 3v4h4M10 13l2 2 3-4" },
      { href: "/admin/companies", label: "Companies", icon: "M4 20h16M6 20V6l6-2v16M12 8h6v12" },
      { href: "/admin/people", label: "Leadership", icon: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 6" },
      { href: "/admin/financials", label: "Figures", icon: "M5 20V10M10 20V5M15 20v-8M20 20v-5" },
      { href: "/admin/corporate-actions", label: "Corporate actions", icon: "M12 3v18M17 7H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6" },
      { href: "/admin/public-offers", label: "Public offers", icon: "M12 19V5M6 11l6-6 6 6M5 21h14" },
      { href: "/admin/announcements", label: "Announcements", icon: "M4 10v4h3l6 4V6L7 10zM17 9a4 4 0 0 1 0 6" },
      { href: "/admin/economic-calendar", label: "Economic calendar", icon: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" },
      { href: "/admin/editorial", label: "Editorial", icon: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4" },
      { href: "/admin/publications", label: "Publication centre", icon: "M4 4h16v16H4zM8 9h8M8 14h5" },
      { href: "/admin/newsroom", label: "Newsroom", icon: "M3 12h5l3-8 3 16 3-8h4" },
      { href: "/admin/releases", label: "Domestic releases", adminOnly:true, icon: "M4 5h16M4 12h16M4 19h16" },
      { href: "/admin/vault/processing", label: "PDF processing", icon: "M5 3h10l4 4v14H5zM8 12h8M8 16h8" },
    ],
  },
  {
    label: "Data and AI",
    items: [
      { href: "/admin/data-quality", label: "Data quality", adminOnly: true, icon: "M4 13h4l2-6 4 11 2-5h4" },
      { href: "/admin/international", label: "International data", icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c2.5 2.7 2.5 15.3 0 18M12 3c-2.5 2.7-2.5 15.3 0 18" },
      { href: "/admin/vault", label: "Samuel Vault", icon: "M4 7h16v13H4zM4 7l2-3h12l2 3M10 12h4" },
      { href: "/admin/vault/sector-review", label: "Sector tag review", icon: "M4 4h7l9 9-7 7-9-9zM8 8h.01" },
      { href: "/admin/vault/storylines", label: "Storylines", icon: "M5 5h14M5 10h14M5 15h9M5 20h6" },
      { href: "/admin/ai-briefings", label: "AI briefing review", icon: "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" },
      { href: "/admin/ai-events", label: "Event-impact desk", icon: "M13 3L5 14h6l-1 7 8-11h-6z" },
    ],
  },
];

/** Every admin desk in one place, so each screen shows the same navigation. */
export function AdminNav({ isPlatformAdmin }: { isPlatformAdmin: boolean }) {
  const pathname = usePathname();
  const all = GROUPS.flatMap((g) => g.items);
  // The longest matching prefix wins, so /admin/vault/storylines highlights Storylines, not Vault.
  const active = all
    .filter((item) => pathname === item.href || (item.href !== "/admin" && pathname.startsWith(`${item.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0];

  return (
    <nav className="admin-nav-list" aria-label="Administration">
      {GROUPS.map((group) => {
        const items = group.items.filter((item) => !item.adminOnly || isPlatformAdmin);
        if (!items.length) return null;
        return (
          <div className="admin-nav-group" key={group.label}>
            <div className="admin-nav-label">{group.label}</div>
            {items.map((item) => {
              const isActive = active?.href === item.href;
              return (
                <Link key={item.href} href={item.href} className={`admin-nav${isActive ? " active" : ""}`} aria-current={isActive ? "page" : undefined}>
                  <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={item.icon} /></svg>
                  {item.label}
                </Link>
              );
            })}
          </div>
        );
      })}
      <div className="admin-nav-group">
        <div className="admin-nav-label">Go to</div>
        <Link className="admin-nav" href="/terminal">
          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h16v14H4zM8 10l3 2-3 2M13 14h3" /></svg>
          Terminal
        </Link>
        <Link className="admin-nav" href="/">
          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 11l8-7 8 7v9H4zM10 20v-6h4v6" /></svg>
          Public site
        </Link>
      </div>
    </nav>
  );
}
