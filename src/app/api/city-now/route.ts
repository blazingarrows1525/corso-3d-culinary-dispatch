import { getCityNow } from "@/lib/city/weather";

export async function GET() {
  return Response.json(await getCityNow());
}
