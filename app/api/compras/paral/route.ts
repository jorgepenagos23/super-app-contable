import { NextRequest } from 'next/server';
import { handleComprasProxy } from '@/lib/compras-proxy';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const TARGET_URL = 'https://grupomv.frog.mx:9011/sp/REPORTES_API/Lista_Compras_773';
const handler = (request: NextRequest) => handleComprasProxy(request, TARGET_URL, 'Lista_Compras_773 PARAL');

export const POST = handler;
export const GET = handler;
