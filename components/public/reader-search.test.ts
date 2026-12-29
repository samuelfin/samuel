import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import ReaderSearch from "@/app/(public)/search/page";
import { listPublicCompanies, readerDirectory } from "@/lib/data/public";

vi.mock("@/lib/data/public", () => ({
  listPublicCompanies: vi.fn(async () => []),
  readerDirectory: {
    sectors: vi.fn(async () => []),
    publications: vi.fn(async () => []),
  },
}));

async function render(q: string | string[]) {
  return renderToStaticMarkup(await ReaderSearch({ searchParams: Promise.resolve({ q }) }));
}

it("skips lookups on blank search and handles repeated query parameters", async () => {
  vi.clearAllMocks();
  expect(await render("   ")).toContain("What are you looking for?");
  expect(listPublicCompanies).not.toHaveBeenCalled();
  expect(readerDirectory.publications).not.toHaveBeenCalled();
  expect(await render(["inflation", "other"])).toContain('href="/economy/cpi-headline-yoy"');
});

it("keeps available results, escapes input and never leaks errors when a source fails", async () => {
  vi.mocked(readerDirectory.publications).mockRejectedValueOnce(new Error("private database error"));
  const html = await render("inflation");
  expect(html).toContain("Partial results");
  expect(html).toContain("company publications");
  expect(html).toContain('href="/economy/inflation"');
  expect(html).not.toContain("private database error");
  expect(await render("<script>alert(1)</script>")).not.toContain("<script>");
});
