// POST /api/loja/asaas-webhook : o Asaas avisa aqui quando um checkout é pago, cancelado ou expira.
// Só o webhook confirma pagamento (a volta do comprador para o site NÃO é confirmação).
// Ao confirmar: marca o pedido como pago, conta no estoque, avisa a equipe (Netlify Forms "venda-loja")
// e manda o comprovante do pedido ao comprador por e-mail (se o SMTP estiver configurado).
import {
  json, iguaisSeguro, enviarFormulario, emLinhas, enviarSmtp, smtpConfigurado, esc, fmtCpf, fmtCnpj, fmtTel, fmtEndereco
} from '../lib/comum.mjs'
import { lojaVendas, ambienteAsaas } from '../lib/loja-pregadeiras.mjs'

const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const ok = () => json(200, { ok: true })
const STATUS = { CHECKOUT_PAID: 'pago', CHECKOUT_CANCELED: 'cancelado', CHECKOUT_EXPIRED: 'expirado' }

// Só no sandbox: guarda o resultado da última chamada do Asaas para conferir o teste (GET devolve isso).
const anotar = async (context, dados) => {
  if (!ambienteAsaas(context).teste) return
  try { await lojaVendas().setJSON('diag/ultimo', { quando: new Date().toISOString(), ...dados }) } catch {}
}

export default async (req, context) => {
  if (req.method === 'GET' && ambienteAsaas(context).teste) {
    const d = await lojaVendas().get('diag/ultimo', { type: 'json' }).catch(() => null)
    return json(200, { ok: true, ultimo: d })
  }
  if (req.method !== 'POST') return json(405, { ok: false })
  const token = process.env.ASAAS_WEBHOOK_TOKEN || ''
  const recebido = req.headers.get('asaas-access-token') || ''
  if (token.length < 32 || !iguaisSeguro(token, recebido)) {
    await anotar(context, {
      resultado: 'token recusado',
      tokenNoSite: token.length < 32 ? `curto demais (${token.length} caracteres, mínimo 32)` : 'ok',
      tokenRecebidoTamanho: recebido.length, tokenDoSiteTamanho: token.length
    })
    return json(401, { ok: false })
  }

  let ev
  try { ev = JSON.parse(await req.text()) } catch { return json(400, { ok: false }) }
  const novoStatus = STATUS[ev?.event]
  await anotar(context, { resultado: 'recebido', evento: ev?.event || null, checkout: ev?.checkout?.id || null })
  const checkoutId = ev?.checkout?.id
  // Eventos que não interessam: responde 200 para o Asaas não pausar a fila.
  if (!novoStatus || !checkoutId) return ok()

  const st = lojaVendas()
  const chaveEvento = `eventos/${String(ev.id || `${ev.event}-${checkoutId}`).replace(/[^\w.-]/g, '_')}`
  if (await st.get(chaveEvento)) return ok()

  const numero = await st.get(`checkout/${checkoutId}`)
  const pedido = numero ? await st.get(`pedidos/${numero}`, { type: 'json' }) : null
  if (!pedido) {
    console.error(`[loja-webhook] checkout ${checkoutId} sem pedido no site (${ev.event})`)
    await st.set(chaveEvento, new Date().toISOString())
    return ok()
  }
  if (pedido.status === 'pago') { await st.set(chaveEvento, new Date().toISOString()); return ok() }

  pedido.status = novoStatus
  pedido[`${novoStatus}Em`] = new Date().toISOString()
  await st.setJSON(`pedidos/${pedido.numero}`, pedido)

  if (novoStatus === 'pago') {
    for (const it of pedido.itens) {
      const k = `vendidos/${it.id}`
      const atual = Number(await st.get(k)) || 0
      await st.set(k, String(atual + it.quantidade))
    }
    await avisar(req, context, pedido)
  }
  await st.set(chaveEvento, new Date().toISOString())
  return ok()
}

async function avisar(req, context, p) {
  const c = p.comprador
  const doc = c.documento.length === 11 ? `CPF ${fmtCpf(c.documento)}` : `CNPJ ${fmtCnpj(c.documento)}`
  const teste = p.ambiente !== 'producao'
  const produtos = p.itens.map((it) => `${it.quantidade} x ${it.nome} (Ref. ${it.ref}) a ${brl(it.preco)}`).join('\n')
  const quando = new Date(p.pagoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })

  const r = await enviarFormulario(req, context, 'venda-loja', {
    subject: `${teste ? '[TESTE] ' : ''}Venda paga ${p.numero} | ${c.nome} | ${brl(p.total)}`,
    numero: p.numero,
    pago_em: quando,
    email: c.email,
    comprador: emLinhas([['Nome', c.nome], ['Documento', doc], ['E-mail', c.email], ['Telefone', fmtTel(c.telefone)], ['Endereço', fmtEndereco(c.endereco)]]),
    produtos,
    entrega: `${p.entrega.nome}${p.entrega.valor ? ` (${brl(p.entrega.valor)})` : ''}`,
    total: brl(p.total),
    asaas: `Checkout ${p.checkoutId} (${p.ambiente})`
  })
  if (!r.ok) console.error('[loja-webhook] aviso à equipe não enviado:', r.motivo)

  if (!smtpConfigurado()) return
  const linhas = p.itens.map((it) => `<tr><td style="padding:6px;border-bottom:1px solid #eee">${it.quantidade} x ${esc(it.nome)}<br><span style="color:#777">Ref. ${esc(it.ref)}</span></td><td style="padding:6px;border-bottom:1px solid #eee;text-align:right">${brl(it.preco * it.quantidade)}</td></tr>`).join('')
  const m = await enviarSmtp({
    para: c.email,
    remetente: 'Fuzza',
    assunto: `${teste ? '[TESTE] ' : ''}Pagamento confirmado | Pedido ${p.numero}`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;color:#222;max-width:640px">
<h1 style="font-size:22px;color:#13162a;margin:0 0 8px">Pagamento confirmado</h1>
<p>Olá, ${esc(c.nome.split(' ')[0])}. Recebemos o pagamento do seu pedido <b>${esc(p.numero)}</b>. Obrigado pela compra!</p>
<table cellpadding="0" style="border-collapse:collapse;width:100%;font-size:14px">${linhas}
${p.entrega.valor ? `<tr><td style="padding:6px">Entrega</td><td style="padding:6px;text-align:right">${brl(p.entrega.valor)}</td></tr>` : ''}
<tr><td style="padding:8px 6px;font-weight:bold">Total</td><td style="padding:8px 6px;text-align:right;font-weight:bold">${brl(p.total)}</td></tr></table>
<p><b>Entrega:</b> ${esc(p.entrega.nome)}. A nossa equipe vai entrar em contato pelo telefone ou e-mail informados para combinar a entrega ou a retirada.</p>
<p style="font-size:12px;color:#888">Este e-mail é automático. Guarde o número do pedido para falar com a nossa equipe.</p></div>`,
    texto: `Pagamento confirmado. Pedido ${p.numero}.\n\n${produtos}\nTotal: ${brl(p.total)}\nEntrega: ${p.entrega.nome}\n\nA nossa equipe vai entrar em contato para combinar a entrega ou a retirada.`
  })
  if (!m.ok) console.error('[loja-webhook] e-mail ao comprador não enviado:', m.motivo)
}

export const config = { path: '/api/loja/asaas-webhook' }
