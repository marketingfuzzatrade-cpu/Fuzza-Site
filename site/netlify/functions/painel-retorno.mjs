// Volta do Mercado Livre depois que o vendedor autoriza o aplicativo.
// Troca o "code" pelos tokens e guarda no Netlify Blobs (nunca no código).
import { loja, pagina, trocarCodigo, salvarTokens, ml, redirectUri } from '../lib/painel-ml.mjs'

export default async (req) => {
  const u = new URL(req.url)
  const code = u.searchParams.get('code')
  const state = u.searchParams.get('state') || ''
  if (!code) {
    return pagina(400, 'Autorização não concluída', '<h1>Autorização não concluída</h1><p>O Mercado Livre não devolveu o código. Tente de novo pelo link de conexão.</p>')
  }
  const s = loja()
  const chave = `oauth-state/${state.replace(/[^A-Za-z0-9_-]/g, '')}`
  const salvo = state ? await s.get(chave, { type: 'json' }) : null
  if (!salvo || Date.now() - salvo.criado > 15 * 60_000) {
    return pagina(400, 'Link expirado', '<h1>Link expirado</h1><p>Abra de novo o link de conexão (com a chave de administrador) e autorize em até 15 minutos.</p>')
  }
  await s.delete(chave)
  try {
    const t = await trocarCodigo(code, redirectUri(req))
    const eu = await ml('/users/me', t.access_token)
    await salvarTokens({ ...t, user_id: eu.id, nickname: eu.nickname, conectadoEm: new Date().toISOString() })
    await s.delete('cache')
    return pagina(200, 'Conta conectada', `<h1>Conta conectada ✔</h1><p>A conta <strong>${String(eu.nickname || eu.id).replace(/[<>&"]/g, '')}</strong> foi ligada ao painel. Pode fechar esta página: a TV já passa a mostrar os dados reais em até 2 minutos.</p>`)
  } catch (e) {
    console.error('retorno', e)
    return pagina(500, 'Erro ao conectar', `<h1>Erro ao conectar</h1><p>O Mercado Livre recusou a troca do código. Confira se o <em>Redirect URI</em> do aplicativo é exatamente <code>${redirectUri(req)}</code> e se o App ID e a Secret key estão certos no Netlify.</p>`)
  }
}

export const config = { path: '/api/painel/retorno' }
