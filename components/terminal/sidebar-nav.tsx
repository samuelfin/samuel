"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MODULES, MODULE_GROUPS, moduleForPath } from "@/lib/catalog/modules";
import type { ReactNode } from "react";
import { useShell } from "./shell-context";
import { ModuleIcon } from "./module-icon";

export function SidebarNav({ showAdmin, showDataDesks, brand, footer }: { showAdmin: boolean; showDataDesks: boolean; brand?: ReactNode; footer?: ReactNode }) {
  const pathname = usePathname();
  const active = moduleForPath(pathname);
  const { navOpen, setNavOpen } = useShell();
  const close = () => setNavOpen(false);
  const adminLink = showAdmin && (
    <li>
      <Link href="/admin" className="nav-link" onClick={close}>
        <ModuleIcon code="ADM" />
        <span className="nav-label">Administration</span>
        <span className="nav-code">ADM</span>
      </Link>
    </li>
  );

  return (
    <>
      <nav
        id="term-nav"
        className={`term-nav${navOpen ? " is-open" : ""}`}
        aria-label="Terminal modules"
        onKeyDown={(event) => {
          if (event.key === "Escape") close();
        }}
      >
        {brand && <div className="term-side-brand">{brand}</div>}
        {(showAdmin || showDataDesks) && (
          <div className="nav-group mobile-staff">
            <div className="nav-group-label">SFI</div>
            <ul>
              {adminLink}
              <li>
                <Link href="/admin/vault" className="nav-link" onClick={close}>
                  <ModuleIcon code="VAULT" />
                  <span className="nav-label">Samuel Vault</span>
                </Link>
              </li>
              <li>
                <Link href="/admin/international" className="nav-link" onClick={close}>
                  <ModuleIcon code="ECO" />
                  <span className="nav-label">International Data</span>
                </Link>
              </li>
            </ul>
          </div>
        )}
        {MODULE_GROUPS.map((group) => (
          <div className="nav-group" key={group}>
            <div className="nav-group-label">{group}</div>
            <ul>
              {MODULES.filter((m) => m.group === group).map((m) => {
                const isActive = active?.href === m.href;
                return (
                  <li key={m.code}>
                    <Link
                      href={m.href}
                      className={`nav-link${isActive ? " is-active" : ""}`}
                      aria-current={isActive ? "page" : undefined}
                      title={m.description}
                      onClick={close}
                    >
                      <ModuleIcon code={m.code} />
                      <span className="nav-label">{m.label}</span>
                      <span className="nav-code">{m.code}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {showAdmin && (
          <div className="nav-group desktop-admin">
            <div className="nav-group-label">SFI</div>
            <ul>{adminLink}</ul>
          </div>
        )}
        {footer && <div className="term-side-foot">{footer}</div>}
      </nav>
      {navOpen && <button type="button" className="term-scrim" aria-label="Close navigation" onClick={close} />}
    </>
  );
}
