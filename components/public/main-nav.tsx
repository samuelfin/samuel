"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";

const links = [
  ["Home", "/"],
  ["News", "/news"],
  ["Markets", "/markets"],
  ["Companies", "/companies"],
  ["Economy", "/economy"],
  ["Research", "/research"],
] as const;

const more = [
  ["Screeners", "/screeners"],
  ["Brief", "/brief"],
  ["Sectors", "/sectors"],
  ["IPO Centre", "/ipo"],
  ["Calendar", "/calendar"],
  ["Dangote Refinery", "/intelligence-centre"],
] as const;

export function MainNav() {
  const path = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  function link([label, href]: readonly [string, string]) {
    const current = path === href || path.startsWith(href + "/");
    return <Link key={href} href={href} onClick={() => {
      if (menu.current) menu.current.open = false;
    }} aria-current={current ? (path === href ? "page" : "location") : undefined}>{label}</Link>;
  }
  return (
    <div className="reader-tools" key={path}>
      <nav className="reader-primary" aria-label="Main navigation">{links.map(link)}</nav>
      <details className="reader-more" ref={menu} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }} onKeyDown={event => {
        if (event.key === "Escape") {
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }
      }}>
        <summary>More</summary>
        <nav aria-label="More sections">{more.map(link)}</nav>
      </details>
      <form action="/search" role="search" className="reader-search">
        <input type="search" name="q" aria-label="Search Samuel" placeholder="Search Samuel" maxLength={100} required />
        <button type="submit">Search</button>
      </form>
    </div>
  );
}
