'use client';

import React, { useState } from 'react';
import { ItemConciliado, ProveedorResumen } from '@/types/reconciliation';
import { InvoiceAuditModal } from './InvoiceAuditModal';
import { SupplierConfigModal } from './SupplierConfigModal';
import { useSupplierProfiles } from '@/hooks/useSupplierProfiles';
import { getSupplierBrandLogo } from '@/lib/supplier-logos';
import { Building2, ChevronDown, ChevronUp, FileCheck, Eye, CheckCircle2, Edit3, Image as ImageIcon, XCircle } from 'lucide-react';

interface SupplierGroup {
  nombreEmisor: string;
  rfcEmisor: string;
  facturasCount: number;
  montoTotalSAT: number;
  montoTotalERP: number;
  diferenciaTotal: number;
  facturasCompaqCount: number;
  montoTotalCompaq: number;
  porcentajeDelTotal: number;
  items: ItemConciliado[];
}

interface SupplierBreakdownCardProps {
  conciliadas: ItemConciliado[];
  montoTotalConciliadas: number;
  onOpenSupplierConfig?: (rfcOrNombre: string) => void;
}

export const SupplierBreakdownCard: React.FC<SupplierBreakdownCardProps> = ({
  conciliadas,
  montoTotalConciliadas,
  onOpenSupplierConfig,
}) => {
  const [expandedSupplier, setExpandedSupplier] = useState<string | null>(null);
  const [selectedAuditInvoice, setSelectedAuditInvoice] = useState<ItemConciliado | null>(null);
  const [editingSupplierKey, setEditingSupplierKey] = useState<string | null>(null);

  const { getProfile, saveProfile, removeProfile: deleteProfile } = useSupplierProfiles();

  if (!conciliadas || conciliadas.length === 0) return null;

  // Agrupar ÚNICAMENTE facturas conciliadas vs FROG por proveedor
  const mapProveedores = new Map<string, SupplierGroup>();

  for (const item of conciliadas) {
    const key = item.rfcEmisor || item.nombreEmisor;
    const existing = mapProveedores.get(key);

    if (existing) {
      existing.facturasCount += 1;
      existing.montoTotalSAT += item.totalSAT;
      existing.montoTotalERP += item.totalERP;
      existing.diferenciaTotal += item.diferencia;
      if (item.matchCompaq) {
        existing.facturasCompaqCount += 1;
        existing.montoTotalCompaq += item.totalCompaq || 0;
      }
      existing.items.push(item);
    } else {
      mapProveedores.set(key, {
        nombreEmisor: item.nombreEmisor,
        rfcEmisor: item.rfcEmisor,
        facturasCount: 1,
        montoTotalSAT: item.totalSAT,
        montoTotalERP: item.totalERP,
        diferenciaTotal: item.diferencia,
        facturasCompaqCount: item.matchCompaq ? 1 : 0,
        montoTotalCompaq: item.matchCompaq ? (item.totalCompaq || 0) : 0,
        porcentajeDelTotal: 0,
        items: [item],
      });
    }
  }

  const proveedoresList = Array.from(mapProveedores.values()).map((prov) => {
    const porcentaje = montoTotalConciliadas > 0
      ? (prov.montoTotalSAT / montoTotalConciliadas) * 100
      : 0;
    return {
      ...prov,
      porcentajeDelTotal: Number(porcentaje.toFixed(1)),
    };
  });

  proveedoresList.sort((a, b) => b.montoTotalSAT - a.montoTotalSAT);

  // Mapear para el modal de configuración
  const opcionesProveedoresResumen: ProveedorResumen[] = proveedoresList.map((p) => ({
    nombre: p.nombreEmisor,
    rfc: p.rfcEmisor,
    facturasCount: p.facturasCount,
    montoTotalSAT: p.montoTotalSAT,
    montoTotalERP: p.montoTotalERP,
    diferenciaTotal: p.diferenciaTotal,
    porcentajeDelTotal: p.porcentajeDelTotal,
  }));

  const montoTotalERPConciliadas = conciliadas.reduce((acc, i) => acc + i.totalERP, 0);
  const diferenciaTotalConciliadas = Math.abs(montoTotalConciliadas - montoTotalERPConciliadas);
  const facturasConCompaq = conciliadas.filter((i) => i.matchCompaq);
  const montoTotalCompaqConciliadas = facturasConCompaq.reduce((acc, i) => acc + (i.totalCompaq || 0), 0);

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(val);

  return (
    <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-6 shadow-sm my-6">
      
      {/* Modal de Auditoría Crítica por Factura */}
      <InvoiceAuditModal
        isOpen={Boolean(selectedAuditInvoice)}
        onClose={() => setSelectedAuditInvoice(null)}
        factura={selectedAuditInvoice}
      />

      {/* Modal de Edición de Logotipos y Configuración de Proveedores */}
      <SupplierConfigModal
        isOpen={Boolean(editingSupplierKey)}
        onClose={() => setEditingSupplierKey(null)}
        opcionesProveedores={opcionesProveedoresResumen}
        initialSupplier={editingSupplierKey || ''}
        onSaveProfile={saveProfile}
        getProfile={getProfile}
        onDeleteProfile={deleteProfile}
      />

      {/* Header Limpio */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4 mb-6">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-3 py-1 rounded-full bg-blue-50 text-blue-950 text-xs font-medium border border-blue-200 flex items-center gap-1.5 w-fit">
              <CheckCircle2 className="w-3.5 h-3.5 text-blue-900" />
              Compras Conciliadas SAT vs FROG vs CONPAQ
            </span>
            <button
              onClick={() => setEditingSupplierKey(proveedoresList[0]?.rfcEmisor || proveedoresList[0]?.nombreEmisor || '')}
              className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium border border-slate-200 transition-colors flex items-center gap-1 cursor-pointer"
              title="Personalizar logotipos de proveedores"
            >
              <ImageIcon className="w-3 h-3 text-slate-600" />
              <span>Editar Logotipos</span>
            </button>
          </div>

          <h3 className="text-xl font-normal text-slate-900 tracking-tight mt-1 flex items-center gap-2">
            <Building2 className="w-5 h-5 text-blue-900" />
            Conciliaciones por Proveedor
          </h3>
          <p className="text-xs text-slate-500 mt-0.5 font-normal">
            Muestra únicamente las facturas del SAT amarradas y conciliadas contra recepciones de FROG (Grupo MV), e indica si además fueron localizadas en el auxiliar contable de CONPAQ.
          </p>
        </div>

        <div className="flex items-center gap-4 bg-slate-50 px-4 py-2.5 rounded-2xl border border-slate-200 shadow-2xs flex-wrap sm:flex-nowrap">
          <div className="text-right border-b sm:border-b-0 sm:border-r border-slate-200 pb-2 sm:pb-0 sm:pr-4">
            <span className="text-[10px] uppercase font-normal text-slate-600 block">SAT</span>
            <span className="text-base font-semibold text-slate-950">{formatCurrency(montoTotalConciliadas)}</span>
          </div>

          <div className="text-right border-b sm:border-b-0 sm:border-r border-slate-200 pb-2 sm:pb-0 sm:pr-4">
            <span className="text-[10px] uppercase font-normal text-blue-900 block">FROG</span>
            <span className="text-base font-semibold text-blue-950">{formatCurrency(montoTotalERPConciliadas)}</span>
          </div>

          <div className="text-right border-b sm:border-b-0 sm:border-r border-slate-200 pb-2 sm:pb-0 sm:pr-4">
            <span className="text-[10px] uppercase font-normal text-indigo-700 block">CONPAQ</span>
            <span className="text-base font-semibold text-indigo-800">{formatCurrency(montoTotalCompaqConciliadas)}</span>
          </div>

          <div className="text-right">
            <span className="text-[10px] uppercase font-normal text-slate-600 block">Diferencia</span>
            <span className={`text-base font-semibold ${diferenciaTotalConciliadas > 1.00 ? 'text-rose-600' : 'text-slate-800'}`}>
              {formatCurrency(diferenciaTotalConciliadas)}
            </span>
          </div>
        </div>
      </div>

      {/* Lista de Proveedores Conciliados */}
      <div className="space-y-3">
        {proveedoresList.map((prov, index) => {
          const isExpanded = expandedSupplier === prov.rfcEmisor;
          const profile = getProfile(prov.rfcEmisor || prov.nombreEmisor);
          const logoUrl = getSupplierBrandLogo(prov.nombreEmisor, prov.rfcEmisor, profile?.logoUrl);
          const currentKey = prov.rfcEmisor || prov.nombreEmisor;

          return (
            <div
              key={prov.rfcEmisor || index}
              className="border border-slate-200 rounded-2xl overflow-hidden transition-all bg-white hover:border-blue-400 shadow-xs group/card"
            >
              {/* Fila del Proveedor */}
              <div
                onClick={() => setExpandedSupplier(isExpanded ? null : prov.rfcEmisor)}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer hover:bg-slate-50/80 transition-all"
              >
                {/* Logo & Identificación */}
                <div className="flex items-center gap-4 min-w-0 flex-1">
                  
                  {/* Badge de Logotipo Interactivo para Edición Directa */}
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingSupplierKey(currentKey);
                    }}
                    className="relative w-12 h-12 rounded-2xl bg-white text-slate-900 font-medium text-sm flex items-center justify-center shrink-0 border border-slate-200 shadow-sm overflow-hidden p-1 group/logo cursor-pointer hover:border-blue-500 transition-all"
                    title="Haga clic para cambiar o subir el logotipo del proveedor"
                  >
                    {logoUrl ? (
                      <img
                        src={logoUrl}
                        alt={prov.nombreEmisor}
                        className="w-full h-full object-contain"
                        onError={(e) => {
                          (e.target as HTMLElement).style.display = 'none';
                        }}
                      />
                    ) : (
                      <span className="text-slate-700 font-medium">
                        {prov.nombreEmisor.slice(0, 2).toUpperCase()}
                      </span>
                    )}

                    {/* Overlay al pasar el mouse para Editar Logo */}
                    <div className="absolute inset-0 bg-slate-900/60 opacity-0 group-hover/logo:opacity-100 flex items-center justify-center transition-opacity text-white">
                      <Edit3 className="w-4 h-4 text-white" />
                    </div>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm text-slate-900 truncate">
                        {prov.nombreEmisor}
                      </span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-normal bg-slate-100 text-slate-600 border border-slate-200 font-mono">
                        {prov.rfcEmisor || 'Sin RFC'}
                      </span>
                      
                      {/* Botón rápido para editar logo y datos del proveedor */}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingSupplierKey(currentKey);
                        }}
                        className="p-1 text-slate-400 hover:text-blue-900 transition-colors opacity-80 group-hover/card:opacity-100 cursor-pointer"
                        title="Editar logotipo de este proveedor"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-3 mt-1.5">
                      <div className="w-36 bg-slate-100 rounded-full h-2 overflow-hidden border border-slate-200">
                        <div
                          className="bg-blue-900 h-2 rounded-full transition-all"
                          style={{ width: `${Math.min(100, prov.porcentajeDelTotal)}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-normal text-slate-500">
                        {prov.porcentajeDelTotal}% del total conciliado
                      </span>
                    </div>
                  </div>
                </div>

                {/* Métricas Exclusivas de Conciliación SAT vs FROG */}
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 justify-between sm:justify-end sm:shrink-0">
                  
                  {/* Facturas Conciliadas */}
                  <div className="text-right">
                    <span className="text-[10px] font-normal text-slate-500 uppercase block">Facturas</span>
                    <span className="text-xs font-medium text-slate-800 flex items-center gap-1 justify-end">
                      <FileCheck className="w-3.5 h-3.5 text-blue-900" />
                      {prov.facturasCount}
                    </span>
                  </div>

                  {/* SAT Conciliado (MONTO EN NEGRITA) */}
                  <div className="text-right min-w-[100px]">
                    <span className="text-[10px] font-normal text-slate-500 uppercase block">SAT</span>
                    <span className="text-xs font-semibold text-slate-900">
                      {formatCurrency(prov.montoTotalSAT)}
                    </span>
                  </div>

                  {/* FROG ERP Conciliado (MONTO EN NEGRITA) */}
                  <div className="text-right min-w-[100px]">
                    <span className="text-[10px] font-normal text-blue-900 uppercase block">FROG</span>
                    <span className="text-xs font-semibold text-blue-950">
                      {formatCurrency(prov.montoTotalERP)}
                    </span>
                  </div>

                  {/* CONPAQ Conciliado (MONTO EN NEGRITA) */}
                  <div className="text-right min-w-[100px]">
                    <span className="text-[10px] font-normal text-indigo-700 uppercase block">
                      CONPAQ ({prov.facturasCompaqCount}/{prov.facturasCount})
                    </span>
                    <span className="text-xs font-semibold text-indigo-800">
                      {formatCurrency(prov.montoTotalCompaq)}
                    </span>
                  </div>

                  {/* Diferencia (EN ROJO SI ES MAYOR A 1 PESO) */}
                  <div className="text-right min-w-[90px]">
                    <span className="text-[10px] font-normal text-slate-500 uppercase block">Diferencia</span>
                    <span className={`text-xs font-semibold ${prov.diferenciaTotal > 1.00 ? 'text-rose-600' : 'text-slate-600'}`}>
                      {formatCurrency(prov.diferenciaTotal)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpandedSupplier(isExpanded ? null : prov.rfcEmisor);
                    }}
                    className="p-2 rounded-xl bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors cursor-pointer"
                  >
                    {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Detalle de Facturas Conciliadas SAT vs FROG */}
              {isExpanded && (
                <div className="bg-slate-50 p-4 border-t border-slate-200">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium text-slate-800">
                      Facturas conciliadas de {prov.nombreEmisor}:
                    </span>
                    <span className="text-[10px] font-normal text-blue-900 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
                      Haga clic en cualquier renglón para auditar la factura en FROG
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left text-slate-700">
                      <thead className="bg-slate-200 text-slate-800 font-medium uppercase text-[10px]">
                        <tr>
                          <th className="px-3 py-2">Folio Fiscal (UUID)</th>
                          <th className="px-3 py-2">Fecha SAT</th>
                          <th className="px-3 py-2">Método</th>
                          <th className="px-3 py-2 text-right">SAT</th>
                          <th className="px-3 py-2 text-right">FROG</th>
                          <th className="px-3 py-2 text-center">CONPAQ</th>
                          <th className="px-3 py-2 text-right">Diferencia</th>
                          <th className="px-3 py-2 text-center">Auditar</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 bg-white">
                        {prov.items.map((fact, fIdx) => {
                          const esDescuento = Boolean(fact.esNotaCredito || fact.esDevolucionBonificacion);
                          return (
                          <tr
                            key={`${fact.uuid || 'sin-uuid'}-${fIdx}`}
                            onClick={() => setSelectedAuditInvoice(fact)}
                            className="hover:bg-slate-100/80 transition-colors cursor-pointer group font-normal"
                          >
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-800">
                              {fact.uuid}
                              {esDescuento && (
                                <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-medium bg-rose-100 text-rose-700 border border-rose-200 align-middle">
                                  NCR · Descuento (G02)
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2">{fact.fechaSAT || 'N/A'}</td>
                            <td className="px-3 py-2">{fact.metodoPagoSAT}</td>
                            {/* MONTOS EN NEGRITA EN LA TABLA */}
                            <td className={`px-3 py-2 text-right font-semibold ${esDescuento ? 'text-rose-600' : 'text-slate-900'}`}>
                              {formatCurrency(fact.totalSAT)}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold text-blue-950">
                              {formatCurrency(fact.totalERP)}
                            </td>
                            <td className="px-3 py-2 text-center">
                              {fact.matchCompaq ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-normal bg-indigo-100 text-indigo-800 border border-indigo-200">
                                  <CheckCircle2 className="w-3 h-3 text-indigo-600" />
                                  {formatCurrency(fact.totalCompaq || 0)}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-normal bg-slate-100 text-slate-500 border border-slate-200 opacity-80">
                                  <XCircle className="w-3 h-3 text-slate-400" />
                                  No Encontrado
                                </span>
                              )}
                            </td>
                            <td className={`px-3 py-2 text-right font-semibold ${fact.diferencia > 1.00 ? 'text-rose-600' : 'text-slate-700'}`}>
                              {formatCurrency(fact.diferencia)}
                            </td>
                            <td className="px-3 py-2 text-center">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedAuditInvoice(fact);
                                }}
                                className="p-1 rounded-lg bg-blue-100 text-blue-900 group-hover:bg-blue-900 group-hover:text-white transition-all"
                                title="Ver comparativo detallado"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

    </div>
  );
};
