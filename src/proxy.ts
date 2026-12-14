import {createServerClient} from '@supabase/ssr';
import {NextResponse, type NextRequest} from 'next/server';

const PROTECTED_PREFIXES = ['/dashboard', '/onboarding'];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({request});

  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({name, value}) => request.cookies.set(name, value));
        response = NextResponse.next({request});
        cookiesToSet.forEach(({name, value, options}) => response.cookies.set(name, value, options));
      },
    },
  });

  // Memverifikasi JWT dan me-refresh token yang hampir kedaluwarsa.
  const {data} = await supabase.auth.getClaims();
  const isLoggedIn = Boolean(data?.claims);

  const {pathname} = request.nextUrl;
  if (!isLoggedIn && PROTECTED_PREFIXES.some((p) => pathname.startsWith(p))) {
    const loginUrl = new URL('/login', request.url);
    return NextResponse.redirect(loginUrl);
  }

  return response;
}

export const config = {
  // Lewati /api (webhook, register publik, worker), aset statis, dan file berekstensi
  // Lewati rute publik (/e, /r, /t), /api, aset statis, dan file berekstensi
  matcher: ['/((?!api|e/|r/|t/|_next/static|_next/image|favicon.ico|.*\\..*).*)'],
};
