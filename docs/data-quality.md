# Data quality and freshness

Rules live in `lib/indicator-display.ts` (display, status) and `lib/data-quality.ts` (reviewer warnings, licence state, alerts). Every page that shows an economic figure uses them.

## Status

| Status | Rule |
|---|---|
| Current | Verified, and today is before the "due" date |
| Update due / Delayed | Today is on or after the "due" / "late" date |
| Historical | Any series outside the seven current indicators |
| Pending verification | Nothing approved and displayable |
| Under review | The newest approved figure failed a display check. It is withheld, and an older figure is not shown in its place |
| Temporarily unavailable | The figure could not be read. This says nothing about verification |

The windows below are SFI's monitoring choices, **not** publisher deadlines. Review them against each official calendar.

| Series | Due | Late | Counted from |
|---|---:|---:|---|
| USD/NGN | 1 | 3 | missed working days |
| Gross external reserves | 5 | 10 | missed working days |
| MPR | 100 | 130 | days since the last recorded decision |
| Headline and food inflation | 20 | 30 | days after the next month closes |
| Real GDP growth | 60 | 100 | days after the next quarter closes |
| Crude oil production | 30 | 50 | days after the next month closes |

Weekends and fixed-date holidays are skipped. Moveable holidays are not known in advance, so a rate can read "update due" after one.

## Reviewer warnings

`/admin/releases` flags likely scale errors, a percentage typed as a decimal, exchange-rate moves above 10%, repeats and revisions. Warnings never block or change a figure.

## Monitoring

`/admin/data-quality` is read-only and limited to platform administrators. A section that cannot be read says so.

## Not built

- Email alerts: no approved provider.
- An assigned reviewer for each indicator: needs a named owner, and a new table.
- Separate licence fields for storage, public display and subscriber display. The register records retention days and one display permission.
- Historical downloads: the reader view does not expose whether a licence allows export.
