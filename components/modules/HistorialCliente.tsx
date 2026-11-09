'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { referenciaCorta, tipoDe, TipoDoc } from '@/lib/cartera-docs';
import { Fila } from '@/lib/frog-client';
import { currencyFmt, dateFmt, numberFmt } from '@/lib/format';
import { Chip, Empty, TableWrap, Td, Th, cx } from './ui';

const PAGINA = 100;
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

type Estado = 'PENDIENTE' | 'ABONO' | 'PAGADA' | 'POR_APLICAR' | 'APLICADA';
const ESTADOS: Record<Estado, { txt: string; cls: string }> = {
  PENDIENTE: { txt: 'Pendiente', cls: 'bg-amber-50 text-amber-700' },
  ABONO: { txt: 'Abono parcial', cls: 'bg-blue-50 text-blue-800' },
  PAGADA: { txt: 'Pagada', cls: 'bg-emerald-50 text-emerald-700' },
  POR_APLICAR: { txt: 'Nota por aplicar', cls: 'bg-violet-50 text-violet-700' },
  APLICADA: { txt: 'Nota aplicada', cls: 'bg-slate-100 text-slate-600' },
};
const TIPOS: Record<TipoDoc, string> = { FACTURA: 'Factura', REFACTURA: 'Refactura', NOTA_CREDITO: 'Nota de crédito' };

interface Mov {
  folio: string; interna: string; tipo: TipoDoc; estado: Estado; unidad: string;
  emision: string; vence: string; importe: number; saldo: number; relacion: string | null; anio: string;
}

const aMovimiento = (f: Fila): Mov => {
  const tipo = tipoDe(f);
  const importe = Number(f.CXCSLD_VALORINI) || 0;
  const saldo = Math.abs(Number(f.CXCSLD_SALDO) || 0);
  const abierto = saldo > 0.005;
  const estado: Estado = tipo === 'NOTA_CREDITO'
    ? (abierto ? 'POR_APLICAR' : 'APLICADA')
    : !abierto ? 'PAGADA' : saldo < Math.abs(importe) - 0.005 ? 'ABONO' : 'PENDIENTE';
  const rel = f.FACDOC_REFERENCIANCR || f.FACDOC_REFERENCIADEV;
  return {
    folio: referenciaCorta(f.FACDOC_REFERENCIA || f.CXCSLD_REFERENCIA || ''),
    interna: f.CXCSLD_REFERENCIA || '',
    tipo, estado,
    unidad: f.SYSUDN_CODIGO_K,
    emision: (f.CXCSLD_FECHA || '').slice(0, 10),
    vence: (f.CXCSLD_FECHAVEN || '').slice(0, 10),
    importe, saldo, relacion: rel ? referenciaCorta(rel) : null,
    anio: (f.CXCSLD_FECHA || '').slice(0, 4),
  };
};

type FiltroEstado = 'todos' | 'abiertos' | 'cerrados';

