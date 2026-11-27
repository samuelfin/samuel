import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  dayBefore,
  findSourceDocument,
  missingSources,
  planRenames,
  projectRefOf,
  PILOT_HISTORY_FROM,
  SFI_DEV_PROJECT_REF,
} from "./seed-renames.mjs";

/**
 * The seed writes two claims about real companies: that each was formerly
 * called something else, and that it formerly traded under another ticker. Both
 * are published to readers, so what this file holds the line on is not
 * plumbing:
 *
 *   * the rename block and the prose `source` field cannot drift apart, because
 *     verify:ngx reads one and the seed reads the other;
 *   * a cited bulletin that is missing, unapproved, unlicensed or unpaginated
 *     stops the whole run — never some of it;
 *   * the former symbol's window closes the day before the new name took
 *     effect, so the two never both read as current;
 *   * and the valid_from placeholder never reaches a reader.
 */

interface PilotCompany {
  name: string;
  ticker: string;
  priorName?: string;
  priorTicker?: string;
  source?: string;
  rename?: {
    formerName: string;
    formerSlug: string;
    formerTicker: string;
    effectiveOn: string;
    effectivePrecision: string;
    note?: string;
    document: { reference: string; kind: string; page: number | null };
  };
}

const pilotPath = fileURLToPath(new URL("./pilot-companies.json", import.meta.url));
const pilot: { companies: PilotCompany[] } = JSON.parse(readFileSync(pilotPath, "utf8"));

/** "2025-03-05" as the exchange's bulletin writes it: "5 March 2025". */
function asPublished(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${iso}T00:00:00Z`),
  );
}

type Plan = ReturnType<typeof planRenames>[number];

const plan: Plan[] = planRenames(pilot);

function approvedDocument(reference: string, overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    title: `NGX market bulletin ${reference} — change of name`,
    company_id: null,
    review_status: "approved",
    licence_class: "public_official",
    ...overrides,
  };
}

describe("the renames the seed would write", () => {
  it("is the two the pilot list records, and no others", () => {
    expect(plan.map((entry: Plan) => entry.companyName)).toEqual(["First HoldCo Plc", "HBM Nigeria Plc"]);
    expect(plan).toHaveLength(pilot.companies.filter((c) => c.rename).length);
  });

  it("cannot drift from the prose source the NGX check reads", () => {
    for (const company of pilot.companies) {
      if (!company.rename) continue;
      const rename = company.rename;
      // The two fields describe one event. If somebody corrects one, this fails
      // rather than letting the seed cite a date nobody published.
      expect(rename.formerName, company.name).toBe(company.priorName);
      expect(rename.formerTicker, company.name).toBe(company.priorTicker);
      expect(company.source, company.name).toContain(rename.document.reference);
      expect(company.source, company.name).toContain(asPublished(rename.effectiveOn));
      expect(company.source, company.name).toContain(rename.formerTicker);
    }
  });

  it("writes the former address down rather than deriving it", () => {
    expect(plan.map((entry: Plan) => entry.formerSlug)).toEqual(["fbn-holdings-plc", "lafarge-africa-plc"]);
    for (const entry of plan) {
      expect(entry.formerSlug, entry.companyName).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      // It is a former address, never the one the company lives at now.
      expect(entry.formerSlug).not.toBe(
        entry.companyName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, ""),
      );
    }
  });

  it("keeps the precision the bulletin gave, and a date that parses", () => {
    for (const entry of plan) {
      expect(["day", "month", "year"], entry.companyName).toContain(entry.effectivePrecision);
      expect(entry.effectiveOn, entry.companyName).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(plan[0].effectiveOn).toBe("2025-03-05");
    expect(plan[1].effectiveOn).toBe("2026-07-09");
  });

  it("closes the former symbol the day before the new name took effect", () => {
    expect(plan[0].symbolClosedOn).toBe("2025-03-04");
    expect(plan[1].symbolClosedOn).toBe("2026-07-08");
    for (const entry of plan) {
      expect(entry.symbolClosedOn! < entry.effectiveOn, entry.companyName).toBe(true);
      expect(entry.symbolClosedOn! > PILOT_HISTORY_FROM, entry.companyName).toBe(true);
    }
  });
});

describe("dayBefore", () => {
  it("steps back across a month and a leap day", () => {
    expect(dayBefore("2026-07-09")).toBe("2026-07-08");
    expect(dayBefore("2025-03-01")).toBe("2025-02-28");
    expect(dayBefore("2024-03-01")).toBe("2024-02-29");
    expect(dayBefore("2025-01-01")).toBe("2024-12-31");
  });

  it("refuses something that is not a date rather than returning one", () => {
    expect(() => dayBefore("not-a-date")).toThrow(/Not a date/);
  });
});

describe("the sfi-dev guard", () => {
  it("allowlists the project ref in the script rather than reading it from .env.local", () => {
    expect(SFI_DEV_PROJECT_REF).toMatch(/^[a-z0-9]{16,32}$/);
    const source = readFileSync(fileURLToPath(new URL("./seed-renames.mjs", import.meta.url)), "utf8");
    // The ref is a literal here. Reading it from the same file being checked
    // would prove nothing: .env.local is exactly what might point at production.
    expect(source).toContain(`export const SFI_DEV_PROJECT_REF = "${SFI_DEV_PROJECT_REF}"`);
    expect(source).toContain("projectArg !== SFI_DEV_PROJECT_REF");
    expect(source).toContain("envRef !== SFI_DEV_PROJECT_REF");
  });

  it("reads a project ref only out of a Supabase API URL", () => {
    expect(projectRefOf(`https://${SFI_DEV_PROJECT_REF}.supabase.co`)).toBe(SFI_DEV_PROJECT_REF);
    expect(projectRefOf("https://example.com")).toBeNull();
    expect(projectRefOf("")).toBeNull();
    expect(projectRefOf(undefined)).toBeNull();
  });
});

