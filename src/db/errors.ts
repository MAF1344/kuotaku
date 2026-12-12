/** Deteksi error UNIQUE Postgres (23505), opsional untuk constraint/index tertentu. */
export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  // Drizzle membungkus error Postgres di .cause
  const pg = ((err as {cause?: unknown} | null)?.cause ?? err) as {
    code?: string;
    constraint_name?: string;
  } | null;
  return pg?.code === '23505' && (!constraint || pg.constraint_name === constraint);
}