export const HistorialCliente: React.FC<{ filas: Fila[] }> = ({ filas }) => {
  const [estado, setEstado] = useState<FiltroEstado>('todos');
  const [tipo, setTipo] = useState<'' | TipoDoc>('');
  const [anio, setAnio] = useState('');
  const [q, setQ] = useState('');
  const [limite, setLimite] = useState(PAGINA);

  const movs = useMemo(() => filas.map(aMovimiento).sort((a, b) => b.emision.localeCompare(a.emision)), [filas]);
  const anios = useMemo(() => [...new Set(movs.map((m) => m.anio))].filter(Boolean).sort().reverse(), [movs]);

  const visibles = useMemo(() => {
    const t = norm(q).split(/\s+/).filter(Boolean);
    return movs
      .filter((m) => (estado === 'todos' ? true : estado === 'abiertos' ? m.saldo > 0.005 : m.saldo <= 0.005))
      .filter((m) => !tipo || m.tipo === tipo)
      .filter((m) => !anio || m.anio === anio)
      .filter((m) => { const s = norm(`${m.folio} ${m.interna} ${m.relacion ?? ''}`); return t.every((k) => s.includes(k)); });
  }, [movs, estado, tipo, anio, q]);

  useEffect(() => { setLimite(PAGINA); }, [estado, tipo, anio, q]);

  return (
    <div>
      <h3 className="text-sm font-medium text-slate-900">Historial completo de movimientos</h3>
      <p className="text-xs text-slate-500 mt-0.5 mb-3">
        Todas las facturas y notas de crédito del cliente, incluidas las ya pagadas o aplicadas ({numberFmt.format(movs.length)} movimientos).
      </p>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Chip active={estado === 'todos'} onClick={() => setEstado('todos')}>Todos</Chip>
        <Chip active={estado === 'abiertos'} onClick={() => setEstado('abiertos')}>Con saldo</Chip>
        <Chip active={estado === 'cerrados'} onClick={() => setEstado('cerrados')}>Pagados / aplicados</Chip>
        <select value={tipo} onChange={(e) => setTipo(e.target.value as '' | TipoDoc)} className="rounded-xl border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700">
          <option value="">Todos los tipos</option>
          <option value="FACTURA">Facturas</option>
          <option value="REFACTURA">Refacturas</option>
          <option value="NOTA_CREDITO">Notas de crédito</option>
        </select>
        <select value={anio} onChange={(e) => setAnio(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700">
          <option value="">Todos los años</option>
          {anios.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-full px-3 py-1.5 flex-1 min-w-48 max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar folio, p. ej. BB-2942" className="flex-1 bg-transparent text-xs focus:outline-none placeholder:text-slate-400" />
        </div>
      </div>

      {visibles.length === 0 ? (
        <Empty icon={<Search className="w-8 h-8" />} text="Ningún movimiento coincide con los filtros." />
      ) : (
        <>
          <TableWrap maxH="max-h-[30rem]">
            <thead>
              <tr><Th>Folio</Th><Th>Tipo</Th><Th>Unidad</Th><Th>Emisión</Th><Th>Vence</Th><Th right>Importe</Th><Th right>Saldo</Th><Th>Estado</Th></tr>
            </thead>
            <tbody>
              {visibles.slice(0, limite).map((m, i) => (
                <tr key={`${m.interna}-${i}`} className="hover:bg-slate-50">
                  <Td className="whitespace-nowrap">
                    <span className="font-medium" title={m.interna}>{m.folio}</span>
                    {m.relacion && <span className="block text-[10px] text-slate-400">{m.tipo === 'REFACTURA' ? 'sustituye a' : 'relacionado con'} {m.relacion}</span>}
                  </Td>
                  <Td className="text-slate-600 whitespace-nowrap">{TIPOS[m.tipo]}</Td>
                  <Td className="text-slate-500">{m.unidad}</Td>
                  <Td className="whitespace-nowrap text-slate-500">{dateFmt(m.emision)}</Td>
                  <Td className="whitespace-nowrap text-slate-500">{dateFmt(m.vence)}</Td>
                  <Td right mono className={cx(m.importe < 0 && 'text-emerald-700')}>{currencyFmt.format(m.importe)}</Td>
                  <Td right mono className={m.saldo > 0.005 ? 'font-semibold' : 'text-slate-300'}>{currencyFmt.format(m.saldo)}</Td>
                  <Td><span className={cx('inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap', ESTADOS[m.estado].cls)}>{ESTADOS[m.estado].txt}</span></Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <p className="text-xs text-slate-400 mt-2">Mostrando {numberFmt.format(Math.min(limite, visibles.length))} de {numberFmt.format(visibles.length)}. Pasa el cursor sobre un folio para ver su referencia interna de FROG.</p>
          {visibles.length > limite && (
            <button onClick={() => setLimite((l) => l + PAGINA)} className="mt-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer">
              Mostrar más
            </button>
          )}
        </>
      )}
    </div>
  );
};
