import {NextResponse} from 'next/server';
import {isAppError, type AppErrorCode} from '@/lib/errors';
import {exportRegistrationsCsv} from '@/server/services/registrations';
import {getContext} from '@/server/session';

const HTTP_STATUS: Record<AppErrorCode, number> = {
  UNAUTHENTICATED: 401,
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  VALIDATION: 400,
  CONFLICT: 409,
  SOLD_OUT: 409,
  UPSTREAM: 502,
};

export async function GET(_request: Request, {params}: RouteContext<'/dashboard/[orgSlug]/events/[eventId]/registrations/export'>) {
  const {eventId} = await params;
  const ctx = await getContext();

  try {
    const {filename, csv} = await exportRegistrationsCsv(ctx, eventId);
    return new NextResponse('\uFEFF' + csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    if (isAppError(err)) return new NextResponse(err.code, {status: HTTP_STATUS[err.code]});
    throw err;
  }
}
