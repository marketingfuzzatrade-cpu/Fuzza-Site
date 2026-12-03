// Funções compartilhadas do Painel Mercado Livre (Netlify Functions).
// Nada de segredo neste arquivo: chaves ficam nas variáveis de ambiente do Netlify.
//
// Variáveis de ambiente usadas:
//   ML_CLIENT_ID        "App ID" do aplicativo criado no DevCenter do Mercado Livre
//   ML_CLIENT_SECRET    "Secret key" do mesmo aplicativo
//   PAINEL_CHAVE        senha que vai no link da TV (…/painel-vendas?k=PAINEL_CHAVE)
//   PAINEL_CHAVE_ADMIN  senha usada só uma vez para conectar a conta (…/api/painel/conectar?k=PAINEL_CHAVE_ADMIN)
//   META_MES            (opcional) meta de faturamento do mês, em reais. Ex.: 150000
//   META_DIA            (opcional) meta de faturamento do dia, em reais. Ex.: 5000
import { getStore } from '@netlify/blobs'
import { createHash, timingSafeEqual, randomBytes } from 'node:crypto'

export const API = 'https://api.mercadolibre.com'
export const AUTH = 'https://auth.mercadolivre.com.br/authorization'
export const FUSO = '-03:00' // horário de Brasília (o Brasil não tem horário de verão desde 2019)

export const loja = () => getStore({ name: 'painel-ml', consistency: 'strong' })

// ---------- respostas ----------
export function json(status, corpo) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow'
    }
  })
}

export function pagina(status, titulo, corpoHtml) {
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${titulo}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d18;color:#eef0f7;font:18px/1.5 system-ui,sans-serif;padding:24px}main{max-width:560px}h1{font-size:28px;margin:0 0 12px;color:#fbbf26}a{color:#a0b6ff}code{background:#1c2036;padding:2px 6px;border-radius:4px}</style></head><body><main>${corpoHtml}</main></body></html>`
  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' }
  })
}

// ---------- chaves ----------
export function chaveConfere(recebida, esperada) {
  if (!esperada || !recebida) return false
  const a = createHash('sha256').update(String(recebida)).digest()
  const b = createHash('sha256').update(String(esperada)).digest()
  return timingSafeEqual(a, b)
}

export function chaveDoPedido(req) {
  const url = new URL(req.url)
  const h = req.headers.get('authorization') || ''
  if (h.toLowerCase().startsWith('bearer ')) return h.slice(7).trim()
  return url.searchParams.get('k') || ''
}

export function redirectUri(req) {
  return process.env.ML_REDIRECT_URI || `${new URL(req.url).origin}/api/painel/retorno`
}

export const aleatorio = (n = 24) => randomBytes(n).toString('base64url')

// ---------- datas no horário de Brasília ----------
// Devolve "AAAA-MM-DD" do dia em Brasília para um instante.
export function diaBR(d = new Date()) {
  return new Date(d.getTime() - 3 * 3600_000).toISOString().slice(0, 10)
}
export function somaDias(dia, n) {
  const d = new Date(`${dia}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export const inicioDoDia = (dia) => `${dia}T00:00:00.000${FUSO}`
export const fimDoDia = (dia) => `${dia}T23:59:59.999${FUSO}`
export function horaBR(iso) {
  return new Date(new Date(iso).getTime() - 3 * 3600_000).getUTCHours()
}

// ---------- tokens (OAuth do Mercado Livre) ----------
// O refresh_token do Mercado Livre só pode ser usado UMA vez: cada renovação devolve um novo.
// Por isso a gravação usa etag (onlyIfMatch): se duas execuções renovarem ao mesmo tempo,
// só uma grava e a outra relê o token novo.
export async function trocarCodigo(code, redirectUri, verifier) {
  const corpo = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: process.env.ML_CLIENT_ID || '',
    client_secret: process.env.ML_CLIENT_SECRET || '',
    code,
    redirect_uri: redirectUri
  })
  if (verifier) corpo.set('code_verifier', verifier)
  return pedirToken(corpo)
}

async function pedirToken(corpo) {
  const r = await fetch(`${API}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: corpo
  })
  const dados = await r.json().catch(() => ({}))
  if (!r.ok || !dados.access_token) {
    const e = new Error(`token: ${r.status} ${dados.error || ''} ${dados.message || ''}`.trim())
    e.codigo = dados.error
    throw e
  }
  return {
    access_token: dados.access_token,
    refresh_token: dados.refresh_token,
    user_id: dados.user_id,
    expira_em: Date.now() + (Number(dados.expires_in) || 21600) * 1000
  }
}

