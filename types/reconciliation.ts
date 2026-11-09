export interface FacturaSAT {
  uuid: string;
  rfcEmisor: string;
  nombreEmisor: string;
  rfcReceptor?: string;
  nombreReceptor?: string;
  fecha: string;
  total: number;
  subtotal?: number;
  iva?: number;
  // Campos fiscales adicionales (para IVA acreditable / ISR deducible en declaraciones SAT).
  descuento?: number;
  ieps?: number;
  // IVA a tasa 8% (zona fronteriza / casos con tasa reducida): distinto del IVA 16% ("iva" arriba),
  // ambos son acreditables pero se declaran en renglones separados ante el SAT.
  ivaOcho?: number;
  retencionIVA?: number;
  retencionISR?: number;
  estatus: 'Vigente' | 'Cancelado' | string;
  metodoPago: 'PUE' | 'PPD' | string;
  formaPago?: string;
  tipoComprobante?: string;
  usoCFDI?: string;
  esNotaCredito?: boolean;
  esDevolucionBonificacion?: boolean;
  serie?: string;
  folio?: string;
}

export interface FacturaERP {
  uuid: string;
  proveedor: string;
  rfc?: string;
  fecha: string;
  total: number;
  subtotal?: number;
  iva?: number;
  estatus?: string;
  folio?: string;
  serie?: string;
  documento?: string;
  esEnvaseAutomatico?: boolean;
  // Nota de Crédito en FROG: la Remisión/Ref. Factura trae prefijo "NC-" (ej. "NC-0748084").
  esNotaCreditoFROG?: boolean;
  [key: string]: any;
}

export interface FacturaCompaq {
  fecha: string;
  concepto: string;
  serie: string;
  referencia: string;
  folio: string;
  cleanFolio: string;
  razonSocial: string;
  cleanRazonSocial: string;
  iva: number;
  ieps: number;
  total: number;
  uuid: string;
  cleanUuid: string;
  estadoContable: string;
  clasificacion: string;
  // Nota de Crédito en CONPAQ: la "Referencia" trae el mismo prefijo "NC-" que FROG.
  esNotaCreditoCompaq?: boolean;
}

export interface ItemConciliado {
  uuid: string;
  rfcEmisor: string;
  nombreEmisor: string;
  fechaSAT: string;
  fechaERP?: string;
  totalSAT: number;
  totalERP: number;
  diferencia: number;
  estatusSAT: string;
  metodoPagoSAT: string;
  matchCompaq?: boolean;
  totalCompaq?: number;
  folioCompaq?: string;
  diferenciaCompaq?: number;
  tipoCoincidenciaCompaq?: string;
  // Estado contable (columna "Estado contable info" de CONPAQ): true si ya trae número de póliza.
  contabilizado?: boolean;
  estadoContable?: string;
  // Nota de Crédito: se identifica de forma independiente en cada sistema — pueden no coincidir
  // entre sí (ej. el CFDI ya es Egreso en el SAT pero FROG aún no la captura con folio "NC-").
  esNotaCredito?: boolean;
  esDevolucionBonificacion?: boolean;
  esNotaCreditoFROG?: boolean;
  esNotaCreditoCompaq?: boolean;
  // Datos del CFDI en el SAT: Tipo de comprobante (I=Ingreso/factura, E=Egreso/nota de crédito) y Uso CFDI (G01, G02, G03…).
  tipoComprobanteSAT?: string;
  usoCFDI?: string;
}

export interface ItemFaltanteERP {
  uuid: string;
  rfcEmisor: string;
  nombreEmisor: string;
  fecha: string;
  total: number;
  estatusSAT: string;
  metodoPagoSAT: string;
  folio?: string;
  serie?: string;
  esProveedorHabitual?: boolean;
  matchCompaq?: boolean;
  totalCompaq?: number;
  folioCompaq?: string;
  diferenciaCompaq?: number;
  tipoCoincidenciaCompaq?: string;
  contabilizado?: boolean;
  estadoContable?: string;
  esNotaCredito?: boolean;
  esDevolucionBonificacion?: boolean;
  esNotaCreditoCompaq?: boolean;
  tipoComprobanteSAT?: string;
  usoCFDI?: string;
}

export interface PosibleAmarreSAT {
  uuid: string;
  nombreEmisor: string;
  total: number;
  diferencia: number;
  mismoProveedor: boolean;
}

export interface ItemSobranteERP {
  uuid: string;
  proveedor: string;
  rfc?: string;
  fecha: string;
  total: number;
  folio?: string;
  serie?: string;
  documento?: string;
  esNotaCreditoFROG?: boolean;
  // Sugerencia de a qué factura del SAT (aún sin cruzar) podría corresponder esta recepción,
  // basada en importe cercano (y de preferencia mismo proveedor). Solo orientativo para revisión manual.
  posibleAmarreSAT?: PosibleAmarreSAT;
}

