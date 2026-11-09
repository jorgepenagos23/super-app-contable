import * as XLSX from 'xlsx';
import { FacturaSAT, FacturaERP, FacturaCompaq, ResultadoConciliacion } from '@/types/reconciliation';
import { moneyFmt, moneyFmtRange } from './excel-utils';
import { hojaCruceSatFrogCompaq } from './cruce-report';

export interface PapelTrabajoFiscalParams {
  empresa: string;
  satData: FacturaSAT[];
  erpData: FacturaERP[];
  compaqData: FacturaCompaq[];
  resultado: ResultadoConciliacion;
  fechaInicial: string;
  fechaFinal: string;
}

/**
 * Genera y descarga el "Papel de Trabajo Fiscal" — un Excel separado del export interno de auditoría
 * (Faltantes/Sobrantes FROG-CONPAQ), pensado como soporte de la declaración mensual/anual ante el SAT.
 *
 * Se acomoda con las mismas 3 hojas de origen que trae el papel de trabajo de la contadora (SAT, FROG,
 * COMPAQ), más un "Resumen Fiscal" con el neto de NCR y el cuadre mensual/anual, un "Cruce SAT-FROG-
 * CONPAQ" que ubica, factura por factura, si está o no en cada sistema (clave para las Notas de Crédito
 * / Devoluciones que a veces se registran en FROG y a veces no), y una hoja aparte de "Faltantes en
 * FROG" — solo esas facturas, con su Tipo de Documento (NCR vs. Factura de Compra) para revisar de un
 * vistazo qué falta capturar en FROG.
 *
 * Las hojas "SAT (Mercancía)" y "COMPAQ" excluyen POR COMPLETO a los proveedores de Servicio: un
 * proveedor es "mercancía" si ya tiene al menos una recepción registrada en FROG, o si CONPAQ lo amarra
 * exacto por UUID a un renglón "C ..." (Nombre del Concepto). Este papel de trabajo es exclusivamente
 * para el cuadre de compras de mercancía/producto terminado contra FROG y CONPAQ — nunca mezcla
 * proveedores de servicio (fletes, honorarios, arrendamiento...).
 *
 * No se replican las hojas de costeo de inventario de la contadora (COSTO DE VENTAS, INVENTARIOS,
 * PAPEL TERMINADO, MATERIA PRIMA) ni sus pestañas por planta (PROPIMEX/AKRON/SUPREMA): esas dependen de
 * saldos de inventario y de una clasificación de negocio (planta/tipo de producto) que esta app nunca
 * recibe — solo compras (SAT/FROG/CONPAQ).
 */
