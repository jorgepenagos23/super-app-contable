'use client';

import React from 'react';
import { UserMenu } from './UserMenu';
import { ModuleId, MODULE_TITLES } from './SideNav';

interface NavbarProps {
  onRefreshERP?: () => void;
  isLoadingERP?: boolean;
  erpCount?: number;
  erpConnected?: boolean;
  onOpenUserManagement: () => void;
  activeModule?: ModuleId;
  onNavigateModule?: (module: ModuleId) => void;
  empresa?: 'PARAL' | 'DCMV';
  onChangeEmpresa?: (empresa: 'PARAL' | 'DCMV') => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  onOpenUserManagement,
  activeModule = 'resumen',
  onNavigateModule,
  empresa,
  onChangeEmpresa,
}) => {
  const getModuleTitle = () => MODULE_TITLES[activeModule];

  return (
    <header className="sticky top-0 z-40 border-t-4 border-brand-orange bg-white/95 backdrop-blur-md border-b border-slate-200 text-slate-900 shadow-2xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        
        {/* Logo de la Empresa, Nombre y Módulo */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => onNavigateModule && onNavigateModule('resumen')}
            className="flex items-center gap-2 transition-transform hover:scale-[1.02] cursor-pointer"
            title="Ir al resumen"
          >
            {/* Logo Oficial de la Empresa Grupo MV */}
            <img
              src="/logos/grupomv.png"
              alt="Grupo MV Logo"
              className="h-10 w-auto object-contain rounded-lg"
            />
          </button>
          
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium uppercase tracking-widest text-slate-800">Grupo MV</span>
            </div>
            <h1 className="text-sm sm:text-base font-normal tracking-tight text-slate-800 truncate max-w-[240px] sm:max-w-md">
              {getModuleTitle()}
            </h1>
          </div>
        </div>

        {/* Switch global de razón social + Menú de Usuario */}
        <div className="flex items-center gap-3 font-normal">
          {empresa && onChangeEmpresa && (
            <div
              className="flex items-center bg-slate-100 border border-slate-200 rounded-lg p-0.5 gap-0.5"
              title="Razón social activa: cada una conserva su propio progreso"
            >
              {(['PARAL', 'DCMV'] as const).map((e) => (
                <button
                  key={e}
                  onClick={() => onChangeEmpresa(e)}
                  className={`px-3 py-1 rounded-xl text-[11px] font-medium transition-all cursor-pointer ${
                    empresa === e
                      ? `${e === 'PARAL' ? 'bg-blue-900' : 'bg-amber-600'} text-white shadow-xs`
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {e}
                </button>
              ))}
            </div>
          )}
          <UserMenu onOpenUserManagement={onOpenUserManagement} />
        </div>

      </div>
    </header>
  );
};
