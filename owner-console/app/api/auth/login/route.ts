import { NextResponse } from "next/server";

const BACKEND_URL = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8787";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    
    const backendRes = await fetch(`${BACKEND_URL}/ops/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });

    const responseData = await backendRes.json();
    const response = new NextResponse(JSON.stringify(responseData), {
      status: backendRes.status,
      headers: { "Content-Type": "application/json" }
    });

    // Transférer les cookies du backend vers le navigateur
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
        const lowerKey = attr.toLowerCase();
        if (lowerKey === "httponly") options.httpOnly = true;
        else if (lowerKey === "secure") options.secure = true;
        else if (lowerKey.startsWith("samesite=")) options.sameSite = attr.split("=")[1].toLowerCase();
        else if (lowerKey.startsWith("max-age=")) options.maxAge = parseInt(attr.split("=")[1], 10);
        else if (lowerKey.startsWith("path=")) options.path = attr.split("=")[1];
        // ⚠️ IMPORTANT : Nous ignorons volontairement l'attribut "domain" 
        // pour éviter le rejet par la Public Suffix List (.onrender.com)
      }

      response.cookies.set(name, value, options);
    }

    return response;
  } catch (err) {
    console.error("[/api/auth/login] Backend unreachable:", err);
    return NextResponse.json({ error: "Backend unavailable" }, { status: 503 });
  }
}
