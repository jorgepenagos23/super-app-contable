'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Receipt } from 'lucide-react';
import { consultarReporte, loadState, saveState, Empresa, Fila } from '@/lib/frog-client';
import { accountingFmt, compactCurrencyFmt, currencyFmt, dateFmt, hoyISO, numberFmt, sumColumn, toApiDate } from '@/lib/format';
import { Banner, Empty, ErrorBox, Field, inputCls, Kpi, Panel, Segmented, SubmitButton, TableWrap, Td, Th, cx } from './ui';

const METRICS = [
  { id: 'IMPORTE_TOTAL', label: 'Importe Total' },
  { id: 'VENTA_BRUTA', label: 'Venta Bruta' },
  { id: 'ENT_CAJA', label: 'Entrada a Caja' },
];
const DETALLE = [
  { key: 'PROMOCIONES', label: 'Promociones', negate: true },
  { key: 'DESCUENTOS', label: 'Descuentos', negate: true },
  { key: 'VENTA_CREDITO', label: 'Venta a Crédito' },
  { key: 'NOTAS_CREDITO', label: 'Notas de Crédito' },
  { key: 'COBRANZA', label: 'Cobranza' },
];

const primerDiaDelMes = () => {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), 1).toLocaleDateString('sv-SE');
};

interface Cache { fechaInicial: string; fechaFinal: string; data: Fila[] }

