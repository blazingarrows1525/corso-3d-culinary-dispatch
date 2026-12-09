import { getDb } from "@/lib/db";
import { getMlRegistryReport } from "@/lib/ml/engine";

export async function GET() {
  try {
    const db = await getDb();
    const row = await db.get(`SELECT COUNT(*) AS restaurants FROM restaurants`);
    const ml = getMlRegistryReport();
    return Response.json({
      status: "healthy",
      dialect: db.dialect,
      service: "corso-3d-dispatch",
      runtime: process.env.VERCEL ? "vercel-serverless" : "node-local",
      restaurants: Number(row?.restaurants ?? 0),
      mlModelVersion: ml.modelVersion,
      mlGatesPassed: ml.gates.filter((g) => g.passed).length,
      mlGatesTotal: ml.gates.length,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return Response.json(
      {
        status: "degraded",
        error: err instanceof Error ? err.message : "unknown",
      },
      { status: 500 }
    );
  }
}
