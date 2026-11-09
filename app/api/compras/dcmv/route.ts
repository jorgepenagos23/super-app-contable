import { NextRequest } from 'next/server';
import { handleComprasProxy } from '@/lib/compras-proxy';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const TARGET_URL = 'https://grupomv.frog.mx:9017/sp/REPORTES_DCMV/Lista_Compras_773';
const handler = (request: NextRequest) => handleComprasProxy(request, TARGET_URL, 'Lista_Compras_773 DCMV', process.env.DCMV_KEY?.trim());

export const POST = handler;
export const GET = handler;
