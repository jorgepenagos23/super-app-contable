// Clasificación de los movimientos de B_Cliente_Saldo (FROG).
// Serie BB = nota de crédito (importe negativo, pero FROG reporta su saldo en positivo).
// Serie SS = refactura (sustituye a una factura anterior; su referencia queda en FACDOC_REFERENCIANCR).
// Cualquier otra serie (AA, PH...) es factura normal.

export type TipoDoc = 'FACTURA' | 'REFACTURA' | 'NOTA_CREDITO';

interface FilaDoc {
  FACDOC_REFERENCIA?: string | null;
  CXCSLD_REFERENCIA?: string | null;
  CXCSLD_SALDO?: number | string | null;
  CXCSLD_VALORINI?: number | string | null;
}

export const serieDe = (f: FilaDoc): string => {
  const doc = (f.FACDOC_REFERENCIA || f.CXCSLD_REFERENCIA || '').split('/').pop() || '';
  return (doc.match(/^[A-Za-z]+/) || [''])[0].toUpperCase();
};

export const tipoDe = (f: FilaDoc): TipoDoc => {
  const serie = serieDe(f);
  if (serie === 'BB' || (Number(f.CXCSLD_VALORINI) || 0) < 0) return 'NOTA_CREDITO';
  return serie === 'SS' ? 'REFACTURA' : 'FACTURA';
};

// Saldo con signo: positivo = el cliente nos debe; negativo = tiene una nota de crédito a su favor.
export const saldoNeto = (f: FilaDoc): number => {
  const s = Number(f.CXCSLD_SALDO) || 0;
  return tipoDe(f) === 'NOTA_CREDITO' ? -Math.abs(s) : s;
};

export const referenciaCorta = (r: string): string => (r.includes('/') ? r.split('/').pop()! : r);

// Documento abierto (con saldo) tal como lo entrega /api/frog/clientes. Claves cortas para aligerar la respuesta.
export interface DocAbierto {
  c: string; // código de cliente
  u: string; // unidad de negocio
  ref: string; // folio
  t: TipoDoc;
  origen: string | null; // en refacturas: folio de la factura que sustituyen
  em: string; // emisión YYYY-MM-DD
  ve: string; // vencimiento YYYY-MM-DD
  o: number; // importe original
  s: number; // saldo pendiente (siempre positivo; el tipo dice si es deuda o nota de crédito)
}