const Barras: React.FC<{ data: Fila[] }> = ({ data }) => {
  const [metric, setMetric] = useState('IMPORTE_TOTAL');
  const rows = data
    .filter((r) => r.UDN)
    .map((r) => ({ udn: r.UDN as string, value: Number(r[metric]) || 0 }))
    .sort((a, b) => b.value - a.value);
  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 1);

  return (
    <div className="space-y-4">
      <Segmented options={METRICS} value={metric} onChange={setMetric} />
      <div className="grid gap-x-8 gap-y-2 lg:grid-cols-2">
        {rows.map((r) => (
          <div key={r.udn} className="flex items-center gap-2.5 h-6" title={`${r.udn} · ${currencyFmt.format(r.value)}`}>
            <span className="w-12 shrink-0 font-mono text-[11px] font-medium text-slate-500">{r.udn}</span>
            <div className="relative flex-1 h-1.5 rounded-full bg-slate-100">
              <div
                className={cx('absolute inset-y-0 left-0 rounded-full transition-[width] duration-500', r.value < 0 ? 'bg-red-400' : 'bg-blue-700')}
                style={{ width: `${Math.max((Math.abs(r.value) / max) * 100, r.value !== 0 ? 1.5 : 0)}%` }}
              />
            </div>
            <span className="w-16 shrink-0 text-right font-mono text-[11px] tabular-nums text-slate-600">{compactCurrencyFmt.format(r.value)}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

const FilaUdn: React.FC<{ row: Fila }> = ({ row }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen((v) => !v)}>
        <Td><ChevronDown className={cx('w-3.5 h-3.5 text-slate-400 transition-transform', open && 'rotate-180')} /></Td>
        <Td><span className="inline-flex rounded-full bg-blue-50 text-blue-900 px-2 py-0.5 text-[11px] font-semibold">{row.UDN}</span></Td>
        <Td right mono className="text-slate-500">{currencyFmt.format(Number(row.VENTA_BRUTA) || 0)}</Td>
        <Td right mono className="font-semibold">{currencyFmt.format(Number(row.IMPORTE_TOTAL) || 0)}</Td>
        <Td right mono className="text-slate-500">{currencyFmt.format(Number(row.ENT_CAJA) || 0)}</Td>
      </tr>
      {open && (
        <tr>
          <Td colSpan={5} className="bg-slate-50">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pl-6">
              {DETALLE.map((f) => {
                const raw = Number(row[f.key]) || 0;
                const val = f.negate ? -raw : raw;
                return (
                  <div key={f.key}>
                    <p className="text-[11px] text-slate-500">{f.label}</p>
                    <p className={cx('font-mono tabular-nums mt-0.5', val < 0 && 'text-red-600')}>{accountingFmt(val)}</p>
                  </div>
                );
              })}
            </div>
          </Td>
        </tr>
      )}
    </>
  );
};

export const IngresosModule: React.FC<{ empresa: Empresa }> = ({ empresa }) => {
  const CACHE_KEY = `financiero:ingresos:${empresa}`;
  const [fechaInicial, setFechaInicial] = useState(primerDiaDelMes);
  const [fechaFinal, setFechaFinal] = useState(hoyISO);
  const [data, setData] = useState<Fila[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hidratado = useRef(false);

  const consultar = async (ini = fechaInicial, fin = fechaFinal) => {
    setIsLoading(true);
    setError(null);
    setData(null);
    try {
      setData(await consultarReporte('Ingresos_LiqGMV', { fechaInicial: toApiDate(ini), fechaFinal: toApiDate(fin) }, empresa));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error desconocido');
    } finally {
      setIsLoading(false);
    }
  };

  // Restaura la última consulta; si no hay, consulta el mes en curso.
  useEffect(() => {
    if (hidratado.current) return;
    hidratado.current = true;
    const c = loadState<Cache>(CACHE_KEY);
    if (c) {
      setFechaInicial(c.fechaInicial);
      setFechaFinal(c.fechaFinal);
      setData(c.data);
    } else {
      consultar();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (data) saveState(CACHE_KEY, { fechaInicial, fechaFinal, data });
  }, [fechaInicial, fechaFinal, data]);

  const kpis = useMemo(() => {
    if (!data || data.length === 0) return null;
    return {
      ventaBruta: sumColumn(data, 'VENTA_BRUTA'),
      importeTotal: sumColumn(data, 'IMPORTE_TOTAL'),
      entCaja: sumColumn(data, 'ENT_CAJA'),
      unidades: data.length,
    };
  }, [data]);

  const branches = useMemo(() => (data ?? []).filter((r) => r.UDN).sort((a, b) => (Number(b.IMPORTE_TOTAL) || 0) - (Number(a.IMPORTE_TOTAL) || 0)), [data]);

  return (
    <div className="flex flex-col gap-5">
      <Banner eyebrow={`Ventas · ${empresa}`}>
        {kpis ? (
          <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
            <Kpi big label="Importe Total" value={currencyFmt.format(kpis.importeTotal)} />
            <Kpi label="Venta Bruta" value={currencyFmt.format(kpis.ventaBruta)} />
            <Kpi label="Entrada a Caja" value={currencyFmt.format(kpis.entCaja)} />
            <Kpi label="Unidades" value={numberFmt.format(kpis.unidades)} />
            <p className="text-xs text-white/40 ml-auto self-end">{dateFmt(fechaInicial)} — {dateFmt(fechaFinal)}</p>
          </div>
        ) : (
          <>
            <h2 className="text-xl font-normal tracking-tight">Dashboard de Ingresos</h2>
            <p className="text-white/60 mt-1 text-sm">Selecciona un rango de fechas para consultar los ingresos.</p>
          </>
        )}
      </Banner>

      <Panel title="Filtros de búsqueda" subtitle={`Ventas de ${empresa} desde FROG`}>
        <form onSubmit={(e) => { e.preventDefault(); consultar(); }} className="flex flex-col sm:flex-row gap-4 items-end">
          <Field label="Fecha inicial">
            <input type="date" required className={inputCls} value={fechaInicial} onChange={(e) => setFechaInicial(e.target.value)} />
          </Field>
          <Field label="Fecha final">
            <input type="date" required className={inputCls} value={fechaFinal} onChange={(e) => setFechaFinal(e.target.value)} />
          </Field>
          <SubmitButton loading={isLoading}>Consultar</SubmitButton>
        </form>
      </Panel>

      <ErrorBox message={error} />

      {branches.length > 0 && (
        <Panel title="Comparativo por unidad de negocio" subtitle="Ranking de unidades por el indicador seleccionado.">
          <Barras data={data!} />
        </Panel>
      )}

      {data && data.length === 0 && !error && <Empty icon={<Receipt className="w-8 h-8" />} text="No se encontraron registros para las fechas seleccionadas." />}

      {branches.length > 0 && (
        <div>
          <h3 className="text-sm font-medium text-slate-900 mb-2">Detalle por unidad de negocio</h3>
          <TableWrap>
            <thead>
              <tr><Th /><Th>Unidad</Th><Th right>Venta Bruta</Th><Th right>Importe Total</Th><Th right>Entrada a Caja</Th></tr>
            </thead>
            <tbody>{branches.map((b) => <FilaUdn key={b.UDN} row={b} />)}</tbody>
          </TableWrap>
          <p className="text-xs text-slate-400 mt-3">Cifras en MXN. Los valores entre paréntesis representan deducciones o salidas de efectivo.</p>
        </div>
      )}
    </div>
  );
};
