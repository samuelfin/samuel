import type { PublicAnnouncement, PublicEditorial } from "./public";

export function newsFeed(announcements: PublicAnnouncement[], articles: PublicEditorial[]) {
  const stories = [
    ...articles.filter(item => item.status === "published").map(item => ({
      title: item.title, summary: item.standfirst, date: item.publishedAt,
      label: item.kind.replaceAll("_", " ") + (item.aiAssisted ? " · AI-assisted" : ""),
      href: "/research/" + item.slug, external: false,
    })),
    ...announcements.filter(item => item.status === "published" && /^https?:\/\//i.test(item.sourceUri)).map(item => ({
      title: item.headline, summary: item.summary, date: item.announcedAt,
      label: item.companyName ?? "Market disclosure", href: item.sourceUri, external: true,
    })),
  ].sort((a,b) => Date.parse(b.date ?? "1970-01-01") - Date.parse(a.date ?? "1970-01-01"));
  const seen = new Set<string>();
  return stories.filter(story => {
    const key = story.title.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
