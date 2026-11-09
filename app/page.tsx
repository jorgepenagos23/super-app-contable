'use client';

import React, { useState } from 'react';
import { useReconciliation } from '@/hooks/useReconciliation';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/hooks/useSettings';
import { useSupplierWhitelist } from '@/hooks/useSupplierWhitelist';
import { Navbar } from '@/components/Navbar';
import { FileUploadZone } from '@/components/FileUploadZone';
import { MetricsOverview } from '@/components/MetricsOverview';
import { CuadreFuentes } from '@/components/CuadreFuentes';
import { SituacionTresFuentes } from '@/components/SituacionTresFuentes';
import { UserManagementModal } from '@/components/UserManagementModal';
import { ApiCredentialsModal } from '@/components/ApiCredentialsModal';
import { SettingsModal } from '@/components/SettingsModal';
import { SupplierWhitelistModal } from '@/components/SupplierWhitelistModal';
import { SideNav, ModuleId } from '@/components/SideNav';
import { ResumenFinancieroModule } from '@/components/modules/ResumenFinancieroModule';
import { AuditoriaSatModule } from '@/components/modules/AuditoriaSatModule';
import { IngresosModule } from '@/components/modules/IngresosModule';
import { CarteraModule } from '@/components/modules/CarteraModule';
import { InventarioModule } from '@/components/modules/InventarioModule';
import { RequerimientosSatModule } from '@/components/modules/RequerimientosSatModule';
import { AmarresIaModule } from '@/components/modules/AmarresIaModule';
import { generarPapelTrabajoFiscal } from '@/lib/fiscal-report';
import { exportarConciliacionExcel } from '@/lib/export-conciliacion';

import {
  Building,
  CheckCircle2,
  Play,
  SlidersHorizontal,
  ShieldAlert,
  RotateCcw,
  Calendar,
  Loader2,
  Sliders,
  ArrowLeft,
  Building2,
  ListChecks,
  Zap,
  FileDown
} from 'lucide-react';

