'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Loader2, RefreshCw, Search } from 'lucide-react';
import * as XLSX from 'xlsx';
import { DocAbierto } from '@/lib/cartera-docs';
import { Cambios, registrarYComparar } from '@/lib/snapshot-cartera';
import { consultarClientes, ClienteResumen, Empresa } from '@/lib/frog-client';
import { currencyFmt, dateFmt, numberFmt } from '@/lib/format';
import { MONEY_FMT } from '@/lib/excel-utils';
import { Empty, ErrorBox, TableWrap, Td, Th, cx } from './ui';

const DAY = 24 * 60 * 60 * 1000;
const PAGINA = 100;
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const diasA = (iso: string, hoy: number) => Math.floor((hoy - new Date(`${iso}T00:00:00`).getTime()) / DAY);

type Filtro = 'todas' | 'vencidas' | 'sem' | 'mes';
type Orden = 'urgencia' | 'importe' | 'cliente';

interface Fila { d: DocAbierto; cliente: string; dias: number }

const estado = (dias: number) => {
  if (dias > 0) return { txt: `Venció hace ${dias} día${dias > 1 ? 's' : ''}`, cls: dias > 60 ? 'bg-red-100 text-red-800' : 'bg-red-50 text-red-700' };
  if (dias === 0) return { txt: 'Vence hoy', cls: 'bg-amber-50 text-amber-700' };
  const f = -dias;
  return { txt: `Vence en ${f} día${f > 1 ? 's' : ''}`, cls: f <= 7 ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700' };
};


const Movimiento: React.FC<{ cambios: Cambios | null; hayFotoPrevia: boolean; abonado: number; conAbono: number; nombre: (c: string) => string }> = ({ cambios, hayFotoPrevia, abonado, conAbono, nombre }) => (
  <div className="bg-white border border-slate-200 rounded-3xl p-5">
    <h3 className="text-sm font-medium text-slate-900">¿Ya están pagando?</h3>
    {abonado > 0.005 && (
      <p className="mt-1 text-xs text-slate-500">
        Las facturas que siguen abiertas ya recibieron <span className="font-medium text-emerald-700">{currencyFmt.format(abonado)}</span> en abonos ({conAbono} facturas con pago parcial).
      </p>
    )}
    {cambios ? (
      <>
        <p className="mt-3 text-xs text-slate-500">Desde la consulta del {dateFmt(cambios.desde)}:</p>
        <div className="mt-2 grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div><p className="text-[11px] text-slate-500">Se cobró o se aplicó</p><p className="font-mono tabular-nums text-lg font-semibold text-emerald-700">{currencyFmt.format(cambios.cobrado)}</p></div>
          <div><p className="text-[11px] text-slate-500">Facturas liquidadas</p><p className="font-mono tabular-nums text-sm">{numberFmt.format(cambios.liquidadas.n)} · {currencyFmt.format(cambios.liquidadas.monto)}</p></div>
          <div><p className="text-[11px] text-slate-500">Abonos nuevos</p><p className="font-mono tabular-nums text-sm">{numberFmt.format(cambios.abonos.n)} · {currencyFmt.format(cambios.abonos.monto)}</p></div>
          <div><p className="text-[11px] text-slate-500">Facturas nuevas emitidas</p><p className="font-mono tabular-nums text-sm text-slate-700">{numberFmt.format(cambios.nuevas.n)} · {currencyFmt.format(cambios.nuevas.monto)}</p></div>
        </div>
        {cambios.porCliente.length > 0 && (
          <p className="mt-3 text-xs text-slate-600">
            <span className="text-slate-500">Quienes más bajaron su saldo: </span>
            {cambios.porCliente.slice(0, 5).map((c) => `${nombre(c.codigo)} (${currencyFmt.format(c.monto)})`).join(' · ')}
          </p>
        )}
        <p className="mt-2 text-[11px] text-slate-400">&quot;Liquidada&quot; es una factura que ya no aparece con saldo: puede ser un pago o una nota de crédito aplicada. FROG no informa la fecha del pago.</p>
      </>
    ) : (
      !hayFotoPrevia && <p className="mt-3 text-xs text-slate-500">Hoy se guardó la primera foto de saldos. Desde tu próxima visita (otro día) aquí verás cuánto se cobró, qué facturas se liquidaron y quién abonó.</p>
    )}
  </div>
);

export const FacturasPorCobrar: React.FC<{ empresa: Empresa; onElegirCliente: (c: ClienteResumen) => void }> = ({ empresa, onElegirCliente }) => {
  const [clientes, setClientes] = useState<ClienteResumen[] | null>(null);
  const [docs, setDocs] = useState<DocAbierto[]>([]);
  const [cambios, setCambios] = useState<Cambios | null>(null);
  const [hayFotoPrevia, setHayFotoPrevia] = useState(true);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [unidad, setUnidad] = useState('');
  const [q, setQ] = useState('');
  const [orden, setOrden] = useState<Orden>('urgencia');
  const [limite, setLimite] = useState(PAGINA);

  const cargar = useCallback(async (refresh = false) => {
    setCargando(true);
    setError(null);
    try {
      const r = await consultarClientes(empresa, refresh);
      setClientes(r.data);
      setDocs(r.docs);
      const c = registrarYComparar(empresa, r.docs);
      setCambios(c);
      setHayFotoPrevia(c !== null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error desconocido');
    } finally {
      setCargando(false);
    }
  }, [empresa]);

  useEffect(() => { cargar(); }, [cargar]);

  const hoy = useMemo(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }, []);
  const porCodigo = useMemo(() => new Map((clientes ?? []).map((c) => [c.codigo, c])), [clientes]);
  const unidades = useMemo(() => [...new Set(docs.map((d) => d.u))].sort(), [docs]);

  // Solo facturas y refacturas: son lo que se cobra. Las notas de crédito se informan aparte.
  const base = useMemo<Fila[]>(
    () => docs
      .filter((d) => d.t !== 'NOTA_CREDITO' && (!unidad || d.u === unidad))
      .map((d) => ({ d, cliente: porCodigo.get(d.c)?.nombre ?? d.c, dias: diasA(d.ve, hoy) })),
    [docs, unidad, porCodigo, hoy],
  );

  const notasCredito = useMemo(() => docs.filter((d) => d.t === 'NOTA_CREDITO' && (!unidad || d.u === unidad)).reduce((s, d) => s + d.s, 0), [docs, unidad]);

  const suma = (f: (x: Fila) => boolean) => base.filter(f).reduce((s, x) => s + x.d.s, 0);
  const cuenta = (f: (x: Fila) => boolean) => base.filter(f).length;
  const resumen = useMemo(() => ({
    total: { m: suma(() => true), n: base.length, clientes: new Set(base.map((x) => x.d.c)).size },
    vencidas: { m: suma((x) => x.dias > 0), n: cuenta((x) => x.dias > 0) },
    sem: { m: suma((x) => x.dias <= 0 && x.dias >= -7), n: cuenta((x) => x.dias <= 0 && x.dias >= -7) },
    mes: { m: suma((x) => x.dias <= 0 && x.dias >= -30), n: cuenta((x) => x.dias <= 0 && x.dias >= -30) },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [base]);

  const filas = useMemo(() => {
    const t = norm(q).split(/\s+/).filter(Boolean);
    return base
      .filter((x) => (filtro === 'todas' ? true : filtro === 'vencidas' ? x.dias > 0 : filtro === 'sem' ? x.dias <= 0 && x.dias >= -7 : x.dias <= 0 && x.dias >= -30))
      .filter((x) => { const s = `${norm(x.cliente)} ${x.d.c} ${norm(x.d.ref)}`; return t.every((k) => s.includes(k)); })
      .sort((a, b) => (orden === 'importe' ? b.d.s - a.d.s : orden === 'cliente' ? a.cliente.localeCompare(b.cliente) : b.dias - a.dias));
  }, [base, filtro, q, orden]);

  const totalFiltrado = useMemo(() => filas.reduce((s, x) => s + x.d.s, 0), [filas]);
  const abonadoPendientes = useMemo(() => base.reduce((s, x) => s + Math.max(x.d.o - x.d.s, 0), 0), [base]);
  const conAbono = useMemo(() => base.filter((x) => x.d.o - x.d.s > 0.005).length, [base]);
  const nombreCliente = (codigo: string) => porCodigo.get(codigo)?.nombre ?? codigo;

  useEffect(() => { setLimite(PAGINA); }, [filtro, unidad, q, orden]);

  const exportar = () => {
    const enc = ['Estado', 'Folio', 'Tipo', 'Código cliente', 'Cliente', 'Unidad', 'Emisión', 'Vencimiento', 'Días de mora (negativo = por vencer)', 'Importe original', 'Ya abonado', 'Saldo pendiente'];
    const rows = filas.map((x) => [estado(x.dias).txt, x.d.ref, x.d.t === 'REFACTURA' ? 'Refactura' : 'Factura', x.d.c, x.cliente, x.d.u, dateFmt(x.d.em), dateFmt(x.d.ve), x.dias, x.d.o, Math.max(x.d.o - x.d.s, 0), x.d.s]);
    const ws = XLSX.utils.aoa_to_sheet([enc, ...rows, ['', '', '', '', 'TOTAL', '', '', '', '', '', '', totalFiltrado]]);
    for (let r = 1; r <= rows.length + 1; r++) for (const c of [9, 10, 11]) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell) cell.z = MONEY_FMT;
    }
    ws['!cols'] = [{ wch: 22 }, { wch: 14 }, { wch: 10 }, { wch: 12 }, { wch: 40 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 16 }, { wch: 16 }, { wch: 16 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Facturas por cobrar');
    XLSX.writeFile(wb, `Facturas_por_cobrar_${empresa}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  if (cargando && !clientes) return <p className="text-center text-sm text-slate-500 py-10"><Loader2 className="inline w-4 h-4 animate-spin mr-2" />Cargando las facturas de {empresa} (la primera vez tarda unos segundos)…</p>;
  if (error) return <ErrorBox message={error} />;
  if (!clientes) return null;

  const tarjetas: { id: Filtro; titulo: string; ayuda: string; m: number; n: number; tono: string }[] = [
    { id: 'todas', titulo: 'Nos deben en total', ayuda: `${numberFmt.format(resumen.total.n)} facturas de ${numberFmt.format(resumen.total.clientes)} clientes`, m: resumen.total.m, n: resumen.total.n, tono: 'text-slate-900' },
    { id: 'vencidas', titulo: 'Ya venció: hay que cobrar', ayuda: `${numberFmt.format(resumen.vencidas.n)} facturas con fecha pasada`, m: resumen.vencidas.m, n: resumen.vencidas.n, tono: 'text-red-700' },
    { id: 'sem', titulo: 'Vence en 7 días', ayuda: `${numberFmt.format(resumen.sem.n)} facturas por llegar a su fecha`, m: resumen.sem.m, n: resumen.sem.n, tono: 'text-amber-700' },
    { id: 'mes', titulo: 'Vence en 30 días', ayuda: `${numberFmt.format(resumen.mes.n)} facturas (incluye las de 7 días)`, m: resumen.mes.m, n: resumen.mes.n, tono: 'text-blue-900' },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-3xl bg-blue-900 p-5 text-white">
        <p className="text-[11px] font-medium uppercase tracking-widest text-brand-orange mb-2">Cuentas por cobrar · {empresa}</p>
        <h2 className="text-lg font-normal tracking-tight">Lo que le deben a la empresa, factura por factura</h2>
        <p className="text-xs text-white/60 mt-1">Toca una tarjeta para ver solo esas facturas. Toca una factura para ver todo lo del cliente.</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {tarjetas.map((t) => (
          <button
            key={t.id}
            onClick={() => setFiltro(t.id)}
            aria-pressed={filtro === t.id}
            className={cx('text-left bg-white rounded-3xl border p-4 cursor-pointer transition-all hover:border-blue-400', filtro === t.id ? 'border-blue-700 ring-2 ring-blue-100' : 'border-slate-200')}
          >
            <p className="text-xs font-medium text-slate-500">{t.titulo}</p>
            <p className={cx('mt-1 text-xl font-semibold font-mono tabular-nums', t.tono)}>{currencyFmt.format(t.m)}</p>
            <p className="mt-1 text-[11px] text-slate-400">{t.ayuda}</p>
          </button>
        ))}
      </div>

      {notasCredito > 0.005 && (
        <p className="text-xs text-slate-500 -mt-2">
          Aparte hay <span className="font-medium text-emerald-700">{currencyFmt.format(notasCredito)}</span> en notas de crédito por aplicar a favor de clientes. No están restadas de los montos de arriba.
        </p>
      )}

      <Movimiento cambios={cambios} hayFotoPrevia={hayFotoPrevia} abonado={abonadoPendientes} conAbono={conAbono} nombre={nombreCliente} />

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-full px-4 py-2 flex-1 min-w-56 max-w-md">
          <Search className="w-4 h-4 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por folio o cliente" className="flex-1 bg-transparent text-sm focus:outline-none placeholder:text-slate-400" />
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-500">
          Unidad
          <select value={unidad} onChange={(e) => setUnidad(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700">
            <option value="">Todas</option>
            {unidades.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-500">
          Ordenar
          <select value={orden} onChange={(e) => setOrden(e.target.value as Orden)} className="rounded-xl border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700">
            <option value="urgencia">Más urgentes primero</option>
            <option value="importe">Mayor importe</option>
            <option value="cliente">Cliente (A–Z)</option>
          </select>
        </label>
        <div className="ml-auto flex items-center gap-3">
          <button onClick={() => cargar(true)} disabled={cargando} className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-900 hover:underline cursor-pointer disabled:opacity-50">
            <RefreshCw className={cx('w-3.5 h-3.5', cargando && 'animate-spin')} />Actualizar
          </button>
          <button onClick={exportar} disabled={!filas.length} className="inline-flex items-center gap-2 rounded-xl bg-blue-900 hover:bg-blue-950 disabled:opacity-50 px-4 py-2 text-xs font-medium text-white cursor-pointer">
            <Download className="w-4 h-4" />Exportar a Excel
          </button>
        </div>
      </div>

      {filas.length === 0 ? (
        <Empty icon={<Search className="w-8 h-8" />} text="No hay facturas con esos filtros." />
      ) : (
        <>
          <TableWrap maxH="max-h-[34rem]">
            <thead>
              <tr><Th>Estado</Th><Th>Folio</Th><Th>Cliente</Th><Th>Unidad</Th><Th>Emitida</Th><Th>Vence</Th><Th right>Ya abonado</Th><Th right>Por cobrar</Th></tr>
            </thead>
            <tbody>
              {filas.slice(0, limite).map((x, i) => {
                const e = estado(x.dias);
                const cli = porCodigo.get(x.d.c);
                return (
                  <tr key={`${x.d.u}-${x.d.ref}-${i}`} onClick={() => cli && onElegirCliente(cli)} className="cursor-pointer hover:bg-slate-50" title="Ver todo lo del cliente">
                    <Td><span className={cx('inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap', e.cls)}>{e.txt}</span></Td>
                    <Td className="font-medium whitespace-nowrap">
                      {x.d.ref}
                      {x.d.t === 'REFACTURA' && <span className="ml-2 rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-700" title={x.d.origen ? `Sustituye a ${x.d.origen}` : 'Refactura'}>Refactura</span>}
                    </Td>
                    <Td><span className="font-medium">{x.cliente}</span> <span className="text-[11px] text-slate-400">{x.d.c}</span></Td>
                    <Td className="text-slate-500">{x.d.u}</Td>
                    <Td className="whitespace-nowrap text-slate-500">{dateFmt(x.d.em)}</Td>
                    <Td className="whitespace-nowrap text-slate-500">{dateFmt(x.d.ve)}</Td>
                    <Td right mono className={x.d.o - x.d.s > 0.005 ? 'text-emerald-700' : 'text-slate-300'} >{x.d.o - x.d.s > 0.005 ? currencyFmt.format(x.d.o - x.d.s) : '–'}</Td>
                    <Td right mono className="font-semibold">{currencyFmt.format(x.d.s)}</Td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 font-semibold">
                <Td colSpan={7}>Total de {numberFmt.format(filas.length)} factura{filas.length > 1 ? 's' : ''}</Td>
                <Td right mono>{currencyFmt.format(totalFiltrado)}</Td>
              </tr>
            </tfoot>
          </TableWrap>
          {filas.length > limite && (
            <button onClick={() => setLimite((l) => l + PAGINA)} className="self-center rounded-xl border border-slate-200 bg-white hover:bg-slate-100 px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer">
              Mostrar {Math.min(PAGINA, filas.length - limite)} más (faltan {numberFmt.format(filas.length - limite)})
            </button>
          )}
        </>
      )}
    </div>
  );
};
