import { NextResponse } from "next/server";
import { listPublicIndicators } from "@/lib/data/public";

export const dynamic = "force-dynamic";

/** Public response is restricted to the approved, licence-filtered reader view. */
export async function GET() {
  try {
    const indicators = await listPublicIndicators(30);
    return NextResponse.json({ indicators }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch {
    return NextResponse.json({ error: "Approved economic snapshot is temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } });
  }
}
