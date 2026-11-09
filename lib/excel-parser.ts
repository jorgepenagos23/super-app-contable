import * as XLSX from 'xlsx';
import { FacturaSAT } from '@/types/reconciliation';

const UUID_REGEX = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/;

function getColumnValue(row: Record<string, any>, possibleKeys: string[]): any {
  const rowKeys = Object.keys(row);
  for (const key of possibleKeys) {
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    const foundKey = rowKeys.find(k => k.toLowerCase().replace(/[^a-z0-9]/g, '') === normalizedKey);
    if (foundKey && row[foundKey] !== undefined && row[foundKey] !== null && String(row[foundKey]).trim() !== '') {
      return row[foundKey];
    }
  }
  return undefined;
}

function findUUIDInRow(row: Record<string, any>): string {
  const direct = getColumnValue(row, [
    'folio fiscal', 'uuid', 'folio_fiscal', 'foliofiscal', 'uuid cfdi', 'folio fiscal (uuid)', 'uuid sat', 'xml / uuid', 'xml/uuid', 'xml', 'clave sat', 'cfdi'
  ]);
  
  if (direct) {
    const strVal = String(direct).trim();
    const match = strVal.match(UUID_REGEX);
    if (match) return match[0];

    const clean = strVal.replace(/[^A-Za-z0-9]/g, '');
    if (clean.length >= 6) return strVal;
  }

  for (const val of Object.values(row)) {
    if (typeof val === 'string') {
      const strVal = val.trim();
      const match = strVal.match(UUID_REGEX);
      if (match) return match[0];

      const clean = strVal.replace(/[^A-Za-z0-9]/g, '');
      if (clean.length >= 6 && clean.length <= 36) {
        if (/^[A-Za-z0-9]+$/.test(clean)) {
          return strVal;
        }
      }
    }
  }

  return '';
}

/**
 * Parsea y estandariza la Fecha de Emisión del SAT a formato YYYY-MM-DD
 */
