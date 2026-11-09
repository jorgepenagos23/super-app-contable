import type { NextRequest } from 'next/server';

// Configuración del ERP FROG por razón social. Solo para código de servidor.
// Agregar aquí cada nuevo endpoint que se quiera consumir.
export const EMPRESAS = {
  PARAL: {
    baseUrl: 'https://grupomv.frog.mx:9011/sp/REPORTES_API',
    reportes: new Set(['Ingresos_LiqGMV', 'Inventario_702', 'Cartera_Semanal', 'Lista_Compras_773', 'B_Cliente_Saldo']),
  },
  DCMV: {
    baseUrl: 'https://grupomv.frog.mx:9017/sp/REPORTES_DCMV',
    reportes: new Set(['Ingresos_LiqGMV', 'Lista_Compras_773', 'B_Cliente_Saldo']),
  },
} as const;

export type EmpresaId = keyof typeof EMPRESAS;

export const empresaDe = (v: string | null): EmpresaId => (v === 'DCMV' ? 'DCMV' : 'PARAL');

export function headersFrog(request: NextRequest, empresa: EmpresaId): Record<string, string> {
  // DCMV usa siempre su llave de servidor: el token guardado en el navegador es de PARAL.
  const clientAuth = empresa === 'PARAL' ? request.headers.get('authorization') : null;
  const envToken = empresa === 'DCMV'
    ? process.env.DCMV_KEY || ''
    : process.env.ERP_API_TOKEN && process.env.ERP_API_TOKEN !== 'tu_token_aqui' ? process.env.ERP_API_TOKEN : '';
  const rawToken = (clientAuth || envToken || '').trim();
  const apiKey = (request.headers.get('x-api-key') || process.env.ERP_API_KEY || '').trim();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/plain, */*',
    'User-Agent': 'SuperAppContableGMV/1.0',
  };
  if (rawToken) headers.Authorization = /^(bearer|basic) /i.test(rawToken) ? rawToken : `Bearer ${rawToken}`;
  if (apiKey) headers['X-API-Key'] = apiKey;
  return headers;
}
