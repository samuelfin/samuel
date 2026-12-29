import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { MainNav } from "./main-nav";

vi.mock("next/navigation", () => ({ usePathname: () => "/companies/test" }));

it("keeps all public sections and keyboard-operable search in the initial markup", () => {
  const html = renderToStaticMarkup(createElement(MainNav));
  expect(html).toContain('aria-current="location"');
  expect(html).toContain("<summary>More</summary>");
  expect(html).toContain('action="/search"');
  expect(html).toContain('aria-label="Search Samuel"');
  for (const path of ["/", "/news", "/markets", "/companies", "/economy", "/research",
    "/screeners", "/sectors", "/brief", "/ipo", "/calendar", "/intelligence-centre"]) {
    expect(html).toContain(`href="${path}"`);
  }
});
