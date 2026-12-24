/**
 * Escapes a CSV cell and neutralizes spreadsheet formula injection (DDE/CSV injection)
 * by prefixing cells beginning with =, +, -, @, \t, or \r with a single quote.
 */
export function escapeCsvCell(val: unknown): string {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
