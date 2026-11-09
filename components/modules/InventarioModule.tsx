'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Boxes, Package } from 'lucide-react';
import { consultarConReintento, esperar, loadState, saveState, Fila } from '@/lib/frog-client';
import { currencyFmt, hoyISO, numberFmt, sumColumn, toApiDate } from '@/lib/format';
import { Banner, Chip, Empty, ErrorBox, Field, inputCls, Kpi, Panel, SubmitButton, TableWrap, Td, Th } from './ui';

const CACHE_KEY = 'financiero:inventario';

// El endpoint solo acepta una UDN por llamada; "Todas" consulta cada una y combina.
const UDNS = ['PDBJ', 'PDBO', 'PDCI', 'PDCO', 'PDHX', 'PDMA', 'PDOC', 'PDSC', 'PDTA', 'PDTG', 'PDTO', 'PDVF'];

// Solo almacenes de distribución (DISP); se excluyen ACT, MER/MR y PORT.
const esAlmacenDisp = (a: string) => a.toUpperCase().includes('DISP');
const unicos = (data: Fila[], key: string) => [...new Set(data.map((r) => r[key] as string).filter(Boolean))].sort();

interface Cache { udn: string; todasUdn: boolean; fechaInicial: string; selectedAlmacenes: string[]; selectedMarcas: string[]; data: Fila[] }

const ChipGroup: React.FC<{ label: string; items: string[]; selected: string[]; loading: boolean; all: boolean; onToggle: (v: string) => void; onAll: () => void }> = ({ label, items, selected, loading, all, onToggle, onAll }) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between">
      <span className="text-xs font-medium text-slate-600">{label} (selecciona uno o varios)</span>
      {items.length > 0 && (
        <button type="button" onClick={onAll} className="text-xs font-medium text-blue-900 hover:underline cursor-pointer">{all ? 'Quitar todos' : 'Seleccionar todos'}</button>
      )}
    </div>
    <div className="flex flex-wrap gap-1.5 rounded-2xl bg-slate-50 p-2.5 min-h-10">
      {items.length === 0 ? (
        <span className="text-xs text-slate-400 px-1 py-1">{loading ? 'Cargando…' : 'Sin opciones disponibles'}</span>
      ) : (
        items.map((v) => <Chip key={v} active={selected.includes(v)} onClick={() => onToggle(v)}>{v}</Chip>)
      )}
    </div>
  </div>
);

