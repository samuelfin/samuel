"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { newsFeed } from "@/lib/data/news-feed";

export function NewsStrip({ stories }: { stories: ReturnType<typeof newsFeed> }) {
  const router = useRouter();
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden && !paused) router.refresh();
    }, 300_000);
    return () => window.clearInterval(timer);
  }, [router, paused]);
  if (!stories.length) return null;
  return <section className="news-strip" aria-label="Latest headlines">
    <a href="/news">News</a>
    <div className="news-window">
      <div className="news-track" data-static={paused || stories.length === 1}
        data-length={stories.length > 7 ? "long" : stories.length > 3 ? "medium" : "short"}>
        {[false, true].map(copy => <div key={String(copy)} aria-hidden={copy}>
          {stories.map(story => <a key={story.title} href={story.href} tabIndex={copy ? -1 : undefined}
            rel="noreferrer"><b>{story.label}</b> {story.title}{story.external && " ↗"}</a>)}
        </div>)}
      </div>
    </div>
    {stories.length > 1 && <button type="button" onClick={() => setPaused(!paused)}>{paused ? "Play" : "Pause"}</button>}
  </section>;
}