export default function Home() {
  const { currentUser } = useAuth();
  const [activeModule, setActiveModule] = useState<ModuleId>('resumen');

  const { toleranciaDiferencia, filtroProveedorRFC, updateSettings } = useSettings();
  const { whitelist, setWhitelistForEmpresa } = useSupplierWhitelist();

  const {
    empresa,
    setEmpresa,
    satFile,
    setSatFile,
    satData,
    erpData,
    fileName,
    erpReportFileName,
    erpReportFileError,
    compaqData,
    compaqFileName,
    compaqFileError,
    resultado,
    modoEstricto,
    setModoEstricto,
    toggleProveedorEstricto,
    setTodosProveedoresEstricto,
    estrictoInfo,
    isLoading,
    fileError,
    erpError,
    is401Error,
    apiToken,
    fechaInicial,
    fechaFinal,
    lastFetchInfo,
    availableSuppliers,
    setFechaInicial,
    setFechaFinal,
    saveApiToken,
    loadDemoERPData,
    uploadSatFile,
    uploadCompaqFile,
    uploadErpReportFile,
    startReconciliation,
    resetAll,
  } = useReconciliation();

  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [isApiModalOpen, setIsApiModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isSupplierWhitelistModalOpen, setIsSupplierWhitelistModalOpen] = useState(false);

  const isSuperAdmin = currentUser?.role === 'admin' || currentUser?.email === 'jorge.ramirez@grupomv.mx';

  const isSatReady = Boolean(satFile || fileName);
  const isCompaqReady = Boolean(compaqFileName);
  // CONPAQ es opcional: se puede cuadrar solo SAT vs ERP (FROG/DCMV) sin el auxiliar de CONPAQ.
  const isFileReady = isSatReady;

  const empresaWhitelist = whitelist[empresa] || [];

  const handleStartReconciliation = (overrideProveedor?: string) => {
    const provToUse = overrideProveedor !== undefined ? overrideProveedor : filtroProveedorRFC;
    startReconciliation(undefined, provToUse, empresaWhitelist);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans selection:bg-brand-orange/30 selection:text-blue-950">
      {/* Navbar */}
      <Navbar
        onRefreshERP={() => handleStartReconciliation()}
        isLoadingERP={isLoading}
        erpCount={erpData.length}
        erpConnected={!erpError}
        onOpenUserManagement={() => setIsUserModalOpen(true)}
        activeModule={activeModule}
        onNavigateModule={(mod) => setActiveModule(mod)}
        empresa={empresa}
        onChangeEmpresa={setEmpresa}
      />

      {/* Modals */}
      <UserManagementModal
        isOpen={isUserModalOpen}
        onClose={() => setIsUserModalOpen(false)}
      />

      {/* Modal de Parametrización */}
      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        toleranciaActual={toleranciaDiferencia}
        filtroProveedorActual={filtroProveedorRFC}
        opcionesProveedores={availableSuppliers}
        onSaveSettings={(nuevaTol, nuevoFiltro) => {
          updateSettings({ toleranciaDiferencia: nuevaTol, filtroProveedorRFC: nuevoFiltro });
          if (isFileReady) {
            startReconciliation(undefined, nuevoFiltro, empresaWhitelist);
          }
        }}
      />

      {/* Modal de Proveedores a Cruzar por Empresa (PARAL / DCMV) */}
      <SupplierWhitelistModal
        isOpen={isSupplierWhitelistModalOpen}
        onClose={() => setIsSupplierWhitelistModalOpen(false)}
        empresa={empresa}
        currentList={empresaWhitelist}
        availableSuppliers={availableSuppliers}
        onSave={setWhitelistForEmpresa}
      />

      {/* Main Content */}
      <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col lg:flex-row gap-6">
      <SideNav active={activeModule} onSelect={setActiveModule} />
      <main className="flex-1 min-w-0 flex flex-col gap-5">

        {activeModule === 'resumen' && <ResumenFinancieroModule key={empresa} empresa={empresa} />}
        {activeModule === 'auditoria_sat' && <AuditoriaSatModule onBackToHub={() => setActiveModule('resumen')} />}

        {/* WORKSPACE DE CONCILIACIÓN DE COMPRAS PARAL vs SAT */}
        {activeModule === 'conciliacion' && (
          <div className="flex flex-col gap-5">
            
            {/* Control Panel Minimalista */}
            <div className="bg-white border border-slate-200 rounded-3xl p-3 sm:p-4 shadow-xs flex flex-col gap-3">

              {/* Encabezado con Logos de SAT y FROG ERP */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 px-1 pb-3 border-b border-slate-100">
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  <img src="/logos/sat.png" alt="SAT México" className="h-8 object-contain drop-shadow-xs rounded-lg" />
                  <span className="text-slate-400 font-medium text-xs">VS</span>
                  <img src="/logos/frog.png" alt="FROG Grupo MV" className="h-8 object-contain drop-shadow-xs rounded-lg" />
                  <span className="text-slate-400 font-medium text-xs">VS</span>
                  <span className="h-8 px-3 flex items-center rounded-lg bg-indigo-900 text-white text-xs font-semibold shadow-xs">
                    CONPAQ
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  {/* Razón social activa (el switch está en la barra superior) */}
                  <span className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold text-white ${empresa === 'PARAL' ? 'bg-blue-900' : 'bg-amber-600'}`}>
                    {empresa}
                  </span>

                  {/* Configurar proveedores a cruzar de la empresa activa */}
                  <button
                    onClick={() => setIsSupplierWhitelistModalOpen(true)}
                    className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-medium transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs"
                    title={`Configurar proveedores a cruzar para ${empresa}`}
                  >
                    <ListChecks className="w-3.5 h-3.5 text-slate-500" />
                    <span>Proveedores {empresa}</span>
                    {empresaWhitelist.length > 0 && (
                      <span className={`px-1.5 py-0.5 rounded-full text-white text-[9px] font-semibold ${empresa === 'PARAL' ? 'bg-blue-900' : 'bg-amber-600'}`}>
                        {empresaWhitelist.length}
                      </span>
                    )}
                  </button>

                  <span className="text-xs text-slate-500 font-normal">
                    Conciliación Automatizada de Compras a 3 Vías
                  </span>
                </div>
              </div>

              {/* Grid Principal Guiado por Pasos (Paso 1, Paso 2, Paso 3, Paso 4) */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 sm:gap-4 items-stretch bg-slate-50/80 p-3 sm:p-4 rounded-2xl border border-slate-200">

                {/* PASO 1: Cargar Archivo SAT (4 cols) */}
                <div className="md:col-span-4 bg-white p-3 rounded-xl border border-slate-200 flex flex-col justify-between gap-2 shadow-2xs">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                    <span className="px-2 py-0.5 rounded-md bg-blue-900 text-white text-[10px] font-medium">
                      Paso 1
                    </span>
                    <span className="text-xs font-medium text-slate-800">
                      Cargar Excel / Auxiliar SAT
                    </span>
                  </div>

                  <FileUploadZone
                    onFileSelect={(file) => {
                      uploadSatFile(file);
                    }}
                    onFileSelected={(file) => {
                      uploadSatFile(file);
                    }}
                    fileName={fileName}
                    fileError={fileError || undefined}
                    label="Cargar auxiliares SAT (.xlsx / .csv)"
                    accentColor="emerald"
                  />
                </div>

                {/* PASO 2: Cargar Archivo CONPAQ (4 cols) */}
                <div className="md:col-span-4 bg-white p-3 rounded-xl border border-slate-200 flex flex-col justify-between gap-2 shadow-2xs">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                    <span className="px-2 py-0.5 rounded-md bg-blue-900 text-white text-[10px] font-medium">
                      Paso 2
                    </span>
                    <span className="text-xs font-medium text-slate-800">
                      Cargar Excel / Auxiliar CONPAQ
                    </span>
                    <span className="text-[10px] text-slate-400 font-normal">(Opcional)</span>
                  </div>

                  <FileUploadZone
                    onFileSelect={(file) => {
                      uploadCompaqFile(file);
                    }}
                    onFileSelected={(file) => {
                      uploadCompaqFile(file);
                    }}
                    fileName={compaqFileName}
                    fileError={compaqFileError || undefined}
                    totalParsedRows={compaqData.length}
                    label="Cargar auxiliar de Compras CONPAQ (.xlsx) — opcional"
                    accentColor="indigo"
                  />
                </div>

                {/* PASO 3: Rango de Fechas ERP (PARAL) o Papel de Compras DCMV (2 cols) */}
                <div className="md:col-span-2 bg-white p-3 rounded-xl border border-slate-200 flex flex-col justify-between gap-2 shadow-2xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-blue-900 text-white text-[10px] font-medium">
                        Paso 3
                      </span>
                      <span className="text-xs font-medium text-slate-800">
                        Fechas FROG
                      </span>
                    </div>
                  </div>

                    <div className="grid grid-cols-1 gap-2">
                      <div>
                        <span className="text-[10px] text-slate-500 font-normal block">Inicio:</span>
                        <input
                          type="date"
                          value={fechaInicial}
                          onChange={(e) => setFechaInicial(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-xs font-normal text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-900"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500 font-normal block">Fin:</span>
                        <input
                          type="date"
                          value={fechaFinal}
                          onChange={(e) => setFechaFinal(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-xs font-normal text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-900"
                        />
                      </div>
                    </div>
                </div>

                {/* PASO 4: ÚNICO BOTÓN PRINCIPAL DE CONCILIACIÓN (2 cols) */}
                <div className="md:col-span-2 bg-white p-3 rounded-xl border border-slate-200 flex flex-col justify-between gap-2 shadow-2xs">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                    <span className="px-2 py-0.5 rounded-md bg-blue-900 text-white text-[10px] font-medium">
                      Paso 4
                    </span>
                    <span className="text-xs font-medium text-slate-800">
                      Ejecutar Conciliación
                    </span>
                  </div>

                  <button
                    onClick={() => {
                      if (!isFileReady) {
                        alert('⚠️ Por favor cargue primero el Excel del SAT antes de ejecutar la conciliación.');
                        return;
                      }
                      handleStartReconciliation();
                    }}
                    disabled={!isFileReady || isLoading}
                    className={`w-full py-2 px-3 font-medium text-xs rounded-xl shadow-2xs transition-all flex items-center justify-center gap-2 border ${
                      isFileReady
                        ? 'bg-blue-900 hover:bg-blue-950 text-white cursor-pointer border-blue-900'
                        : 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                    }`}
                    title={isFileReady ? `Ejecutar Conciliación SAT vs ${empresa}${isCompaqReady ? ' vs CONPAQ' : ''}` : 'Cargue primero el archivo del SAT'}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                        <span>Procesando...</span>
                      </>
                    ) : (
                      <>
                        <Zap className="w-3.5 h-3.5" />
                        <span>Iniciar Auditoría</span>
                      </>
                    )}
                  </button>

                  <span className="text-[10px] text-center text-slate-400 font-normal">
                    {isFileReady ? '🔵 Por Conciliar' : '⚠️ Cargar Excel'}
                  </span>
                </div>
              </div>

              {/* Banner Informativo Conciso "Por Conciliar" */}
              {isFileReady && !resultado && !isLoading && (
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex items-center justify-between text-xs text-blue-950 shadow-2xs font-normal">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0 animate-pulse" />
                    <span>
                      📄 <strong>{fileName}</strong> ({satData.length.toLocaleString('es-MX')} facturas SAT)
                      {isCompaqReady && (
                        <> + <strong>{compaqFileName}</strong> ({compaqData.length.toLocaleString('es-MX')} registros CONPAQ)</>
                      )}
                      {' '}— <span className="text-blue-900 font-medium">Listo para conciliar{!isCompaqReady && ' (sin CONPAQ)'}</span>
                    </span>
                  </div>
                </div>
              )}

              {/* Mensaje Informativo / Estado */}
              {is401Error && isSuperAdmin && (
                <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 flex items-center justify-between text-xs text-amber-900">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-amber-600" />
                    <span>Se requieren credenciales de la API de Grupo MV.</span>
                  </div>
                  <button
                    onClick={() => setIsApiModalOpen(true)}
                    className="px-3 py-1 bg-blue-900 hover:bg-blue-950 text-white rounded-xl font-medium cursor-pointer"
                  >
                    Configurar Token
                  </button>
                </div>
              )}
            </div>

            {/* Si ya hay resultados */}
            {resultado && (
              <>
                {/* Papel de Trabajo Fiscal para el SAT: reporte serio y separado del export interno de auditoría */}
                <div className="bg-blue-900 rounded-2xl p-4 shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-medium text-white flex items-center gap-2">
                      <FileDown className="w-4 h-4 text-brand-orange" />
                      Papel de Trabajo Fiscal (SAT)
                    </h3>
                    <p className="text-xs text-blue-200 font-normal mt-0.5">
                      Excel listo para el contador: carátula con neto fiscal, cuadre mensual/anual, detalle de CFDI Vigentes y respaldo de NCR.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() =>
                        generarPapelTrabajoFiscal({
                          empresa,
                          satData,
                          erpData,
                          compaqData,
                          resultado,
                          fechaInicial,
                          fechaFinal,
                        })
                      }
                      className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-blue-50 text-blue-900 text-xs font-medium shadow transition-all cursor-pointer whitespace-nowrap"
                    >
                      <FileDown className="w-4 h-4" />
                      <span>Descargar Papel de Trabajo Fiscal</span>
                    </button>
                    <button
                      onClick={() => exportarConciliacionExcel(resultado, empresa)}
                      className="flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-900 hover:bg-blue-800 border border-blue-700 text-white text-xs font-medium shadow transition-all cursor-pointer whitespace-nowrap"
                      title="Todas las hojas de la conciliación: amarre SAT-FROG-CONPAQ, faltantes, sobrantes, conciliadas, servicios y cuadre mensual"
                    >
                      <FileDown className="w-4 h-4" />
                      <span>Detalle completo (Excel)</span>
                    </button>
                  </div>
                </div>

                {/* 1) Cuadre por fuente: SAT · FROG · CONPAQ y su diferencia */}
                <CuadreFuentes
                  cuadre={resultado.cuadreFuentes}
                  hayCompaq={isCompaqReady}
                  modoEstricto={modoEstricto}
                  onToggleEstricto={setModoEstricto}
                  estrictoInfo={estrictoInfo}
                  onToggleProveedor={toggleProveedorEstricto}
                  onToggleTodosProveedores={setTodosProveedoresEstricto}
                />

                {/* 2) Resumen fiscal (IVA, ISR, NCR) con detalle de dónde sale cada cifra */}
                <MetricsOverview metricas={resultado.metricas} satData={satData} />

                {/* Resultado de la conciliación: qué pasó con cada factura según SAT / FROG / CONPAQ */}
                <SituacionTresFuentes resultado={resultado} tolerancia={toleranciaDiferencia} />
              </>
            )}

          </div>
        )}

        {/* Requerimientos / cartas invitación del SAT: trabaja con los Excel de CFDI, no depende de FROG */}
        {activeModule === 'requerimientos' && <RequerimientosSatModule />}

        {/* Asistente de IA: cruces y cálculos sobre Excel cargados por el usuario */}
        {activeModule === 'amarres_ia' && <AmarresIaModule />}

        {/* MÓDULOS DEL ERP FROG: Ventas funciona para ambas razones sociales; Cartera e Inventario solo existen en PARAL. */}
        {activeModule === 'ingresos' && <IngresosModule key={empresa} empresa={empresa} />}
        {activeModule === 'inventario' && empresa === 'DCMV' && (
          <div className="bg-amber-50 border border-amber-200 rounded-3xl p-8 text-center text-amber-900">
            <p className="text-sm font-semibold">DCMV todavía no tiene este reporte en FROG</p>
            <p className="text-xs mt-1 text-amber-800">
              Inventario solo tiene datos de PARAL por ahora. Cambia a PARAL en la barra superior; tu avance en DCMV se conserva.
            </p>
          </div>
        )}
        {activeModule === 'cartera' && <CarteraModule key={empresa} empresa={empresa} />}
        {empresa === 'PARAL' && activeModule === 'inventario' && <InventarioModule />}

      </main>
      </div>
    </div>
  );
}
