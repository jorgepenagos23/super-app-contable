import * as XLSX from 'xlsx';
import { ResultadoConciliacion } from '@/types/reconciliation';
import { hojaCruceSatFrogCompaq, tipoDocumento } from '@/lib/cruce-report';

/** Excel con TODO el detalle de la conciliación (una hoja por sección). Se descarga desde el navegador. */
export function exportarConciliacionExcel(resultado: ResultadoConciliacion, empresa: string) {
  const { faltantesERP, sobrantesERP, conciliadas, sobrantesCompaq, envasesAutomaticos, serviciosProveedor, resumenMensual } = resultado;

  const wb = XLSX.utils.book_new();

  const wsFaltantes = XLSX.utils.json_to_sheet(
    faltantesERP.map((item) => ({
      'RFC Emisor': item.rfcEmisor,
      'Nombre Emisor': item.nombreEmisor,
      'Folio Fiscal (UUID)': item.uuid,
      'Tipo de Documento': tipoDocumento(item),
      'Uso CFDI': item.usoCFDI || '',
      'Estatus SAT': item.estatusSAT,
      'Método Pago SAT': item.metodoPagoSAT,
      'Total SAT ($)': item.total,
      'Estado FROG': 'No Encontrado',
      'Estado CONPAQ': item.matchCompaq ? 'Encontrado' : 'No Encontrado',
      'Total CONPAQ ($)': item.totalCompaq ?? '',
    }))
  );
  const wsSobrantes = XLSX.utils.json_to_sheet(
    sobrantesERP.map((item) => ({ 'Tipo de Documento': tipoDocumento(item), 'Uso CFDI': '', ...item }))
  );
  const wsConciliadas = XLSX.utils.json_to_sheet(
    conciliadas.map((item) => ({
      'Tipo de Documento': tipoDocumento(item),
      'Uso CFDI': item.usoCFDI || '',
      ...item,
      'Estado CONPAQ': item.matchCompaq ? 'Encontrado' : 'No Encontrado',
      'Estado Contable': !item.matchCompaq ? 'N/A' : item.contabilizado ? 'Contabilizado' : 'Sin Póliza',
    }))
  );
  const wsSobrantesCompaq = XLSX.utils.json_to_sheet(
    sobrantesCompaq.map((item) => ({ 'Tipo de Documento': tipoDocumento(item), 'Uso CFDI': '', ...item }))
  );
  const wsEnvases = XLSX.utils.json_to_sheet(envasesAutomaticos);
  const wsServicios = XLSX.utils.json_to_sheet(
    serviciosProveedor.map((item) => ({ 'Tipo de Documento': tipoDocumento(item), 'Uso CFDI': item.usoCFDI || '', ...item }))
  );
  const wsCuadreMensual = XLSX.utils.json_to_sheet(
    resumenMensual.map((m) => ({
      'Mes (YYYY-MM)': m.mes,
      'Facturas Vigentes': m.facturasCount,
      'NCR / Devoluciones': m.ncrCount,
      'Bruto Facturado ($)': m.montoBruto,
      'NCR ($)': m.montoNCR,
      'Total Neto ($)': m.montoNeto,
      'Base Neta ISR ($)': m.subtotalNeto,
      'IVA Acreditable Neto 16% ($)': m.ivaNeto,
      'IVA Acreditable Neto 8% ($)': m.ivaOchoNeto,
    }))
  );
  const totalesFiscales = resultado.metricas;
  const wsResumenFiscal = XLSX.utils.json_to_sheet([
    {
      'Bruto Facturado ($)': totalesFiscales.montoBrutoFiscal,
      'NCR / Devoluciones ($)': totalesFiscales.montoNCRFiscal,
      'Documentos NCR': totalesFiscales.countNCRFiscal,
      'Total Neto ($)': totalesFiscales.montoNetoFiscal,
      'Base Neta ISR ($)': totalesFiscales.subtotalNetoFiscal,
      'IVA Acreditable Neto 16% ($)': totalesFiscales.ivaAcreditableNetoFiscal,
      'IVA Acreditable Neto 8% ($)': totalesFiscales.ivaOchoNetoFiscal,
      'IVA Acreditable Total Neto ($)': totalesFiscales.ivaTotalAcreditableNetoFiscal,
    },
  ]);

  // Amarre único SAT-FROG-CONPAQ: una fila por factura de mercancía indicando si está o no en cada
  // sistema, para que el contador o el almacenista detecten de un vistazo qué factura o NC quedó
  // sin capturar en FROG y/o en CONPAQ. Las hojas "Faltantes/Sobrantes en FROG" y "Sobrantes en
  // CONPAQ" de abajo se conservan tal cual, como detalle complementario de este amarre.
  const wsAmarre = hojaCruceSatFrogCompaq(conciliadas, faltantesERP);
  XLSX.utils.book_append_sheet(wb, wsAmarre, 'Amarre SAT-FROG-CONPAQ');

  XLSX.utils.book_append_sheet(wb, wsResumenFiscal, 'Resumen Fiscal SAT');
  XLSX.utils.book_append_sheet(wb, wsCuadreMensual, 'Cuadre Mensual');
  XLSX.utils.book_append_sheet(wb, wsFaltantes, 'Faltantes en FROG');
  XLSX.utils.book_append_sheet(wb, wsSobrantes, 'Sobrantes en FROG');
  XLSX.utils.book_append_sheet(wb, wsConciliadas, 'Conciliadas');
  XLSX.utils.book_append_sheet(wb, wsSobrantesCompaq, 'Sobrantes en CONPAQ');
  XLSX.utils.book_append_sheet(wb, wsEnvases, 'Envases Automaticos (JJ)');
  XLSX.utils.book_append_sheet(wb, wsServicios, 'Proveedores de Servicio (G)');

  XLSX.writeFile(wb, `Conciliacion_Fiscal_${empresa}_vs_SAT_vs_CONPAQ_${new Date().toISOString().split('T')[0]}.xlsx`);
}
