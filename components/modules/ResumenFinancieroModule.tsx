'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, TrendingDown, TrendingUp } from 'lucide-react';
import { consultarConReintento, Empresa, Fila } from '@/lib/frog-client';
import { compactCurrencyFmt, currencyFmt, numberFmt2, sumColumn, toApiDate } from '@/lib/format';
import { Banner, ErrorBox, Segmented, TableWrap, Td, Th, cx } from './ui';

type Periodo = 'mes' | 'anterior' | 'anio';
const PERIODOS = [
  { id: 'mes', label: 'Este mes' },
  { id: 'anterior', label: 'Mes anterior' },
  { id: 'anio', label: 'Año a la fecha' },
];

const iso = (d: Date) => d.toLocaleDateString('sv-SE');

// Rango del periodo elegido y el rango comparable inmediatamente anterior
// (mismos días del mes pasado / mismo tramo del año pasado) para no comparar peras con manzanas.
function rangos(p: Periodo) {
  const h = new Date();
  const y = h.getFullYear();
  const m = h.getMonth();
  if (p === 'mes') {
    return { actual: [new Date(y, m, 1), h], previo: [new Date(y, m - 1, 1), new Date(y, m - 1, Math.min(h.getDate(), new Date(y, m, 0).getDate()))] } as const;
  }
  if (p === 'anterior') {
    return { actual: [new Date(y, m - 1, 1), new Date(y, m, 0)], previo: [new Date(y, m - 2, 1), new Date(y, m - 1, 0)] } as const;
  }
  return { actual: [new Date(y, 0, 1), h], previo: [new Date(y - 1, 0, 1), new Date(y - 1, h.getMonth(), h.getDate())] } as const;
}

const sumas = (f: Fila[]) => {
  const bruta = sumColumn(f, 'VENTA_BRUTA');
  const desc = sumColumn(f, 'DESCUENTOS') + sumColumn(f, 'PROMOCIONES');
  const importe = sumColumn(f, 'IMPORTE_TOTAL');
  const credito = -sumColumn(f, 'VENTA_CREDITO'); // FROG la reporta negativa: lo que no entró a caja
  const cobranza = sumColumn(f, 'COBRANZA');
  const caja = sumColumn(f, 'ENT_CAJA');
  return {
    bruta, desc, importe, credito, cobranza, caja,
    pctDesc: bruta ? (desc / bruta) * 100 : 0,
    pctCredito: importe ? (credito / importe) * 100 : 0,
    pctCaja: importe ? (caja / importe) * 100 : 0,
    cobranzaVsCredito: credito > 0 ? (cobranza / credito) * 100 : null,
  };
};

const delta = (a: number, b: number) => (b ? ((a - b) / Math.abs(b)) * 100 : null);

const Delta: React.FC<{ pct: number | null; invert?: boolean }> = ({ pct, invert }) => {
  if (pct === null) return <span className="text-xs text-slate-400">sin base de comparación</span>;
  const up = pct >= 0;
  const good = invert ? !up : up;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={cx('inline-flex items-center gap-1 text-xs font-medium', good ? 'text-emerald-700' : 'text-red-600')}>
      <Icon className="h-3.5 w-3.5" />
      {up ? '+' : ''}{numberFmt2.format(pct)}% vs periodo anterior
    </span>
  );
};

const Card: React.FC<{ label: string; value: string; children?: React.ReactNode; hint?: string }> = ({ label, value, children, hint }) => (
  <div className="bg-white rounded-3xl border border-slate-200 p-4" title={hint}>
    <p className="text-xs text-slate-500">{label}</p>
    <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">{value}</p>
    <div className="mt-1.5 min-h-4">{children}</div>
  </div>
);

interface Hallazgo { tono: 'bad' | 'warn' | 'good'; texto: string }

