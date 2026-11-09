'use client';

import React, { useMemo, useState } from 'react';
import { MetricasConciliacion, FacturaSAT } from '@/types/reconciliation';
import { Landmark, ChevronRight, ChevronDown, CheckCircle2, AlertTriangle } from 'lucide-react';

interface MetricsOverviewProps {
  metricas: MetricasConciliacion | null;
  // CFDI del Excel del SAT: se usan para mostrar de dónde sale cada cifra (misma fuente que el resumen).
  satData?: FacturaSAT[];
}

const money = (n: number) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n);

type KpiId = 'bruto' | 'ncr' | 'neto' | 'base' | 'iva';
type Agrupar = 'proveedor' | 'mes';

interface Grupo {
  clave: string;
  etiqueta: string;
  nFact: number; nNC: number;
  totFact: number; totNC: number;
  subFact: number; subNC: number;
  ivaFact: number; ivaNC: number;
  iva8Fact: number; iva8NC: number;
  docs: FacturaSAT[];
}

const esNC = (s: FacturaSAT) => Boolean(s.esNotaCredito || s.esDevolucionBonificacion);

// Valor del KPI para un grupo (misma fórmula que el resumen fiscal del motor).
const valorKpi = (k: KpiId, g: Grupo) => {
  switch (k) {
    case 'bruto': return g.totFact;
    case 'ncr': return g.totNC;
    case 'neto': return g.totFact - g.totNC;
    case 'base': return g.subFact - g.subNC;
    case 'iva': return g.ivaFact - g.ivaNC + (g.iva8Fact - g.iva8NC);
  }
};

const COLUMNAS: Record<KpiId, { h: string; v: (g: Grupo) => string }[]> = {
  bruto: [{ h: 'Facturas', v: (g) => String(g.nFact) }, { h: 'Total', v: (g) => money(g.totFact) }],
  ncr: [
    { h: 'NCR', v: (g) => String(g.nNC) },
    { h: 'Subtotal', v: (g) => money(g.subNC) },
    { h: 'IVA', v: (g) => money(g.ivaNC + g.iva8NC) },
    { h: 'Total', v: (g) => money(g.totNC) },
  ],
  neto: [{ h: 'Facturas', v: (g) => money(g.totFact) }, { h: 'NCR', v: (g) => `−${money(g.totNC)}` }, { h: 'Neto', v: (g) => money(g.totFact - g.totNC) }],
  base: [{ h: 'Subtotal facturas', v: (g) => money(g.subFact) }, { h: 'Subtotal NCR', v: (g) => `−${money(g.subNC)}` }, { h: 'Base neta', v: (g) => money(g.subFact - g.subNC) }],
  iva: [
    { h: 'IVA 16% neto', v: (g) => money(g.ivaFact - g.ivaNC) },
    { h: 'IVA 8% neto', v: (g) => money(g.iva8Fact - g.iva8NC) },
    { h: 'IVA acreditable', v: (g) => money(g.ivaFact - g.ivaNC + (g.iva8Fact - g.iva8NC)) },
  ],
};

// Qué CFDI aparecen al abrir un grupo: "Bruto" solo facturas, "NCR" solo notas de crédito, el resto ambos.
const docsDe = (k: KpiId, g: Grupo) => (k === 'bruto' ? g.docs.filter((d) => !esNC(d)) : k === 'ncr' ? g.docs.filter(esNC) : g.docs);
const grupoRelevante = (k: KpiId, g: Grupo) => (k === 'bruto' ? g.nFact > 0 : k === 'ncr' ? g.nNC > 0 : true);

