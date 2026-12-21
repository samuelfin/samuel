import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ShellProvider } from "./shell-context";
import { SidebarNav } from "./sidebar-nav";

vi.mock("next/navigation", () => ({ usePathname: () => "/terminal" }));

function menu(showAdmin: boolean, showDataDesks: boolean) {
  const nav = createElement(SidebarNav, { showAdmin, showDataDesks });
  return renderToStaticMarkup(createElement(ShellProvider, null, nav));
}

it("puts the three mobile admin shortcuts before Markets in reading order", () => {
  const html = menu(true, false);
  const firstGroup = html.split(">Markets<")[0];
  expect([...firstGroup.matchAll(/href="([^"]+)"/g)].map(match => match[1]))
    .toEqual(["/admin", "/admin/vault", "/admin/international"]);
  expect(html).toContain("desktop-admin");
});

it("shows only permitted data desks to staff and no staff links without access", () => {
  const html = menu(false, true);
  expect(html).not.toContain('href="/admin"');
  expect(html).toContain('href="/admin/vault"');
  expect(html).toContain('href="/admin/international"');
  expect(menu(false, false)).not.toContain('href="/admin');
});
