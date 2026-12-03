// POST /api/rep/senha
//   { acao: "pedir", email }            -> envia link de redefinição para o e-mail cadastrado
//   { acao: "redefinir", token, senha, senha2 } -> troca a senha e encerra as sessões antigas
import { lerJsonSeguro, erro, json, txt, lojas, excedeuLimite, enviarEmail, gerarHash, senhaForte, sha256, tokenAleatorio, criarCookieSessao, esc } from '../lib/comum.mjs'

const VALIDADE_MIN = 60

export default async (req, context) => {
  const { dados: d, falha } = await lerJsonSeguro(req)
  if (falha) return falha
  if (!process.env.SESSAO_SEGREDO) return erro(503, 'Portal em configuração. Tente mais tarde.')

  const reps = lojas.reps()
  const ctl = lojas.controle()

  if (d.acao === 'pedir') {
    const email = txt(d.email, 160).toLowerCase()
    const resposta = json(200, { ok: true, mensagem: 'Se este e-mail estiver cadastrado, você vai receber um link para criar uma nova senha em alguns minutos.' })
    if (!email) return erro(400, 'Informe o e-mail.')
    if ((await excedeuLimite(`senha-ip:${context?.ip || 'x'}`, 10, 60)) || (await excedeuLimite(`senha:${email}`, 3, 60))) return resposta
    const rep = await reps.get(`rep/${email}`, { type: 'json' })
    if (!rep || rep.status === 'bloqueado') return resposta
    const token = tokenAleatorio()
    await ctl.setJSON(`reset/${sha256(token)}`, { email, exp: Date.now() + VALIDADE_MIN * 60_000 })
    const link = `${new URL(req.url).origin}/representantes.html?redefinir=${token}`
    const envio = await enviarEmail({
      para: email,
      assunto: 'Fuzza Trade: redefinir sua senha do Portal do Representante',
      texto: `Olá, ${rep.nome}.\n\nPara criar uma nova senha, abra o link abaixo (vale por ${VALIDADE_MIN} minutos):\n${link}\n\nSe não foi você que pediu, ignore este e-mail.`,
      html: `<p>Olá, ${esc(rep.nome)}.</p><p>Para criar uma nova senha no Portal do Representante da Fuzza Trade, clique no link abaixo. Ele vale por ${VALIDADE_MIN} minutos.</p><p><a href="${esc(link)}">Criar nova senha</a></p><p style="color:#777">Se não foi você que pediu, ignore este e-mail.</p>`
    })
    if (!envio.ok) console.error('[rep-senha] e-mail não enviado:', envio.motivo)
    return resposta
  }

  if (d.acao === 'redefinir') {
    const token = txt(d.token, 100)
    if (!token) return erro(400, 'Link inválido.')
    if (await excedeuLimite(`redefinir-ip:${context?.ip || 'x'}`, 20, 60)) return erro(429, 'Muitas tentativas. Aguarde e tente de novo.')
    const chave = `reset/${sha256(token)}`
    const reg = await ctl.get(chave, { type: 'json' })
    if (!reg || reg.exp < Date.now()) return erro(400, 'Este link expirou ou já foi usado. Peça um novo em "Esqueci minha senha".')
    if (!senhaForte(d.senha)) return erro(422, 'Confira os campos destacados.', { nova_senha: 'Use 8 caracteres ou mais, com letras e números.' })
    if (d.senha !== d.senha2) return erro(422, 'Confira os campos destacados.', { nova_senha2: 'As senhas não conferem.' })
    const rep = await reps.get(`rep/${reg.email}`, { type: 'json' })
    if (!rep) return erro(400, 'Cadastro não encontrado.')
    rep.senhaHash = await gerarHash(d.senha)
    rep.versaoSessao = (rep.versaoSessao || 1) + 1
    rep.senhaAlteradaEm = new Date().toISOString()
    await reps.setJSON(`rep/${reg.email}`, rep)
    await ctl.delete(chave)
    return json(200, { ok: true }, { 'Set-Cookie': criarCookieSessao(reg.email, rep.versaoSessao) })
  }

  return erro(400, 'Ação inválida.')
}

export const config = { path: '/api/rep/senha' }
