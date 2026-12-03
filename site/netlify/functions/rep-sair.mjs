// POST /api/rep/sair : encerra a sessão neste navegador.
import { json, cookieSaida } from '../lib/comum.mjs'

export default async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false })
  return json(200, { ok: true }, { 'Set-Cookie': cookieSaida() })
}

export const config = { path: '/api/rep/sair' }
