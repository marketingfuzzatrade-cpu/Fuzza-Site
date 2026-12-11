// POST /api/despesas/codigo : manda um código de entrada para o e-mail do funcionário.
import { lerJsonSeguro, erro, json, txt, esc, excedeuLimite, enviarSmtp } from '../lib/comum.mjs'
import { modo, podeEntrar, novoCodigo, guardarCodigo, precisaCodigoAcesso, codigoAcessoConfere } from '../lib/despesas.mjs'

const MSG = 'Se o seu e-mail estiver liberado, o código chega em instantes. Confira também a caixa de spam.'

export default async (req, context) => {
  const md = modo(context)
  if (md === 'desligado') return erro(503, 'O portal de despesas ainda não está aberto.')
  const { dados: d, falha } = await lerJsonSeguro(req)
  if (falha) return falha

  const email = txt(d.email, 160).toLowerCase()
  if (!email) return erro(400, 'Informe o seu e-mail.')

  if ((await excedeuLimite(`desp-codigo-ip:${context?.ip || 'x'}`, 20, 15)) || (await excedeuLimite(`desp-codigo:${email}`, 4, 15))) {
    return erro(429, 'Muitos pedidos de código. Aguarde 15 minutos e tente de novo.')
  }
  if (!podeEntrar(email, md)) return json(200, { ok: true, mensagem: MSG })
  if (precisaCodigoAcesso(email) && !codigoAcessoConfere(d.acesso)) {
    if (await excedeuLimite(`desp-acesso:${context?.ip || 'x'}`, 8, 15)) return erro(429, 'Muitas tentativas. Aguarde 15 minutos e tente de novo.')
    return json(403, { ok: false, campo: 'acesso', erro: 'Código da empresa errado. Confira o código que a Fuzza passou para os funcionários.' })
  }

  const codigo = novoCodigo()
  await guardarCodigo(email, codigo)

  // Prévia de teste: nenhum e-mail sai, o código aparece na tela.
  if (md === 'teste') return json(200, { ok: true, teste: true, codigo, mensagem: 'Modo de teste: nenhum e-mail foi enviado. Use o código abaixo.' })

  const bonito = `${codigo.slice(0, 4)}-${codigo.slice(4)}`
  const env = await enviarSmtp({
    para: email,
    remetente: 'Fuzza Trade | Despesas',
    assunto: `Seu código de acesso: ${bonito}`,
    texto: `Seu código para entrar no Portal de Despesas da Fuzza é ${bonito}.\nEle vale por 10 minutos.\nSe não foi você quem pediu, ignore este e-mail.`,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#13162a">
<p>Seu código para entrar no Portal de Despesas da Fuzza:</p>
<p style="font-size:28px;font-weight:700;letter-spacing:4px;margin:16px 0">${esc(bonito)}</p>
<p>Ele vale por 10 minutos. Se não foi você quem pediu, ignore este e-mail.</p></div>`
  })
  if (!env.ok) {
    console.error('desp-codigo', env.motivo)
    return erro(502, 'Não consegui enviar o código agora. Tente de novo em alguns minutos.')
  }
  return json(200, { ok: true, mensagem: MSG })
}

export const config = { path: '/api/despesas/codigo' }
