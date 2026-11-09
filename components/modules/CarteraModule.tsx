'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Minus, TrendingUp, Wallet } from 'lucide-react';
import { consultarConReintento, consultarReporte, esperar, loadState, saveState, ClienteResumen, Empresa, Fila } from '@/lib/frog-client';
import { compactCurrencyFmt, currencyFmt, hoyISO, numberFmt2, sumColumn, toApiDate } from '@/lib/format';
import { BuscadorSaldos } from './BuscadorSaldos';
import { TodosLosSaldos } from './TodosLosSaldos';
import { FacturasPorCobrar } from './FacturasPorCobrar';
import { Banner, Empty, ErrorBox, Field, inputCls, Kpi, Panel, Segmented, SubmitButton, TableWrap, Td, Th, cx } from './ui';

const KEY_SEMANA = 'financiero:cartera-semana';
const KEY_ANUAL = 'financiero:cartera-anual';
const KEY_MES = 'financiero:cartera-mes';

interface SemanaAgrupada { semanaInicio: string; semanaFin: string; carteraInicio: number; carteraFin: number; variacionPesos: number }
type Progreso = { actual: number; total: number } | null;

const dateFmtCorta = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};
const fechaCorta = (iso: string) => {
  const [, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}`;
};

const DAY = 24 * 60 * 60 * 1000;
const toYYYYMMDD = (d: Date) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
const primerLunesDesde = (d: Date) => {
  const r = new Date(d);
  const dow = r.getUTCDay();
  r.setUTCDate(r.getUTCDate() + (dow === 0 ? 1 : dow === 1 ? 0 : 8 - dow));
  return r;
};
const lunesEntre = (desde: Date, limite: Date) => {
  const lunes: Date[] = [];
  for (let c = primerLunesDesde(desde); c <= limite; c = new Date(c.getTime() + 7 * DAY)) lunes.push(new Date(c));
  return lunes;
};

// Un punto por semana (lunes) hasta hoy, o hasta el 31 dic si es año pasado.
const lunesDelAnio = (anio: number) => {
  const h = new Date();
  const limite = anio === h.getFullYear() ? new Date(Date.UTC(h.getFullYear(), h.getMonth(), h.getDate())) : new Date(Date.UTC(anio, 11, 31));
  return lunesEntre(new Date(Date.UTC(anio, 0, 1)), limite);
};
// Lunes cuya fecha cae dentro del mes "YYYY-MM".
const lunesDelMes = (mesStr: string) => {
  const [anio, mes] = mesStr.split('-').map(Number);
  return lunesEntre(new Date(Date.UTC(anio, mes - 1, 1)), new Date(Date.UTC(anio, mes, 0)));
};
// Por defecto el mes anterior: el actual casi nunca tiene semanas cerradas.
const mesAnteriorStr = () => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

// Cada UDN cae en una de tres categorías según cómo se movió su cartera.
const CATEGORIAS = {
  alerta: { orden: 0, titulo: 'Colocación superior a la cobranza', detalle: 'La cartera creció frente a la semana anterior.', icon: AlertTriangle, badge: 'bg-red-50 text-red-700', texto: 'text-red-700' },
  cobranza: { orden: 1, titulo: 'Cobranza superior a la colocación', detalle: 'La cartera se redujo frente a la semana anterior.', icon: CheckCircle2, badge: 'bg-emerald-50 text-emerald-700', texto: 'text-emerald-700' },
  neutro: { orden: 2, titulo: 'Sin variación', detalle: 'La cartera se mantiene prácticamente igual que la semana anterior.', icon: Minus, badge: 'bg-slate-100 text-slate-500', texto: 'text-slate-500' },
} as const;
type CatKey = keyof typeof CATEGORIAS;

const categoriaDe = (diag?: string): CatKey => (diag?.startsWith('ALERTA') ? 'alerta' : diag?.startsWith('COBRANZA') ? 'cobranza' : 'neutro');

// Es un neto: el sistema no distingue cobros de nuevas ventas a crédito.
const fraseMovimiento = (v: number) => {
  const monto = currencyFmt.format(Math.abs(v));
  return v < 0 ? `Cobranza neta ${monto}` : v > 0 ? `Colocación neta ${monto}` : 'Sin variación';
};
const colorMov = (v: number) => (v < 0 ? 'text-emerald-700' : v > 0 ? 'text-red-700' : 'text-slate-500');

const GraficaAnual: React.FC<{ data: SemanaAgrupada[] }> = ({ data }) => {
  const [hover, setHover] = useState<number | null>(null);
  if (data.length === 0) return null;

  const netos = data.map((s) => -s.variacionPesos);
  const maxAbs = Math.max(...netos.map(Math.abs), 1);
  const W = 900, H = 220, padTop = 20, padBottom = 28, padX = 10;
  const plotH = H - padTop - padBottom;
  const midY = padTop + plotH / 2;
  const n = data.length;
  const slot = (W - padX * 2) / n;
  const barW = Math.min(24, Math.max(slot * 0.55, 3));
  const labelEvery = Math.max(1, Math.ceil(n / 9));
  const h = hover !== null ? data[hover] : null;
  const hNeto = hover !== null ? netos[hover] : 0;

  return (
    <div>
      <div className="flex items-center gap-4 mb-3 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-blue-700" /> Cobranza neta</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-red-500" /> Colocación a crédito neta</span>
      </div>
      <div className="relative w-full overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ minWidth: Math.max(560, n * 22) }} role="img" aria-label="Cartera neta cobrada o fiada por semana en el año">
          <line x1={padX} y1={midY} x2={W - padX} y2={midY} stroke="#e2e8f0" strokeWidth="1" />
          {data.map((s, i) => {
            const neto = netos[i];
            const bh = (Math.abs(neto) / maxAbs) * (plotH / 2 - 4);
            const x = padX + i * slot + (slot - barW) / 2;
            const y = neto >= 0 ? midY - bh : midY;
            const last = i === n - 1;
            return (
              <g key={s.semanaInicio}>
                <rect
                  x={x} y={y} width={barW} height={Math.max(bh, 1.5)} rx={3}
                  fill={neto >= 0 ? '#1d4ed8' : '#ef4444'}
                  opacity={hover !== null && hover !== i ? 0.4 : 1}
                  className="cursor-pointer transition-opacity"
                  onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}
                />
                {(last || i % labelEvery === 0) && (
                  <text x={x + barW / 2} y={H - 8} textAnchor="middle" fill="#64748b" fontSize="9">{fechaCorta(s.semanaInicio)}</text>
                )}
                {last && (
                  <text x={x + barW / 2} y={neto >= 0 ? y - 6 : y + bh + 12} textAnchor="middle" fill="#0f172a" fontSize="10" fontWeight="600">
                    {compactCurrencyFmt.format(Math.abs(neto))}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {h && hover !== null && (
          <div
            className="pointer-events-none absolute z-20 -translate-x-1/2 rounded-xl bg-blue-950 px-3 py-2 text-xs text-white shadow-lg"
            style={{ left: `${((padX + hover * slot + slot / 2) / W) * 100}%`, top: hNeto >= 0 ? '8%' : '55%' }}
          >
            <p className="font-semibold whitespace-nowrap">Semana {fechaCorta(h.semanaInicio)} — {fechaCorta(h.semanaFin)}</p>
            <p className={cx('font-mono whitespace-nowrap', hNeto >= 0 ? 'text-emerald-300' : 'text-amber-300')}>
              {hNeto >= 0 ? 'Cobranza neta ' : 'Colocación neta '}{currencyFmt.format(Math.abs(hNeto))}
            </p>
            <p className="text-white/60 whitespace-nowrap">Cartera al cierre: {currencyFmt.format(h.carteraFin)}</p>
          </div>
        )}
      </div>
    </div>
  );
};

const TablaSemanas: React.FC<{ rows: SemanaAgrupada[]; footer?: { carteraInicio: number; carteraFin: number; neto: number; label: string } }> = ({ rows, footer }) => (
  <TableWrap>
    <thead>
      <tr><Th>Semana</Th><Th right>Cartera inicial</Th><Th right>Cartera final</Th><Th right>Variación neta</Th></tr>
    </thead>
    <tbody>
      {rows.map((s) => (
        <tr key={s.semanaInicio} className="hover:bg-slate-50">
          <Td className="whitespace-nowrap">{dateFmtCorta(s.semanaInicio)} — {dateFmtCorta(s.semanaFin)}</Td>
          <Td right mono className="text-slate-500">{currencyFmt.format(s.carteraInicio)}</Td>
          <Td right mono className="font-semibold">{currencyFmt.format(s.carteraFin)}</Td>
          <Td right mono className={cx('font-semibold', colorMov(s.variacionPesos))}>{fraseMovimiento(s.variacionPesos)}</Td>
        </tr>
      ))}
    </tbody>
    {footer && (
      <tfoot>
        <tr className="bg-slate-50 font-semibold">
          <Td>{footer.label}</Td>
          <Td right mono>{currencyFmt.format(footer.carteraInicio)}</Td>
          <Td right mono>{currencyFmt.format(footer.carteraFin)}</Td>
          <Td right mono>{fraseMovimiento(-footer.neto)}</Td>
        </tr>
      </tfoot>
    )}
  </TableWrap>
);

const InsightBox: React.FC<{ text: string; note: string }> = ({ text, note }) => (
  <div className="rounded-3xl bg-blue-50 border border-blue-100 p-4">
    <p className="text-sm text-slate-900 leading-relaxed">{text}</p>
    <p className="text-xs text-slate-500 mt-2">{note}</p>
  </div>
);

export const CarteraModule: React.FC<{ empresa: Empresa }> = ({ empresa }) => {
  // DCMV solo tiene el buscador de saldos; el análisis semanal/anual de cartera existe únicamente en PARAL.
  const [vista, setVista] = useState('facturas');
  const [clienteInicial, setClienteInicial] = useState<ClienteResumen | null>(null);
  const hidratado = useRef(false);

  const [fechaInicial, setFechaInicial] = useState(hoyISO);
  const [data, setData] = useState<Fila[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [anio, setAnio] = useState(new Date().getFullYear());
  const [dataAnual, setDataAnual] = useState<SemanaAgrupada[] | null>(null);
  const [loadingAnual, setLoadingAnual] = useState(false);
  const [errorAnual, setErrorAnual] = useState<string | null>(null);
  const [progAnual, setProgAnual] = useState<Progreso>(null);
  const [verTabla, setVerTabla] = useState(false);

  const [mes, setMes] = useState(mesAnteriorStr);
  const [dataMes, setDataMes] = useState<SemanaAgrupada[] | null>(null);
  const [loadingMes, setLoadingMes] = useState(false);
  const [errorMes, setErrorMes] = useState<string | null>(null);
  const [progMes, setProgMes] = useState<Progreso>(null);

  const fetchCartera = async () => {
    setIsLoading(true);
    setError(null);
    setData(null);
    try {
      setData(await consultarReporte('Cartera_Semanal', { fechaInicial: toApiDate(fechaInicial) }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error desconocido');
    } finally {
      setIsLoading(false);
    }
  };

  // Consulta secuencial de lunes y agrupa el total por semana entre todas las UDN.
  // Las semanas sin datos (404) simplemente no aparecen.
  const fetchSemanasAgrupadas = async (lunes: Date[], onProgreso: (p: Progreso) => void) => {
    const semanas: SemanaAgrupada[] = [];
    let conError = 0;
    for (const [i, fecha] of lunes.entries()) {
      onProgreso({ actual: i + 1, total: lunes.length });
      try {
        const filas = await consultarConReintento('Cartera_Semanal', { fechaInicial: toYYYYMMDD(fecha) });
        if (filas.length > 0) {
          semanas.push({
            semanaInicio: filas[0].SEMANA_INICIO,
            semanaFin: filas[0].SEMANA_FIN,
            carteraInicio: sumColumn(filas, 'CARTERA_INICIO'),
            carteraFin: sumColumn(filas, 'CARTERA_FIN'),
            variacionPesos: sumColumn(filas, 'VARIACION_PESOS'),
          });
        }
      } catch {
        conError += 1;
      }
      if (i < lunes.length - 1) await esperar(300);
    }
    return { semanas, conError };
  };

  const avisoSemanas = (n: number) => (n > 0 ? `No se pudieron consultar ${n} semana${n > 1 ? 's' : ''} (falla del servidor). Se muestran las demás.` : null);

  const fetchAnual = async () => {
    setLoadingAnual(true); setErrorAnual(null); setDataAnual(null);
    try {
      const { semanas, conError } = await fetchSemanasAgrupadas(lunesDelAnio(anio), setProgAnual);
      setDataAnual(semanas);
      setErrorAnual(avisoSemanas(conError));
    } finally {
      setLoadingAnual(false); setProgAnual(null);
    }
  };

  const fetchMes = async () => {
    setLoadingMes(true); setErrorMes(null); setDataMes(null);
    try {
      const { semanas, conError } = await fetchSemanasAgrupadas(lunesDelMes(mes), setProgMes);
      setDataMes(semanas);
      setErrorMes(avisoSemanas(conError));
    } finally {
      setLoadingMes(false); setProgMes(null);
    }
  };

  // Restaura las últimas consultas; si no hay semana guardada, consulta hoy.
  useEffect(() => {
    if (hidratado.current) return;
    hidratado.current = true;
    if (empresa !== 'PARAL') return; // DCMV no tiene reporte de cartera semanal
    const s = loadState<{ fechaInicial: string; data: Fila[] }>(KEY_SEMANA);
    const a = loadState<{ anio: number; dataAnual: SemanaAgrupada[] }>(KEY_ANUAL);
    const m = loadState<{ mes: string; dataMes: SemanaAgrupada[] }>(KEY_MES);
    if (a) { setAnio(a.anio); setDataAnual(a.dataAnual); }
    if (m) { setMes(m.mes); setDataMes(m.dataMes); }
    if (s) { setFechaInicial(s.fechaInicial); setData(s.data); } else { fetchCartera(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (data) saveState(KEY_SEMANA, { fechaInicial, data }); }, [fechaInicial, data]);
  useEffect(() => { if (dataAnual) saveState(KEY_ANUAL, { anio, dataAnual }); }, [anio, dataAnual]);
  useEffect(() => { if (dataMes) saveState(KEY_MES, { mes, dataMes }); }, [mes, dataMes]);

  // Primera vez que se entra a la pestaña, trae el año/mes automáticamente.
  useEffect(() => {
    if (!hidratado.current) return;
    if (vista === 'anual' && dataAnual === null && !loadingAnual) fetchAnual();
    if (vista === 'mes' && dataMes === null && !loadingMes) fetchMes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vista]);

  const kpis = useMemo(() => {
    if (!data || data.length === 0) return null;
    const carteraInicio = sumColumn(data, 'CARTERA_INICIO');
    const carteraFin = sumColumn(data, 'CARTERA_FIN');
    const variacionPesos = sumColumn(data, 'VARIACION_PESOS');
    return { carteraInicio, carteraFin, variacionPesos, variacionPorcentual: carteraInicio !== 0 ? (variacionPesos / carteraInicio) * 100 : 0 };
  }, [data]);

  const sortedRows = useMemo(() => {
    if (!data) return [];
    return [...data].sort((a, b) => {
      const d = CATEGORIAS[categoriaDe(a.DIAGNOSTICO)].orden - CATEGORIAS[categoriaDe(b.DIAGNOSTICO)].orden;
      return d !== 0 ? d : Math.abs(Number(b.VARIACION_PESOS) || 0) - Math.abs(Number(a.VARIACION_PESOS) || 0);
    });
  }, [data]);

  const semana = sortedRows[0];

  const resumen = useMemo(() => {
    if (!data || data.length === 0) return null;
    const grupos: Record<CatKey, Fila[]> = { alerta: [], cobranza: [], neutro: [] };
    data.forEach((r) => grupos[categoriaDe(r.DIAGNOSTICO)].push(r));
    return {
      alerta: { rows: grupos.alerta, monto: sumColumn(grupos.alerta, 'VARIACION_PESOS') },
      cobranza: { rows: grupos.cobranza, monto: sumColumn(grupos.cobranza, 'VARIACION_PESOS') },
      neutro: { rows: grupos.neutro, monto: sumColumn(grupos.neutro, 'VARIACION_PESOS') },
    };
  }, [data]);

  // Lectura en lenguaje natural generada con los números reales.
  const insight = useMemo(() => {
    if (!kpis || !resumen || !data) return null;
    const accion = kpis.variacionPesos < 0 ? 'La cobranza neta fue de' : kpis.variacionPesos > 0 ? 'La colocación a crédito neta fue de' : 'Sin variación en la cartera:';
    let t = `${accion} ${currencyFmt.format(Math.abs(kpis.variacionPesos))} en la semana, consolidado de todas las unidades (${numberFmt2.format(Math.abs(kpis.variacionPorcentual))}% de la cartera). ${resumen.cobranza.rows.length} de ${data.length} unidades registraron cobranza superior a su colocación.`;
    const a = resumen.alerta.rows;
    t += a.length > 0
      ? ` ${a.length} unidad${a.length > 1 ? 'es' : ''} (${a.map((r) => r.UDN).join(', ')}) colocaron más a crédito de lo que cobraron; se recomienda dar seguimiento.`
      : ' Ninguna unidad incrementó su cartera en la semana.';
    return t;
  }, [kpis, resumen, data]);

  const resumenAnual = useMemo(() => {
    if (!dataAnual || dataAnual.length === 0) return null;
    return {
      netoTotal: dataAnual.reduce((s, x) => s - x.variacionPesos, 0),
      semanasAlerta: dataAnual.filter((x) => x.variacionPesos > 0).length,
      semanasCobranza: dataAnual.filter((x) => x.variacionPesos < 0).length,
      carteraFinReciente: dataAnual[dataAnual.length - 1].carteraFin,
    };
  }, [dataAnual]);

  const insightAnual = useMemo(() => {
    if (!resumenAnual || !dataAnual) return null;
    const pl = (n: number) => (n !== 1 ? 's' : '');
    return `${resumenAnual.netoTotal >= 0 ? 'Cobranza neta' : 'Colocación a crédito neta'} de ${currencyFmt.format(Math.abs(resumenAnual.netoTotal))} entre el ${dateFmtCorta(dataAnual[0].semanaInicio)} y el ${dateFmtCorta(dataAnual[dataAnual.length - 1].semanaFin)} (${dataAnual.length} semana${pl(dataAnual.length)} con datos). ${resumenAnual.semanasCobranza} semana${pl(resumenAnual.semanasCobranza)} con cobranza superior a la colocación y ${resumenAnual.semanasAlerta} semana${pl(resumenAnual.semanasAlerta)} con la cartera al alza.`;
  }, [resumenAnual, dataAnual]);

  const resumenMes = useMemo(() => {
    if (!dataMes || dataMes.length === 0) return null;
    const carteraInicio = dataMes[0].carteraInicio;
    const carteraFin = dataMes[dataMes.length - 1].carteraFin;
    return { carteraInicio, carteraFin, neto: carteraInicio - carteraFin };
  }, [dataMes]);

  return (
    <div className="flex flex-col gap-5">
      {!['facturas', 'cliente', 'todos'].includes(vista) && <Banner eyebrow="Cuentas por cobrar · Cartera semanal">
        {vista === 'semana' && (kpis ? (
          <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
            <Kpi big tone={kpis.variacionPesos < 0 ? 'good' : kpis.variacionPesos > 0 ? 'bad' : undefined}
              label={kpis.variacionPesos < 0 ? 'Cobranza neta' : kpis.variacionPesos > 0 ? 'Colocación a crédito neta' : 'Sin variación'}
              value={currencyFmt.format(Math.abs(kpis.variacionPesos))} />
            <Kpi label="Cartera al inicio" value={currencyFmt.format(kpis.carteraInicio)} />
            <Kpi label="Cartera al cierre" value={currencyFmt.format(kpis.carteraFin)} />
            {semana && <p className="text-xs text-white/40 ml-auto self-end">Semana {dateFmtCorta(semana.SEMANA_INICIO)} — {dateFmtCorta(semana.SEMANA_FIN)}</p>}
          </div>
        ) : (
          <><h2 className="text-xl font-normal tracking-tight">Cartera Semanal</h2><p className="text-white/60 mt-1 text-sm">Selecciona una fecha dentro de la semana a consultar.</p></>
        ))}

        {vista === 'anual' && (resumenAnual ? (
          <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
            <Kpi big tone={resumenAnual.netoTotal >= 0 ? 'good' : 'bad'} label={resumenAnual.netoTotal >= 0 ? 'Cobranza neta del año' : 'Colocación neta del año'} value={currencyFmt.format(Math.abs(resumenAnual.netoTotal))} />
            <Kpi label="Semanas con cobranza neta" value={String(resumenAnual.semanasCobranza)} />
            <Kpi label="Semanas con cartera al alza" value={String(resumenAnual.semanasAlerta)} />
            <Kpi label="Cartera a la fecha" value={currencyFmt.format(resumenAnual.carteraFinReciente)} />
          </div>
        ) : (
          <><h2 className="text-xl font-normal tracking-tight">Análisis Anual de Cartera</h2><p className="text-white/60 mt-1 text-sm">Tendencia semanal de tu cartera a lo largo del año.</p></>
        ))}

        {vista === 'mes' && (resumenMes ? (
          <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
            <Kpi big tone={resumenMes.neto >= 0 ? 'good' : 'bad'} label={resumenMes.neto >= 0 ? 'Cobranza neta del mes' : 'Colocación neta del mes'} value={currencyFmt.format(Math.abs(resumenMes.neto))} />
            <Kpi label="Cartera al inicio del mes" value={currencyFmt.format(resumenMes.carteraInicio)} />
            <Kpi label="Cartera al cierre del mes" value={currencyFmt.format(resumenMes.carteraFin)} />
          </div>
        ) : (
          <><h2 className="text-xl font-normal tracking-tight">Cartera por Mes</h2><p className="text-white/60 mt-1 text-sm">Suma las semanas de un mes para ver el total.</p></>
        ))}
      </Banner>}

      <Segmented
        options={[
          { id: 'facturas', label: 'Facturas por cobrar' },
          { id: 'cliente', label: 'Consulta por cliente' },
          { id: 'todos', label: 'Cartera consolidada' },
          ...(empresa === 'PARAL' ? [{ id: 'semana', label: 'Semanal' }, { id: 'mes', label: 'Mensual' }, { id: 'anual', label: 'Tendencia anual' }] : []),
        ]}
        value={vista}
        onChange={setVista}
      />

      {vista === 'cliente' && <BuscadorSaldos key={clienteInicial?.codigo ?? 'buscar'} empresa={empresa} inicial={clienteInicial} />}
      {vista === 'facturas' && <FacturasPorCobrar empresa={empresa} onElegirCliente={(c) => { setClienteInicial(c); setVista('cliente'); }} />}
      {vista === 'todos' && <TodosLosSaldos empresa={empresa} onElegirCliente={(c) => { setClienteInicial(c); setVista('cliente'); }} />}

      {vista === 'semana' && (
        <>
          <Panel title="Filtros de búsqueda" subtitle="Consulta de Cartera Semanal (FROG)">
            <form onSubmit={(e) => { e.preventDefault(); fetchCartera(); }} className="flex flex-col sm:flex-row gap-4 items-end">
              <Field label="Fecha (dentro de la semana)">
                <input type="date" required className={inputCls} value={fechaInicial} onChange={(e) => setFechaInicial(e.target.value)} />
              </Field>
              <SubmitButton loading={isLoading}>Consultar</SubmitButton>
            </form>
          </Panel>

          {insight && <InsightBox text={insight} note="Nota: es el resultado neto de la semana (cobranza menos nueva colocación a crédito). El sistema no separa ambos conceptos." />}

          {resumen && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(Object.keys(CATEGORIAS) as CatKey[]).map((key) => {
                const cat = CATEGORIAS[key];
                const Icon = cat.icon;
                return (
                  <div key={key} className="bg-white rounded-3xl border border-slate-200 p-4">
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className={cx('inline-flex items-center justify-center h-6 w-6 rounded-full', cat.badge)}><Icon className="h-3.5 w-3.5" /></span>
                      <p className="text-xs font-medium text-slate-900">{cat.titulo}</p>
                      <span className="text-xs text-slate-400 ml-auto whitespace-nowrap">{resumen[key].rows.length} UDN</span>
                    </div>
                    <p className={cx('text-lg font-semibold font-mono tabular-nums', cat.texto)}>{currencyFmt.format(resumen[key].monto)}</p>
                    <p className="text-xs text-slate-500 mt-1">{cat.detalle}</p>
                  </div>
                );
              })}
            </div>
          )}

          <ErrorBox message={error} />

          {sortedRows.length > 0 && semana && (
            <div>
              <h3 className="text-sm font-medium text-slate-900">Cartera por unidad de negocio</h3>
              <p className="text-xs text-slate-500 mt-0.5 mb-2">
                Del {dateFmtCorta(semana.PRIMER_DIA_OPERATIVO)} al {dateFmtCorta(semana.ULTIMO_DIA_OPERATIVO)} (días operativos) · {sortedRows.length} unidades
              </p>
              <TableWrap>
                <thead>
                  <tr><Th>UDN</Th><Th right>Cartera inicial</Th><Th right>Cartera final</Th><Th right>Variación neta</Th><Th>Estatus</Th></tr>
                </thead>
                <tbody>
                  {sortedRows.map((r) => {
                    const cat = CATEGORIAS[categoriaDe(r.DIAGNOSTICO)];
                    const Icon = cat.icon;
                    const v = Number(r.VARIACION_PESOS) || 0;
                    return (
                      <tr key={r.UDN} className="hover:bg-slate-50">
                        <Td className="font-semibold whitespace-nowrap">{r.UDN}</Td>
                        <Td right mono className="text-slate-500">{currencyFmt.format(Number(r.CARTERA_INICIO) || 0)}</Td>
                        <Td right mono className="font-semibold">{currencyFmt.format(Number(r.CARTERA_FIN) || 0)}</Td>
                        <Td right mono className={cx('font-semibold', colorMov(v))}>
                          {fraseMovimiento(v)}<span className="font-normal text-slate-400"> ({numberFmt2.format(Math.abs(Number(r.VARIACION_PORCENTUAL) || 0))}%)</span>
                        </Td>
                        <Td>
                          <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap', cat.badge)} title={r.DIAGNOSTICO}>
                            <Icon className="h-3 w-3" />{cat.titulo}
                          </span>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 font-semibold">
                    <Td>Total</Td>
                    <Td right mono>{currencyFmt.format(kpis?.carteraInicio ?? 0)}</Td>
                    <Td right mono>{currencyFmt.format(kpis?.carteraFin ?? 0)}</Td>
                    <Td right mono>{fraseMovimiento(kpis?.variacionPesos ?? 0)}<span className="font-normal text-slate-400"> ({numberFmt2.format(Math.abs(kpis?.variacionPorcentual ?? 0))}%)</span></Td>
                    <Td />
                  </tr>
                </tfoot>
              </TableWrap>
            </div>
          )}

          {data && data.length === 0 && !error && <Empty icon={<Wallet className="w-8 h-8" />} text="No se encontraron registros de cartera para esa semana." />}
        </>
      )}

      {vista === 'anual' && (
        <>
          <Panel title="Filtros de búsqueda" subtitle="Análisis anual de cartera">
            <form onSubmit={(e) => { e.preventDefault(); fetchAnual(); }} className="flex flex-col sm:flex-row gap-4 items-end">
              <Field label="Año">
                <input type="number" required min={2020} max={new Date().getFullYear()} className={inputCls} value={anio} onChange={(e) => setAnio(Number(e.target.value))} />
              </Field>
              <SubmitButton loading={loadingAnual}>{loadingAnual && progAnual ? `Consultando semana ${progAnual.actual}/${progAnual.total}…` : 'Consultar año'}</SubmitButton>
            </form>
          </Panel>

          {insightAnual && <InsightBox text={insightAnual} note="Nota: el sistema solo guarda historial de cartera desde hace unas semanas; las semanas sin registro no aparecen en la gráfica, no significa que no hubo actividad." />}
          <ErrorBox message={errorAnual} />

          {dataAnual && dataAnual.length > 0 && (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-medium text-slate-900">Tendencia semanal — {anio}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">{dataAnual.length} semanas con datos</p>
                </div>
                <button type="button" onClick={() => setVerTabla((v) => !v)} className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-900 hover:underline cursor-pointer">
                  <TrendingUp className="h-3.5 w-3.5" />{verTabla ? 'Ver gráfica' : 'Ver tabla'}
                </button>
              </div>
              {verTabla ? <TablaSemanas rows={dataAnual} /> : <div className="bg-white rounded-3xl border border-slate-200 p-4"><GraficaAnual data={dataAnual} /></div>}
            </div>
          )}

          {dataAnual && dataAnual.length === 0 && !errorAnual && <Empty icon={<TrendingUp className="w-8 h-8" />} text={`No hay datos de cartera guardados para ${anio} todavía.`} />}
        </>
      )}

      {vista === 'mes' && (
        <>
          <Panel title="Filtros de búsqueda" subtitle="Cartera por mes">
            <form onSubmit={(e) => { e.preventDefault(); fetchMes(); }} className="flex flex-col sm:flex-row gap-4 items-end">
              <Field label="Mes">
                <input type="month" required className={inputCls} value={mes} onChange={(e) => setMes(e.target.value)} />
              </Field>
              <SubmitButton loading={loadingMes}>{loadingMes && progMes ? `Consultando semana ${progMes.actual}/${progMes.total}…` : 'Consultar mes'}</SubmitButton>
            </form>
          </Panel>

          <ErrorBox message={errorMes} />

          {dataMes && dataMes.length > 0 && (
            <div>
              <h3 className="text-sm font-medium text-slate-900">Semanas del mes</h3>
              <p className="text-xs text-slate-500 mt-0.5 mb-2">{dataMes.length} semanas con datos</p>
              <TablaSemanas
                rows={dataMes}
                footer={resumenMes ? { label: 'Total del mes', carteraInicio: resumenMes.carteraInicio, carteraFin: resumenMes.carteraFin, neto: resumenMes.neto } : undefined}
              />
            </div>
          )}

          {dataMes && dataMes.length === 0 && !errorMes && <Empty icon={<Wallet className="w-8 h-8" />} text="No hay datos de cartera guardados para ese mes todavía." />}
        </>
      )}
    </div>
  );
};