function parseFechaEmision(val: any): string {
  if (!val) return '';

  if (val instanceof Date && !isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  const str = String(val).trim();
  if (!str) return '';

  // 1. Formato YYYY-MM-DD (ISO)
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // 2. Formato DD/MM/YYYY o DD-MM-YYYY (Estándar México SAT)
  const mxMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (mxMatch) {
    const [, d, m, y] = mxMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  return '';
}

export interface ParseExcelResult {
  facturas: FacturaSAT[];
  detectedMinDate?: string; // YYYY-MM-DD
  detectedMaxDate?: string; // YYYY-MM-DD
}

export async function parseExcelSAT(file: File): Promise<ParseExcelResult> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });
        
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        
        const rawRows: Record<string, any>[] = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

        const facturas: FacturaSAT[] = [];
        const detectedDates: string[] = [];

        for (let idx = 0; idx < rawRows.length; idx++) {
          const row = rawRows[idx];
          const rawTotal = getColumnValue(row, ['total', 'monto total', 'importe total', 'monto', 'importe']);
          let total = 0;
          if (typeof rawTotal === 'number') {
            total = rawTotal;
          } else if (rawTotal) {
            const parsedNumber = parseFloat(String(rawTotal).replace(/[^0-9.-]+/g, ''));
            total = isNaN(parsedNumber) ? 0 : parsedNumber;
          }

          // Campos fiscales adicionales, presentes en el reporte "XML" del SAT (SubTotal, Descuento,
          // Total IEPS, IVA 16%, Retenido IVA, Retenido ISR): necesarios para calcular IVA acreditable
          // e ISR deducible netos de NCR en el resumen fiscal mensual/anual.
          const parseMoneyCol = (keys: string[]): number | undefined => {
            const raw = getColumnValue(row, keys);
            if (raw === undefined || raw === null || String(raw).trim() === '') return undefined;
            if (typeof raw === 'number') return raw;
            const parsed = parseFloat(String(raw).replace(/[^0-9.-]+/g, ''));
            return isNaN(parsed) ? undefined : parsed;
          };

          const subtotal = parseMoneyCol(['subtotal', 'sub total']);
          const descuento = parseMoneyCol(['descuento']);
          const ieps = parseMoneyCol(['total ieps', 'ieps']);
          const iva = parseMoneyCol(['iva 16%', 'iva trasladado', 'iva']);
          const ivaOcho = parseMoneyCol(['iva 8%']);
          const retencionIVA = parseMoneyCol(['retenido iva', 'iva retenido']);
          const retencionISR = parseMoneyCol(['retenido isr', 'isr retenido']);

          const folio = String(getColumnValue(row, ['folio', 'folio interno', 'ref. factura', 'factura', 'docto']) || '').trim();
          const serie = String(getColumnValue(row, ['serie']) || '').trim();
          
          let uuid = findUUIDInRow(row).toUpperCase().trim();
          if (!uuid) {
            if (folio) uuid = folio;
            else if (total > 0) uuid = `SAT-ROW-${idx + 1}`;
            else continue; // Si la fila está vacía o no tiene datos de factura, ignorar
          }

          const rfcEmisor = String(
            getColumnValue(row, ['rfc emisor', 'rfc_emisor', 'rfcemisor', 'rfc del emisor', 'emisor rfc', 'rfc']) || 'N/A'
          ).trim();

          const nombreEmisor = String(
            getColumnValue(row, ['nombre emisor', 'nombre_emisor', 'nombreemisor', 'nombre del emisor', 'razon social emisor', 'nombre o razon social del emisor', 'nombre', 'proveedor']) || 'PROVEEDOR SAT'
          ).trim();

          // RFC / Nombre del Receptor (la propia empresa, ej. PARAL o DCMV): se usa para la carátula
          // del Papel de Trabajo Fiscal, no para el cruce (todas las filas del mismo archivo comparten
          // el mismo receptor, así que basta con tomar el primero no vacío).
          const rfcReceptor = String(
            getColumnValue(row, ['rfc receptor', 'rfc_receptor', 'rfcreceptor', 'rfc del receptor']) || ''
          ).trim();

          const nombreReceptor = String(
            getColumnValue(row, ['nombre receptor', 'nombre_receptor', 'nombrereceptor', 'nombre del receptor', 'razon social receptor']) || ''
          ).trim();

          const rawFechaVal = getColumnValue(row, [
            'fecha de emision', 'fecha emision', 'fecha emisión', 'fecha_emision', 'fechaemision',
            'fecha comprobante', 'fecha del comprobante', 'fecha'
          ]);

          const fecha = parseFechaEmision(rawFechaVal);
          if (fecha) {
            detectedDates.push(fecha);
          }

          const rawEstatus = String(
            getColumnValue(row, ['estatus', 'estado', 'estado sat', 'estatus sat', 'estatus comprobante', 'estado del comprobante', 'estado del cfdi', 'estatus del cfdi']) || 'Vigente'
          ).trim();

          let estatus = 'Vigente';
          if (rawEstatus.toLowerCase().includes('cancel')) {
            estatus = 'Cancelado';
          }

          const rawMetodoPago = String(
            getColumnValue(row, ['metodo de pago', 'metodo pago', 'metodopago', 'método de pago', 'método pago']) || 'PUE'
          ).trim();

          let metodoPago = rawMetodoPago.toUpperCase();
          if (metodoPago.includes('PUE')) metodoPago = 'PUE';
          else if (metodoPago.includes('PPD')) metodoPago = 'PPD';

          const tipoComprobante = String(
            getColumnValue(row, ['tipo comprobante', 'tipocomprobante', 'tipo']) || ''
          ).trim();

          const usoCFDI = String(
            getColumnValue(row, ['uso cfdi', 'usocfdi', 'uso de cfdi']) || ''
          ).trim();

          // Nota de Crédito (Egreso) o CFDI de Devoluciones/Descuentos/Bonificaciones (G02): se trata como descuento.
          const esNotaCredito = tipoComprobante.toUpperCase() === 'E' || tipoComprobante.toLowerCase().includes('notacredito') || tipoComprobante.toLowerCase().includes('nota de credito');
          const esDevolucionBonificacion = usoCFDI.trim().toUpperCase().startsWith('G02');

          facturas.push({
            uuid,
            rfcEmisor,
            nombreEmisor,
            rfcReceptor: rfcReceptor || undefined,
            nombreReceptor: nombreReceptor || undefined,
            fecha,
            total,
            subtotal,
            iva,
            ivaOcho,
            descuento,
            ieps,
            retencionIVA,
            retencionISR,
            estatus,
            metodoPago,
            folio,
            serie,
            tipoComprobante,
            usoCFDI,
            esNotaCredito,
            esDevolucionBonificacion,
          });
        }

        // Ordenar fechas para detectar el rango (min y max)
        detectedDates.sort();
        const detectedMinDate = detectedDates.length > 0 ? detectedDates[0] : undefined;
        const detectedMaxDate = detectedDates.length > 0 ? detectedDates[detectedDates.length - 1] : undefined;

        resolve({
          facturas,
          detectedMinDate,
          detectedMaxDate,
        });
      } catch (err) {
        reject(err);
      }
    };

    reader.onerror = (err) => reject(err);
    reader.readAsArrayBuffer(file);
  });
}
