import * as XLSX from 'xlsx';
import { FacturaCompaq } from '@/types/reconciliation';
import { normalizeText, normalizeFolio } from './reconciliation';

export { normalizeFolio };

function parseFechaCompaq(val: any): string {
  if (!val) return '';

  if (val instanceof Date && !isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  if (typeof val === 'number') {
    // Fecha serial de Excel (días desde 1899-12-30)
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed) {
      const y = parsed.y;
      const m = String(parsed.m).padStart(2, '0');
      const d = String(parsed.d).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  const str = String(val).trim();
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  const mxMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (mxMatch) {
    const [, d, m, y] = mxMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  return '';
}

function findHeaderRowIndex(rows: any[][]): number {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    const normalizedCells = row.map((c) => String(c || '').trim().toLowerCase());
    if (normalizedCells.includes('fecha') && normalizedCells.some((c) => c.includes('folio'))) {
      return i;
    }
  }
  return -1;
}

function buildHeaderMap(headerRow: any[]): Record<string, number> {
  const map: Record<string, number> = {};
  headerRow.forEach((cell, idx) => {
    const key = String(cell || '').trim().toLowerCase();
    if (key) map[key] = idx;
  });
  return map;
}

function findColIndex(headerMap: Record<string, number>, candidates: string[]): number {
  for (const c of candidates) {
    if (headerMap[c] !== undefined) return headerMap[c];
  }
  // Coincidencia parcial (ej. "razón social" vs "razon social")
  const keys = Object.keys(headerMap);
  for (const c of candidates) {
    const found = keys.find((k) => k.includes(c) || c.includes(k));
    if (found) return headerMap[found];
  }
  return -1;
}

export interface ParseCompaqResult {
  registros: FacturaCompaq[];
}

/**
 * Parsea el auxiliar de compras de CONPAQ ("Todos los Documentos").
 * El archivo trae una fila de título, una fila vacía, la fila real de encabezados,
 * y una fila de totales al final que debe descartarse.
 */
export async function parseExcelCompaq(file: File): Promise<ParseCompaqResult> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });

        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];

        const rows: any[][] = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });

        const headerIdx = findHeaderRowIndex(rows);
        if (headerIdx === -1) {
          resolve({ registros: [] });
          return;
        }

        const headerMap = buildHeaderMap(rows[headerIdx]);

        const idxFecha = findColIndex(headerMap, ['fecha']);
        const idxConcepto = findColIndex(headerMap, ['nombre del concepto', 'concepto']);
        const idxSerie = findColIndex(headerMap, ['serie']);
        const idxReferencia = findColIndex(headerMap, ['referencia']);
        const idxFolio = findColIndex(headerMap, ['folio']);
        const idxRazonSocial = findColIndex(headerMap, ['razón social', 'razon social']);
        const idxIva = findColIndex(headerMap, ['iva']);
        const idxIeps = findColIndex(headerMap, ['ieps']);
        const idxTotal = findColIndex(headerMap, ['total']);
        const idxUuid = findColIndex(headerMap, ['uuid cfdi relacionado', 'uuid']);
        const idxEstado = findColIndex(headerMap, ['estado contable info', 'estado contable']);
        const idxClasificacion = findColIndex(headerMap, ['clasificación', 'clasificacion']);

        const registros: FacturaCompaq[] = [];

        for (let i = headerIdx + 1; i < rows.length; i++) {
          const row = rows[i];
          if (!Array.isArray(row)) continue;

          const fechaRaw = idxFecha >= 0 ? row[idxFecha] : '';
          const folioRaw = idxFolio >= 0 ? row[idxFolio] : '';
          const razonSocialRaw = idxRazonSocial >= 0 ? row[idxRazonSocial] : '';

          // La fila de totales al final trae Fecha y Folio vacíos: se descarta.
          if ((fechaRaw === '' || fechaRaw === undefined) && (folioRaw === '' || folioRaw === undefined) && (razonSocialRaw === '' || razonSocialRaw === undefined)) {
            continue;
          }

          // "Nombre del Concepto" (columna B): CONPAQ distingue Compras de mercancía terminada ("C ...",
          // ej. "C VILLAFLORES") de proveedores de Servicio ("G ...", ej. "G TUXTLA" - fletes, honorarios,
          // arrendamiento). Se conservan ambos tipos aquí; reconcile() decide cuál universo usar para cada cruce.
          const concepto = String(idxConcepto >= 0 ? row[idxConcepto] ?? '' : '').trim();

          const fecha = parseFechaCompaq(fechaRaw);
          const folio = String(folioRaw ?? '').trim();
          const razonSocial = String(razonSocialRaw ?? '').trim();
          const uuid = String(idxUuid >= 0 ? row[idxUuid] ?? '' : '').trim();

          const rawTotal = idxTotal >= 0 ? row[idxTotal] : 0;
          const total = typeof rawTotal === 'number' ? rawTotal : parseFloat(String(rawTotal).replace(/[^0-9.-]+/g, '')) || 0;

          const rawIva = idxIva >= 0 ? row[idxIva] : 0;
          const iva = typeof rawIva === 'number' ? rawIva : parseFloat(String(rawIva).replace(/[^0-9.-]+/g, '')) || 0;

          const rawIeps = idxIeps >= 0 ? row[idxIeps] : 0;
          const ieps = typeof rawIeps === 'number' ? rawIeps : parseFloat(String(rawIeps).replace(/[^0-9.-]+/g, '')) || 0;

          const referencia = String(idxReferencia >= 0 ? row[idxReferencia] ?? '' : '').trim();

          // Nota de Crédito en CONPAQ: la "Referencia" trae el mismo prefijo "NC-" usado en FROG
          // (ej. "NC-0759651"), lo que permite identificar el mismo documento en ambos sistemas.
          const ncPattern = /^NC[-\s]?\d+/i;
          const esNotaCreditoCompaq = ncPattern.test(referencia);

          registros.push({
            fecha,
            concepto,
            serie: String(idxSerie >= 0 ? row[idxSerie] ?? '' : '').trim(),
            referencia,
            folio,
            cleanFolio: normalizeFolio(folio),
            razonSocial,
            cleanRazonSocial: normalizeText(razonSocial),
            iva,
            ieps,
            total,
            uuid,
            cleanUuid: normalizeText(uuid),
            estadoContable: String(idxEstado >= 0 ? row[idxEstado] ?? '' : '').trim(),
            clasificacion: String(idxClasificacion >= 0 ? row[idxClasificacion] ?? '' : '').trim(),
            esNotaCreditoCompaq,
          });
        }

        resolve({ registros });
      } catch (err) {
        reject(err);
      }
    };

    reader.onerror = (err) => reject(err);
    reader.readAsArrayBuffer(file);
  });
}
