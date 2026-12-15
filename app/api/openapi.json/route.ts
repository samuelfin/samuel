const spec = {
  openapi: "3.1.0",
  info: { title: "Samuel Financial Intelligence Data API", version: "1.0.0", description: "Free access to approved records where source terms permit redistribution. No market prices or billing endpoints." },
  servers: [{ url: "/api/v1" }],
  security: [{ BearerAuth: [] }],
  components: { securitySchemes: { BearerAuth: { type: "http", scheme: "bearer", bearerFormat: "SFI API key" } }, parameters: {
    limit: { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
    cursor: { name: "cursor", in: "query", schema: { type: "string" }, description: "Opaque next_cursor from the preceding response." },
  }, responses: {
    Unauthorized: { description: "Missing, invalid, or revoked key." },
    Forbidden: { description: "Required scope is not assigned to this key." },
    RateLimited: { description: "Per-key request limit reached. Retry after the indicated delay." },
  } },
  paths: Object.fromEntries(["announcements", "financial_statements", "economic_observations", "public_offers"].map((resource) => [
    `/${resource}`, { get: { summary: `List approved ${resource.replaceAll("_", " ")}`, parameters: [{ $ref: "#/components/parameters/limit" }, { $ref: "#/components/parameters/cursor" }], responses: {
      "200": { description: "Rights-cleared records with source citations and a pagination cursor." },
      "400": { description: "Invalid limit or cursor." }, "401": { $ref: "#/components/responses/Unauthorized" },
      "403": { $ref: "#/components/responses/Forbidden" }, "429": { $ref: "#/components/responses/RateLimited" },
      "503": { description: "Data or usage metering temporarily unavailable." },
    } } },
  ])),
};

export function GET() {
  return Response.json(spec, { headers: { "Cache-Control": "public, max-age=300" } });
}