export async function salvarTokens(t) {
  await loja().setJSON('tokens', t)
}

export async function tokenValido() {
  const s = loja()
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const atual = await s.getWithMetadata('tokens', { type: 'json' })
    if (!atual || !atual.data) return null
    const t = atual.data
    if (t.expira_em - Date.now() > 10 * 60_000) return t
    let novo
    try {
      novo = await pedirToken(new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: process.env.ML_CLIENT_ID || '',
        client_secret: process.env.ML_CLIENT_SECRET || '',
        refresh_token: t.refresh_token
      }))
    } catch (e) {
      // Outra execução pode ter usado o refresh_token primeiro: relê e tenta de novo.
      if (e.codigo === 'invalid_grant' && tentativa < 2) continue
      throw e
    }
    const r = await s.setJSON('tokens', { ...t, ...novo }, { onlyIfMatch: atual.etag })
    if (r.modified) return { ...t, ...novo }
    // Perdeu a corrida, mas o token novo que recebeu também vale por 6 h.
    return { ...t, ...novo }
  }
  return null
}

// ---------- chamadas à API ----------
export async function ml(caminho, token) {
  const r = await fetch(`${API}${caminho}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  })
  if (!r.ok) {
    const txt = await r.text().catch(() => '')
    const e = new Error(`ML ${r.status} em ${caminho.split('?')[0]}: ${txt.slice(0, 200)}`)
    e.status = r.status
    throw e
  }
  return r.json()
}

// Executa tarefas com no máximo `n` ao mesmo tempo (respeita o limite de requisições do ML).
export async function emLotes(tarefas, n = 4) {
  const res = new Array(tarefas.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, tarefas.length) }, async () => {
    while (i < tarefas.length) {
      const k = i++
      res[k] = await tarefas[k]()
    }
  }))
  return res
}

// Busca todos os pedidos pagos de um intervalo (páginas de 50).
export async function pedidosPagos(sellerId, de, ate, token, maxPaginas = 40) {
  const base = `/orders/search?seller=${sellerId}&order.status=paid&order.date_created.from=${encodeURIComponent(de)}&order.date_created.to=${encodeURIComponent(ate)}&sort=date_desc&limit=50`
  const primeira = await ml(`${base}&offset=0`, token)
  const total = primeira.paging?.total || 0
  const pedidos = [...(primeira.results || [])]
  const paginas = Math.min(Math.ceil(total / 50), maxPaginas)
  if (paginas > 1) {
    const resto = await emLotes(
      Array.from({ length: paginas - 1 }, (_, p) => () => ml(`${base}&offset=${(p + 1) * 50}`, token)),
      4
    )
    for (const r of resto) pedidos.push(...(r.results || []))
  }
  return { total, pedidos, completo: pedidos.length >= total }
}

export function resumoPedidos(pedidos) {
  let faturamento = 0
  let unidades = 0
  for (const p of pedidos) {
    faturamento += Number(p.total_amount) || 0
    for (const it of p.order_items || []) unidades += Number(it.quantity) || 0
  }
  return { faturamento: Math.round(faturamento * 100) / 100, pedidos: pedidos.length, unidades }
}
