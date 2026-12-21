"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  ["Home", "/"],
  ["News", "/news"],
  ["Markets", "/markets"],
  ["Companies", "/companies"],
  ["Economy", "/economy"],
  ["Research", "/research"],
  ["Screeners", "/screeners"],
  ["Brief", "/brief"],
  ["Sectors", "/sectors"],
  ["IPO Centre", "/ipo"],
] as const;

export function MainNav() {
  const path = usePathname();
  return (
    <nav className="pub-nav" aria-label="Main navigation">
      {links.map(([label, href]) => {
        const current = path === href || path.startsWith(href + "/");
        return <Link key={href} href={href} aria-current={current ? (path === href ? "page" : "location") : undefined}>{label}</Link>;
      })}
    </nav>
  );
}