export const ResumenFinancieroModule: React.FC<{ empresa: Empresa }> = ({ empresa }) => {
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const [actual, setActual] = useState<Fila[] | null>(null);
  const [previo, setPrevio] = useState<Fila[] | null>(null);
  const [cartera, setCartera] = useState<Fila[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  const cargar = useCallback(async (p: Periodo) => {
    setCargando(true);
    setError(null);
    setActual(null); setPrevio(null); setCartera(null);
    const r = rangos(p);
    const pedir = (rg: readonly [Date, Date]) =>
      consultarConReintento('Ingresos_LiqGMV', { fechaInicial: toApiDate(iso(rg[0])), fechaFinal: toApiDate(iso(rg[1])) }, empresa);
    try {
      const [a, b] = await Promise.all([pedir(r.actual), pedir(r.previo)]);
      setActual(a); setPrevio(b);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error desconocido');
    }
    // Cartera solo existe en PARAL y es opcional: si falla, el resumen sigue.
    if (empresa === 'PARAL') {
      try { setCartera(await consultarConReintento('Cartera_Semanal', { fechaInicial: toApiDate(iso(new Date())) }, empresa)); } catch { /* sin cartera */ }
    }
    setCargando(false);
  }, [empresa]);

  useEffect(() => { cargar(periodo); }, [periodo, cargar]);

  const a = useMemo(() => (actual && actual.length ? sumas(actual) : null), [actual]);
  const b = useMemo(() => (previo && previo.length ? sumas(previo) : null), [previo]);
  const carteraTotal = useMemo(() => (cartera && cartera.length ? { inicio: sumColumn(cartera, 'CARTERA_INICIO'), fin: sumColumn(cartera, 'CARTERA_FIN') } : null), [cartera]);

  const unidades = useMemo(
    () => (actual ?? []).filter((r) => r.UDN).map((r) => ({ udn: r.UDN as string, ...sumas([r]) })).sort((x, y) => y.importe - x.importe),
    [actual],
  );

  // Lectura de un analista: solo señales que justifican una acción.
  const hallazgos = useMemo<Hallazgo[]>(() => {
    if (!a) return [];
    const h: Hallazgo[] = [];
    const dv = b ? delta(a.importe, b.importe) : null;
    if (dv !== null) {
      if (dv <= -10) h.push({ tono: 'bad', texto: `La venta neta cayó ${numberFmt2.format(Math.abs(dv))}% contra el periodo comparable.` });
      else if (dv >= 10) h.push({ tono: 'good', texto: `La venta neta creció ${numberFmt2.format(dv)}% contra el periodo comparable.` });
    }
    if (b && a.pctDesc - b.pctDesc >= 1) h.push({ tono: 'warn', texto: `Los descuentos subieron de ${numberFmt2.format(b.pctDesc)}% a ${numberFmt2.format(a.pctDesc)}% de la venta bruta: se está cediendo margen.` });
    if (b && a.pctCredito - b.pctCredito >= 5) h.push({ tono: 'warn', texto: `La venta a crédito pasó de ${numberFmt2.format(b.pctCredito)}% a ${numberFmt2.format(a.pctCredito)}% de la venta: más capital de trabajo atado en clientes.` });
    if (a.cobranzaVsCredito !== null && a.cobranzaVsCredito < 80) h.push({ tono: 'warn', texto: `Se cobró solo ${numberFmt2.format(a.cobranzaVsCredito)}% de lo vendido a crédito en el periodo; la cartera crece.` });
    if (carteraTotal && carteraTotal.fin > carteraTotal.inicio) h.push({ tono: 'warn', texto: `La cartera subió ${currencyFmt.format(carteraTotal.fin - carteraTotal.inicio)} en la última semana.` });
    if (unidades.length > 1 && a.importe > 0) {
      const top = unidades[0];
      const share = (top.importe / a.importe) * 100;
      if (share >= 40) h.push({ tono: 'warn', texto: `${top.udn} concentra ${numberFmt2.format(share)}% de la venta: dependencia alta de una sola unidad.` });
    }
    const cajaBaja = unidades.filter((u) => u.importe > 0 && u.pctCaja < 50);
    if (cajaBaja.length) h.push({ tono: 'warn', texto: `${cajaBaja.map((u) => u.udn).join(', ')}: menos de la mitad de lo vendido entró a caja (venta a crédito alta).` });
    if (!h.length) h.push({ tono: 'good', texto: 'Sin señales de alerta en venta, descuentos ni crédito frente al periodo comparable.' });
    return h;
  }, [a, b, carteraTotal, unidades]);

  const r = rangos(periodo);
  const rangoTxt = `${iso(r.actual[0])} al ${iso(r.actual[1])}`;

  return (
    <div className="flex flex-col gap-5">
      <Banner eyebrow={`Resumen ejecutivo · ${empresa}`}>
        {a ? (
          <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
            <div>
              <p className="text-xs text-white/50 mb-0.5">Ventas netas</p>
              <p className="font-mono tabular-nums text-3xl font-semibold">{currencyFmt.format(a.importe)}</p>
            </div>
            <div>
              <p className="text-xs text-white/50 mb-0.5">Flujo de caja (cobrado)</p>
              <p className="font-mono tabular-nums text-base text-white/85">{currencyFmt.format(a.caja)}</p>
            </div>
            <p className="text-xs text-white/40 ml-auto self-end">{rangoTxt}</p>
          </div>
        ) : (
          <h2 className="text-xl font-normal tracking-tight">{cargando ? 'Consultando FROG…' : 'Sin ventas en este periodo'}</h2>
        )}
      </Banner>

      <Segmented options={PERIODOS} value={periodo} onChange={(v) => setPeriodo(v as Periodo)} />

      <ErrorBox message={error} />

      {a && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card label="Ventas brutas" value={compactCurrencyFmt.format(a.bruta)}>
              <Delta pct={b ? delta(a.bruta, b.bruta) : null} />
            </Card>
            <Card label="Tasa de descuento" value={`${numberFmt2.format(a.pctDesc)}%`} hint="Descuentos + promociones sobre venta bruta">
              <span className="text-xs text-slate-500">{currencyFmt.format(a.desc)}{b ? ` · antes ${numberFmt2.format(b.pctDesc)}%` : ''}</span>
            </Card>
            <Card label="Mezcla de venta a crédito" value={`${numberFmt2.format(a.pctCredito)}%`} hint="Venta a crédito sobre venta neta">
              <span className="text-xs text-slate-500">{currencyFmt.format(a.credito)}{b ? ` · antes ${numberFmt2.format(b.pctCredito)}%` : ''}</span>
            </Card>
            <Card label="Cobertura de cobranza" value={a.cobranzaVsCredito === null ? '—' : `${numberFmt2.format(a.cobranzaVsCredito)}%`} hint="Cobranza del periodo entre lo vendido a crédito en el mismo periodo">
              <span className="text-xs text-slate-500">Cobranza {currencyFmt.format(a.cobranza)}</span>
            </Card>
          </div>

          {empresa === 'PARAL' ? (
            carteraTotal && (
              <div className="bg-white rounded-3xl border border-slate-200 p-4 flex flex-wrap items-baseline gap-x-8 gap-y-1">
                <div>
                  <p className="text-xs text-slate-500">Cuentas por cobrar a la fecha</p>
                  <p className="text-xl font-semibold font-mono tabular-nums">{currencyFmt.format(carteraTotal.fin)}</p>
                </div>
                <span className={cx('text-xs font-medium', carteraTotal.fin > carteraTotal.inicio ? 'text-red-600' : 'text-emerald-700')}>
                  {carteraTotal.fin > carteraTotal.inicio ? 'Subió' : 'Bajó'} {currencyFmt.format(Math.abs(carteraTotal.fin - carteraTotal.inicio))} en la semana
                </span>
              </div>
            )
          ) : (
            <div className="flex items-start gap-2 rounded-2xl bg-slate-100 px-4 py-3 text-xs text-slate-600">
              <Info className="h-4 w-4 shrink-0 mt-px" />
              La cartera de DCMV no está disponible: su FROG todavía no tiene el reporte de cartera. Aquí solo se ve el crédito del periodo.
            </div>
          )}

          <div className="bg-white rounded-3xl border border-slate-200 p-5">
            <h3 className="text-sm font-medium text-slate-900">Alertas y puntos de atención</h3>
            <ul className="mt-3 space-y-2">
              {hallazgos.map((x, i) => {
                const Icon = x.tono === 'good' ? CheckCircle2 : AlertTriangle;
                return (
                  <li key={i} className="flex items-start gap-2 text-sm text-slate-700">
                    <Icon className={cx('h-4 w-4 shrink-0 mt-0.5', x.tono === 'good' ? 'text-emerald-600' : x.tono === 'bad' ? 'text-red-600' : 'text-amber-600')} />
                    {x.texto}
                  </li>
                );
              })}
            </ul>
          </div>

          {unidades.length > 0 && (
            <div>
              <h3 className="text-sm font-medium text-slate-900 mb-2">Desempeño por unidad de negocio</h3>
              <TableWrap>
                <thead>
                  <tr><Th>Unidad</Th><Th right>Ventas netas</Th><Th right>Participación</Th><Th right>Tasa desc.</Th><Th right>Crédito</Th><Th right>Flujo de caja</Th></tr>
                </thead>
                <tbody>
                  {unidades.map((u) => (
                    <tr key={u.udn} className="hover:bg-slate-50">
                      <Td className="font-semibold">{u.udn}</Td>
                      <Td right mono>{currencyFmt.format(u.importe)}</Td>
                      <Td right mono className="text-slate-500">{a.importe ? numberFmt2.format((u.importe / a.importe) * 100) : '0.00'}%</Td>
                      <Td right mono className={u.pctDesc > a.pctDesc + 2 ? 'text-red-600' : 'text-slate-500'}>{numberFmt2.format(u.pctDesc)}%</Td>
                      <Td right mono className={u.pctCredito > 50 ? 'text-red-600' : 'text-slate-500'}>{numberFmt2.format(u.pctCredito)}%</Td>
                      <Td right mono>{currencyFmt.format(u.caja)}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
              <p className="text-xs text-slate-400 mt-3">Cifras en MXN. En rojo: descuento 2 puntos arriba del promedio o más de la mitad de la venta a crédito.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
};
