'use client';

import React, { useState } from 'react';
import { ItemConciliado } from '@/types/reconciliation';
import { getPropInsensitive } from '@/lib/reconciliation';
import {
  FileText,
  X,
  CheckCircle2,
  Building,
  Receipt,
  Sparkles,
  Package,
  Code,
  ChevronDown,
  ChevronUp
} from 'lucide-react';

interface InvoiceAuditModalProps {
  isOpen: boolean;
  onClose: () => void;
  factura: any;
  toleranciaParametro?: number; // Tolerancia en Pesos ($), defecto 1.00 MXN
}

export const InvoiceAuditModal: React.FC<InvoiceAuditModalProps> = ({
  isOpen,
  onClose,
  factura,
  toleranciaParametro = 1.00,
}) => {
  const [showRawInspector, setShowRawInspector] = useState(false);

  if (!isOpen || !factura) return null;

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(val || 0);

  const totalSAT = factura.totalSAT !== undefined ? factura.totalSAT : (factura.total && !factura.proveedor ? factura.total : 0);
  const totalERP = factura.totalERP !== undefined ? factura.totalERP : (factura.total && (factura.proveedor || factura.documento) ? factura.total : 0);
  const diferencia = Number(Math.abs((totalSAT || 0) - (totalERP || 0)).toFixed(2));
  
  // Lógica del Semáforo de Diferencias
  const esExacto = diferencia === 0;
  const esTolerable = !esExacto && diferencia <= toleranciaParametro;
  const esCritico = diferencia > toleranciaParametro;

  const rawErp: Record<string, any> = (factura as any).raw || {};

  // Extracción inteligente de propiedades sin asumir estáticas
  const udn = getPropInsensitive(rawErp, ['UDN', 'Udn', 'udn', 'SUCURSAL', 'Sucursal', 'ALMACEN', 'EMPRESA'], 'Grupo MV (Matriz)');
  
  const refFactura = getPropInsensitive(rawErp, [
    'Ref. Factura', 'REF_FACTURA', 'RefFactura', 'FOLIO', 'Folio', 'folio', 'FACTURA', 'Factura', 'NO_FACTURA', 'DOCTO'
  ], (factura as any).folio || (factura as any).uuid?.slice(0, 8) || 'Registrado');

  const remision = getPropInsensitive(rawErp, [
    'Remision', 'REMISION', 'DOCUMENTO', 'Documento', 'documento', 'ORDEN_COMPRA', 'REFERENCIA', 'RECIBO'
  ], (factura as any).documento || 'Remisión FROG');

  const refOrden = getPropInsensitive(rawErp, [
    'Referencia Orden', 'REFERENCIA_ORDEN', 'ORDEN_COMPRA', 'ORDEN', 'PEDIDO', 'NUM_ORDEN'
  ], 'Orden de Compra');

  const estadoOrden = getPropInsensitive(rawErp, [
    'Estado_Orden', 'ESTADO_ORDEN', 'ESTADO', 'ESTATUS', 'STATUS'
  ], 'Recibido / Procesado');

  const subtotalErp = rawErp["SUBTOTAL"] !== undefined 
    ? rawErp["SUBTOTAL"] 
    : (rawErp["Subtotal"] !== undefined ? rawErp["Subtotal"] : totalERP);

  const descuentoErp = rawErp["DESCUENTO"] || rawErp["Descuento"] || 0;
  const iepsErp = rawErp["IEPS "] !== undefined ? rawErp["IEPS "] : (rawErp["IEPS"] || rawErp["Ieps"] || 0);
  const ivaErp = rawErp["IVA "] !== undefined ? rawErp["IVA "] : (rawErp["IVA"] || rawErp["Iva"] || 0);

  const productosRelacionados: any[] = rawErp.partidas || rawErp.items || rawErp.conceptos || [
    {
      codigo: remision !== 'Remisión FROG' ? remision : (refFactura !== 'Registrado' ? refFactura : 'MERC-001'),
      descripcion: `Mercancía/Producto de Compra (${refOrden !== 'Orden de Compra' ? refOrden : 'Recepción Directa FROG'})`,
      cantidad: 1,
      unidad: 'PZA',
      precioUnitario: subtotalErp,
      subtotal: subtotalErp,
      iva: ivaErp,
      total: totalERP,
    }
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="relative w-[95vw] sm:w-full max-w-4xl bg-white border border-slate-200 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-semibold shadow-xs">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900 leading-tight">
                Auditoría Detallada SAT vs FROG
              </h3>
              <p className="text-[11px] font-semibold text-slate-600">
                Proveedor: {factura.nombreEmisor} ({factura.rfcEmisor})
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-600 hover:bg-slate-200 transition-all cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Contenido */}
        <div className="p-6 overflow-y-auto space-y-5">
          
          {/* Identificador de UUID */}
          <div className="bg-slate-100 p-4 rounded-2xl border border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <span className="text-[10px] font-semibold uppercase text-slate-500 block">
                Folio Fiscal (UUID del XML SAT)
              </span>
              <span className="font-mono text-xs font-semibold text-slate-900 break-all">
                {factura.uuid}
              </span>
            </div>
            <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300 shrink-0">
              <Sparkles className="w-3.5 h-3.5 inline mr-1 text-emerald-600" />
              {(factura as any).tipoCoincidencia || 'Coincidencia por XML'}
            </span>
          </div>

          {/* SEMÁFORO DE DIFERENCIA (Verde / Amarillo / Rojo Crítico) */}
          {totalERP === 0 ? (
            <div className="p-4 bg-slate-100/90 border border-slate-300 rounded-2xl text-slate-700 space-y-1.5 opacity-90">
              <div className="flex items-center gap-2 text-slate-800 font-medium text-xs">
                <span className="w-3 h-3 rounded-full bg-slate-400 inline-block" />
                <span>⚪ NO ENCONTRADO EN FROG (Sin Match Registrado)</span>
              </div>
              <p className="text-xs font-normal text-slate-500 leading-relaxed">
                Esta factura por <strong className="text-slate-800 font-semibold">{formatCurrency(totalSAT)}</strong> existe legalmente ante el SAT, pero <span className="underline">no se encontró ninguna recepción o folio coincidente en FROG de Grupo MV</span>.
              </p>
            </div>
          ) : esCritico ? (
            <div className="p-4 bg-rose-50 border-2 border-rose-500 rounded-2xl text-rose-950 space-y-2">
              <div className="flex items-center gap-2 text-rose-900 font-semibold text-sm">
                <span className="w-3.5 h-3.5 rounded-full bg-rose-600 animate-ping inline-block" />
                <span>🔴 SEMÁFORO ROJO: DIFERENCIA CRÍTICA (&gt; ${formatCurrency(toleranciaParametro)})</span>
              </div>
              <p className="text-xs font-medium text-rose-900 leading-relaxed">
                El importe difiere por <strong className="text-rose-700 font-semibold underline">{formatCurrency(diferencia)}</strong> (SAT: {formatCurrency(totalSAT)} vs FROG: {formatCurrency(totalERP)}), superando el parámetro permitido de ${formatCurrency(toleranciaParametro)} MXN.
                Revise si existen notas de crédito, retenciones o recepciones parciales.
              </p>
            </div>
          ) : esTolerable ? (
            <div className="p-4 bg-amber-50 border border-amber-300 rounded-2xl text-amber-950 space-y-1">
              <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
                <span className="w-3 h-3 rounded-full bg-amber-500 inline-block" />
                <span>🟡 SEMÁFORO AMARILLO: Diferencia dentro de Tolerancia (${formatCurrency(diferencia)})</span>
              </div>
              <p className="text-xs font-medium text-amber-800">
                Existe una variación menor de {formatCurrency(diferencia)}, que se encuentra dentro del rango de tolerancia parametrizado de ${formatCurrency(toleranciaParametro)} MXN.
              </p>
            </div>
          ) : (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-900 flex items-center gap-2.5 text-xs font-semibold">
              <span className="w-3 h-3 rounded-full bg-emerald-600 inline-block" />
              <span>🟢 SEMÁFORO VERDE: Coincidencia Monetaria Exacta (Diferencia $0.00).</span>
            </div>
          )}

          {/* TARJETAS COMPARATIVAS LADO A LADO */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            
            {/* LADO SAT */}
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <div className="flex items-center gap-2">
                  <img src="/logos/sat.png" alt="SAT" className="h-6 object-contain rounded" />
                  <span className="text-xs font-medium text-slate-800 uppercase tracking-wider">
                    Reporte Fiscal SAT (XML)
                  </span>
                </div>
                <span className="text-[10px] font-normal text-slate-500">Documento Oficial</span>
              </div>

              <div>
                <span className="text-[10px] font-semibold text-slate-400 uppercase block">Razón Social Emisor</span>
                <span className="text-xs font-semibold text-slate-900 block">{factura.nombreEmisor}</span>
                <span className="text-[11px] font-mono font-semibold text-slate-500">{factura.rfcEmisor}</span>
              </div>

              <div>
                <span className="text-[10px] font-semibold text-slate-400 uppercase block">Fecha Emisión SAT</span>
                <span className="text-xs font-semibold text-slate-800">{factura.fechaSAT || 'Fecha Registrada'}</span>
              </div>

              <div>
                <span className="text-[10px] font-semibold text-slate-400 uppercase block">Total SAT ($)</span>
                <span className="text-xl font-semibold text-slate-900">{formatCurrency(totalSAT)}</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-slate-200">
                <div>
                  <span className="text-[10px] font-semibold text-slate-400 block">Estatus SAT</span>
                  <span className="font-semibold text-emerald-700">{factura.estatusSAT}</span>
                </div>
                <div>
                  <span className="text-[10px] font-semibold text-slate-400 block">Método Pago</span>
                  <span className="font-semibold text-slate-800">{factura.metodoPagoSAT}</span>
                </div>
              </div>
            </div>

            {/* LADO FROG ERP */}
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <div className="flex items-center gap-2">
                  <img src="/logos/frog.png" alt="FROG" className="h-6 object-contain rounded" />
                  <span className="text-xs font-medium text-slate-800 uppercase tracking-wider">
                    Sistema FROG (Grupo MV)
                  </span>
                </div>
                <span className="text-[10px] font-normal text-slate-500">UDN: {udn}</span>
              </div>

              <div>
                <span className="text-[10px] font-semibold text-slate-400 uppercase block">Proveedor Registrado</span>
                <span className="text-xs font-semibold text-slate-900 block">{factura.nombreEmisor}</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-[10px] font-semibold text-slate-400 uppercase block">Ref. Factura</span>
                  <span className="font-semibold text-slate-800">{refFactura}</span>
                </div>
                <div>
                  <span className="text-[10px] font-semibold text-slate-400 uppercase block">Remisión</span>
                  <span className="font-semibold text-slate-800">{remision}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-[10px] font-semibold text-slate-400 uppercase block">Ref. Orden</span>
                  <span className="font-semibold text-slate-800">{refOrden}</span>
                </div>
                <div>
                  <span className="text-[10px] font-semibold text-slate-400 uppercase block">Estado Orden</span>
                  <span className="font-semibold text-emerald-800">{estadoOrden}</span>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 space-y-1">
                <div className="flex justify-between text-xs font-semibold text-slate-600">
                  <span>Subtotal FROG:</span>
                  <span>{formatCurrency(subtotalErp)}</span>
                </div>
                {descuentoErp > 0 && (
                  <div className="flex justify-between text-xs font-semibold text-rose-600">
                    <span>Descuento:</span>
                    <span>-{formatCurrency(descuentoErp)}</span>
                  </div>
                )}
                {iepsErp > 0 && (
                  <div className="flex justify-between text-xs font-semibold text-slate-600">
                    <span>IEPS:</span>
                    <span>+{formatCurrency(iepsErp)}</span>
                  </div>
                )}
                {ivaErp > 0 && (
                  <div className="flex justify-between text-xs font-semibold text-slate-600">
                    <span>IVA:</span>
                    <span>+{formatCurrency(ivaErp)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-semibold text-emerald-800 pt-1 border-t border-slate-200">
                  <span>Total Factura (FROG):</span>
                  <span>{formatCurrency(totalERP)}</span>
                </div>
              </div>

            </div>

          </div>

          {/* DESGLOSE DE PRODUCTOS / PARTIDAS */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-semibold text-slate-900 flex items-center gap-2">
                <Package className="w-4 h-4 text-emerald-600" />
                Detalle de Productos y Conceptos Relacionados en la Compra
              </span>
              <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full border border-slate-200">
                {productosRelacionados.length} producto(s)
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left text-slate-700">
                <thead className="bg-slate-100 text-slate-800 font-semibold uppercase text-[10px]">
                  <tr>
                    <th className="px-3 py-2">Código / Ref</th>
                    <th className="px-3 py-2">Descripción del Producto</th>
                    <th className="px-3 py-2 text-center">Cant.</th>
                    <th className="px-3 py-2 text-right">P. Unitario</th>
                    <th className="px-3 py-2 text-right">Total ($)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {productosRelacionados.map((prod, pIdx) => (
                    <tr key={pIdx} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono font-semibold text-slate-800 text-[11px]">
                        {prod.codigo || prod.clave || `PART-${pIdx + 1}`}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {prod.descripcion || prod.concepto || prod.nombre || 'Compra de Insumos / Mercancía General'}
                      </td>
                      <td className="px-3 py-2 text-center font-semibold">
                        {prod.cantidad || 1} {prod.unidad || 'PZA'}
                      </td>
                      <td className="px-3 py-2 text-right font-medium">
                        {formatCurrency(prod.precioUnitario || prod.subtotal || subtotalErp)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-slate-900">
                        {formatCurrency(prod.total || prod.subtotal || totalERP)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* INSPECTOR RAW DE LA API FROG */}
          <div className="bg-slate-900 text-slate-200 rounded-2xl overflow-hidden border border-slate-800">
            <button
              onClick={() => setShowRawInspector(!showRawInspector)}
              className="w-full px-4 py-3 bg-slate-950 hover:bg-slate-900 text-xs font-medium flex items-center justify-between cursor-pointer transition-colors text-slate-300"
            >
              <div className="flex items-center gap-2">
                <Code className="w-4 h-4 text-emerald-400" />
                <span>Ver Ficha Técnica de Recepción FROG</span>
              </div>
              {showRawInspector ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showRawInspector && (
              <div className="p-4 bg-slate-900 text-[11px] font-mono border-t border-slate-800 overflow-x-auto space-y-2">
                <span className="text-[10px] text-slate-400 font-sans block mb-2">
                  Campos y valores originales registrados en el módulo de compras:
                </span>
                <pre className="text-emerald-400 bg-slate-950 p-3 rounded-xl border border-slate-800 overflow-x-auto max-h-60">
                  {JSON.stringify(rawErp, null, 2)}
                </pre>
              </div>
            )}
          </div>

        </div>
      </div>
    </div>
  );
};
