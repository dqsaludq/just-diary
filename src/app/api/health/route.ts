import { NextResponse } from "next/server";
import { getIntegrationStatusSummary } from "@/lib/env";

export async function GET() {
  return NextResponse.json({
    ok: true,
    integrations: getIntegrationStatusSummary(),
    timestamp: new Date().toISOString(),
  });
}
