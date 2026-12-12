const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const WIB_INPUT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** "2026-12-20T10:00" (WIB, dari <input type="datetime-local">) → string ISO dengan offset +07:00. Tidak valid → "". */
export function wibInputToIso(value: FormDataEntryValue | null): string {
  if (typeof value !== 'string' || !WIB_INPUT.test(value)) return '';
  return `${value}:00+07:00`;
}

/** Date → "YYYY-MM-DDTHH:mm" dalam WIB, untuk defaultValue input datetime-local. */
export function toWibInput(date: Date): string {
  return new Date(date.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 16);
}

const formatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
});

export function formatWib(date: Date): string {
  return `${formatter.format(date)} WIB`;
}
