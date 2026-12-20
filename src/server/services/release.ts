import {sql} from 'drizzle-orm';
import type {Tx} from '@/db/client';

export type ReleaseStatus = 'expired' | 'cancelled';

/** Lepas kursi satu registrasi pending_payment. true bila pemanggilan ini yang benar-benar melepas. */
export async function releaseRegistration(tx: Tx, registrationId: string, status: ReleaseStatus): Promise<boolean> {
  const rows = await tx.execute<{released: boolean}>(sql`SELECT release_registration(${registrationId}::uuid, ${status}::registration_status) AS released`);
  return rows[0]?.released === true;
}
