// Funções compartilhadas pelo Portal do Representante (Netlify Functions).
// Nada de segredo neste arquivo: chaves e senhas ficam nas variáveis de ambiente do Netlify.
import { getStore } from '@netlify/blobs'
import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCb)

export const COOKIE = 'fz_rep'
export const SESSAO_HORAS = 12

// ---------- armazenamento (Netlify Blobs) ----------
export const lojas = {
  reps: () => getStore({ name: 'representantes', consistency: 'strong' }),
  pedidos: () => getStore({ name: 'pedidos-representantes', consistency: 'strong' }),
  controle: () => getStore({ name: 'portal-controle', consistency: 'strong' })
}

// ---------- respostas ----------
export function json(status, corpo, extras = {}) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  })
  for (const [k, v] of Object.entries(extras)) {
    if (Array.isArray(v)) v.forEach((x) => headers.append(k, x))
    else headers.set(k, v)
  }
  return new Response(JSON.stringify(corpo), { status, headers })
}

export const erro = (status, mensagem, campos) => json(status, campos ? { ok: false, erro: mensagem, campos } : { ok: false, erro: mensagem })

// Aceita só POST com JSON vindo do próprio site (proteção contra envio forjado de outro site).
export async function lerJsonSeguro(req) {
  if (req.method !== 'POST') return { falha: erro(405, 'Método não permitido.') }
  const ct = req.headers.get('content-type') || ''
  if (!ct.toLowerCase().startsWith('application/json')) return { falha: erro(415, 'Formato inválido.') }
  const origem = req.headers.get('origin')
  if (origem) {
    let host
    try { host = new URL(origem).host } catch { host = '' }
    if (host !== new URL(req.url).host) return { falha: erro(403, 'Origem não permitida.') }
  }
  const bruto = await req.text()
  if (bruto.length > 200_000) return { falha: erro(413, 'Envio grande demais.') }
  try {
    const dados = JSON.parse(bruto)
    if (!dados || typeof dados !== 'object' || Array.isArray(dados)) throw new Error()
    return { dados }
  } catch {
    return { falha: erro(400, 'Dados inválidos.') }
  }
}

// ---------- texto ----------
export function txt(v, max = 200) {
  if (v === undefined || v === null) return ''
  return String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim().slice(0, max)
}
export function txtLongo(v, max = 2000) {
  if (v === undefined || v === null) return ''
  return String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\r\n?/g, '\n').trim().slice(0, max)
}
export const digitos = (v) => String(v ?? '').replace(/\D/g, '')
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// ---------- validações ----------
export function cpfValido(v) {
  const c = digitos(v)
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false
  let s = 0
  for (let i = 0; i < 9; i++) s += +c[i] * (10 - i)
  let d = (s * 10) % 11 % 10
  if (d !== +c[9]) return false
  s = 0
  for (let i = 0; i < 10; i++) s += +c[i] * (11 - i)
  d = (s * 10) % 11 % 10
  return d === +c[10]
}

export function cnpjValido(v) {
  const c = digitos(v)
  if (c.length !== 14 || /^(\d)\1{13}$/.test(c)) return false
  const calc = (n) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    let s = 0
    for (let i = 0; i < n; i++) s += +c[i] * pesos[i]
    const r = s % 11
    return r < 2 ? 0 : 11 - r
  }
  return calc(12) === +c[12] && calc(13) === +c[13]
}

export const emailValido = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) && v.length <= 160
export const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO']

export function lerEndereco(o, prefixo, erros) {
  const e = o && typeof o === 'object' ? o : {}
  const end = {
    cep: digitos(e.cep).slice(0, 8),
    rua: txt(e.rua, 160),
    numero: txt(e.numero, 20),
    complemento: txt(e.complemento, 80),
    bairro: txt(e.bairro, 80),
    cidade: txt(e.cidade, 80),
    uf: txt(e.uf, 2).toUpperCase()
  }
  if (end.cep.length !== 8) erros[`${prefixo}cep`] = 'CEP inválido.'
  for (const k of ['rua', 'numero', 'bairro', 'cidade']) if (!end[k]) erros[`${prefixo}${k}`] = 'Obrigatório.'
  if (!UFS.includes(end.uf)) erros[`${prefixo}uf`] = 'UF inválida.'
  return end
}