describe("the source check, which runs before anything is written", () => {
  it("names every bulletin to upload when the register is empty", () => {
    const problems = missingSources(plan, []);
    expect(problems).toHaveLength(2);
    expect(problems.map((p: { reference: string }) => p.reference)).toEqual([
      "NGXREG/IRD/MB15/25/03/5",
      "NGXREG/IRD/MB76/26/07/09",
    ]);
    for (const problem of problems) {
      expect(problem.problem).toContain("not in documents");
      expect(problem.company).toBeTruthy();
      expect(problem.kind).toBe("circular");
    }
  });

  it("refuses a bulletin that is uploaded but not yet approved", () => {
    const documents = plan.map((entry: Plan) =>
      approvedDocument(entry.document.reference, { review_status: "pending" }),
    );
    const problems = missingSources(plan, documents);
    expect(problems).toHaveLength(2);
    expect(problems[0].problem).toContain("approve it on the documents desk");
  });

  it("refuses a bulletin whose licence class is unverified", () => {
    const documents = plan.map((entry: Plan) =>
      approvedDocument(entry.document.reference, { licence_class: "unverified" }),
    );
    const problems = missingSources(plan, documents);
    expect(problems).toHaveLength(2);
    expect(problems[0].problem).toContain("licence class is unverified");
  });

  it("refuses an approved bulletin whose page has not been confirmed", () => {
    const documents = plan.map((entry: Plan) => approvedDocument(entry.document.reference));
    const problems = missingSources(plan, documents);
    // This is the state the repository is in today: nobody has read the
    // change-of-name wording, so no page can be cited.
    expect(problems).toHaveLength(2);
    for (const problem of problems) expect(problem.problem).toContain("page not recorded");
  });

  it("is satisfied only when the bulletin is approved, licensed and paginated", () => {
    const paginated = plan.map((entry: Plan) => ({ ...entry, document: { ...entry.document, page: 1 } }));
    const documents = paginated.map((entry: Plan) => approvedDocument(entry.document.reference));
    expect(missingSources(paginated, documents)).toEqual([]);
  });

  it("matches a bulletin on its own reference, not on a company's name", () => {
    const entry = plan[0];
    const other = approvedDocument("NGXREG/IRD/MB99/99/99/9");
    expect(findSourceDocument(entry, [other])).toBeNull();
    expect(findSourceDocument(entry, [approvedDocument(entry.document.reference)])).not.toBeNull();
  });

  it("will not take another company's filing as evidence", () => {
    const entry = plan[0];
    const someoneElses = approvedDocument(entry.document.reference, {
      company_id: "99999999-9999-9999-9999-999999999999",
    });
    expect(findSourceDocument(entry, [someoneElses], "11111111-1111-1111-1111-111111111111")).toBeNull();
  });
});

describe("the valid_from placeholder", () => {
  it("is the start of SFI's own coverage, and is said to be a placeholder", () => {
    expect(PILOT_HISTORY_FROM).toBe("2020-01-01");
    const source = readFileSync(fileURLToPath(new URL("./seed-renames.mjs", import.meta.url)), "utf8");
    expect(source).toContain("forced placeholder");
    expect(source).toContain("valid_from_is_placeholder");
  });

  it("never reaches a reader, because the reader's query does not select it", () => {
    const companies = readFileSync(fileURLToPath(new URL("../lib/data/companies.ts", import.meta.url)), "utf8");
    const embeds = companies.match(/instrument_identifiers\(([^)]*)\)/g) ?? [];
    expect(embeds.length).toBeGreaterThan(0);
    for (const embed of embeds) {
      // valid_to says whether a symbol is current, which a reader needs.
      // valid_from would be the placeholder, which nobody published.
      expect(embed).not.toContain("valid_from");
    }
    expect(companies).not.toContain("validFrom");
  });

  it("is not rendered by any company-facing surface", () => {
    const surfaces = [
      "../app/(terminal)/companies/page.tsx",
      "../app/(terminal)/companies/[slug]/shared.tsx",
      "../components/terminal/company-panels.tsx",
    ];
    for (const surface of surfaces) {
      const text = readFileSync(fileURLToPath(new URL(surface, import.meta.url)), "utf8");
      expect(text, surface).not.toContain("valid_from");
      expect(text, surface).not.toContain("validFrom");
    }
  });
});
