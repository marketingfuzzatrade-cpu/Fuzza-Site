// POST /api/despesas/entrar : confere o código e abre a sessão (cookie HttpOnly).
import { lerJsonSeguro, erro, json, txt, excedeuLimite } from '../lib/comum.mjs'
import { modo, podeEntrar, normalizarCodigo, conferirCodigo, cookieDespesas } from '../lib/despesas.mjs'

export default async (req, context) => {
  const md = modo(context)
  if (md === 'desligado') return erro(503, 'O portal de despesas ainda não está aberto.')
  const { dados: d, falha } = await lerJsonSeguro(req)
  if (falha) return falha

  const email = txt(d.email, 160).toLowerCase()
  const codigo = normalizarCodigo(d.codigo)
  if (!email || !codigo) return erro(400, 'Informe o e-mail e o código.')

  if (await excedeuLimite(`desp-entrar-ip:${context?.ip || 'x'}`, 30, 15)) {
    return erro(429, 'Muitas tentativas. Aguarde 15 minutos.')
  }
  if (!podeEntrar(email, md) || !(await conferirCodigo(email, codigo))) {
    return erro(401, 'Código incorreto ou vencido. Peça um novo código.')
  }
  return json(200, { ok: true, email, teste: md === 'teste' }, { 'Set-Cookie': await cookieDespesas(email) })
}

export const config = { path: '/api/despesas/entrar' }
