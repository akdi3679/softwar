import { NextResponse } from "next/server";
import { cookies } from "next/headers";

const BACKEND_URL = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8787";

export async function POST() {
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get("refresh_token")?.value;

  try {
    await fetch(`${BACKEND_URL}/ops/auth/logout`, {
      method: "POST",
      headers: {
        Cookie: refreshToken ? `refresh_token=${refreshToken}` : "",
        "Content-Type": "application/json",
      },
      cache: "no-store",
    });
  } catch (err) {
    console.error("[/api/auth/logout] Backend error:", err);
  }

  // Nettoyer les cookies côté frontend
  cookieStore.delete("token");
  cookieStore.delete("refresh_token");
  cookieStore.delete("csrf_token");

  return NextResponse.json({ success: true });
}