export interface ItemSobranteCompaq {
  uuid: string;
  razonSocial: string;
  fecha: string;
  total: number;
  folio?: string;
  serie?: string;
  referencia?: string;
  esNotaCreditoCompaq?: boolean;
}

// Proveedores de Servicio (fletes, honorarios, arrendamiento...) identificados porque en CONPAQ su
// "Nombre del Concepto" inicia con "G", nunca con "C". No son proveedores de mercancía: no se cruzan
// contra FROG (que solo registra recepciones de mercancía) y su amarre contra CONPAQ es solo por UUID.
export interface ItemServicioProveedor {
  uuid: string;
  rfcEmisor: string;
  nombreEmisor: string;
  fechaSAT: string;
  totalSAT: number;
  estatusSAT: string;
  metodoPagoSAT: string;
  matchCompaqServicio: boolean;
  totalCompaqServicio?: number;
  folioCompaqServicio?: string;
  diferenciaCompaqServicio?: number;
  esNotaCredito?: boolean;
  esDevolucionBonificacion?: boolean;
  tipoComprobanteSAT?: string;
  usoCFDI?: string;
}

export interface MetricasConciliacion {
  totalSAT: number;
  montoTotalSAT: number;
  totalERP: number;
  montoTotalERP: number;
  conciliadasCount: number;
  montoConciliadas: number;
  faltantesERPCount: number;
  montoFaltantesERP: number;
  faltantesERPCountHabituales?: number;
  montoFaltantesERPHabituales?: number;
  sobrantesERPCount: number;
  montoSobrantesERP: number;
  canceladasSATCount: number;
  montoCanceladasSAT: number;
  pueCount: number;
  ppdCount: number;
  diferenciaTotalMonto: number;
  envasesAutomaticosCount: number;
  montoEnvasesAutomaticos: number;
  totalCompaq: number;
  montoTotalCompaq: number;
  conciliadasCompaqCount: number;
  montoConciliadasCompaq: number;
  faltantesCompaqCount: number;
  montoFaltantesCompaq: number;
  sobrantesCompaqCount: number;
  montoSobrantesCompaq: number;
  serviciosCount: number;
  montoServicios: number;
  serviciosConciliadosCount: number;
  montoServiciosConciliados: number;

  // ========================================================================
  // RESUMEN FISCAL (para cuadre mensual/anual y declaraciones ante el SAT):
  // se calcula sobre TODO el universo de CFDI Vigentes del archivo del SAT
  // cargado (mercancía + servicio), neteando Notas de Crédito y Devoluciones/
  // Bonificaciones (G02) contra las facturas normales — nunca sumándolas.
  // Los CFDI Cancelados se excluyen por completo (no son deducibles/acreditables).
  // ========================================================================
  montoBrutoFiscal: number;
  montoNCRFiscal: number;
  countNCRFiscal: number;
  montoNetoFiscal: number;
  subtotalNetoFiscal: number;
  // IVA acreditable neto a tasa 16% (el histórico "ivaAcreditableNetoFiscal") y a tasa 8%, más el
  // total combinado — el SAT declara ambas tasas en renglones separados pero ambas son acreditables.
  ivaAcreditableNetoFiscal: number;
  ivaOchoNetoFiscal: number;
  ivaTotalAcreditableNetoFiscal: number;
}

// Desglose por mes (YYYY-MM) del universo fiscal Vigente, para cuadre mensual/anual y
// declaraciones SAT (IVA acreditable e ISR deducible netos de NCR por periodo).
export interface ResumenMensualFiscal {
  mes: string;
  facturasCount: number;
  ncrCount: number;
  montoBruto: number;
  montoNCR: number;
  montoNeto: number;
  subtotalNeto: number;
  ivaNeto: number;
  ivaOchoNeto: number;
}

// Totales de una fuente (SAT / FROG / CONPAQ) sobre el universo de mercancía, separando facturas de
// notas de crédito para que las tres fuentes se comparen en términos netos.
export interface CuadreFuente {
  documentos: number;
  facturas: number;
  montoFacturas: number;
  ncCount: number;
  montoNC: number; // siempre positivo; se resta para el neto
  neto: number;
}

export interface CuadreFuentes {
  sat: CuadreFuente;
  frog: CuadreFuente;
  compaq: CuadreFuente;
}

export interface ResultadoConciliacion {
  conciliadas: ItemConciliado[];
  faltantesERP: ItemFaltanteERP[];
  sobrantesERP: ItemSobranteERP[];
  serviciosProveedor: ItemServicioProveedor[];
  sobrantesCompaq: ItemSobranteCompaq[];
  envasesAutomaticos: ItemSobranteERP[];
  metricas: MetricasConciliacion;
  resumenMensual: ResumenMensualFiscal[];
  cuadreFuentes: CuadreFuentes;
}

export interface ProveedorResumen {
  nombre: string;
  rfc: string;
  count?: number;
  facturasCount?: number;
  montoTotalSAT?: number;
  montoTotalERP?: number;
  diferenciaTotal?: number;
  porcentajeDelTotal?: number;
}

