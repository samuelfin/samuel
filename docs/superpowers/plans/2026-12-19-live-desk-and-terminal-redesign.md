# Live desk and terminal redesign — plan

> **Status:** approved 2026-12-19. Stage R built in code and checked (see "Stage R — as built"), except signed-in screenshots; Stages N, S and M not started.
> Covers the CEO's requests of 2026-12-19: a terminal that is understandable,
> light and dark mode, a link into the terminal, news that changes all day, AI
> stories written from our own charts and NGX moves, and a record of every
> story published.

## What the binding rules allow

| Request | What we can do | Rule that shapes it |
|---|---|---|
| AI writes stories every 5 minutes | The AI drafts every 5 minutes; a person approves before a story goes public. A quick-approve queue keeps that to one click. | 1, 10, 11 |
| Stories about NGX rises and falls | Built now; switched on only when the signed NGX licence covers display and derived content. Until then stories use approved economic data, official releases and licensed news. | 8 |
| Story links to wherever | Every claim cites an approved figure, document or licensed headline; the story page lists the links. | 2 |
| Record of every story | Append-only publication log: who or what drafted it, the data it used, who approved it, when it published, and any withdrawal with its reason. | 6 |
| News updating every hour | A licensed news API through one provider adapter, polled hourly (or faster if the licence allows). Headlines show with a link to the publisher. | 8, provider adapters |
| Weekly AI brief on market changes | Extends Vault Stage D storylines to a weekly market brief over approved data, reviewed by an editor. | 1, 10, 11 |

## Stage R — Terminal and admin redesign, light and dark mode

No outside gate. Can start as soon as this plan is approved.

The CEO's reference is a dark dashboard: graphite background, rounded cards, a
left sidebar with icons, stat cards with a coloured change line, coloured status
pills, a filterable table. We take the layout ideas, not another product's
branding; SAMUEL's mark, name and gold accent stay.

1. **One set of colour tokens with two themes.** `data-theme="dark|light"` on
   `<html>`, saved in a cookie so the page renders in the right theme with no
   flash, defaulting to the visitor's system setting. Replaces the dark-only
   tokens in `app/globals.css` and `app/styles/terminal.css`.
2. **Meaningful colours, used the same way everywhere.**
   - Green: price up, market open, approved, published, active.
   - Red: price down, market closed, rejected, withdrawn, failed.
   - Amber: pending, awaiting approval, pending verification.
   - Blue: information, links, AI-generated label.
   - Grey: inactive, no data yet.
   Each pill also carries a word ("Open", "Pending"), never colour alone.
3. **Terminal layout** following the reference: icon sidebar grouped into
   Markets, Companies, Economy, News & Research, My account; top bar with search,
   theme switch and account; dashboard of stat cards, a main chart card, a
   breakdown card and a filterable table. Empty states say "No data yet" or
   "Pending verification" plainly.
4. **Admin panel** on the same tokens, sidebar and components, so terminal and
   admin look like one product in both themes.
5. **Public site** gets the theme switch and a clear "Open Terminal" button in
   its header; the terminal gets a link back to the public site.
6. Checks: typecheck, full test suite, accessibility contrast in both themes,
   screenshots of each main screen in light and dark.

### Stage R — as built (2026-12-19)

- **Theme tokens.** `app/globals.css` holds one token set with a dark default, a
  light set under `:root[data-theme="light"]` and the same light set under
  `prefers-color-scheme: light` when no choice is saved. Status colours:
  `--up`/`--ok-bg` green, `--down`/`--bad-bg` red, `--warn`/`--warn-bg` amber,
  `--info` blue, `--violet` for AI-generated labels. Hard-coded colours in
  `globals.css` and `terminal.css` were replaced by tokens; print styles keep
  fixed black-on-white. The public site's `--pub-*` tokens gained a dark set.
- **Theme switch.** `components/theme-toggle.tsx` saves `sfi-theme=light|dark`
  in a cookie; `app/layout.tsx` renders it as `<html data-theme>` so there is no
  flash. In the terminal top bar, every admin top bar and the public header.
- **Terminal.** Icon sidebar with the brand, grouped modules (function codes
  shown quietly on hover, still typed in search), a data-feed card, top bar with
  search, NGX session pill (green open / red closed), clock, theme switch and
  account. Cards, stat tiles, tables, badges and buttons restyled.
- **NGX session pill.** `lib/market-session.ts` uses the weekday schedule
  10:00–14:30 WAT. It does not know exchange holidays or halts and says so.
  **To verify:** confirm these hours against NGX's published trading schedule
  before launch.
- **Admin.** One shared sidebar (`components/admin/admin-sidebar.tsx`,
  `admin-nav.tsx`) replaces fifteen per-page copies; the AI briefing, event-impact
  and international data pages, which had no admin frame, now use
  `components/admin/admin-shell.tsx`. Hiding a link is a convenience only:
  every page and action still checks the role on the server.