export function generarPapelTrabajoFiscal(params: PapelTrabajoFiscalParams) {
  const { empresa, satData, erpData, compaqData, resultado, fechaInicial, fechaFinal } = params;
  const { metricas, resumenMensual, conciliadas, faltantesERP } = resultado;

  const receptorRow = satData.find((s) => s.rfcReceptor);
  const rfcEmpresa = receptorRow?.rfcReceptor || 'N/D';
  const nombreEmpresa = receptorRow?.nombreReceptor || empresa;

  const vigentes = satData.filter((s) => s.estatus !== 'Cancelado');
  const cancelados = satData.filter((s) => s.estatus === 'Cancelado');
  const montoCancelados = cancelados.reduce((acc, s) => acc + s.total, 0);

  const wb = XLSX.utils.book_new();

  // ============================================================
  // HOJA 1: RESUMEN FISCAL — Carátula + cuadre mensual/anual, neto de NCR (solo Vigentes)
  // ============================================================
  const rows: any[][] = [];
  const push = (...cells: any[]) => {
    rows.push(cells);
    return rows.length - 1;
  };

  push('PAPEL DE TRABAJO FISCAL — COMPRAS Y GASTOS');
  push();
  push('Empresa:', nombreEmpresa);
  push('RFC:', rfcEmpresa);
  push('Periodo del reporte:', `${fechaInicial} al ${fechaFinal}`);
  push('Fecha de generación:', new Date().toLocaleDateString('es-MX', { year: 'numeric', month: 'long', day: 'numeric' }));
  push();
  push('RESUMEN FISCAL (neto de Notas de Crédito y Devoluciones/Bonificaciones — solo CFDI Vigentes)');
  push();
  push('Concepto', 'Importe');
  const rBruto = push('Total Bruto Facturado', metricas.montoBrutoFiscal);
  const rNcr = push(`(-) Notas de Crédito / Devoluciones (${metricas.countNCRFiscal} documentos)`, -metricas.montoNCRFiscal);
  const rNeto = push('(=) Total Neto', metricas.montoNetoFiscal);
  push();
  const rBase = push('Base Gravable Neta (SubTotal — ISR deducible)', metricas.subtotalNetoFiscal);
  const rIva16 = push('IVA Acreditable Neto (tasa 16%)', metricas.ivaAcreditableNetoFiscal);
  const rIva8 = push('IVA Acreditable Neto (tasa 8%)', metricas.ivaOchoNetoFiscal);
  const rIvaTotal = push('IVA Acreditable Total Neto (16% + 8%)', metricas.ivaTotalAcreditableNetoFiscal);
  push();
  push('CFDI Vigentes considerados:', vigentes.length);
  const rCancelados = push('CFDI Cancelados excluidos (no deducibles/acreditables):', cancelados.length, montoCancelados);
  push();
  push(
    'Metodología: se excluyen por completo los CFDI con estatus Cancelado ante el SAT. Las Notas de Crédito ' +
      '(Comprobante tipo Egreso) y los CFDI de Devolución/Descuento/Bonificación (Uso CFDI G02) se restan del ' +
      'total facturado — nunca se suman como si fueran otra compra — porque así se declaran ante el SAT. Este ' +
      'primer resumen es el universo COMPLETO (mercancía + servicios) para la declaración de IVA/ISR; el bloque ' +
      'de abajo aísla solo mercancía, que es el único universo que se compara contra FROG y CONPAQ.'
  );
  push();
  push();

  // ============================================================
  // CUADRE DE MERCANCÍA (proveedores con recepción propia en FROG + sus NCR asociadas): el mismo
  // universo, exactamente los mismos conteos y montos, que la hoja "Cruce SAT-FROG-CONPAQ". Los
  // proveedores de Servicio quedan fuera — nunca tienen recepción en FROG.
  // ============================================================
  const mercanciaTodas = [...(conciliadas as any[]), ...(faltantesERP as any[])];
  const getTotalMercancia = (m: any) => (m.totalSAT !== undefined ? m.totalSAT : m.total);
  const mercanciaNC = mercanciaTodas.filter((m) => m.esNotaCredito || m.esDevolucionBonificacion);
  const mercanciaSinNC = mercanciaTodas.filter((m) => !(m.esNotaCredito || m.esDevolucionBonificacion));
  const brutoMercancia = mercanciaSinNC.reduce((acc, m) => acc + getTotalMercancia(m), 0);
  const ncrMercancia = mercanciaNC.reduce((acc, m) => acc + getTotalMercancia(m), 0);

  const idxMercanciaTitulo = push(
    'CUADRE DE MERCANCÍA (proveedores con recepción propia en FROG — único universo cruzado contra FROG y CONPAQ, ver hoja "Cruce SAT-FROG-CONPAQ")'
  );
  push();
  push('Concepto', 'Cantidad', 'Importe');
  const rFacturasMerc = push('Facturas de Mercancía (Vigentes)', mercanciaTodas.length, '');
  const rBrutoMerc = push('Bruto Mercancía', '', brutoMercancia);
  const rNcrMerc = push('(-) NCR en Mercancía', mercanciaNC.length, -ncrMercancia);
  const rNetoMerc = push('(=) Neto Mercancía', '', brutoMercancia - ncrMercancia);
  push();
  const rConciliadasMerc = push('Conciliadas contra FROG', metricas.conciliadasCount, metricas.montoConciliadas);
  const rFaltantesMerc = push('Faltantes en FROG', metricas.faltantesERPCount, metricas.montoFaltantesERP);
  push();
  push();

  const idxCuadreTitulo = push('CUADRE MENSUAL (suma de todos los meses = cuadre anual, universo COMPLETO — mercancía + servicios)');
  push();
  const idxCuadreHeader = push(
    'Mes', 'Facturas Vigentes', 'NCR / Devol.', 'Bruto Facturado', 'NCR', 'Total Neto',
    'Base Neta (ISR)', 'IVA Acreditable Neto (16%)', 'IVA Acreditable Neto (8%)'
  );
  for (const m of resumenMensual) {
    push(m.mes, m.facturasCount, m.ncrCount, m.montoBruto, m.montoNCR, m.montoNeto, m.subtotalNeto, m.ivaNeto, m.ivaOchoNeto);
  }
  const idxCuadreTotal = push(
    'TOTAL / CUADRE ANUAL',
    resumenMensual.reduce((a, m) => a + m.facturasCount, 0),
    resumenMensual.reduce((a, m) => a + m.ncrCount, 0),
    resumenMensual.reduce((a, m) => a + m.montoBruto, 0),
    resumenMensual.reduce((a, m) => a + m.montoNCR, 0),
    resumenMensual.reduce((a, m) => a + m.montoNeto, 0),
    resumenMensual.reduce((a, m) => a + m.subtotalNeto, 0),
    resumenMensual.reduce((a, m) => a + m.ivaNeto, 0),
    resumenMensual.reduce((a, m) => a + m.ivaOchoNeto, 0)
  );

  const wsResumen = XLSX.utils.aoa_to_sheet(rows);
  wsResumen['!cols'] = [
    { wch: 38 }, { wch: 18 }, { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 22 }, { wch: 22 },
  ];
  wsResumen['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 2 } },
    { s: { r: 6, c: 0 }, e: { r: 6, c: 2 } },
    { s: { r: rCancelados + 2, c: 0 }, e: { r: rCancelados + 2, c: 2 } },
    { s: { r: idxMercanciaTitulo, c: 0 }, e: { r: idxMercanciaTitulo, c: 8 } },
    { s: { r: idxCuadreTitulo, c: 0 }, e: { r: idxCuadreTitulo, c: 8 } },
  ];
  moneyFmt(wsResumen, rBruto, 1);
  moneyFmt(wsResumen, rNcr, 1);
  moneyFmt(wsResumen, rNeto, 1);
  moneyFmt(wsResumen, rBase, 1);
  moneyFmt(wsResumen, rIva16, 1);
  moneyFmt(wsResumen, rBrutoMerc, 2);
  moneyFmt(wsResumen, rNcrMerc, 2);
  moneyFmt(wsResumen, rNetoMerc, 2);
  moneyFmt(wsResumen, rConciliadasMerc, 2);
  moneyFmt(wsResumen, rFaltantesMerc, 2);
  moneyFmt(wsResumen, rIva8, 1);
  moneyFmt(wsResumen, rIvaTotal, 1);
  moneyFmt(wsResumen, rCancelados, 2);
  moneyFmtRange(wsResumen, idxCuadreHeader + 1, idxCuadreTotal, [3, 4, 5, 6, 7, 8]);
  XLSX.utils.book_append_sheet(wb, wsResumen, 'Resumen Fiscal');

  // ============================================================
  // HOJA 2: CRUCE SAT-FROG-COMPAQ — SOLO proveedores de mercancía (con al menos una recepción propia
  // en FROG, el mismo universo que ya filtra reconcile()). Los proveedores de Servicio se excluyen por
  // completo de este cuadre — nunca tienen recepción en FROG, así que no aplica.
  // Una fila por cada CFDI de mercancía indicando si está o no en FROG y si está o no en CONPAQ.
  // Pensada específicamente para ubicar Notas de Crédito / Devoluciones que entraron a un sistema pero
  // no al otro (algunas NCR se registran en FROG y otras nunca llegan ahí).
  // ============================================================
  const wsCruce = hojaCruceSatFrogCompaq(conciliadas as any[], faltantesERP as any[]);
  XLSX.utils.book_append_sheet(wb, wsCruce, 'Cruce SAT-FROG-CONPAQ');

  // ============================================================
  // HOJA 3: SAT — SOLO mercancía (proveedores con recepción propia en FROG + sus NCR asociadas, el mismo
  // universo exacto que "Cruce SAT-FROG-CONPAQ" y el bloque "Cuadre de Mercancía" del Resumen Fiscal).
  // Los proveedores de Servicio se OMITEN por completo — nunca tienen recepción en FROG. Trae "En FROG" y
  // "Tipo de Documento" (Factura de Compra vs. Nota de Crédito/Devolución) para auditar de un vistazo
  // qué facturas no llegaron a FROG y cuáles de esas son NCR vs. compra normal.
  // ============================================================
  const mercanciaUuids = new Set([
    ...(conciliadas as any[]).map((c) => c.uuid),
    ...(faltantesERP as any[]).map((f) => f.uuid),
  ]);
  const uuidsEnFrog = new Set((conciliadas as any[]).map((c) => c.uuid));

  const satHeaders = [
    'Estatus SAT', 'Fecha Emisión', 'RFC Emisor', 'Nombre Emisor', 'Serie', 'Folio', 'UUID',
    'Uso CFDI', 'Método de Pago', 'SubTotal', 'IVA 16%', 'IVA 8%', 'Total', 'Tipo de Documento', 'En FROG',
  ];
  const satMercanciaOrdenado = satData
    .filter((s) => mercanciaUuids.has(s.uuid))
    .sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
  const satRows: any[][] = [satHeaders];
  for (const s of satMercanciaOrdenado) {
    let tipoDocumento = 'Factura de Compra';
    if (s.esNotaCredito && s.esDevolucionBonificacion) tipoDocumento = 'Nota de Crédito + Devolución (G02)';
    else if (s.esNotaCredito) tipoDocumento = 'Nota de Crédito (Egreso)';
    else if (s.esDevolucionBonificacion) tipoDocumento = 'Devolución / Bonificación (G02)';

    satRows.push([
      s.estatus,
      s.fecha,
      s.rfcEmisor,
      s.nombreEmisor,
      s.serie || '',
      s.folio || '',
      s.uuid,
      s.usoCFDI || '',
      s.metodoPago,
      s.subtotal ?? 0,
      s.iva ?? 0,
      s.ivaOcho ?? 0,
      s.total,
      tipoDocumento,
      uuidsEnFrog.has(s.uuid) ? 'SÍ' : 'NO',
    ]);
  }
  const wsSat = XLSX.utils.aoa_to_sheet(satRows);
  wsSat['!cols'] = [
    { wch: 11 }, { wch: 12 }, { wch: 14 }, { wch: 36 }, { wch: 10 }, { wch: 12 },
    { wch: 38 }, { wch: 10 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 26 }, { wch: 10 },
  ];
  moneyFmtRange(wsSat, 1, satRows.length - 1, [9, 10, 11, 12]);
  XLSX.utils.book_append_sheet(wb, wsSat, 'SAT (Mercancía)');

  // ============================================================
  // HOJA 4: FALTANTES EN FROG — solo las facturas de mercancía SIN recepción en FROG (subconjunto de
  // "SAT (Mercancía)" con "En FROG" = NO), para revisar de un vistazo cuáles son Notas de Crédito /
  // Devoluciones que aún no se capturan en FROG y cuáles son facturas de compra que falta ingresar.
  // ============================================================
  const compaqPorUuidFaltante = new Map<string, { enCompaq: boolean; totalCompaq?: number }>();
  for (const f of faltantesERP as any[]) {
    compaqPorUuidFaltante.set(f.uuid, { enCompaq: Boolean(f.matchCompaq), totalCompaq: f.totalCompaq });
  }

  const faltantesHeaders = [
    'RFC Emisor', 'Nombre Emisor', 'Fecha Emisión', 'Serie', 'Folio', 'UUID', 'Uso CFDI',
    'SubTotal', 'IVA 16%', 'IVA 8%', 'Total', 'Tipo de Documento', 'En CONPAQ', 'Total CONPAQ',
  ];
  const faltantesRows: any[][] = [faltantesHeaders];
  const satFaltantesOrdenado = satMercanciaOrdenado
    .filter((s) => !uuidsEnFrog.has(s.uuid))
    .sort((a, b) => b.total - a.total);
  for (const s of satFaltantesOrdenado) {
    let tipoDocumento = 'Factura de Compra';
    if (s.esNotaCredito && s.esDevolucionBonificacion) tipoDocumento = 'Nota de Crédito + Devolución (G02)';
    else if (s.esNotaCredito) tipoDocumento = 'Nota de Crédito (Egreso)';
    else if (s.esDevolucionBonificacion) tipoDocumento = 'Devolución / Bonificación (G02)';

    const compaqInfo = compaqPorUuidFaltante.get(s.uuid);
    faltantesRows.push([
      s.rfcEmisor,
      s.nombreEmisor,
      s.fecha,
      s.serie || '',
      s.folio || '',
      s.uuid,
      s.usoCFDI || '',
      s.subtotal ?? 0,
      s.iva ?? 0,
      s.ivaOcho ?? 0,
      s.total,
      tipoDocumento,
      compaqInfo?.enCompaq ? 'SÍ' : 'NO',
      compaqInfo?.totalCompaq ?? '',
    ]);
  }
  const wsFaltantes = XLSX.utils.aoa_to_sheet(faltantesRows);
  wsFaltantes['!cols'] = [
    { wch: 14 }, { wch: 36 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 38 }, { wch: 10 },
    { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 26 }, { wch: 11 }, { wch: 14 },
  ];
  moneyFmtRange(wsFaltantes, 1, faltantesRows.length - 1, [7, 8, 9, 10, 13]);
  XLSX.utils.book_append_sheet(wb, wsFaltantes, 'Faltantes en FROG');

  // ============================================================
  // HOJA 5: FROG — recepciones de almacén, mismas columnas del reporte Lista_Compras_773 / Papel de Compras
  // ============================================================
  if (erpData.length > 0) {
    const frogHeaders = [
      'UDN', 'Fecha Recepción', 'Ref. Factura', 'Remisión', 'XML / UUID', 'Proveedor', 'RFC',
      'Referencia Orden', 'Estado Orden', 'SubTotal', 'IVA', 'Total Recibido (FROG)', 'NCR FROG',
    ];
    const erpOrdenado = [...erpData].sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
    const frogRows: any[][] = [frogHeaders];
    for (const e of erpOrdenado as any[]) {
      frogRows.push([
        e.udn || '',
        e.fecha || '',
        e.folio || '',
        e.documento || '',
        e.uuid || '',
        e.proveedor || '',
        e.rfc || '',
        e.refOrden || '',
        e.estadoOrden || '',
        e.subtotal ?? 0,
        e.iva ?? 0,
        e.total ?? 0,
        e.esNotaCreditoFROG ? 'SÍ' : '',
      ]);
    }
    const wsFrog = XLSX.utils.aoa_to_sheet(frogRows);
    wsFrog['!cols'] = [
      { wch: 8 }, { wch: 12 }, { wch: 24 }, { wch: 16 }, { wch: 12 }, { wch: 30 }, { wch: 14 },
      { wch: 20 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 16 }, { wch: 10 },
    ];
    moneyFmtRange(wsFrog, 1, frogRows.length - 1, [9, 10, 11]);
    XLSX.utils.book_append_sheet(wb, wsFrog, 'FROG');
  }

  // ============================================================
  // HOJA 6: COMPAQ — SOLO mercancía: "Nombre del Concepto" inicia con "C" (Compra de mercancía
  // terminada), el mismo criterio que usa reconcile() para armar compaqMercancia. Los renglones de
  // Servicio ("G ...": fletes, honorarios, arrendamiento) se OMITEN por completo.
  // ============================================================
  const compaqMercancia = compaqData.filter((c: any) => /^C\b/i.test(c.concepto));
  if (compaqMercancia.length > 0) {
    const compaqHeaders = [
      'Fecha', 'Nombre del Concepto', 'Serie', 'Referencia', 'Folio', 'Razón Social',
      'IVA', 'IEPS', 'Total', 'UUID CFDI Relacionado', 'Estado Contable', 'Clasificación', 'NCR CONPAQ',
    ];
    const compaqOrdenado = [...compaqMercancia].sort((a: any, b: any) => (a.fecha || '').localeCompare(b.fecha || ''));
    const compaqRows: any[][] = [compaqHeaders];
    for (const c of compaqOrdenado) {
      compaqRows.push([
        c.fecha,
        c.concepto,
        c.serie || '',
        c.referencia || '',
        c.folio || '',
        c.razonSocial,
        c.iva ?? 0,
        c.ieps ?? 0,
        c.total,
        c.uuid || '',
        c.estadoContable || '',
        c.clasificacion || '',
        c.esNotaCreditoCompaq ? 'SÍ' : '',
      ]);
    }
    const wsCompaq = XLSX.utils.aoa_to_sheet(compaqRows);
    wsCompaq['!cols'] = [
      { wch: 12 }, { wch: 22 }, { wch: 12 }, { wch: 16 }, { wch: 12 }, { wch: 34 },
      { wch: 12 }, { wch: 10 }, { wch: 14 }, { wch: 38 }, { wch: 28 }, { wch: 16 }, { wch: 10 },
    ];
    moneyFmtRange(wsCompaq, 1, compaqRows.length - 1, [6, 7, 8]);
    XLSX.utils.book_append_sheet(wb, wsCompaq, 'COMPAQ');
  }

  const fileName = `Papel_Trabajo_Fiscal_SAT_${empresa}_${fechaInicial}_a_${fechaFinal}.xlsx`;
  XLSX.writeFile(wb, fileName);
}
