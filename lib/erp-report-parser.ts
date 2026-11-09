import * as XLSX from 'xlsx';
import { FacturaERP } from '@/types/reconciliation';
import { normalizeERPData } from './reconciliation';

export interface ParseERPReportResult {
  registros: FacturaERP[];
}

function normalizeRowDates(row: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [key, val] of Object.entries(row)) {
    if (val instanceof Date && !isNaN(val.getTime())) {
      const y = val.getFullYear();
      const m = String(val.getMonth() + 1).padStart(2, '0');
      const d = String(val.getDate()).padStart(2, '0');
      out[key] = `${y}-${m}-${d}`;
    } else {
      out[key] = val;
    }
  }
  return out;
}

/**
 * Parsea un Excel de "Papel de Compras" exportado manualmente con el mismo formato
 * del reporte Lista_Compras_773 (columnas dinámicas: Proveedor, RFC, Fecha, Total, etc).
 * Se usa para empresas como DCMV que aún no tienen el endpoint del ERP conectado.
 */
export async function parseExcelERPReport(file: File): Promise<ParseERPReportResult> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });

        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];

        const rawRows: Record<string, any>[] = XLSX.utils.sheet_to_json(worksheet, { defval: '' });
        const normalizedRows = rawRows.map(normalizeRowDates);

        const registros = normalizeERPData(normalizedRows);
        resolve({ registros });
      } catch (err) {
        reject(err);
      }
    };

    reader.onerror = (err) => reject(err);
    reader.readAsArrayBuffer(file);
  });
}
