import { NextResponse } from "next/server";
import { cookies } from "next/headers";

const BACKEND_URL = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8787";

export async function POST() {
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get("refresh_token")?.value;

  if (!refreshToken) {
    cookieStore.delete("token");
    cookieStore.delete("refresh_token");
    cookieStore.delete("csrf_token");
    return NextResponse.json({ error: "No refresh token" }, { status: 401 });
  }

  try {
    const backendRes = await fetch(`${BACKEND_URL}/ops/auth/refresh`, {
      method: "POST",
      headers: {
        Cookie: `refresh_token=${refreshToken}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
    });

    if (!backendRes.ok) {
      cookieStore.delete("token");
      cookieStore.delete("refresh_token");
      cookieStore.delete("csrf_token");
      return NextResponse.json({ error: "Refresh failed" }, { status: 401 });
    }

    // ✅ PARSING CORRIGÉ : Transférer les Set-Cookie du backend vers le navigateur
    const setCookieHeaders = backendRes.headers.getSetCookie();
    for (const cookieStr of setCookieHeaders) {
      const parts = cookieStr.split(";").map((p) => p.trim());
      const nameValue = parts[0];
      const attrs = parts.slice(1);
      
      const eqIdx = nameValue.indexOf("=");
      if (eqIdx === -1) continue;
      
      const name = nameValue.substring(0, eqIdx);
      const value = nameValue.substring(eqIdx + 1);

      const options: any = { path: "/" };
      for (const attr of attrs) {
        const [key, val] = attr.split("=").map((s) => s.trim());
        const lowerKey = key.toLowerCase();
        if (lowerKey === "httponly") options.httpOnly = true;
        else if (lowerKey === "secure") options.secure = true;
        else if (lowerKey === "samesite") options.sameSite = (val || "lax").toLowerCase();
        else if (lowerKey === "max-age") options.maxAge = parseInt(val, 10);
        else if (lowerKey === "path") options.path = val;
      }

      cookieStore.set(name, value, options);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[/api/auth/refresh] Backend unreachable:", err);
    return NextResponse.json({ error: "Backend unavailable" }, { status: 503 });
  }
}
