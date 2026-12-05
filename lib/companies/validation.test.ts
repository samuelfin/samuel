import { describe, expect, it } from "vitest";
import {
  normalizeSlug,
  normalizeSymbol,
  slugify,
  validateCompany,
  validateInstrumentVerification,
  type CompanyInput,
  type InstrumentVerificationInput,
} from "./validation";

function input(overrides: Partial<CompanyInput> = {}): CompanyInput {
  return {
    name: "Example Cement Plc",
    slug: "example-cement",
    listingStatus: "listed",
    ngxSymbol: "EXCEM",
    ...overrides,
  };
}

describe("slugify", () => {
  it("joins words with single hyphens", () => {
    expect(slugify("Dangote Cement Plc")).toBe("dangote-cement-plc");
  });

  it("collapses runs of punctuation and spaces", () => {
    expect(slugify("Trans—Atlantic   Holdings, PLC.")).toBe("trans-atlantic-holdings-plc");
  });

  it("leaves nothing dangerous in the result", () => {
    for (const raw of ["../../etc/passwd", "https://evil.test/x", "a/b?c=1#d", "<script>alert(1)</script>"]) {
      const slug = slugify(raw);
      expect(slug).not.toMatch(/[/:?#<>%.]/);
      if (slug) expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
  });

  it("does not leave a trailing hyphen after truncating", () => {
    const slug = slugify(`${"ab ".repeat(60)}`);
    expect(slug.endsWith("-")).toBe(false);
    expect(slug.length).toBeLessThanOrEqual(120);
  });
});

describe("resolving an address cannot produce a redirect target", () => {
  /**
   * /companies/[slug] builds its redirect as `/companies/${destination}`, and the
   * destination is always a companies.slug read back from the database. These two
   * functions decide what is looked up in the first place, so anything they let
   * through has to be inert. A value that escaped here is the one way the page
   * could become an open redirect.
   */
  const hostile = [
    "//evil.test",
    "///evil.test",
    "\\\\evil.test",
    "\\evil.test",
    "https://evil.test",
    "http:/evil.test",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "../../admin",
    "..%2f..%2fadmin",
    "%2e%2e%2fadmin",
    // Double-encoded: the route param arrives decoded once already.
    "%252e%252e%252fadmin",
    "a/b",
    "a?b=1",
    "a#b",
    "a%00b",
    // CRLF, for response splitting.
    "a%0d%0aLocation:%20https://evil.test",
    "a\r\nLocation: https://evil.test",
    "a b",
    "-leading-hyphen",
    "trailing-hyphen-",
    "double--hyphen",
    "x".repeat(121),
    "a",
    "",
    "   ",
    // A lone malformed escape makes decodeURIComponent throw.
    "%",
    "%zz",
  ];

  for (const attempt of hostile) {
    // Asserting null, not merely "inert if it was accepted". The weaker form
    // passed even with the length bounds deleted, which is no test at all.
    it(`refuses ${JSON.stringify(attempt)} as an address`, () => {
      expect(normalizeSlug(attempt)).toBeNull();
    });

    it(`refuses ${JSON.stringify(attempt)} as a ticker`, () => {
      expect(normalizeSymbol(attempt)).toBeNull();
    });
  }

  it("accepts the addresses a company legitimately has", () => {
    expect(normalizeSlug("dangote-cement")).toBe("dangote-cement");
    expect(normalizeSlug("DANGOTE-CEMENT")).toBe("dangote-cement");
    expect(normalizeSlug("  dangote-cement  ")).toBe("dangote-cement");
    expect(normalizeSlug("updc")).toBe("updc");
  });

  it("accepts a ticker however it is typed", () => {
    expect(normalizeSymbol("dangcem")).toBe("DANGCEM");
    expect(normalizeSymbol("DANGCEM")).toBe("DANGCEM");
    expect(normalizeSymbol(" gtco ")).toBe("GTCO");
    expect(normalizeSymbol("GTCO.A")).toBe("GTCO.A");
  });

  it("never throws, whatever arrives in the path", () => {
    for (const attempt of [...hostile, "\uD800", "%E0%A4%A", "\u0000"]) {
      expect(() => normalizeSlug(attempt)).not.toThrow();
      expect(() => normalizeSymbol(attempt)).not.toThrow();
    }
  });
});

describe("a company needs a name and an address", () => {
  it("accepts a well-formed profile", () => {
    const result = validateCompany(input());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.slug).toBe("example-cement");
      expect(result.ngxSymbol).toBe("EXCEM");
    }
  });

  it("refuses an empty name", () => {
    const result = validateCompany(input({ name: "   " }));
    expect(result).toMatchObject({ ok: false });
  });

  it("derives the address from the name when none is given", () => {
    const result = validateCompany(input({ slug: "" }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.slug).toBe("example-cement-plc");
  });

  it("normalises a given address rather than refusing its spacing", () => {
    const result = validateCompany(input({ slug: "  Example   Cement  " }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.slug).toBe("example-cement");
  });

  it("refuses a name that reduces to no address", () => {
    const result = validateCompany(input({ name: "!!! ???", slug: "" }));
    expect(result).toMatchObject({ ok: false });
  });

  it("refuses a name carrying a line break", () => {
    const result = validateCompany(input({ name: "Example\nCement Plc" }));
    expect(result).toMatchObject({ ok: false });
  });

  it("refuses a name beyond 200 characters", () => {
    expect(validateCompany(input({ name: "x".repeat(201) })).ok).toBe(false);
  });
});

describe("the ticker", () => {
  it("is upper-cased", () => {
    const result = validateCompany(input({ ngxSymbol: "excem" }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.ngxSymbol).toBe("EXCEM");
  });

  it("allows a dot, as some NGX symbols carry one", () => {
    expect(validateCompany(input({ ngxSymbol: "GTCO.A" })).ok).toBe(true);
  });

  it("refuses spaces, slashes and markup", () => {
    for (const symbol of ["A B", "A/B", "<b>", "A'B", "TOOLONGSYMBOL12345"]) {
      expect(validateCompany(input({ ngxSymbol: symbol })).ok, symbol).toBe(false);
    }
  });

  it("is required for a listed company", () => {
    const result = validateCompany(input({ listingStatus: "listed", ngxSymbol: "" }));
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.error).toMatch(/NGX symbol/i);
  });

  it("is not required before a company lists", () => {
    const result = validateCompany(input({ listingStatus: "pre_listing", ngxSymbol: "" }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.ngxSymbol).toBeNull();
  });

  it("is not required once a company has gone", () => {
    for (const status of ["delisted", "unlisted", "suspended"]) {
      expect(validateCompany(input({ listingStatus: status, ngxSymbol: "" })).ok, status).toBe(true);
    }
  });
});

describe("the listing status", () => {
  it("refuses anything outside the five", () => {
    for (const status of ["approved", "LISTED", "", "pending", "'; drop table companies; --"]) {
      expect(validateCompany(input({ listingStatus: status })).ok, status).toBe(false);
    }
  });
});

describe("the website", () => {
  it("accepts an ordinary https address", () => {
    const result = validateCompany(input({ website: "https://issuer.test/investors" }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.website).toBe("https://issuer.test/investors");
  });

  it("refuses a scheme that is not http", () => {
    for (const url of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "//evil.test",
      "evil.test",
      "file:///etc/passwd",
    ]) {
      expect(validateCompany(input({ website: url })).ok, url).toBe(false);
    }
  });

  it("refuses a line break before the scheme, which the column's check would let through", () => {
    // `^https?://` in Postgres is not newline-sensitive, so the database alone
    // would reject this one — but a tab or newline inside the address is stripped
    // by browsers, which is how `java\nscript:` becomes a live scheme. Neither
    // shape is allowed to reach a stored link.
    for (const url of ["\njavascript:alert(1)", "https://ok.test\njavascript:alert(1)", "java\nscript:alert(1)"]) {
      expect(validateCompany(input({ website: url })).ok, JSON.stringify(url)).toBe(false);
    }
  });

  it("refuses an address with a space in it", () => {
    expect(validateCompany(input({ website: "https://issuer.test/a b" })).ok).toBe(false);
  });
});

describe("the listing board", () => {
  it("accepts the three current NGX boards", () => {
    for (const board of ["Premium Board", "Main Board", "Growth Board"]) {
      expect(validateCompany(input({ listingBoard: board })).ok, board).toBe(true);
    }
  });

  it("accepts ASeM, which delisted history still needs", () => {
    expect(validateCompany(input({ listingBoard: "ASeM" })).ok).toBe(true);
  });

  it("treats an empty board as none given", () => {
    const result = validateCompany(input({ listingBoard: "  " }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.listingBoard).toBeNull();
  });

  it("refuses one too short or too long to be a board name", () => {
    expect(validateCompany(input({ listingBoard: "M" })).ok).toBe(false);
    expect(validateCompany(input({ listingBoard: "x".repeat(61) })).ok).toBe(false);
  });
});

describe("editing", () => {
  it("requires a reason", () => {
    const result = validateCompany(input({ isEdit: true }));
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.error).toMatch(/why/i);
  });

  it("accepts a reason", () => {
    const result = validateCompany(input({ isEdit: true, changeReason: "Renamed at the 2026 AGM" }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.changeReason).toBe("Renamed at the 2026 AGM");
  });

  it("does not require one when creating", () => {
    expect(validateCompany(input({ isEdit: false })).ok).toBe(true);
  });

  it("refuses a reason beyond 500 characters", () => {
    expect(validateCompany(input({ isEdit: true, changeReason: "x".repeat(501) })).ok).toBe(false);
  });
});

describe("the sector", () => {
  it("accepts an id from the catalogue", () => {
    expect(validateCompany(input({ sectorId: "industrial_goods" })).ok).toBe(true);
  });

  it("refuses anything that is not an id", () => {
    for (const sector of ["Industrial Goods", "industrial-goods", "'; drop table sectors; --", "A"]) {
      expect(validateCompany(input({ sectorId: sector })).ok, sector).toBe(false);
    }
  });
});

describe("validateInstrumentVerification", () => {
  const NOW = new Date("2026-12-03T09:40:00.000Z");
  const INSTRUMENT = "22222222-2222-4222-8222-222222222222";
  const DOCUMENT = "33333333-3333-4333-8333-333333333333";

  function verification(
    overrides: Partial<InstrumentVerificationInput> = {},
  ): InstrumentVerificationInput {
    return {
      instrumentId: INSTRUMENT,
      evidenceUri: "https://ngx.test/directory/EXCEM",
      observedSymbol: "EXCEM",
      retrievedAt: "2026-12-03T10:30",
      ...overrides,
    };
  }

  it("carries the ticker the verifier read, upper-cased and trimmed", () => {
    const result = validateInstrumentVerification(verification({ observedSymbol: "  excem " }), NOW);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.observedSymbol).toBe("EXCEM");
  });

  it("reads a blank ticker as 'the page showed none'", () => {
    const result = validateInstrumentVerification(verification({ observedSymbol: "  " }), NOW);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.observedSymbol).toBeNull();
  });

  it("refuses a ticker that is not shaped like one", () => {
    for (const bad of ["EX CEM", "1ABC", "EXCEM!", "A", "X".repeat(20)]) {
      const result = validateInstrumentVerification(verification({ observedSymbol: bad }), NOW);
      expect(result.ok, bad).toBe(false);
    }
  });

  it("refuses control characters in the ticker, the directory page and the note", () => {
    for (const over of [
      { observedSymbol: "EX" + String.fromCharCode(10) + "CEM" },
      { evidenceUri: "https://ngx.test/x" + String.fromCharCode(10) + "y" },
      { note: "line" + String.fromCharCode(7) + "break" },
    ]) {
      expect(validateInstrumentVerification(verification(over), NOW).ok).toBe(false);
    }
  });

  it("accepts a directory URL with its retrieval time", () => {
    const result = validateInstrumentVerification(verification(), NOW);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.evidenceUri).toBe("https://ngx.test/directory/EXCEM");
      expect(result.evidenceDocumentId).toBeNull();
      expect(result.evidencePage).toBeNull();
    }
  });

  it("reads the retrieval time as Lagos time, so the current minute is not an hour ahead", () => {
    // 10:30 typed in Lagos is 09:30Z — before this NOW of 09:40Z. Read in the
    // server's zone (UTC in production) it would be 10:30Z, which the database
    // refuses as retrieved in the future.
    const result = validateInstrumentVerification(verification(), NOW);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.retrievedAtIso).toBe("2026-12-03T09:30:00.000Z");
  });

  it("floors the retrieval time to the minute, so client clock skew is not a future time", () => {
    const result = validateInstrumentVerification(
      verification({ retrievedAt: "2026-12-03T10:30:59" }),
      NOW,
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.retrievedAtIso).toBe("2026-12-03T09:30:00.000Z");
  });

  it("accepts a retrieval time that already carries a zone", () => {
    const result = validateInstrumentVerification(
      verification({ retrievedAt: "2026-12-03T09:30:00Z" }),
      NOW,
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.retrievedAtIso).toBe("2026-12-03T09:30:00.000Z");
  });

  it("requires an instrument", () => {
    expect(validateInstrumentVerification(verification({ instrumentId: "" }), NOW).ok).toBe(false);
    expect(validateInstrumentVerification(verification({ instrumentId: "not-a-uuid" }), NOW).ok).toBe(false);
  });

  it("requires evidence: a directory URL or a document", () => {
    const result = validateInstrumentVerification(verification({ evidenceUri: "" }), NOW);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/directory page, or a document/i);
  });

  it("requires the URL to be http or https", () => {
    for (const uri of ["javascript:alert(1)", "ftp://ngx.test/x", "ngx.test/directory"]) {
      expect(validateInstrumentVerification(verification({ evidenceUri: uri }), NOW).ok).toBe(false);
    }
  });

  it("requires a page with a cited document", () => {
    const missing = validateInstrumentVerification(
      verification({ evidenceUri: "", evidenceDocumentId: DOCUMENT }),
      NOW,
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toMatch(/page of the document/i);

    const zero = validateInstrumentVerification(
      verification({ evidenceUri: "", evidenceDocumentId: DOCUMENT, evidencePage: "0" }),
      NOW,
    );
    expect(zero.ok).toBe(false);

    const good = validateInstrumentVerification(
      verification({ evidenceUri: "", evidenceDocumentId: DOCUMENT, evidencePage: "3" }),
      NOW,
    );
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.evidenceDocumentId).toBe(DOCUMENT);
      expect(good.evidencePage).toBe(3);
      expect(good.evidenceUri).toBeNull();
    }
  });

  it("rejects a document reference that is not a reference", () => {
    expect(
      validateInstrumentVerification(verification({ evidenceDocumentId: "the circular" }), NOW).ok,
    ).toBe(false);
  });

  it("requires a retrieval time, and refuses an unreadable one", () => {
    const empty = validateInstrumentVerification(verification({ retrievedAt: "" }), NOW);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toMatch(/when the evidence was retrieved/i);
    expect(validateInstrumentVerification(verification({ retrievedAt: "yesterday" }), NOW).ok).toBe(false);
  });

  it("refuses a retrieval time in the future, as the database does", () => {
    const result = validateInstrumentVerification(
      verification({ retrievedAt: "2026-12-04T10:30" }),
      NOW,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/future/i);
  });

  it("keeps an optional note, and reports nothing where there is nothing", () => {
    const withNote = validateInstrumentVerification(verification({ note: "  Checked twice.  " }), NOW);
    expect(withNote.ok).toBe(true);
    if (withNote.ok) expect(withNote.note).toBe("Checked twice.");
    const without = validateInstrumentVerification(verification(), NOW);
    if (without.ok) expect(without.note).toBeNull();
  });
});