export function fmtCep(c) { return c && c.length === 8 ? `${c.slice(0, 5)}-${c.slice(5)}` : c }
export function fmtCpf(c) { return c.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') }
export function fmtCnpj(c) { return c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') }
export function fmtTel(t) {
  if (t.length === 11) return t.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3')
  if (t.length === 10) return t.replace(/^(\d{2})(\d{4})(\d{4})$/, '($1) $2-$3')
  return t
}
export function fmtEndereco(e) {
  if (!e) return ''
  const comp = e.complemento ? `, ${e.complemento}` : ''
  return `${e.rua}, ${e.numero}${comp}, ${e.bairro}, ${e.cidade}/${e.uf}, CEP ${fmtCep(e.cep)}`
}
export function fmtData(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso || ''
}

// ---------- senha ----------
export async function gerarHash(senha) {
  const sal = randomBytes(16)
  const h = await scrypt(senha, sal, 64, { N: 16384, r: 8, p: 1 })
  return `scrypt$${sal.toString('base64')}$${h.toString('base64')}`
}
export async function conferirSenha(senha, salvo) {
  const [alg, sal, h] = String(salvo || '').split('$')
  if (alg !== 'scrypt' || !sal || !h) return false
  const calc = await scrypt(senha, Buffer.from(sal, 'base64'), 64, { N: 16384, r: 8, p: 1 })
  const esperado = Buffer.from(h, 'base64')
  return esperado.length === calc.length && timingSafeEqual(esperado, calc)
}
export function senhaForte(s) {
  return typeof s === 'string' && s.length >= 8 && s.length <= 128 && /[A-Za-z]/.test(s) && /\d/.test(s)
}

export function iguaisSeguro(a, b) {
  const x = createHash('sha256').update(String(a)).digest()
  const y = createHash('sha256').update(String(b)).digest()
  return timingSafeEqual(x, y)
}
export const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex')
export const tokenAleatorio = (n = 32) => randomBytes(n).toString('base64url')

// ---------- sessão (cookie assinado, HttpOnly) ----------
// Segredo que assina o cookie de sessão. Usa SESSAO_SEGREDO se existir; senão gera um
// aleatório uma única vez e guarda no Netlify Blobs (nunca sai do servidor).
let segredoCache = ''
async function segredo() {
  if (segredoCache) return segredoCache
  const env = process.env.SESSAO_SEGREDO
  if (env && env.length >= 32) return (segredoCache = env)
  const st = lojas.controle()
  let s = await st.get('segredo-sessao')
  if (!s) {
    await st.set('segredo-sessao', randomBytes(48).toString('base64url'), { onlyIfNew: true })
    s = await st.get('segredo-sessao')
  }
  return (segredoCache = s)
}
const assinar = async (dados) => createHmac('sha256', await segredo()).update(dados).digest('base64url')
// Assinatura com um rótulo, para outros cookies (ex.: Portal de Despesas) não valerem como este.
export const assinarTexto = async (rotulo, dados) => createHmac('sha256', await segredo()).update(`${rotulo}|${dados}`).digest('base64url')

export async function criarCookieSessao(email, versao) {
  const exp = Date.now() + SESSAO_HORAS * 3600 * 1000
  const dados = Buffer.from(JSON.stringify({ e: email, v: versao, x: exp })).toString('base64url')
  const token = `${dados}.${await assinar(dados)}`
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSAO_HORAS * 3600}`
}
export const cookieSaida = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`

export function lerCookie(req, nome) {
  const c = req.headers.get('cookie') || ''
  for (const parte of c.split(';')) {
    const i = parte.indexOf('=')
    if (i > -1 && parte.slice(0, i).trim() === nome) return parte.slice(i + 1).trim()
  }
  return ''
}

// Devolve o cadastro do representante logado, ou null.
export async function repDaSessao(req) {
  const token = lerCookie(req, COOKIE)
  if (!token || !token.includes('.')) return null
  const [dados, ass] = token.split('.')
  let esperado
  try { esperado = await assinar(dados) } catch { return null }
  if (!ass || ass.length !== esperado.length || !timingSafeEqual(Buffer.from(ass), Buffer.from(esperado))) return null
  let s
  try { s = JSON.parse(Buffer.from(dados, 'base64url').toString()) } catch { return null }
  if (!s || typeof s.e !== 'string' || !(s.x > Date.now())) return null
  const rep = await lojas.reps().get(`rep/${s.e}`, { type: 'json' })
  if (!rep || rep.versaoSessao !== s.v || rep.status === 'bloqueado') return null
  return rep
}

// ---------- limite de tentativas ----------
// Conta tentativas por chave numa janela de tempo. Devolve true se passou do limite.
export async function excedeuLimite(chave, max, janelaMin) {
  const st = lojas.controle()
  const k = `limite/${sha256(chave)}`
  const agora = Date.now()
  const reg = (await st.get(k, { type: 'json' })) || { n: 0, ini: agora }
  if (agora - reg.ini > janelaMin * 60_000) { reg.n = 0; reg.ini = agora }
  reg.n += 1
  await st.setJSON(k, reg)
  return reg.n > max
}
export async function zerarLimite(chave) {
  await lojas.controle().delete(`limite/${sha256(chave)}`)
}

// ---------- avisos para a Fuzza (Netlify Forms) ----------
// Os avisos vão pelo mesmo recurso dos formulários de contato e vagas: a função envia uma
// submissão para um formulário do Netlify (declarado em formularios-portal.html) e o Netlify
// manda o e-mail para quem estiver configurado em Forms > notificações. Sem caixa de e-mail nem senha.
// Fora da produção (prévias), usa o formulário "<nome>-teste", para testes não chegarem ao destino real.
// Junta "rótulo: valor" em linhas. O tab no fim impede o Outlook de juntar as linhas
// ("removemos as quebras de linha extras").
export function emLinhas(pares) {
  return pares.map(([a, b]) => `${a}: ${b}\t`).join('\n')
}

export function nomeFormulario(nome, context) {
  const ctx = context?.deploy?.context
  return ctx && ctx !== 'production' ? `${nome}-teste` : nome
}

export async function enviarFormulario(req, context, nome, campos) {
  const corpo = new URLSearchParams({ 'form-name': nomeFormulario(nome, context) })
  for (const [k, v] of Object.entries(campos)) corpo.append(k, String(v ?? ''))
  try {
    const r = await fetch(`${new URL(req.url).origin}/formularios-portal.html`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: corpo.toString(),
      redirect: 'manual'
    })
    if (r.status >= 400) return { ok: false, motivo: `Netlify Forms respondeu ${r.status}` }
    return { ok: true }
  } catch (e) {
    return { ok: false, motivo: `Falha de rede ao enviar o formulário: ${e.message}` }
  }
}

// ---------- cópia por e-mail para o representante (SMTP da hospedagem) ----------
// Usa a caixa pedidos@fuzzatrade.com.br. Variáveis: SMTP_HOST, SMTP_PORTA (465), SMTP_USUARIO, SMTP_SENHA.
// Sem essas variáveis, a cópia simplesmente não é enviada (o aviso para a Fuzza não depende dela).
let transporteSmtp = null
export const smtpConfigurado = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USUARIO && process.env.SMTP_SENHA)

