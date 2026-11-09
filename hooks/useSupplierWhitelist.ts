'use client';

import { useState, useEffect } from 'react';
import { Empresa } from './useReconciliation';

export interface SupplierWhitelistEntry {
  nombre: string;
  rfc: string;
}

type WhitelistByEmpresa = Record<Empresa, SupplierWhitelistEntry[]>;

const STORAGE_KEY = 'paral_supplier_whitelist_v1';
const EMPTY_WHITELIST: WhitelistByEmpresa = { PARAL: [], DCMV: [] };

const entryKey = (entry: { rfc?: string; nombre?: string }) =>
  (entry.rfc || entry.nombre || '').toUpperCase().trim();

/**
 * Lista de proveedores a cruzar por empresa (PARAL / DCMV). Cada empresa tiene proveedores
 * distintos, así que la conciliación solo debe amarrar los que el usuario configure aquí;
 * si la lista de una empresa está vacía, no se restringe (se cruzan todos los detectados).
 */
export function useSupplierWhitelist() {
  const [whitelist, setWhitelist] = useState<WhitelistByEmpresa>(EMPTY_WHITELIST);
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          setWhitelist({
            PARAL: Array.isArray(parsed.PARAL) ? parsed.PARAL : [],
            DCMV: Array.isArray(parsed.DCMV) ? parsed.DCMV : [],
          });
        } catch (e) {
          console.error('Error al cargar proveedores configurados por empresa:', e);
        }
      }
    }
  }, []);

  // Actualización funcional (parte del `prev` que entrega React, no del closure) para que dos
  // llamadas seguidas (ej. agregar y luego otra acción) nunca se pisen con un estado viejo.
  const persist = (updater: (prev: WhitelistByEmpresa) => WhitelistByEmpresa) => {
    setWhitelist((prev) => {
      const updated = updater(prev);
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      }
      return updated;
    });
  };

  const addSupplier = (empresa: Empresa, entry: SupplierWhitelistEntry) => {
    const key = entryKey(entry);
    if (!key) return;

    persist((prev) => {
      const current = prev[empresa] || [];
      if (current.some((e) => entryKey(e) === key)) return prev;
      return { ...prev, [empresa]: [...current, entry] };
    });
  };

  const removeSupplier = (empresa: Empresa, rfcOrNombre: string) => {
    const key = rfcOrNombre.toUpperCase().trim();
    persist((prev) => ({ ...prev, [empresa]: (prev[empresa] || []).filter((e) => entryKey(e) !== key) }));
  };

  const clearWhitelist = (empresa: Empresa) => {
    persist((prev) => ({ ...prev, [empresa]: [] }));
  };

  // Reemplaza toda la lista de una empresa en una sola escritura (usado por el selector de
  // casillas): más predecible que ir agregando de uno en uno y deja claro cuándo se guardó.
  const setWhitelistForEmpresa = (empresa: Empresa, entries: SupplierWhitelistEntry[]) => {
    persist((prev) => ({ ...prev, [empresa]: entries }));
  };

  return {
    whitelist,
    isMounted,
    addSupplier,
    removeSupplier,
    clearWhitelist,
    setWhitelistForEmpresa,
  };
}
