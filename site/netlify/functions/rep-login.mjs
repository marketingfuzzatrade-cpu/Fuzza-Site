// POST /api/rep/login : confere e-mail e senha e abre a sessão (cookie HttpOnly).
import { lerJsonSeguro, erro, json, txt, lojas, conferirSenha, criarCookieSessao, excedeuLimite, zerarLimite, repPublico } from '../lib/comum.mjs'

const MSG = 'E-mail ou senha incorretos.'

export default async (req, context) => {
  const { dados: d, falha } = await lerJsonSeguro(req)
  if (falha) return falha
  if (!process.env.SESSAO_SEGREDO) return erro(503, 'Portal em configuração. Tente mais tarde.')

  const email = txt(d.email, 160).toLowerCase()
  const senha = typeof d.senha === 'string' ? d.senha.slice(0, 128) : ''
  if (!email || !senha) return erro(400, 'Informe e-mail e senha.')

  if ((await excedeuLimite(`login-ip:${context?.ip || 'x'}`, 30, 15)) || (await excedeuLimite(`login:${email}`, 6, 15))) {
    return erro(429, 'Muitas tentativas. Aguarde 15 minutos ou use "Esqueci minha senha".')
  }

  const rep = await lojas.reps().get(`rep/${email}`, { type: 'json' })
  // Mesmo sem cadastro, gasta o tempo do cálculo para não revelar quais e-mails existem.
  const ok = await conferirSenha(senha, rep?.senhaHash || 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + 'A'.repeat(86) + '==')
  if (!rep || !ok) return erro(401, MSG)
  if (rep.status === 'bloqueado') return erro(403, 'Seu acesso está suspenso. Fale com a Fuzza.')

  await zerarLimite(`login:${email}`)
  return json(200, { ok: true, rep: repPublico(rep) }, { 'Set-Cookie': criarCookieSessao(email, rep.versaoSessao) })
}

export const config = { path: '/api/rep/login' }
