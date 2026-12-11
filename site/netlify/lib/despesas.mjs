// Portal de Despesas: regras de acesso, código de entrada e sessão.
// Sem banco de dados: o rascunho fica no celular do funcionário e o relatório vai por e-mail.
// O Netlify Blobs guarda só o que é passageiro (códigos de entrada, por 10 minutos).
import { getStore } from '@netlify/blobs'
import { randomInt } from 'node:crypto'
import { timingSafeEqual } from 'node:crypto'
import { assinarTexto, lerCookie, sha256, iguaisSeguro, emailValido } from './comum.mjs'

export const COOKIE_DESP = 'fz_desp'
export const SESSAO_DIAS = 14
const CODIGO_MIN = 10
const CODIGO_TENTATIVAS = 5
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // sem 0/O, 1/I/L

export const lojaDespesas = () => getStore({ name: 'despesas-controle', consistency: 'strong' })

// Modo de funcionamento:
//  - "teste": prévias do Netlify (deploy preview, branch). Nenhum e-mail sai: o código aparece
//    na tela e o relatório volta para a página como prévia. Qualquer e-mail pode entrar.
//  - "ativo": produção com DESPESAS_ATIVO=1. Código e relatório vão por e-mail de verdade.
//  - "desligado": produção sem DESPESAS_ATIVO=1. A página avisa que o portal ainda não abriu.
export function modo(context) {
  const ctx = context?.deploy?.context
  if (ctx && ctx !== 'production') return 'teste'
  if (process.env.DESPESAS_ATIVO === '1') return 'ativo'
  return 'desligado'
}

export const destino = () => (process.env.DESPESAS_DESTINO || 'cobranca@fuzzatrade.com.br').trim()

// Quem pode entrar: e-mails em DESPESAS_EMAILS e/ou domínios em DESPESAS_DOMINIOS
// (listas separadas por vírgula). No modo teste, qualquer e-mail válido.
export function podeEntrar(email, md) {
  if (!emailValido(email)) return false
  if (md === 'teste') return true
  const lista = (process.env.DESPESAS_EMAILS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean)
  const dominios = (process.env.DESPESAS_DOMINIOS || '').toLowerCase().split(',').map((s) => s.trim().replace(/^@/, '')).filter(Boolean)
  if (lista.includes(email)) return true
  const dom = email.split('@')[1] || ''
  return dominios.includes(dom)
}

// Código da empresa: quem entra pelo domínio (ex.: @fuzzatrade.com.br) precisa digitar o código
// que a Fuzza passa aos funcionários (DESPESAS_CODIGO_ACESSO). Quem está na lista DESPESAS_EMAILS
// (técnicos liberados um a um) não precisa. Sem a variável, ninguém precisa.
export function precisaCodigoAcesso(email) {
  if (!process.env.DESPESAS_CODIGO_ACESSO) return false
  const lista = (process.env.DESPESAS_EMAILS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean)
  return !lista.includes(email)
}
export const normalizarAcesso = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
export function codigoAcessoConfere(v) {
  const certo = normalizarAcesso(process.env.DESPESAS_CODIGO_ACESSO)
  const dado = normalizarAcesso(v)
  return !!certo && !!dado && iguaisSeguro(dado, certo)
}

// ---------- código de entrada ----------
export function novoCodigo() {
  let c = ''
  for (let i = 0; i < 8; i++) c += ALFABETO[randomInt(ALFABETO.length)]
  return c
}
export const normalizarCodigo = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
const chaveCodigo = (email) => `codigo/${sha256(email)}`

export async function guardarCodigo(email, codigo) {
  await lojaDespesas().setJSON(chaveCodigo(email), {
    h: sha256(`${email}|${codigo}`),
    exp: Date.now() + CODIGO_MIN * 60_000,
    n: 0
  })
}

// Confere o código. Cada código vale uma vez, por 10 minutos e até 5 tentativas.
export async function conferirCodigo(email, codigo) {
  const st = lojaDespesas()
  const k = chaveCodigo(email)
  const reg = await st.get(k, { type: 'json' })
  if (!reg) return false
  if (!(reg.exp > Date.now()) || reg.n >= CODIGO_TENTATIVAS) { await st.delete(k); return false }
  const ok = codigo.length === 8 && iguaisSeguro(reg.h, sha256(`${email}|${codigo}`))
  if (ok) { await st.delete(k); return true }
  reg.n += 1
  if (reg.n >= CODIGO_TENTATIVAS) await st.delete(k)
  else await st.setJSON(k, reg)
  return false
}

// ---------- sessão (cookie assinado, HttpOnly) ----------
export async function cookieDespesas(email, nome) {
  const exp = Date.now() + SESSAO_DIAS * 86400_000
  const dados = Buffer.from(JSON.stringify({ e: email, n: nome || '', x: exp })).toString('base64url')
  const token = `${dados}.${await assinarTexto('despesas', dados)}`
  return `${COOKIE_DESP}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSAO_DIAS * 86400}`
}
export const cookieDespesasSaida = () => `${COOKIE_DESP}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`

// Devolve { email, nome } do funcionário logado, ou null. Confere de novo se o e-mail
// ainda pode entrar, então tirar alguém da lista corta o acesso na hora.
export async function funcionarioDaSessao(req, context) {
  const md = modo(context)
  if (md === 'desligado') return null
  const token = lerCookie(req, COOKIE_DESP)
  if (!token || !token.includes('.')) return null
  const [dados, ass] = token.split('.')
  let esperado
  try { esperado = await assinarTexto('despesas', dados) } catch { return null }
  if (!ass || ass.length !== esperado.length || !timingSafeEqual(Buffer.from(ass), Buffer.from(esperado))) return null
  let s
  try { s = JSON.parse(Buffer.from(dados, 'base64url').toString()) } catch { return null }
  if (!s || typeof s.e !== 'string' || !(s.x > Date.now())) return null
  if (!podeEntrar(s.e, md)) return null
  return { email: s.e, nome: s.n || '' }
}

// Confere se o pedido veio do próprio site (para envios que não são JSON).
export function origemOk(req) {
  const origem = req.headers.get('origin')
  if (!origem) return true
  try { return new URL(origem).host === new URL(req.url).host } catch { return false }
}
