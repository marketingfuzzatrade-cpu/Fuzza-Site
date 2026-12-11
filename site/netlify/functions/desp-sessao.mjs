// GET /api/despesas/sessao : diz se o portal está aberto e se há funcionário logado.
import { json } from '../lib/comum.mjs'
import { modo, funcionarioDaSessao, cookieDespesasSaida, destino } from '../lib/despesas.mjs'

export default async (req, context) => {
  if (req.method !== 'GET') return json(405, { ok: false })
  const md = modo(context)
  if (md === 'desligado') return json(503, { ok: false, aberto: false })
  const f = await funcionarioDaSessao(req, context)
  if (!f) return json(401, { ok: false, aberto: true, teste: md === 'teste' }, { 'Set-Cookie': cookieDespesasSaida() })
  return json(200, { ok: true, aberto: true, teste: md === 'teste', email: f.email, destino: destino() })
}

export const config = { path: '/api/despesas/sessao' }
