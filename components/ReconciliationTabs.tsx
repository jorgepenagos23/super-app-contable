'use client';

import React, { useState } from 'react';
import { ResultadoConciliacion } from '@/types/reconciliation';
import { ReconciliationTable } from './ReconciliationTable';
import { StatusBadge } from './StatusBadge';
import { PaymentMethodBadge } from './PaymentMethodBadge';
import { AlertCircle, AlertTriangle, CheckCircle, FileSpreadsheet, Sparkles, XCircle, PackageX, MinusCircle, PackageOpen, Wrench, FileCheck2, FileClock, CalendarRange } from 'lucide-react';

interface ReconciliationTabsProps {
  resultado: ResultadoConciliacion | null;
}

// Nombre / Razón Social + badges diferenciados por cada indicador de Nota de Crédito detectado.
// Cada sistema (SAT, FROG, CONPAQ) marca la NCR de forma independiente y pueden no coincidir entre
// sí (ej. el CFDI ya es Egreso en el SAT pero FROG aún no la captura con folio "NC-"), así que se
// muestran por separado en vez de fundirlos en un solo badge genérico.
const NombreConBadgeDescuento: React.FC<{ item: any }> = ({ item }) => {
  const esNcrSAT = Boolean(item.esNotaCredito);
  const esDevolucion = Boolean(item.esDevolucionBonificacion);
  const esNcrFROG = Boolean(item.esNotaCreditoFROG);
  const esNcrCompaq = Boolean(item.esNotaCreditoCompaq);
  const tieneIndicador = esNcrSAT || esDevolucion || esNcrFROG || esNcrCompaq;

  return (
    <div className="flex flex-col gap-1">
      <span className={tieneIndicador ? 'font-medium text-rose-700' : ''}>{item.nombreEmisor}</span>
      {tieneIndicador && (
        <div className="flex flex-wrap gap-1">
          {esNcrSAT && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-medium bg-rose-100 text-rose-700 border border-rose-200 w-fit"
              title="Tipo de Comprobante = Egreso (E) ante el SAT: es oficialmente una Nota de Crédito."
            >
              <MinusCircle className="w-2.5 h-2.5" />
              NCR SAT (Egreso)
            </span>
          )}
          {esDevolucion && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-medium bg-orange-100 text-orange-700 border border-orange-200 w-fit"
              title="Uso CFDI = G02 (Devoluciones, descuentos o bonificaciones)."
            >
              <MinusCircle className="w-2.5 h-2.5" />
              Devolución (G02)
            </span>
          )}
          {esNcrFROG && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-medium bg-purple-100 text-purple-700 border border-purple-200 w-fit"
              title="La remisión de FROG trae folio con prefijo 'NC-'."
            >
              <MinusCircle className="w-2.5 h-2.5" />
              NCR FROG
            </span>
          )}
          {esNcrCompaq && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-medium bg-indigo-100 text-indigo-700 border border-indigo-200 w-fit"
              title="La Referencia en CONPAQ trae folio con prefijo 'NC-'."
            >
              <MinusCircle className="w-2.5 h-2.5" />
              NCR CONPAQ
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export const ReconciliationTabs: React.FC<ReconciliationTabsProps> = ({ resultado }) => {
  const [activeTab, setActiveTab] = useState<'faltantes' | 'sobrantes' | 'conciliadas' | 'sobrantesCompaq' | 'envases' | 'servicios' | 'cuadreMensual'>('faltantes');

  if (!resultado) return null;

  const { faltantesERP, sobrantesERP, conciliadas, sobrantesCompaq, envasesAutomaticos, serviciosProveedor, resumenMensual } = resultado;

  const columnsFaltantes = [
    { key: 'rfcEmisor', header: 'RFC Emisor', sortable: true },
    {
      key: 'nombreEmisor',
      header: 'Nombre / Razón Social',
      sortable: true,
      render: (item: any) => <NombreConBadgeDescuento item={item} />,
    },
    { key: 'fecha', header: 'Fecha Emisión', sortable: true },
    { key: 'uuid', header: 'UUID (Folio Fiscal)', sortable: true },
    {
      key: 'estatusSAT',
      header: 'Estatus (SAT)',
      render: (item: any) => <StatusBadge status={item.estatusSAT} />,
      align: 'center' as const,
    },
    {
      key: 'metodoPagoSAT',
      header: 'Método Pago',
      render: (item: any) => <PaymentMethodBadge method={item.metodoPagoSAT} />,
      align: 'center' as const,
    },
    {
      key: 'total',
      header: 'Total SAT',
      align: 'right' as const,
      sortable: true,
      render: (item: any) => (
        <span className={`font-semibold ${(item.esNotaCredito || item.esDevolucionBonificacion) ? 'text-rose-600' : 'text-slate-900'}`}>
          {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.total)}
        </span>
      ),
    },
    {
      key: 'estatusERP',
      header: 'FROG',
      align: 'center' as const,
      render: () => (
        <span className="px-2.5 py-1 rounded-lg text-[11px] font-normal bg-slate-100/90 text-slate-500 border border-slate-200/80 shadow-2xs opacity-80 flex items-center gap-1 justify-center w-fit mx-auto">
          <XCircle className="w-3.5 h-3.5 text-slate-400" />
          <span>No Encontrado</span>
        </span>
      ),
    },
    {
      key: 'estatusCompaq',
      header: 'CONPAQ',
      align: 'center' as const,
      render: (item: any) =>
        item.matchCompaq ? (
          <span className="px-2.5 py-1 rounded-lg text-[11px] font-normal bg-indigo-100 text-indigo-800 border border-indigo-200 shadow-2xs flex items-center gap-1 justify-center w-fit mx-auto">
            <CheckCircle className="w-3.5 h-3.5 text-indigo-600" />
            <span>{new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.totalCompaq || 0)}</span>
          </span>
        ) : (
          <span className="px-2.5 py-1 rounded-lg text-[11px] font-normal bg-slate-100/90 text-slate-500 border border-slate-200/80 shadow-2xs opacity-80 flex items-center gap-1 justify-center w-fit mx-auto">
            <XCircle className="w-3.5 h-3.5 text-slate-400" />
            <span>No Encontrado</span>
          </span>
        ),
    },
  ];

  const columnsSobrantes = [
    {
      key: 'proveedor',
      header: 'Proveedor (FROG)',
      sortable: true,
      render: (item: any) => (
        <div className="flex flex-col gap-0.5">
          <span className={item.esNotaCreditoFROG ? 'font-medium text-rose-700' : ''}>{item.proveedor}</span>
          {item.esNotaCreditoFROG && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-medium bg-purple-100 text-purple-700 border border-purple-200 w-fit"
              title="La remisión de FROG trae folio con prefijo 'NC-'."
            >
              <MinusCircle className="w-2.5 h-2.5" />
              NCR FROG
            </span>
          )}
        </div>
      ),
    },
    { key: 'uuid', header: 'UUID / Ref (FROG)', sortable: true },
    { key: 'fecha', header: 'Fecha', sortable: true },
    {
      key: 'total',
      header: 'FROG',
      align: 'right' as const,
      sortable: true,
      render: (item: any) => (
        <span className="font-semibold text-amber-700">
          {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.total)}
        </span>
      ),
    },
    {
      key: 'posibleAmarreSAT',
      header: 'Posible Amarre en SAT',
      render: (item: any) =>
        item.posibleAmarreSAT ? (
          <div className="flex flex-col gap-0.5">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium w-fit ${
                item.posibleAmarreSAT.mismoProveedor
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                  : 'bg-slate-100 text-slate-600 border border-slate-200'
              }`}
              title={item.posibleAmarreSAT.uuid}
            >
              <Sparkles className="w-3 h-3" />
              {item.posibleAmarreSAT.nombreEmisor}
            </span>
            <span className="text-[10px] text-slate-500 font-normal">
              {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.posibleAmarreSAT.total)}
              {' · Dif: '}
              <span className={item.posibleAmarreSAT.diferencia > 0 ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.posibleAmarreSAT.diferencia)}
              </span>
            </span>
          </div>
        ) : (
          <span className="text-[11px] text-slate-400">Sin candidato cercano</span>
        ),
    },
  ];

  const columnsConciliadas = [
    { key: 'rfcEmisor', header: 'RFC Emisor', sortable: true },
    {
      key: 'nombreEmisor',
      header: 'Nombre / Razón Social',
      sortable: true,
      render: (item: any) => <NombreConBadgeDescuento item={item} />,
    },
    { key: 'uuid', header: 'UUID (Folio Fiscal)', sortable: true },
    {
      key: 'tipoCoincidencia',
      header: 'Criterio de Amarre',
      render: (item: any) => (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-normal bg-emerald-100 text-emerald-800 border border-emerald-200">
          <Sparkles className="w-3 h-3 text-emerald-600" />
          {item.tipoCoincidencia || 'Amarre por XML / UUID'}
        </span>
      ),
    },
    {
      key: 'estatusSAT',
      header: 'Estatus (SAT)',
      render: (item: any) => <StatusBadge status={item.estatusSAT} />,
      align: 'center' as const,
    },
    {
      key: 'metodoPagoSAT',
      header: 'Método Pago',
      render: (item: any) => <PaymentMethodBadge method={item.metodoPagoSAT} />,
      align: 'center' as const,
    },
    {
      key: 'totalSAT',
      header: 'SAT',
      align: 'right' as const,
      sortable: true,
      render: (item: any) => (
        <span className={`font-semibold ${(item.esNotaCredito || item.esDevolucionBonificacion) ? 'text-rose-600' : 'text-slate-900'}`}>
          {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.totalSAT)}
        </span>
      ),
    },
    {
      key: 'totalERP',
      header: 'FROG',
      align: 'right' as const,
      sortable: true,
      render: (item: any) => (
        <span className="font-semibold text-emerald-800">
          {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.totalERP)}
        </span>
      ),
    },
    {
      key: 'diferencia',
      header: 'Diferencia',
      align: 'right' as const,
      render: (item: any) => (
        <span className={item.diferencia > 1.00 ? 'text-rose-600 font-semibold' : 'text-slate-700 font-semibold'}>
          {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.diferencia)}
        </span>
      ),
    },
    {
      key: 'estatusCompaq',
      header: 'CONPAQ',
      align: 'center' as const,
      render: (item: any) =>
        item.matchCompaq ? (
          <span className="px-2.5 py-1 rounded-lg text-[11px] font-normal bg-indigo-100 text-indigo-800 border border-indigo-200 shadow-2xs flex items-center gap-1 justify-center w-fit mx-auto">
            <CheckCircle className="w-3.5 h-3.5 text-indigo-600" />
            <span>{new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.totalCompaq || 0)}</span>
          </span>
        ) : (
          <span className="px-2.5 py-1 rounded-lg text-[11px] font-normal bg-slate-100/90 text-slate-500 border border-slate-200/80 shadow-2xs opacity-80 flex items-center gap-1 justify-center w-fit mx-auto">
            <XCircle className="w-3.5 h-3.5 text-slate-400" />
            <span>No Encontrado</span>
          </span>
        ),
    },
    {
      key: 'contabilizado',
      header: 'Contabilizado',
      align: 'center' as const,
      render: (item: any) =>
        !item.matchCompaq ? (
          <span className="text-[11px] text-slate-400">—</span>
        ) : item.contabilizado ? (
          <span
            className="px-2.5 py-1 rounded-lg text-[11px] font-normal bg-emerald-100 text-emerald-800 border border-emerald-200 shadow-2xs flex items-center gap-1 justify-center w-fit mx-auto"
            title={item.estadoContable || 'Con póliza registrada en CONPAQ'}
          >
            <FileCheck2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>Contabilizado</span>
          </span>
        ) : (
          <span
            className="px-2.5 py-1 rounded-lg text-[11px] font-normal bg-amber-100 text-amber-800 border border-amber-200 shadow-2xs flex items-center gap-1 justify-center w-fit mx-auto"
            title="Encontrado en CONPAQ pero sin número de póliza (columna 'Estado contable info' vacía)"
          >
            <FileClock className="w-3.5 h-3.5 text-amber-600" />
            <span>Sin Póliza</span>
          </span>
        ),
    },
  ];

  const columnsSobrantesCompaq = [
    {
      key: 'razonSocial',
      header: 'Razón Social (CONPAQ)',
      sortable: true,
      render: (item: any) => (
        <div className="flex flex-col gap-0.5">
          <span className={item.esNotaCreditoCompaq ? 'font-medium text-rose-700' : ''}>{item.razonSocial}</span>
          {item.esNotaCreditoCompaq && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-medium bg-indigo-100 text-indigo-700 border border-indigo-200 w-fit"
              title="La Referencia en CONPAQ trae folio con prefijo 'NC-'."
            >
              <MinusCircle className="w-2.5 h-2.5" />
              NCR CONPAQ
            </span>
          )}
        </div>
      ),
    },
    { key: 'folio', header: 'Folio', sortable: true },
    { key: 'uuid', header: 'UUID Relacionado', sortable: true },
    { key: 'fecha', header: 'Fecha', sortable: true },
    {
      key: 'total',
      header: 'CONPAQ',
      align: 'right' as const,
      sortable: true,
      render: (item: any) => (
        <span className="font-semibold text-amber-700">
          {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.total)}
        </span>
      ),
    },
  ];

  const columnsEnvases = [
    { key: 'proveedor', header: 'Proveedor (FROG)', sortable: true },
    { key: 'serie', header: 'Serie / Sigla', sortable: true },
    { key: 'folio', header: 'Folio', sortable: true },
    { key: 'fecha', header: 'Fecha', sortable: true },
    {
      key: 'total',
      header: 'FROG',
      align: 'right' as const,
      sortable: true,
      render: (item: any) => (
        <span className="font-semibold text-slate-600">
          {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.total)}
        </span>
      ),
    },
  ];

  const columnsServicios = [
    { key: 'rfcEmisor', header: 'RFC Emisor', sortable: true },
    { key: 'nombreEmisor', header: 'Proveedor (Servicio)', sortable: true },
    { key: 'fechaSAT', header: 'Fecha SAT', sortable: true },
    {
      key: 'totalSAT',
      header: 'SAT',
      align: 'right' as const,
      sortable: true,
      render: (item: any) => (
        <span className="font-semibold text-slate-900">
          {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.totalSAT)}
        </span>
      ),
    },
    {
      key: 'estatusCompaqServicio',
      header: 'CONPAQ (Tipo G)',
      align: 'center' as const,
      render: (item: any) =>
        item.matchCompaqServicio ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-normal bg-teal-100 text-teal-800 border border-teal-200 shadow-2xs">
            <CheckCircle className="w-3.5 h-3.5 text-teal-600" />
            {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.totalCompaqServicio || 0)}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-normal bg-slate-100 text-slate-500 border border-slate-200 opacity-80">
            <XCircle className="w-3.5 h-3.5 text-slate-400" />
            No Encontrado
          </span>
        ),
    },
  ];

  const columnsCuadreMensual = [
    { key: 'mes', header: 'Mes', sortable: true },
    { key: 'facturasCount', header: 'Facturas Vigentes', align: 'center' as const, sortable: true },
    { key: 'ncrCount', header: 'NCR / Devol.', align: 'center' as const, sortable: true },
    {
      key: 'montoBruto',
      header: 'Bruto Facturado',
      align: 'right' as const,
      sortable: true,
      render: (item: any) => (
        <span className="font-semibold text-slate-900">
          {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.montoBruto)}
        </span>
      ),
    },
    {
      key: 'montoNCR',
      header: 'NCR',
      align: 'right' as const,
      sortable: true,
      render: (item: any) => (
        <span className="font-semibold text-rose-600">
          -{new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.montoNCR)}
        </span>
      ),
    },
    {
      key: 'montoNeto',
      header: 'Total Neto',
      align: 'right' as const,
      sortable: true,
      render: (item: any) => (
        <span className="font-semibold text-emerald-700">
          {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.montoNeto)}
        </span>
      ),
    },
    {
      key: 'subtotalNeto',
      header: 'Base Neta (ISR)',
      align: 'right' as const,
      sortable: true,
      render: (item: any) => (
        <span className="font-semibold text-slate-700">
          {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.subtotalNeto)}
        </span>
      ),
    },
    {
      key: 'ivaNeto',
      header: 'IVA Acreditable Neto (16%)',
      align: 'right' as const,
      sortable: true,
      render: (item: any) => (
        <span className="font-semibold text-amber-700">
          {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.ivaNeto)}
        </span>
      ),
    },
    {
      key: 'ivaOchoNeto',
      header: 'IVA Acreditable Neto (8%)',
      align: 'right' as const,
      sortable: true,
      render: (item: any) => (
        <span className="font-semibold text-amber-700">
          {new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(item.ivaOchoNeto)}
        </span>
      ),
    },
  ];

  const [faltantesSubFilter, setFaltantesSubFilter] = useState<'habituales' | 'otros' | 'todos'>('habituales');

  const faltantesHabitualesList = faltantesERP.filter((f) => f.esProveedorHabitual !== false);
  const faltantesOtrosList = faltantesERP.filter((f) => f.esProveedorHabitual === false);

  const displayFaltantes =
    faltantesSubFilter === 'habituales'
      ? faltantesHabitualesList
      : faltantesSubFilter === 'otros'
      ? faltantesOtrosList
      : faltantesERP;

  return (
    <div className="w-full bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-sm my-6">
      
      {/* Header & Export Button */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
        <div>
          <h3 className="text-lg font-normal text-slate-900 flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-blue-900" />
            Resultados del Cruce Fiscal
          </h3>
          <p className="text-xs text-slate-500 mt-1 font-normal">
            Revisión amarrada por UUID, Folio y Razón Social. Utilice las pestañas para auditar faltantes, sobrantes y conciliadas.
          </p>
        </div>

      </div>

      {/* Tabs Navigation */}
      <div className="flex border-b border-slate-200 space-x-2 overflow-x-auto mb-6">
        
        {/* Tab 1: Faltantes ERP */}
        <button
          onClick={() => setActiveTab('faltantes')}
          title="CFDI timbrado en el SAT sin recepción registrada en FROG"
          className={`flex items-center gap-2 py-3 px-5 border-b-2 text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'faltantes'
              ? 'border-rose-600 text-rose-700 bg-rose-50 rounded-t-lg'
              : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <AlertCircle className="w-4 h-4 text-rose-600" />
          <span>En SAT, falta en FROG</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-rose-100 text-rose-800 font-normal border border-rose-200">
            {faltantesHabitualesList.length}
          </span>
        </button>

        {/* Tab 2: Sobrantes ERP */}
        <button
          onClick={() => setActiveTab('sobrantes')}
          title="Recepción registrada en FROG sin CFDI encontrado en el SAT (sin comprobante fiscal)"
          className={`flex items-center gap-2 py-3 px-5 border-b-2 text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'sobrantes'
              ? 'border-amber-500 text-amber-800 bg-amber-50 rounded-t-lg'
              : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <AlertTriangle className="w-4 h-4 text-amber-600" />
          <span>En FROG, falta en SAT</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-100 text-amber-800 font-normal border border-amber-200">
            {sobrantesERP.length}
          </span>
        </button>

        {/* Tab 3: Conciliadas */}
        <button
          onClick={() => setActiveTab('conciliadas')}
          title="CFDI, recepción FROG y póliza CONPAQ amarrados correctamente: sin discrepancia"
          className={`flex items-center gap-2 py-3 px-5 border-b-2 text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'conciliadas'
              ? 'border-blue-900 text-blue-950 bg-blue-50 rounded-t-lg'
              : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <CheckCircle className="w-4 h-4 text-blue-900" />
          <span>SAT + FROG coinciden</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-blue-100 text-blue-950 font-normal border border-blue-200">
            {conciliadas.length}
          </span>
        </button>

        {/* Tab 4: Sobrantes CONPAQ */}
        <button
          onClick={() => setActiveTab('sobrantesCompaq')}
          title="Póliza registrada en CONPAQ sin CFDI encontrado en el SAT"
          className={`flex items-center gap-2 py-3 px-5 border-b-2 text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'sobrantesCompaq'
              ? 'border-indigo-600 text-indigo-800 bg-indigo-50 rounded-t-lg'
              : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <PackageX className="w-4 h-4 text-indigo-600" />
          <span>En CONPAQ, falta en SAT</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-indigo-100 text-indigo-800 font-normal border border-indigo-200">
            {sobrantesCompaq.length}
          </span>
        </button>

        {/* Tab 5: Envases Automáticos (JJ) — no afectan la Diferencia */}
        <button
          onClick={() => setActiveTab('envases')}
          className={`flex items-center gap-2 py-3 px-5 border-b-2 text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'envases'
              ? 'border-slate-500 text-slate-800 bg-slate-100 rounded-t-lg'
              : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <PackageOpen className="w-4 h-4 text-slate-500" />
          <span>Envases Automáticos (JJ)</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-200 text-slate-700 font-normal border border-slate-300">
            {envasesAutomaticos.length}
          </span>
        </button>

        {/* Tab 6: Proveedores de Servicio (CONPAQ tipo G) — no se cruzan contra FROG */}
        <button
          onClick={() => setActiveTab('servicios')}
          className={`flex items-center gap-2 py-3 px-5 border-b-2 text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'servicios'
              ? 'border-teal-600 text-teal-800 bg-teal-50 rounded-t-lg'
              : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <Wrench className="w-4 h-4 text-teal-600" />
          <span>Proveedores de Servicio (G)</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-teal-100 text-teal-800 font-normal border border-teal-200">
            {serviciosProveedor.length}
          </span>
        </button>

        {/* Tab 7: Cuadre Mensual — base de la declaración mensual de IVA/ISR; la suma de todos los meses es el cuadre anual */}
        <button
          onClick={() => setActiveTab('cuadreMensual')}
          title="Desglose mensual del universo fiscal Vigente, neto de NCR: base para declaraciones mensuales y el cuadre anual"
          className={`flex items-center gap-2 py-3 px-5 border-b-2 text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'cuadreMensual'
              ? 'border-emerald-600 text-emerald-800 bg-emerald-50 rounded-t-lg'
              : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <CalendarRange className="w-4 h-4 text-emerald-600" />
          <span>Cuadre Mensual (Declaración SAT)</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-100 text-emerald-800 font-normal border border-emerald-200">
            {resumenMensual.length}
          </span>
        </button>
      </div>

      {/* Tab Contents */}
      <div>
        {activeTab === 'faltantes' && (
          <div className="space-y-4">

            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-900 font-normal">
              <strong>CFDI sin recepción en FROG (Pasivo/Gasto pendiente de verificar).</strong> Son facturas ya timbradas
              y fiscalmente vigentes ante el SAT, pero sin una recepción de mercancía registrada en FROG que las respalde
              operativamente. Para el cuadre anual: el CFDI es deducible y acreditable en lo fiscal, pero contablemente
              hay que confirmar si la mercancía sigue en tránsito, si ya se recibió sin capturarse en FROG, o si es un
              gasto que por su naturaleza nunca pasa por recepción de almacén (servicios, rentas, etc.).
            </div>

            {/* Sub-Filtros para separar Compras Habituales vs Gastos Directos */}
            <div className="flex items-center justify-between bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex-wrap gap-2">
              <span className="text-xs font-medium text-slate-700">
                Filtrar Faltantes en FROG por tipo de proveedor:
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setFaltantesSubFilter('habituales')}
                  className={`px-3 py-1 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                    faltantesSubFilter === 'habituales'
                      ? 'bg-rose-600 text-white shadow-2xs'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  🔴 Proveedores Habituales ({faltantesHabitualesList.length})
                </button>
                <button
                  onClick={() => setFaltantesSubFilter('otros')}
                  className={`px-3 py-1 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                    faltantesSubFilter === 'otros'
                      ? 'bg-slate-800 text-white shadow-2xs'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  ⚪ Gastos Directos / Sin FROG ({faltantesOtrosList.length})
                </button>
                <button
                  onClick={() => setFaltantesSubFilter('todos')}
                  className={`px-3 py-1 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                    faltantesSubFilter === 'todos'
                      ? 'bg-blue-900 text-white shadow-2xs'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  Ver Todos ({faltantesERP.length})
                </button>
              </div>
            </div>

            <ReconciliationTable
              data={displayFaltantes}
              columns={columnsFaltantes}
              accentColor="red"
              emptyMessage="No se encontraron facturas faltantes bajo este filtro."
            />
          </div>
        )}

        {activeTab === 'sobrantes' && (
          <div className="space-y-3">
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 font-normal">
              <strong>Recepción sin comprobante fiscal (Discrepancia contable).</strong> Es mercancía que FROG registra
              como recibida (entró a almacén / se generó la remisión) pero para la cual no se encontró el CFDI
              correspondiente en el archivo del SAT que cargaste. Sin CFDI no hay deducibilidad fiscal ni acreditamiento
              de IVA sobre esa recepción, así que para el cuadre anual esto marca partidas donde falta timbrar/subir la
              factura, o donde la remisión de FROG tiene un UUID/folio mal capturado que impide el amarre automático.
              La columna <strong>"Posible Amarre en SAT"</strong> sugiere qué factura del SAT (aún sin cruzar) tiene un
              importe parecido, por si el amarre automático falló solo por un dato mal capturado.
            </div>
            <ReconciliationTable
              data={sobrantesERP}
              columns={columnsSobrantes}
              accentColor="yellow"
              showSatFilters={false}
              emptyMessage="No se encontraron compras en FROG sobrantes fuera del SAT."
            />
          </div>
        )}

        {activeTab === 'conciliadas' && (
          <div className="space-y-3">
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-950 font-normal">
              <strong>Partidas sin discrepancia (base confiable del cuadre).</strong> El CFDI del SAT amarra correctamente
              contra la recepción en FROG (mismo UUID, folio o importe) y, cuando aplica, también contra su póliza en
              CONPAQ. La columna "Contabilizado" indica si esa póliza ya tiene número asignado en CONPAQ o sigue
              pendiente de registrar contablemente, aunque fiscal y operativamente ya esté validada.
            </div>
            <ReconciliationTable
              data={conciliadas}
              columns={columnsConciliadas}
              accentColor="green"
              emptyMessage="No hay facturas conciliadas en esta vista."
            />
          </div>
        )}

        {activeTab === 'sobrantesCompaq' && (
          <div className="space-y-3">
            <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 text-xs text-indigo-900 font-normal">
              <strong>Póliza contable sin CFDI relacionado (Discrepancia de registro).</strong> Es un renglón ya
              capturado/contabilizado en CONPAQ (con su propia póliza) para el cual no se localizó el CFDI
              correspondiente en el SAT. Puede tratarse de una factura del SAT que falta cargar en el archivo, un
              UUID capturado incorrectamente en CONPAQ, o un registro contable duplicado que conviene depurar antes
              del cierre anual.
            </div>
            <ReconciliationTable
              data={sobrantesCompaq}
              columns={columnsSobrantesCompaq}
              accentColor="yellow"
              showSatFilters={false}
              emptyMessage="No se encontraron registros en CONPAQ sobrantes fuera del SAT."
            />
          </div>
        )}

        {activeTab === 'envases' && (
          <div className="space-y-3">
            <div className="bg-slate-100 border border-slate-200 rounded-xl p-3 text-xs text-slate-600 font-normal">
              Entradas de <strong>Envase</strong> (Serie/Folio "JJ") que FROG genera automáticamente al capturar la compra —
              nunca se timbran ni suben a CONPAQ, por lo que se excluyen del cálculo de Diferencia y de Sobrantes en FROG.
            </div>
            <ReconciliationTable
              data={envasesAutomaticos}
              columns={columnsEnvases}
              accentColor="slate"
              showSatFilters={false}
              emptyMessage="No se encontraron entradas automáticas de Envase (JJ) en este periodo."
            />
          </div>
        )}

        {activeTab === 'servicios' && (
          <div className="space-y-3">
            <div className="bg-teal-50 border border-teal-200 rounded-xl p-3 text-xs text-teal-800 font-normal">
              Proveedores de <strong>Servicio</strong> (fletes, honorarios, arrendamiento...): el proveedor NO tiene
              ninguna recepción registrada en FROG (o, si la factura ya está registrada en CONPAQ, su "Nombre del
              Concepto" inicia con "G"). FROG solo registra recepciones de mercancía, así que estas facturas jamás
              se cruzan contra FROG — se excluyen del cálculo de Diferencia y de "Faltantes en FROG". Su amarre
              contra CONPAQ es únicamente por UUID exacto.
            </div>
            <ReconciliationTable
              data={serviciosProveedor}
              columns={columnsServicios}
              accentColor="slate"
              showSatFilters={false}
              emptyMessage="No se encontraron proveedores de Servicio (tipo G) en este periodo."
            />
          </div>
        )}

        {activeTab === 'cuadreMensual' && (
          <div className="space-y-3">
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-900 font-normal">
              <strong>Base para declaraciones mensuales de IVA/ISR y el cuadre anual.</strong> Cada renglón agrupa
              por Fecha de Emisión (mes) TODO el universo de CFDI Vigentes del archivo del SAT cargado (mercancía y
              servicio, incluso lo que aún no cruza contra FROG/CONPAQ), neteando Notas de Crédito y
              Devoluciones/Bonificaciones (G02) contra las facturas normales del mismo mes — nunca sumándolas. Los
              CFDI Cancelados se excluyen por completo. La suma de todos los meses de este periodo es el cuadre anual.
              "Base Neta (ISR)" e "IVA Acreditable Neto" solo se calculan si el Excel del SAT trae las columnas
              SubTotal / IVA 16%.
            </div>
            <ReconciliationTable
              data={resumenMensual}
              columns={columnsCuadreMensual}
              accentColor="green"
              showSatFilters={false}
              emptyMessage="No hay datos fiscales para desglosar por mes."
            />
          </div>
        )}
      </div>

    </div>
  );
};