export const InventarioModule: React.FC = () => {
  const [udn, setUdn] = useState('PDTG');
  const [todasUdn, setTodasUdn] = useState(true);
  const [fechaInicial, setFechaInicial] = useState(hoyISO);
  const [selectedAlmacenes, setSelectedAlmacenes] = useState<string[]>([]);
  const [selectedMarcas, setSelectedMarcas] = useState<string[]>([]);
  const [data, setData] = useState<Fila[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progreso, setProgreso] = useState<{ actual: number; total: number } | null>(null);
  const hidratado = useRef(false);

  const consultar = async () => {
    setIsLoading(true);
    setError(null);
    setData(null);
    try {
      const udns = todasUdn ? UDNS : [udn];
      const registros: Fila[] = [];
      const fallidas: { udn: string; message: string }[] = [];
      // Secuencial: evita la colisión de sesión del ERP con peticiones simultáneas.
      for (const [i, u] of udns.entries()) {
        setProgreso({ actual: i + 1, total: udns.length });
        try {
          registros.push(...(await consultarConReintento('Inventario_702', { udn: u, fechaInicial: toApiDate(fechaInicial) })));
        } catch (e) {
          fallidas.push({ udn: u, message: e instanceof Error ? e.message : 'Error' });
        }
        if (i < udns.length - 1) await esperar(400);
      }
      setSelectedAlmacenes(unicos(registros, 'ALMACEN').filter(esAlmacenDisp));
      setSelectedMarcas(unicos(registros, 'MARCA'));
      setData(registros);
      if (fallidas.length) {
        setError(udns.length === 1 ? fallidas[0].message : `No se pudo consultar: ${fallidas.map((f) => f.udn).join(', ')}. Se muestran los demás almacenes.`);
      }
    } finally {
      setIsLoading(false);
      setProgreso(null);
    }
  };

  useEffect(() => {
    if (hidratado.current) return;
    hidratado.current = true;
    const c = loadState<Cache>(CACHE_KEY);
    if (c) {
      setUdn(c.udn); setTodasUdn(c.todasUdn); setFechaInicial(c.fechaInicial);
      setSelectedAlmacenes(c.selectedAlmacenes); setSelectedMarcas(c.selectedMarcas); setData(c.data);
    } else {
      consultar();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (data) saveState(CACHE_KEY, { udn, todasUdn, fechaInicial, selectedAlmacenes, selectedMarcas, data });
  }, [udn, todasUdn, fechaInicial, selectedAlmacenes, selectedMarcas, data]);

  const almacenes = useMemo(() => (data ? unicos(data, 'ALMACEN').filter(esAlmacenDisp) : []), [data]);
  const marcas = useMemo(() => (data ? unicos(data, 'MARCA') : []), [data]);
  const toggle = (set: React.Dispatch<React.SetStateAction<string[]>>, v: string) => set((p) => (p.includes(v) ? p.filter((x) => x !== v) : [...p, v]));

  const rows = useMemo(() => {
    if (!data) return [];
    return data
      .filter((r) => selectedAlmacenes.includes(r.ALMACEN) && selectedMarcas.includes(r.MARCA))
      .sort((a, b) => (Number(b.COSTOTOTAL) || 0) - (Number(a.COSTOTOTAL) || 0));
  }, [data, selectedAlmacenes, selectedMarcas]);

  const costoTotal = sumColumn(rows, 'COSTOTOTAL');
  const existenciaTotal = sumColumn(rows, 'INVPRO_EXISTENCIATOTAL');
  const todosAlm = almacenes.length > 0 && selectedAlmacenes.length === almacenes.length;
  const todasMar = marcas.length > 0 && selectedMarcas.length === marcas.length;

  return (
    <div className="flex flex-col gap-5">
      <Banner eyebrow="Inventario · Valor">
        {rows.length > 0 ? (
          <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
            <Kpi big label="Costo Total" value={currencyFmt.format(costoTotal)} />
            <Kpi label="Existencia Total" value={numberFmt.format(existenciaTotal)} />
            <Kpi label="SKUs" value={numberFmt.format(rows.length)} />
          </div>
        ) : (
          <>
            <h2 className="text-xl font-normal tracking-tight">Valor de Inventario</h2>
            <p className="text-white/60 mt-1 text-sm">Consulta el valor de inventario por UDN, fecha y almacén.</p>
          </>
        )}
      </Banner>

      <Panel title="Filtros de búsqueda" subtitle="Consulta de Inventario (FROG)">
        <form onSubmit={(e) => { e.preventDefault(); consultar(); }} className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-4 items-end">
            <Field label="UDN">
              <input className={inputCls} value={udn} disabled={todasUdn} required={!todasUdn} onChange={(e) => setUdn(e.target.value.toUpperCase())} />
              <span className="flex items-center gap-1.5 font-normal text-slate-500 cursor-pointer">
                <input type="checkbox" checked={todasUdn} onChange={(e) => setTodasUdn(e.target.checked)} className="accent-blue-900" /> Todas las UDN
              </span>
            </Field>
            <Field label="Fecha">
              <input type="date" required className={inputCls} value={fechaInicial} onChange={(e) => setFechaInicial(e.target.value)} />
            </Field>
            <SubmitButton loading={isLoading}>{isLoading && progreso ? `Consultando ${progreso.actual}/${progreso.total}…` : 'Consultar'}</SubmitButton>
          </div>

          <ChipGroup label="Almacenes de distribución · DISP" items={almacenes} selected={selectedAlmacenes} loading={isLoading}
            onToggle={(v) => toggle(setSelectedAlmacenes, v)} onAll={() => setSelectedAlmacenes(todosAlm ? [] : almacenes)} all={todosAlm} />
          <ChipGroup label="Marca" items={marcas} selected={selectedMarcas} loading={isLoading}
            onToggle={(v) => toggle(setSelectedMarcas, v)} onAll={() => setSelectedMarcas(todasMar ? [] : marcas)} all={todasMar} />
        </form>
      </Panel>

      <ErrorBox message={error} />

      {rows.length > 0 && (
        <div>
          <h3 className="text-sm font-medium text-slate-900 mb-2 flex items-center gap-1.5">
            <Package className="w-4 h-4" /> Detalle de inventario · {numberFmt.format(rows.length)} productos
          </h3>
          <TableWrap maxH="max-h-[600px]">
            <thead>
              <tr><Th>Almacén</Th><Th>Marca</Th><Th>SKU</Th><Th>Producto</Th><Th right>Existencia</Th><Th right>Costo Prom.</Th><Th right>Costo Total</Th></tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.ALMACEN}-${r.SKU}-${i}`} className="hover:bg-slate-50">
                  <Td className="whitespace-nowrap">{r.ALMACEN}</Td>
                  <Td className="whitespace-nowrap">{r.MARCA}</Td>
                  <Td mono className="whitespace-nowrap">{r.SKU}</Td>
                  <Td>{r.PRODUCTO}</Td>
                  <Td right mono>{numberFmt.format(Number(r.INVPRO_EXISTENCIATOTAL) || 0)}</Td>
                  <Td right mono className="text-slate-500">{currencyFmt.format(Number(r.INVPRO_COSTOPROM) || 0)}</Td>
                  <Td right mono className="font-semibold">{currencyFmt.format(Number(r.COSTOTOTAL) || 0)}</Td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 font-semibold">
                <Td colSpan={4}>Total</Td>
                <Td right mono>{numberFmt.format(existenciaTotal)}</Td>
                <Td />
                <Td right mono>{currencyFmt.format(costoTotal)}</Td>
              </tr>
            </tfoot>
          </TableWrap>
        </div>
      )}

      {data && rows.length === 0 && !error && (
        <Empty
          icon={<Boxes className="w-8 h-8" />}
          text={data.length > 0 && selectedAlmacenes.length === 0 ? 'Selecciona al menos un almacén.' : data.length > 0 && selectedMarcas.length === 0 ? 'Selecciona al menos una marca.' : 'No se encontraron registros para los filtros seleccionados.'}
        />
      )}
    </div>
  );
};
