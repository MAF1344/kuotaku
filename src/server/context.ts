export type SessionUser = {id: string; email: string};

/** Konteks pemanggil. Diisi dari Supabase Auth di langkah 2.4; di tes dibuat manual. */
export type Ctx = {user: SessionUser | null};
