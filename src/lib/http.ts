import {NextResponse} from 'next/server';
import {isAppError, type AppErrorCode} from './errors';

export const HTTP_STATUS: Record<AppErrorCode, number> = {
  UNAUTHENTICATED: 401,
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  VALIDATION: 400,
  CONFLICT: 409,
  SOLD_OUT: 409,
  UPSTREAM: 502,
};

/** AppError → JSON { error: { code, message } } dengan status HTTP yang sesuai. Error lain dilempar ulang. */
export function errorResponse(err: unknown) {
  if (!isAppError(err)) throw err;
  return NextResponse.json({error: {code: err.code, message: err.message}}, {status: HTTP_STATUS[err.code]});
}
