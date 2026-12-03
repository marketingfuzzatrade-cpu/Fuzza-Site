// GET /api/rep/sessao : diz se há representante logado e devolve os dados dele (sem senha).
import { json, repDaSessao, repPublico, cookieSaida } from '../lib/comum.mjs'

export default async (req) => {
  if (req.method !== 'GET') return json(405, { ok: false })
  const rep = await repDaSessao(req)
  if (!rep) return json(401, { ok: false }, { 'Set-Cookie': cookieSaida() })
  return json(200, { ok: true, rep: repPublico(rep) })
}

export const config = { path: '/api/rep/sessao' }
