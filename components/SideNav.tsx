'use client';

import React from 'react';
import { LayoutDashboard, TrendingUp, Wallet, Boxes, ShoppingCart, ShieldAlert, Gavel, Sparkles, type LucideIcon } from 'lucide-react';

export type ModuleId = 'resumen' | 'ingresos' | 'cartera' | 'inventario' | 'conciliacion' | 'auditoria_sat' | 'requerimientos' | 'amarres_ia';

const GRUPOS: { titulo: string; items: { id: ModuleId; label: string; Icon: LucideIcon }[] }[] = [
  {
    titulo: 'Finanzas',
    items: [
      { id: 'resumen', label: 'Resumen ejecutivo', Icon: LayoutDashboard },
      { id: 'ingresos', label: 'Ventas', Icon: TrendingUp },
      { id: 'cartera', label: 'Cuentas por cobrar', Icon: Wallet },
      { id: 'inventario', label: 'Inventario', Icon: Boxes },
    ],
  },
  {
    titulo: 'Fiscal',
    items: [
      { id: 'conciliacion', label: 'Compras SAT vs FROG', Icon: ShoppingCart },
      { id: 'auditoria_sat', label: 'Riesgo fiscal SAT', Icon: ShieldAlert },
      { id: 'requerimientos', label: 'Requerimientos SAT', Icon: Gavel },
    ],
  },
  {
    titulo: 'Asistente',
    items: [{ id: 'amarres_ia', label: 'Amarres IA', Icon: Sparkles }],
  },
];

export const MODULE_TITLES: Record<ModuleId, string> = {
  resumen: 'Resumen ejecutivo',
  ingresos: 'Ventas',
  cartera: 'Cuentas por cobrar',
  inventario: 'Inventario',
  conciliacion: 'Compras SAT vs FROG',
  auditoria_sat: 'Riesgo fiscal SAT: CFDI cancelados y proveedores 69-B',
  requerimientos: 'Requerimientos SAT',
  amarres_ia: 'Amarres IA',
};

export const SideNav: React.FC<{ active: ModuleId; onSelect: (id: ModuleId) => void }> = ({ active, onSelect }) => (
  <nav aria-label="Módulos" className="lg:w-56 lg:shrink-0 lg:sticky lg:top-20 lg:self-start">
    <div className="flex lg:flex-col gap-x-1 gap-y-4 overflow-x-auto lg:overflow-visible pb-1">
      {GRUPOS.map((g) => (
        <div key={g.titulo} className="flex lg:flex-col gap-1 lg:gap-0.5 shrink-0">
          <p className="hidden lg:block px-3 pb-1 text-[10px] font-medium uppercase tracking-widest text-slate-400">{g.titulo}</p>
          {g.items.map(({ id, label, Icon }) => (
            <button
              key={id}
              onClick={() => onSelect(id)}
              aria-current={active === id ? 'page' : undefined}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] whitespace-nowrap transition-colors cursor-pointer ${
                active === id ? 'bg-blue-900 text-white font-medium' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {label}
            </button>
          ))}
        </div>
      ))}
    </div>
  </nav>
);
