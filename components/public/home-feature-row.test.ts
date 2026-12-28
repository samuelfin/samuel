import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { HomeFeatureRow } from "./home-feature-row";

it("keeps Dangote, SAMUEL Brief and Nigeria in figures as permanent features in reading order", () => {
  const html = renderToStaticMarkup(createElement(HomeFeatureRow));
  const titles = ["Dangote Refinery Intelligence Centre", "Intelligence in your inbox.", "Nigeria in figures"];
  const positions = titles.map((title) => html.indexOf(title));
  expect(positions[0]).toBeGreaterThan(-1);
  expect(positions[1]).toBeGreaterThan(positions[0]);
  expect(positions[2]).toBeGreaterThan(positions[1]);
  expect(html).toContain('href="/intelligence-centre"');
  expect(html).toContain('href="/brief"');
  expect(html).toContain('href="/economy"');
  expect(html).toContain("Newsletter delivery is not connected yet.");
});
