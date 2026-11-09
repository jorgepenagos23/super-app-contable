import * as XLSX from 'xlsx';
import { ItemConciliado, ItemFaltanteERP } from '@/types/reconciliation';
import { moneyFmtRange } from './excel-utils';

/**
 * Construye la hoja de "amarre" único que cruza, factura por factura, los 3 sistemas (SAT, FROG,
 * CONPAQ) en un solo renglón — pensada para que el contador o el almacenista vean de un vistazo si
 * una factura o NC quedó registrada en FROG y/o en CONPAQ, o si se les olvidó capturarla en alguno
 * de los dos. Universo: mismas facturas de mercancía que ya filtra reconcile() (conciliadas +
 * faltantesERP) — los proveedores de Servicio no aplican porque nunca tienen recepción en FROG.
 */

const CRUCE_HEADERS = [
  'RFC Emisor', 'Nombre Emisor', 'UUID', 'Fecha', 'Estatus SAT', 'Total SAT',
  'Tipo de Documento', 'Uso CFDI', 'Tipo NCR', 'En FROG', 'Total FROG', 'En CONPAQ', 'Total CONPAQ', 'Estatus del Cruce',
];

interface CruceRow {
  rfcEmisor: string;
  nombreEmisor: string;
  uuid: string;
  fecha: string;
  estatusSAT: string;
  totalSAT: number;
  esNotaCredito: boolean;
  esDevolucionBonificacion: boolean;
  usoCFDI: string;
  enFrog: boolean;
  totalFrog?: number;
  enCompaq: boolean;
  totalCompaq?: number;
}

const esNC = (r: CruceRow) => r.esNotaCredito || r.esDevolucionBonificacion;

/**
 * "Tipo de Documento" para el contador: Factura (CFDI de Ingreso) o Nota de Crédito (CFDI de Egreso,
 * Uso G02, o folio "NC-" en FROG/CONPAQ). Se reutiliza en todas las hojas del Excel exportado.
 */
export const tipoDocumento = (x: {
  esNotaCredito?: boolean;
  esDevolucionBonificacion?: boolean;
  esNotaCreditoFROG?: boolean;
  esNotaCreditoCompaq?: boolean;
}): 'Nota de Crédito' | 'Factura' =>
  x.esNotaCredito || x.esDevolucionBonificacion || x.esNotaCreditoFROG || x.esNotaCreditoCompaq ? 'Nota de Crédito' : 'Factura';

// Etiqueta legible del tipo de NCR: distingue Nota de Crédito (Comprobante Egreso) de Devolución/
// Bonificación (Uso CFDI G02) — son mecanismos distintos ante el SAT aunque ambos resten del bruto.
const tipoNCR = (r: CruceRow): string => {
  if (r.esNotaCredito && r.esDevolucionBonificacion) return 'Nota de Crédito + Devolución (G02)';
  if (r.esNotaCredito) return 'Nota de Crédito (Egreso)';
  if (r.esDevolucionBonificacion) return 'Devolución / Bonificación (G02)';
  return '';
};

const estatusCruce = (r: CruceRow): string => {
  if (r.enFrog && r.enCompaq) return 'SAT + FROG + CONPAQ';
  if (r.enFrog && !r.enCompaq) return 'SAT + FROG (sin CONPAQ)';
  if (!r.enFrog && r.enCompaq) return 'SAT + CONPAQ (sin FROG)';
  return 'Solo en SAT (sin FROG ni CONPAQ)';
};

/** Arma los renglones de cruce (conciliadas + faltantesERP) ya ordenados: NCR primero, luego por monto. */
function construirCruceData(conciliadas: ItemConciliado[], faltantesERP: ItemFaltanteERP[]): CruceRow[] {
  const cruceData: CruceRow[] = [];

  for (const c of conciliadas) {
    cruceData.push({
      rfcEmisor: c.rfcEmisor, nombreEmisor: c.nombreEmisor, uuid: c.uuid, fecha: c.fechaSAT,
      estatusSAT: c.estatusSAT, totalSAT: c.totalSAT,
      esNotaCredito: Boolean(c.esNotaCredito), esDevolucionBonificacion: Boolean(c.esDevolucionBonificacion), usoCFDI: c.usoCFDI || '',
      enFrog: true, totalFrog: c.totalERP, enCompaq: Boolean(c.matchCompaq), totalCompaq: c.totalCompaq,
    });
  }
  for (const f of faltantesERP) {
    cruceData.push({
      rfcEmisor: f.rfcEmisor, nombreEmisor: f.nombreEmisor, uuid: f.uuid, fecha: f.fecha,
      estatusSAT: f.estatusSAT, totalSAT: f.total,
      esNotaCredito: Boolean(f.esNotaCredito), esDevolucionBonificacion: Boolean(f.esDevolucionBonificacion), usoCFDI: f.usoCFDI || '',
      enFrog: false, totalFrog: undefined, enCompaq: Boolean(f.matchCompaq), totalCompaq: f.totalCompaq,
    });
  }

  cruceData.sort((a, b) => {
    if (esNC(a) !== esNC(b)) return esNC(a) ? -1 : 1;
    return b.totalSAT - a.totalSAT;
  });

  return cruceData;
}

/** Hoja de Excel lista para insertarse con XLSX.utils.book_append_sheet. */
export function hojaCruceSatFrogCompaq(conciliadas: ItemConciliado[], faltantesERP: ItemFaltanteERP[]): XLSX.WorkSheet {
  const cruceData = construirCruceData(conciliadas, faltantesERP);

  const cruceRows: any[][] = [CRUCE_HEADERS];
  for (const r of cruceData) {
    cruceRows.push([
      r.rfcEmisor,
      r.nombreEmisor,
      r.uuid,
      r.fecha,
      r.estatusSAT,
      r.totalSAT,
      tipoDocumento(r),
      r.usoCFDI,
      tipoNCR(r),
      r.enFrog ? 'SÍ' : 'NO',
      r.totalFrog ?? '',
      r.enCompaq ? 'SÍ' : 'NO',
      r.totalCompaq ?? '',
      estatusCruce(r),
    ]);
  }

  const ws = XLSX.utils.aoa_to_sheet(cruceRows);
  ws['!cols'] = [
    { wch: 14 }, { wch: 36 }, { wch: 38 }, { wch: 12 }, { wch: 11 }, { wch: 14 },
    { wch: 16 }, { wch: 44 }, { wch: 26 }, { wch: 10 }, { wch: 14 }, { wch: 11 }, { wch: 14 }, { wch: 28 },
  ];
  moneyFmtRange(ws, 1, cruceRows.length - 1, [5, 10, 12]);
  return ws;
}
