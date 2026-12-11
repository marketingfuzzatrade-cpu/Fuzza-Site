// POST /api/despesas/sair : encerra a sessão neste aparelho (o rascunho continua no aparelho).
import { json } from '../lib/comum.mjs'
import { cookieDespesasSaida } from '../lib/despesas.mjs'

export default async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false })
  return json(200, { ok: true }, { 'Set-Cookie': cookieDespesasSaida() })
}

export const config = { path: '/api/despesas/sair' }
