'use client';

import React from 'react';
import { CuadreFuente, CuadreFuentes as CuadreFuentesData } from '@/types/reconciliation';
import { Scale, ShieldCheck, Check } from 'lucide-react';
import type { EstrictoInfo } from '@/lib/reconciliation';

const money = (n: number) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n);

const Fuente: React.FC<{ nombre: string; logo?: string; datos: CuadreFuente | null; vacio?: string }> = ({ nombre, logo, datos, vacio }) => (
  <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
    <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
      {logo && <img src={logo} alt="" className="h-4 object-contain" />}
      {nombre}
    </div>
    {datos ? (
      <>
        <div className="mt-1 text-xl font-semibold text-slate-900">{money(datos.neto)}</div>
        <div className="mt-1 text-[11px] text-slate-500 font-normal leading-snug">
          {datos.facturas} facturas {money(datos.montoFacturas)}
          {datos.ncCount > 0 && <> · {datos.ncCount} NC <span className="text-rose-600">−{money(datos.montoNC)}</span></>}
        </div>
      </>
    ) : (
      <div className="mt-2 text-xs text-slate-400 font-normal">{vacio}</div>
    )}
  </div>
);

const Dif: React.FC<{ etiqueta: string; valor: number }> = ({ etiqueta, valor }) => {
  const ok = Math.abs(valor) < 0.5;
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-[11px] text-slate-500 font-normal">{etiqueta}</span>
      <span className={`text-sm font-semibold ${ok ? 'text-emerald-700' : 'text-rose-700'}`}>{ok ? '$0.00 ✓' : money(valor)}</span>
    </div>
  );
};

/** Primer vistazo de la conciliación: neto (facturas − notas de crédito) de cada fuente y su diferencia. */
interface CuadreFuentesProps {
  cuadre: CuadreFuentesData;
  hayCompaq: boolean; // se cargó el auxiliar de CONPAQ (necesario para el modo estricto)
  modoEstricto: boolean;
  onToggleEstricto: (activo: boolean) => void;
  estrictoInfo: EstrictoInfo | null;
  onToggleProveedor: (clave: string) => void;
  onToggleTodosProveedores: (activar: boolean) => void;
}

export const CuadreFuentes: React.FC<CuadreFuentesProps> = ({ cuadre, hayCompaq, modoEstricto, onToggleEstricto, estrictoInfo, onToggleProveedor, onToggleTodosProveedores }) => {

  return (
    <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 shadow-2xs">
      <div className="flex items-center gap-2 mb-3">
        <Scale className="w-4 h-4 text-blue-900" />
        <h3 className="text-sm font-medium text-slate-900">Cuadre por fuente</h3>
        <span className="text-[11px] text-slate-400 font-normal" title="Mercancía: facturas menos notas de crédito. Los proveedores de servicio y los envases automáticos (JJ) no entran.">
          neto de notas de crédito · solo mercancía
        </span>

        <button
          onClick={() => onToggleEstricto(!modoEstricto)}
          disabled={!hayCompaq}
          role="switch"
          aria-checked={modoEstricto}
          title={
            hayCompaq
              ? 'Cruza únicamente los proveedores que existen en SAT, FROG y CONPAQ. Los demás se dejan fuera de este cuadre.'
              : 'Carga el auxiliar de CONPAQ para poder usar el modo estricto.'
          }
          className={`ml-auto inline-flex items-center gap-2 px-2.5 py-1 rounded-xl border text-xs font-medium transition-all ${
            !hayCompaq
              ? 'opacity-40 cursor-not-allowed border-slate-200 text-slate-500'
              : modoEstricto
              ? 'bg-blue-900 text-white border-blue-900 cursor-pointer'
              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 cursor-pointer'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          Solo proveedores en las 3 fuentes
        </button>
      </div>

      {modoEstricto && estrictoInfo && (
        <div className="mb-3 text-[11px] text-blue-900 bg-blue-50 border border-blue-200 rounded-xl px-3 py-2 font-normal">
          <strong>Modo estricto:</strong> se cruzan {estrictoInfo.incluidos} proveedor(es) que existen en SAT, FROG y CONPAQ.
          {estrictoInfo.excluidos.length > 0 && (
            <>
              {' '}Quedan fuera {estrictoInfo.excluidos.length} que no están en las tres
              <span className="text-blue-700" title={estrictoInfo.excluidos.join('\n')}> (pasa el cursor para ver cuáles)</span>.
            </>
          )}
          {' '}El resumen fiscal de abajo sigue contando todo el SAT.
        </div>
      )}

      {modoEstricto && estrictoInfo && estrictoInfo.proveedores.length > 0 && (
        <div className="mb-3">
          <div className="flex items-center gap-2 mb-1.5 text-[11px] text-slate-500">
            <span className="font-medium text-slate-700">Proveedores en el cuadre</span>
            <span>marca o desmarca para ver cómo cambia</span>
            <button onClick={() => onToggleTodosProveedores(true)} className="ml-auto text-blue-900 font-medium hover:underline cursor-pointer">Todos</button>
            <button onClick={() => onToggleTodosProveedores(false)} className="text-blue-900 font-medium hover:underline cursor-pointer">Ninguno</button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {estrictoInfo.proveedores.map((p) => (
              <button
                key={p.clave}
                onClick={() => onToggleProveedor(p.clave)}
                aria-pressed={p.activo}
                title={`${p.nombre} · ${p.docs} documento(s) en el SAT · neto ${money(p.neto)}`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer transition-all ${
                  p.activo ? 'bg-blue-50 border-blue-300 text-blue-950' : 'bg-white border-slate-200 text-slate-400 line-through'
                }`}
              >
                <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${p.activo ? 'bg-blue-900 border-blue-900' : 'border-slate-300'}`}>
                  {p.activo && <Check className="w-2.5 h-2.5 text-white" />}
                </span>
                <span className="max-w-[200px] truncate">{p.nombre}</span>
                <span className="text-[10px] text-slate-400 tabular-nums">{p.docs}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Fuente nombre="SAT" logo="/logos/sat.png" datos={cuadre.sat} />
        <Fuente nombre="FROG" logo="/logos/frog.png" datos={cuadre.frog} />
        <Fuente nombre="CONPAQ" datos={hayCompaq ? cuadre.compaq : null} vacio="No cargaste el auxiliar de CONPAQ." />

        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 flex flex-col justify-center gap-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Diferencia</div>
          <Dif etiqueta="SAT − FROG" valor={Number((cuadre.sat.neto - cuadre.frog.neto).toFixed(2))} />
          {hayCompaq && <Dif etiqueta="SAT − CONPAQ" valor={Number((cuadre.sat.neto - cuadre.compaq.neto).toFixed(2))} />}
        </div>
      </div>
    </div>
  );
};