- **Way in.** "Open Terminal" in the public header and "Samuel Terminal" in the
  footer; "Public site" links back from the terminal and admin sidebars.
- **"Pending verification"** reads amber on the public strip, the economic
  snapshot and terminal tiles.
- **Checks (2026-12-19).** Typecheck clean; lint 0 errors; 1698/1698 tests pass.
  Every text token measured against every surface token, terminal/admin and
  public, in both themes: all at or above WCAG AA 4.5:1 (lowest 4.97 dark,
  4.57 light) after darkening light muted/green/amber/red/gold and the public
  faint text, and lightening dark muted and red. Public site and login
  screenshotted in both themes. **Still to do:** screenshots of the signed-in
  terminal and admin screens, which need a staff sign-in on `sfi-dev`.
- **Known, not from this stage:** in `next dev` the console logs CSP blocks of
  un-nonced inline `<style>` tags injected by the dev server; production builds
  are unaffected.

## Stage N — Licensed news wire (hourly)

Built now, switched on after a contract is signed.

1. `news` provider adapter: credentials, licence metadata (display allowed?
   full text or headline only? attribution wording? retention period?) and a
   kill switch. Default off.
2. Hourly collector stores headline, summary if licensed, publisher, link,
   published time, tickers/sectors, and the licence it arrived under. Nothing
   displays unless the licence allows display.
3. Home page rotating news strip and a News page that refresh on their own;
   clicking opens our story page with the publisher link and related SFI data
   (company, sector, chart).
4. Auto-tag each headline to companies and sectors with the Vault rules
   (pending tags, human-approved, as today).

**Candidate providers (to compare, not chosen).** Commercial display rights and
Nigerian coverage must be confirmed in writing before signing:
[NewsAPI.org](https://newsapi.org/pricing) (has a Nigeria business endpoint;
free tier is development-only),
[Currents](https://parallel.ai/articles/best-free-news-api) (reported to allow
commercial use with attribution),
[NewsData.io](https://www.capterra.com/p/266542/NewsDataio/pricing/),
[Tiingo News](https://api.tiingo.com/products/news-api) (display redistribution
is a paid option), [CityFalcon](https://www.cityfalcon.com/products/api/financial-news/pricing-api),
and direct syndication from Nigerian outlets such as BusinessDay or Nairametrics.

## Stage S — AI story desk (every 5 minutes, human-approved)

Built now, switched on after the AI provider, counsel and economist gates in
`docs/phase8-ai-analyst.md`.

1. A scheduler runs every 5 minutes and looks for something new: an approved
   observation, an approved announcement or document, a licensed headline, and
   (after the NGX licence) a price move past a threshold.
2. For each new event the Phase 8 adapter drafts a short story from approved
   data only, citing every figure. It writes a **pending** draft; nothing it
   writes is approved (rule 11). Duplicate events are skipped.
3. **Quick-approve queue** in the editorial desk: story, sources and chart side
   by side; approve, edit or reject in one click. Approved stories publish to
   editorial labelled "AI-generated, reviewed by <editor>".
4. **Publication log**: one append-only row per draft, approval, publication,
   correction and withdrawal, with the inputs used. Viewable in admin.
5. **Weekly market brief**: every Friday, a draft summarising the week's moves in
   our approved data and sectors, through the same queue.
6. Kill switch and per-day cost cap; switches default off.

## Stage M — Market-move stories from NGX prices

Waits on the signed NGX licence (rule 8). Adds price-move triggers to Stage S and
live price charts behind the existing market-data interface.

## Making the site show real data now

The site reads "Pending verification" because nothing is approved and licensed
yet. Without new contracts:

- World Bank and EIA series already have collectors and pending values. A staff
  member records their licences and approves the values in admin, and the
  economy charts fill in.
- Staff upload and approve documents and announcements; they appear on the
  public pages, and the Vault auto-tagger sorts them into sectors.
- Prices, NGX announcements feed and indices need the NGX licence.

## Order and dependencies

| Stage | Can start | Goes live when |
|---|---|---|
| R redesign + themes + terminal link | On approval | Merged and deployed |
| N news wire | On approval | News provider contract signed |
| S AI story desk + weekly brief | On approval | AI provider configured, counsel and economist sign-off |
| M NGX market stories | After N and S | NGX licence signed |

## Open decisions

- Which news provider (CEO, after comparing terms and Nigerian coverage).
- Whether every AI story needs approval, or a later counsel-approved category may
  auto-publish (today: every story needs approval, rule 11).
- Story volume: drafting every 5 minutes can produce more drafts than one editor
  can review; a minimum price-move size and a daily cap are needed.
- AI provider and cost budget per day.
