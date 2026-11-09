'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Building2, X, Plus, Trash2, Tag, ListChecks, Check, CheckCircle2 } from 'lucide-react';
import { Empresa, SupplierOption, SupplierWhitelistEntry } from '@/hooks/useReconciliation';

interface SupplierWhitelistModalProps {
  isOpen: boolean;
  onClose: () => void;
  empresa: Empresa;
  currentList: SupplierWhitelistEntry[];
  availableSuppliers: SupplierOption[];
  onSave: (empresa: Empresa, entries: SupplierWhitelistEntry[]) => void;
}

const keyOf = (e: { rfc?: string; nombre?: string }) => (e.rfc || e.nombre || '').toUpperCase().trim();

export const SupplierWhitelistModal: React.FC<SupplierWhitelistModalProps> = ({
  isOpen,
  onClose,
  empresa,
  currentList,
  availableSuppliers,
  onSave,
}) => {
  // Universo de opciones a mostrar: todos los proveedores detectados + los que ya estén
  // guardados en la lista aunque ya no se detecten en los archivos cargados actualmente.
  const [manualExtras, setManualExtras] = useState<SupplierWhitelistEntry[]>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [manualNombre, setManualNombre] = useState('');
  const [manualRfc, setManualRfc] = useState('');
  const [savedFlash, setSavedFlash] = useState(false);

  // Reinicia la selección visible cada vez que se abre el modal (o cambia de empresa) para
  // que siempre refleje lo realmente guardado, no un estado a medio editar de la vez anterior.
  useEffect(() => {
    if (!isOpen) return;
    setChecked(new Set(currentList.map(keyOf)));
    setManualExtras(currentList.filter((c) => !availableSuppliers.some((a) => keyOf(a) === keyOf(c))));
    setSavedFlash(false);
    setManualNombre('');
    setManualRfc('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, empresa]);

  const allOptions = useMemo(() => {
    const map = new Map<string, SupplierWhitelistEntry & { count?: number }>();
    for (const a of availableSuppliers) {
      map.set(keyOf(a), { nombre: a.nombre, rfc: a.rfc || '', count: a.count });
    }
    for (const m of manualExtras) {
      const k = keyOf(m);
      if (!map.has(k)) map.set(k, m);
    }
    return Array.from(map.entries()).map(([key, v]) => ({ key, ...v }));
  }, [availableSuppliers, manualExtras]);

  if (!isOpen) return null;

  const empresaColor = empresa === 'PARAL' ? 'bg-blue-900' : 'bg-amber-600';

  const toggle = (key: string) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleAddManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualNombre.trim() && !manualRfc.trim()) return;
    const entry: SupplierWhitelistEntry = { nombre: manualNombre.trim() || manualRfc.trim(), rfc: manualRfc.trim().toUpperCase() };
    const key = keyOf(entry);
    if (!allOptions.some((o) => o.key === key)) {
      setManualExtras((prev) => [...prev, entry]);
    }
    setChecked((prev) => new Set(prev).add(key));
    setManualNombre('');
    setManualRfc('');
  };

  const handleSave = () => {
    const entries = allOptions.filter((o) => checked.has(o.key)).map((o) => ({ nombre: o.nombre, rfc: o.rfc }));
    onSave(empresa, entries);
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1800);
  };

  const selectAll = () => setChecked(new Set(allOptions.map((o) => o.key)));
  const selectNone = () => setChecked(new Set());

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="relative w-[95vw] sm:w-full max-w-2xl bg-white border border-slate-300 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Modal */}
        <div className={`flex items-center justify-between px-6 py-4 border-b border-slate-200 ${empresaColor} text-white`}>
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-white/15 border border-white/20">
              <ListChecks className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">
                Proveedores a Cruzar — {empresa}
              </h3>
              <p className="text-xs text-white/80">
                Marca las casillas de los proveedores que quieres conciliar y da clic en Guardar.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex flex-col gap-4 text-xs text-slate-700">

          {checked.size === 0 && (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 text-slate-600">
              📋 Sin ninguna casilla marcada, se cruzarán <strong>todos</strong> los proveedores detectados (sin restricción). Marca casillas abajo para restringir el cruce solo a esos proveedores.
            </div>
          )}

          {/* Agregar manual (Nombre + RFC) — para proveedores que aún no se detectan en los archivos */}
          <form onSubmit={handleAddManual} className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2">
            <label className="block text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              <Tag className="w-4 h-4 text-slate-600" />
              Agregar proveedor manualmente (Nombre / RFC)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={manualNombre}
                onChange={(e) => setManualNombre(e.target.value)}
                placeholder="Nombre / Razón Social"
                className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900"
              />
              <input
                type="text"
                value={manualRfc}
                onChange={(e) => setManualRfc(e.target.value.toUpperCase())}
                placeholder="RFC (ej: PBE900712TV4)"
                className="sm:w-48 px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono font-semibold uppercase text-slate-900"
              />
              <button
                type="submit"
                disabled={!manualNombre.trim() && !manualRfc.trim()}
                className="px-3 py-2 rounded-xl bg-blue-900 hover:bg-blue-950 disabled:bg-slate-200 disabled:text-slate-400 text-white font-medium text-xs cursor-pointer disabled:cursor-not-allowed flex items-center gap-1 justify-center"
              >
                <Plus className="w-3.5 h-3.5" />
                Agregar y marcar
              </button>
            </div>
          </form>

          {/* Lista de casillas */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 text-xs flex items-center gap-2">
                <Building2 className="w-4 h-4 text-slate-600" />
                Proveedores detectados ({allOptions.length}) — {checked.size} marcado{checked.size !== 1 ? 's' : ''}
              </span>
              <div className="flex items-center gap-3">
                <button onClick={selectAll} className="text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer">
                  Marcar todos
                </button>
                <button onClick={selectNone} className="text-[11px] font-medium text-rose-600 hover:text-rose-800 cursor-pointer flex items-center gap-1">
                  <Trash2 className="w-3 h-3" />
                  Desmarcar todos
                </button>
              </div>
            </div>

            {allOptions.length === 0 ? (
              <div className="text-slate-400 text-xs italic px-1">
                Aún no hay proveedores detectados. Carga primero los archivos de SAT / FROG en el Paso 1 y Paso 3.
              </div>
            ) : (
              <div className="flex flex-col gap-1 max-h-72 overflow-y-auto border border-slate-200 rounded-2xl p-2">
                {allOptions.map((opt) => {
                  const isChecked = checked.has(opt.key);
                  return (
                    <label
                      key={opt.key}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl cursor-pointer transition-colors ${
                        isChecked ? 'bg-emerald-50 border border-emerald-200' : 'bg-white border border-slate-100 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggle(opt.key)}
                          className="w-4 h-4 accent-emerald-600 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 text-xs truncate">{opt.nombre || 'Sin nombre'}</div>
                          <div className="text-[10px] text-slate-500 font-mono">{opt.rfc || 'Sin RFC'}</div>
                        </div>
                      </div>
                      {typeof opt.count === 'number' && (
                        <span className="text-[10px] text-slate-400 font-semibold shrink-0">{opt.count} reg.</span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-xs transition-colors cursor-pointer"
          >
            Cancelar
          </button>

          <button
            onClick={handleSave}
            className="px-5 py-2 rounded-xl bg-blue-900 hover:bg-blue-950 text-white font-medium text-xs transition-all shadow-xs cursor-pointer flex items-center gap-1.5"
          >
            {savedFlash ? (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>¡Guardado!</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4" />
                <span>Guardar Selección ({checked.size})</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
