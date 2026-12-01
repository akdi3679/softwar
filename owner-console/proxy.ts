import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const token = request.cookies.get('token')?.value;
  const refreshToken = request.cookies.get('refresh_token')?.value;
  const { pathname } = request.nextUrl;

  // Si connecté (token OU refresh_token) et tentative d'accès à /login -> redirection vers l'app
  if ((token || refreshToken) && pathname === '/login') {
    return NextResponse.redirect(new URL('/signups', request.url));
  }

  // Si AUCUN token (ni access, ni refresh) et tentative d'accès à une page protégée -> redirection vers /login
  if (!token && !refreshToken && pathname !== '/login') {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  // Sinon, on laisse passer. Le frontend gérera le 401 et appellera /api/auth/refresh si le token d'accès est expiré.
  return NextResponse.next();
}

export const config = { matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'] };