export async function enviarSmtp({ para, copia, responderPara, assunto, html, texto, anexos, remetente }) {
  if (!smtpConfigurado()) return { ok: false, motivo: 'SMTP não configurado.' }
  const usuario = process.env.SMTP_USUARIO
  try {
    if (!transporteSmtp) {
      const { default: nodemailer } = await import('nodemailer')
      const porta = Number(process.env.SMTP_PORTA || 465)
      transporteSmtp = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: porta,
        secure: porta === 465,
        auth: { user: usuario, pass: process.env.SMTP_SENHA },
        connectionTimeout: 8_000,
        greetingTimeout: 8_000,
        socketTimeout: 12_000
      })
    }
    await transporteSmtp.sendMail({
      from: { name: remetente || 'Fuzza Trade | Portal do Representante', address: usuario },
      to: para,
      ...(copia ? { cc: copia } : {}),
      ...(responderPara ? { replyTo: responderPara } : {}),
      subject: assunto, html, text: texto,
      ...(anexos && anexos.length ? { attachments: anexos } : {})
    })
    return { ok: true }
  } catch (e) {
    transporteSmtp = null
    return { ok: false, motivo: `SMTP falhou: ${e.code || ''} ${e.message}`.slice(0, 300) }
  }
}

// Dados públicos do representante (sem senha e campos internos).
export function repPublico(rep) {
  const { senhaHash, versaoSessao, ...resto } = rep
  return resto
}
