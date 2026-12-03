// Inicia a conexão da conta vendedora do Mercado Livre (feito uma vez, pelo responsável).
// Uso: https://fuzzatrade.com.br/api/painel/conectar?k=PAINEL_CHAVE_ADMIN
import { AUTH, loja, pagina, chaveConfere, aleatorio, redirectUri } from '../lib/painel-ml.mjs'

export default async (req) => {
  const k = new URL(req.url).searchParams.get('k') || ''
  if (!chaveConfere(k, process.env.PAINEL_CHAVE_ADMIN)) {
    return pagina(403, 'Acesso negado', '<h1>Acesso negado</h1><p>Use o link com a chave de administrador (<code>PAINEL_CHAVE_ADMIN</code>).</p>')
  }
  if (!process.env.ML_CLIENT_ID || !process.env.ML_CLIENT_SECRET) {
    return pagina(500, 'Falta configurar', '<h1>Falta configurar</h1><p>Cadastre <code>ML_CLIENT_ID</code> e <code>ML_CLIENT_SECRET</code> nas variáveis de ambiente do Netlify e publique de novo.</p>')
  }
  const state = aleatorio()
  await loja().setJSON(`oauth-state/${state}`, { criado: Date.now() })
  const url = new URL(AUTH)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', process.env.ML_CLIENT_ID)
  url.searchParams.set('redirect_uri', redirectUri(req))
  url.searchParams.set('state', state)
  return Response.redirect(url.toString(), 302)
}

export const config = { path: '/api/painel/conectar' }