export const MetricsOverview: React.FC<MetricsOverviewProps> = ({ metricas, satData = [] }) => {
  const [kpi, setKpi] = useState<KpiId | null>(null);
  const [agrupar, setAgrupar] = useState<Agrupar>('proveedor');
  const [abierto, setAbierto] = useState<string | null>(null);

  // Mismo universo que el resumen: CFDI Vigentes del Excel del SAT (mercancía y servicio).
  const vigentes = useMemo(() => satData.filter((s) => s.estatus !== 'Cancelado'), [satData]);

  const grupos = useMemo(() => {
    const m = new Map<string, Grupo>();
    for (const s of vigentes) {
      const clave = agrupar === 'proveedor' ? s.rfcEmisor || s.nombreEmisor : s.fecha && s.fecha.length >= 7 ? s.fecha.slice(0, 7) : 'SIN-FECHA';
      const etiqueta = agrupar === 'proveedor' ? s.nombreEmisor : clave;
      let g = m.get(clave);
      if (!g) {
        g = { clave, etiqueta, nFact: 0, nNC: 0, totFact: 0, totNC: 0, subFact: 0, subNC: 0, ivaFact: 0, ivaNC: 0, iva8Fact: 0, iva8NC: 0, docs: [] };
        m.set(clave, g);
      }
      g.docs.push(s);
      if (esNC(s)) {
        g.nNC++; g.totNC += s.total; g.subNC += s.subtotal ?? 0; g.ivaNC += s.iva ?? 0; g.iva8NC += s.ivaOcho ?? 0;
      } else {
        g.nFact++; g.totFact += s.total; g.subFact += s.subtotal ?? 0; g.ivaFact += s.iva ?? 0; g.iva8Fact += s.ivaOcho ?? 0;
      }
    }
    return Array.from(m.values());
  }, [vigentes, agrupar]);

  if (!metricas) return null;

  const kpis: { id: KpiId; label: string; valor: number; nota?: string; color: string }[] = [
    { id: 'bruto', label: 'Bruto facturado', valor: metricas.montoBrutoFiscal, color: 'text-slate-900' },
    { id: 'ncr', label: 'NCR / Devoluciones', valor: -metricas.montoNCRFiscal, nota: `${metricas.countNCRFiscal} documento(s)`, color: 'text-rose-600' },
    { id: 'neto', label: 'Total neto', valor: metricas.montoNetoFiscal, color: 'text-emerald-700' },
    { id: 'base', label: 'Base neta (ISR deducible)', valor: metricas.subtotalNetoFiscal, color: 'text-slate-900' },
    {
      id: 'iva',
      label: 'IVA acreditable neto',
      valor: metricas.ivaTotalAcreditableNetoFiscal,
      nota: metricas.ivaOchoNetoFiscal !== 0 ? `16%: ${money(metricas.ivaAcreditableNetoFiscal)} · 8%: ${money(metricas.ivaOchoNetoFiscal)}` : undefined,
      color: 'text-amber-700',
    },
  ];

  const totalEsperado: Record<KpiId, number> = {
    bruto: metricas.montoBrutoFiscal,
    ncr: metricas.montoNCRFiscal,
    neto: metricas.montoNetoFiscal,
    base: metricas.subtotalNetoFiscal,
    iva: metricas.ivaTotalAcreditableNetoFiscal,
  };

  const filas = kpi
    ? grupos
        .filter((g) => grupoRelevante(kpi, g))
        .sort((a, b) => (agrupar === 'mes' ? a.clave.localeCompare(b.clave) : Math.abs(valorKpi(kpi, b)) - Math.abs(valorKpi(kpi, a))))
    : [];
  const sumaDetalle = kpi ? filas.reduce((acc, g) => acc + valorKpi(kpi, g), 0) : 0;
  const cuadra = kpi ? Math.abs(sumaDetalle - totalEsperado[kpi]) < 0.05 : true;

  return (
    <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 shadow-2xs">
      <div className="flex items-center gap-2 mb-3">
        <Landmark className="w-4 h-4 text-blue-900" />
        <h3 className="text-sm font-medium text-slate-900">Resumen fiscal para declaración SAT</h3>
        <span className="text-[11px] text-slate-400 font-normal">neto de NCR · solo CFDI vigentes · clic en una cifra para ver de dónde sale</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {kpis.map((k) => (
          <button
            key={k.id}
            onClick={() => { setKpi(kpi === k.id ? null : k.id); setAbierto(null); }}
            aria-expanded={kpi === k.id}
            className={`text-left rounded-xl border px-3 py-2 cursor-pointer transition-all ${kpi === k.id ? 'border-blue-900 ring-1 ring-blue-900 bg-blue-50/40' : 'border-slate-200 hover:bg-slate-50'}`}
          >
            <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{k.label}</div>
            <div className={`text-base font-semibold mt-0.5 ${k.color}`}>{k.valor < 0 ? `−${money(-k.valor)}` : money(k.valor)}</div>
            {k.nota && <div className="text-[10px] text-slate-400 font-normal">{k.nota}</div>}
          </button>
        ))}
      </div>

      {kpi && (
        <div className="mt-3 border border-slate-200 rounded-2xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-3 py-2 border-b border-slate-200">
            <div className="flex items-center gap-1.5">
              {(['proveedor', 'mes'] as Agrupar[]).map((a) => (
                <button
                  key={a}
                  onClick={() => { setAgrupar(a); setAbierto(null); }}
                  className={`px-2.5 py-0.5 rounded-lg text-xs font-medium border cursor-pointer ${agrupar === a ? 'bg-blue-900 text-white border-blue-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'}`}
                >
                  Por {a}
                </button>
              ))}
            </div>
            {satData.length === 0 ? (
              <span className="text-[11px] text-slate-400">Sin detalle disponible.</span>
            ) : cuadra ? (
              <span className="flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" /> El detalle suma {money(sumaDetalle)}, igual que el resumen
              </span>
            ) : (
              <span className="flex items-center gap-1 text-[11px] text-amber-700 font-medium" title="Puede deberse a CFDI sin Subtotal/IVA en el Excel del SAT.">
                <AlertTriangle className="w-3.5 h-3.5" /> El detalle suma {money(sumaDetalle)} y el resumen {money(totalEsperado[kpi])}
              </span>
            )}
          </div>

          <div className="max-h-96 overflow-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-white text-[10px] uppercase text-slate-500">
                <tr className="border-b border-slate-200">
                  <th className="text-left font-medium px-3 py-1.5">{agrupar === 'proveedor' ? 'Proveedor' : 'Mes'}</th>
                  {COLUMNAS[kpi].map((c) => (
                    <th key={c.h} className="text-right font-medium px-3 py-1.5">{c.h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filas.map((g) => {
                  const open = abierto === g.clave;
                  return (
                    <React.Fragment key={g.clave}>
                      <tr onClick={() => setAbierto(open ? null : g.clave)} className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer">
                        <td className="px-3 py-1.5 text-slate-800">
                          <span className="inline-flex items-center gap-1">
                            {open ? <ChevronDown className="w-3 h-3 text-slate-400" /> : <ChevronRight className="w-3 h-3 text-slate-400" />}
                            {g.etiqueta}
                          </span>
                        </td>
                        {COLUMNAS[kpi].map((c) => (
                          <td key={c.h} className="px-3 py-1.5 text-right font-medium text-slate-700 tabular-nums">{c.v(g)}</td>
                        ))}
                      </tr>
                      {open && (
                        <tr>
                          <td colSpan={COLUMNAS[kpi].length + 1} className="bg-slate-50 px-3 py-2">
                            <table className="w-full text-[11px]">
                              <thead className="text-[10px] uppercase text-slate-400">
                                <tr>
                                  <th className="text-left font-medium py-1">Fecha</th>
                                  {agrupar === 'mes' && <th className="text-left font-medium py-1">Proveedor</th>}
                                  <th className="text-left font-medium py-1">Tipo</th>
                                  <th className="text-left font-medium py-1">Folio</th>
                                  <th className="text-left font-medium py-1">UUID</th>
                                  <th className="text-left font-medium py-1">Uso CFDI</th>
                                  <th className="text-right font-medium py-1">Subtotal</th>
                                  <th className="text-right font-medium py-1">IVA</th>
                                  <th className="text-right font-medium py-1">Total</th>
                                </tr>
                              </thead>
                              <tbody>
                                {docsDe(kpi, g)
                                  .slice()
                                  .sort((a, b) => a.fecha.localeCompare(b.fecha))
                                  .map((d) => {
                                    const nc = esNC(d);
                                    const sg = nc ? -1 : 1;
                                    return (
                                      <tr key={d.uuid} className="border-t border-slate-200/70">
                                        <td className="py-1 text-slate-600">{d.fecha}</td>
                                        {agrupar === 'mes' && <td className="py-1 text-slate-600">{d.nombreEmisor}</td>}
                                        <td className={`py-1 font-medium ${nc ? 'text-rose-600' : 'text-slate-600'}`}>{nc ? 'Nota de crédito' : 'Factura'}</td>
                                        <td className="py-1 text-slate-600">{[d.serie, d.folio].filter(Boolean).join('-') || '—'}</td>
                                        <td className="py-1 font-mono text-slate-500" title={d.uuid}>{d.uuid.slice(0, 8)}…</td>
                                        <td className="py-1 text-slate-600">{(d.usoCFDI || '').split(/[\s-]/)[0] || '—'}</td>
                                        <td className="py-1 text-right tabular-nums text-slate-700">{money(sg * (d.subtotal ?? 0))}</td>
                                        <td className="py-1 text-right tabular-nums text-slate-700">{money(sg * ((d.iva ?? 0) + (d.ivaOcho ?? 0)))}</td>
                                        <td className={`py-1 text-right tabular-nums font-medium ${nc ? 'text-rose-600' : 'text-slate-800'}`}>{money(sg * d.total)}</td>
                                      </tr>
                                    );
                                  })}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {(metricas.subtotalNetoFiscal === 0 || metricas.ivaTotalAcreditableNetoFiscal === 0) && (
        <p className="text-[11px] text-amber-700 font-normal mt-3">
          Base neta e IVA salen en $0.00 porque el Excel del SAT no trae las columnas SubTotal / IVA; el total neto sí es correcto.
        </p>
      )}
    </div>
  );
};
