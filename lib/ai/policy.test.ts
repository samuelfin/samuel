import { describe, expect, it } from "vitest";
import { classifyQuestion, isUnsupportedAdvice, normalizeQuestion, retrievalTerms, safeCitationUrl } from "./policy";

describe("AI analyst request policy", () => {
  it("normalizes control characters and bounds input length", () => {
    expect(normalizeQuestion("  What\n\t changed?  ")).toBe("What changed?");
    expect(normalizeQuestion("x".repeat(2500))).toHaveLength(2000);
  });

  it("classifies the supported question families", () => {
    expect(classifyQuestion("What was the CEO tenure at a company?")).toBe("person");
    expect(classifyQuestion("Explain the prospectus terms")).toBe("prospectus");
    expect(classifyQuestion("Write a daily briefing from the records")).toBe("briefing");
    expect(classifyQuestion("What happened?" )).toBe("general");
  });

  it("blocks advice and investment predictions", () => {
    expect(isUnsupportedAdvice("Should I buy this stock?" )).toBe(true);
    expect(isUnsupportedAdvice("Give me a price target" )).toBe(true);
    expect(isUnsupportedAdvice("Summarize the reported results" )).toBe(false);
  });

  it("produces bounded, de-duplicated retrieval terms", () => {
    expect(retrievalTerms("What were the total assets of Zenith Bank in FY2025?")).toEqual(["total", "assets", "zenith", "bank", "fy2025"]);
    expect(retrievalTerms("a about and the")).toEqual([]);
  });

  it("accepts only HTTPS citation URLs", () => {
    expect(safeCitationUrl("https://issuer.example/report.pdf")).toBe("https://issuer.example/report.pdf");
    expect(safeCitationUrl("javascript:alert(1)")).toBeNull();
    expect(safeCitationUrl("not a url")).toBeNull();
  });
});
