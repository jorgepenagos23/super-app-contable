import * as XLSX from 'xlsx';

export const MONEY_FMT = '"$"#,##0.00';

/** Aplica formato de moneda a una celda numérica ya existente en la hoja (columna col0-indexed, fila row0-indexed). */
export function moneyFmt(ws: XLSX.WorkSheet, row: number, col: number) {
  const addr = XLSX.utils.encode_cell({ r: row, c: col });
  if (ws[addr] && ws[addr].t === 'n') {
    ws[addr].z = MONEY_FMT;
  }
}

export function moneyFmtRange(ws: XLSX.WorkSheet, rowStart: number, rowEnd: number, cols: number[]) {
  for (let r = rowStart; r <= rowEnd; r++) {
    for (const c of cols) moneyFmt(ws, r, c);
  }
}
