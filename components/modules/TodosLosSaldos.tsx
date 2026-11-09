'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Loader2, RefreshCw, Search } from 'lucide-react';
import * as XLSX from 'xlsx';
import { consultarClientes, ClienteResumen, Empresa } from '@/lib/frog-client';
import { compactCurrencyFmt, currencyFmt, numberFmt } from '@/lib/format';
import { MONEY_FMT } from '@/lib/excel-utils';
import { Chip, Empty, ErrorBox, TableWrap, Td, Th, cx } from './ui';

type Orden = 'neto' | 'vencido' | 'nombre';
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const TodosLosSaldos: React.FC<{ empresa: Empresa; onElegirCliente: (c: ClienteResumen) => void }> = ({ empresa, onElegirCliente }) => {
  const [catalogo, setCatalogo] = useState<ClienteResumen[] | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<string[] | null>(null); // null = todos los años
  const [soloVencido, setSoloVencido] = useState(false);
  const [q, setQ] = useState('');
  const [orden, setOrden] = useState<Orden>('neto');

  const cargar = useCallback(async (refresh = false) => {
    setCargando(true);
    setError(null);
    try {
      setCatalogo((await consultarClientes(empresa, refresh)).data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error desconocido');
    } finally {
      setCargando(false);
    }
  }, [empresa]);

  useEffect(() => { cargar(); }, [cargar]);

  // Total adeudado por año de emisión (facturas menos notas de crédito de ese año).
  const porAnio = useMemo(() => {
    const m = new Map<string, { f: number; n: number; v: number }>();
    for (const c of catalogo ?? []) {
      for (const [y, x] of Object.entries(c.anios)) {
        const t = m.get(y) ?? { f: 0, n: 0, v: 0 };
        t.f += x.f; t.n += x.n; t.v += x.v;
        m.set(y, t);
      }
    }
    return [...m.entries()].filter(([, t]) => t.f > 0.005).sort(([a], [b]) => a.localeCompare(b)).map(([anio, t]) => ({ anio, ...t }));
  }, [catalogo]);

  const anios = useMemo(() => porAnio.map((x) => x.anio), [porAnio]);
  const activos = seleccion ?? anios;
  const todosActivos = activos.length === anios.length;

  const alternar = (y: string) => {
    const base = seleccion ?? anios;
    const sig = base.includes(y) ? base.filter((a) => a !== y) : [...base, y];
    setSeleccion(sig.length === anios.length ? null : sig);
  };

  const filas = useMemo(() => {
    const t = norm(q).split(/\s+/).filter(Boolean);
    return (catalogo ?? [])
      .map((c) => {
        const porA = activos.map((y) => c.anios[y] ?? { f: 0, n: 0, v: 0 });
        const f = porA.reduce((s, x) => s + x.f, 0);
        const n = porA.reduce((s, x) => s + x.n, 0);
        const v = porA.reduce((s, x) => s + x.v, 0);
        return { c, porA, f, n, v, neto: f - n };
      })
      .filter((r) => r.f > 0.005)
      .filter((r) => !soloVencido || r.v > 0.005)
      .filter((r) => { const x = `${norm(r.c.nombre)} ${r.c.codigo}`; return t.every((k) => x.includes(k)); })
      .sort((a, b) => (orden === 'nombre' ? a.c.nombre.localeCompare(b.c.nombre) : orden === 'vencido' ? b.v - a.v : b.neto - a.neto));
  }, [catalogo, activos, soloVencido, q, orden]);

  const tot = useMemo(() => ({
    f: filas.reduce((s, r) => s + r.f, 0),
    n: filas.reduce((s, r) => s + r.n, 0),
    v: filas.reduce((s, r) => s + r.v, 0),
    porA: activos.map((_, i) => filas.reduce((s, r) => s + r.porA[i].f, 0)),
  }), [filas, activos]);

  const exportar = () => {
    const enc = ['Código', 'Cliente', ...activos.map((y) => `Facturas ${y}`), 'Facturas', 'Notas de crédito', 'Saldo neto', 'Cartera vencida'];
    const rows = filas.map((r) => [r.c.codigo, r.c.nombre, ...r.porA.map((x) => x.f), r.f, r.n, r.neto, r.v]);
    const ws = XLSX.utils.aoa_to_sheet([enc, ...rows, ['', 'TOTAL', ...tot.porA, tot.f, tot.n, tot.f - tot.n, tot.v]]);
    for (let r = 1; r <= rows.length + 1; r++) for (let c = 2; c < enc.length; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell) cell.z = MONEY_FMT;
    }
    ws['!cols'] = [{ wch: 10 }, { wch: 42 }, ...enc.slice(2).map(() => ({ wch: 16 }))];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Saldos clientes');
    XLSX.writeFile(wb, `Saldos_Clientes_${empresa}_${(todosActivos ? 'todos' : activos.join('-'))}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  if (cargando && !catalogo) return <p className="text-center text-sm text-slate-500 py-10"><Loader2 className="inline w-4 h-4 animate-spin mr-2" />Cargando saldos de {empresa} (la primera vez tarda unos segundos)…</p>;
  if (error) return <ErrorBox message={error} />;
  if (!catalogo) return null;

  const maxAnio = Math.max(...porAnio.map((x) => x.f), 1);

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-3xl bg-blue-900 p-5 text-white">
        <p className="text-[11px] font-medium uppercase tracking-widest text-brand-orange mb-2">Cuentas por cobrar · consolidado · {empresa}</p>
        <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
          <div><p className="text-xs text-white/50 mb-0.5">Saldo por cobrar neto</p><p className="font-mono tabular-nums text-3xl font-semibold">{currencyFmt.format(Math.max(tot.f - tot.n, 0))}</p></div>
          <div><p className="text-xs text-white/50 mb-0.5">Facturas</p><p className="font-mono tabular-nums text-base text-white/85">{currencyFmt.format(tot.f)}</p></div>
          <div><p className="text-xs text-white/50 mb-0.5">Notas de crédito</p><p className="font-mono tabular-nums text-base text-emerald-300">{currencyFmt.format(tot.n)}</p></div>
          <div><p className="text-xs text-white/50 mb-0.5">Cartera vencida</p><p className="font-mono tabular-nums text-base text-brand-orange">{currencyFmt.format(tot.v)}</p></div>
          <div><p className="text-xs text-white/50 mb-0.5">Clientes</p><p className="font-mono tabular-nums text-base text-white/85">{numberFmt.format(filas.length)}</p></div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-3xl p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-medium text-slate-900">Cartera por año de emisión</h3>
            <p className="text-xs text-slate-500 mt-0.5">Selecciona los ejercicios a analizar; el consolidado se recalcula.</p>
          </div>
          <div className="flex gap-3 text-xs font-medium text-blue-900">
            <button onClick={() => setSeleccion(null)} className="hover:underline cursor-pointer">Todos</button>
            <button onClick={() => setSeleccion([])} className="hover:underline cursor-pointer">Ninguno</button>
          </div>
        </div>
        <div className="mt-4 space-y-1.5">
          {porAnio.map((x) => {
            const on = activos.includes(x.anio);
            return (
              <button key={x.anio} onClick={() => alternar(x.anio)} className={cx('w-full flex items-center gap-3 rounded-xl px-2 py-1 text-left cursor-pointer hover:bg-slate-50', !on && 'opacity-40')} aria-pressed={on}>
                <span className="w-10 font-mono text-xs font-semibold text-slate-700">{x.anio}</span>
                <span className="relative flex-1 h-2 rounded-full bg-slate-100">
                  <span className="absolute inset-y-0 left-0 rounded-full bg-blue-700" style={{ width: `${(x.f / maxAnio) * 100}%` }} />
                </span>
                <span className="w-24 text-right font-mono text-xs tabular-nums text-slate-700">{compactCurrencyFmt.format(x.f)}</span>
                <span className="w-24 text-right font-mono text-[11px] tabular-nums text-red-600">{x.v > 0 ? `${compactCurrencyFmt.format(x.v)} vencida` : ''}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-full px-4 py-2 flex-1 min-w-56 max-w-md">
          <Search className="w-4 h-4 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrar por razón social o código" className="flex-1 bg-transparent text-sm focus:outline-none placeholder:text-slate-400" />
        </div>
        <Chip active={soloVencido} onClick={() => setSoloVencido((v) => !v)}>Solo cartera vencida</Chip>
        <label className="flex items-center gap-2 text-xs text-slate-500">
          Ordenar por
          <select value={orden} onChange={(e) => setOrden(e.target.value as Orden)} className="rounded-xl border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700">
            <option value="neto">Mayor saldo por cobrar</option>
            <option value="vencido">Mayor cartera vencida</option>
            <option value="nombre">Nombre</option>
          </select>
        </label>
        <div className="ml-auto flex items-center gap-2">
          <button onClick={() => cargar(true)} disabled={cargando} className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-900 hover:underline cursor-pointer disabled:opacity-50">
            <RefreshCw className={cx('w-3.5 h-3.5', cargando && 'animate-spin')} />Actualizar
          </button>
          <button onClick={exportar} disabled={!filas.length} className="inline-flex items-center gap-2 rounded-xl bg-blue-900 hover:bg-blue-950 disabled:opacity-50 px-4 py-2 text-xs font-medium text-white cursor-pointer">
            <Download className="w-4 h-4" />Exportar a Excel
          </button>
        </div>
      </div>

      {filas.length === 0 ? (
        <Empty icon={<Search className="w-8 h-8" />} text="Ningún cliente coincide con los filtros." />
      ) : (
        <TableWrap maxH="max-h-[32rem]">
          <thead>
            <tr>
              <Th>Razón social</Th>
              {activos.map((y) => <Th key={y} right>{y}</Th>)}
              <Th right>Notas de crédito</Th>
              <Th right>Saldo neto</Th>
              <Th right>Cartera vencida</Th>
            </tr>
          </thead>
          <tbody>
            {filas.map((r) => (
              <tr key={r.c.codigo} onClick={() => onElegirCliente(r.c)} className="cursor-pointer hover:bg-slate-50" title="Ver detalle del cliente">
                <Td><span className="font-medium">{r.c.nombre}</span> <span className="text-[11px] text-slate-400">{r.c.codigo}</span></Td>
                {r.porA.map((x, i) => <Td key={activos[i]} right mono className={x.f > 0 ? 'text-slate-700' : 'text-slate-300'}>{x.f > 0 ? currencyFmt.format(x.f) : '–'}</Td>)}
                <Td right mono className={r.n > 0 ? 'text-emerald-700' : 'text-slate-300'}>{r.n > 0 ? `(${currencyFmt.format(r.n)})` : '–'}</Td>
                <Td right mono className="font-semibold">{currencyFmt.format(r.neto)}</Td>
                <Td right mono className={r.v > 0 ? 'text-red-600' : 'text-slate-300'}>{r.v > 0 ? currencyFmt.format(r.v) : '–'}</Td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-slate-50 font-semibold">
              <Td>Total ({filas.length} clientes)</Td>
              {tot.porA.map((v, i) => <Td key={activos[i]} right mono>{currencyFmt.format(v)}</Td>)}
              <Td right mono>({currencyFmt.format(tot.n)})</Td>
              <Td right mono>{currencyFmt.format(tot.f - tot.n)}</Td>
              <Td right mono>{currencyFmt.format(tot.v)}</Td>
            </tr>
          </tfoot>
        </TableWrap>
      )}
      <p className="text-xs text-slate-400">El año es el de emisión de la factura. Haz clic en un cliente para ver sus documentos y generar el aviso de cobro.</p>
    </div>
  );
};
