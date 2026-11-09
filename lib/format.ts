export const currencyFmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
export const compactCurrencyFmt = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  notation: 'compact',
  maximumFractionDigits: 1,
});
export const numberFmt = new Intl.NumberFormat('es-MX');
export const numberFmt2 = new Intl.NumberFormat('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Formato contable: paréntesis para negativos, guion para cero.
export const accountingFmt = (val: unknown) => {
  const n = Number(val) || 0;
  if (n === 0) return '–';
  const formatted = numberFmt2.format(Math.abs(n));
  return n < 0 ? `(${formatted})` : formatted;
};

export const dateFmt = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};

export const sumColumn = (data: Record<string, unknown>[], key: string) =>
  data.reduce((sum, row) => sum + (Number(row[key]) || 0), 0);

// El API confunde día/mes con "YYYY-MM-DD" cuando el día es > 12; YYYYMMDD es inequívoco.
export const toApiDate = (isoDate: string) => isoDate.replaceAll('-', '');
export const hoyISO = () => new Date().toISOString().slice(0, 10);
