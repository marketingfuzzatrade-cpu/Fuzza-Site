// POST /api/loja/checkout : recebe o carrinho e os dados do comprador, cria o checkout no Asaas
// e devolve o link da página de pagamento. O preço vem SEMPRE de lib/loja-pregadeiras.mjs.
import { randomBytes } from 'node:crypto'
import {
  lerJsonSeguro, erro, json, txt, digitos, cpfValido, cnpjValido, emailValido, lerEndereco, excedeuLimite
} from '../lib/comum.mjs'
import {
  OFERTA, ambienteAsaas, asaasConfigurado, ofertaEncerrada, precoDe, vendidos, lojaVendas
} from '../lib/loja-pregadeiras.mjs'

const arred = (n) => Math.round(n * 100) / 100

function numeroPedido() {
  const d = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10).replace(/-/g, '')
  return `FZ-${d}-${randomBytes(3).toString('hex').toUpperCase()}`
}

async function imagemBase64(origem, caminho) {
  try {
    const r = await fetch(`${origem}/${caminho}`)
    if (!r.ok) return ''
    return Buffer.from(await r.arrayBuffer()).toString('base64')
  } catch { return '' }
}

export default async (req, context) => {
  const { dados: d, falha } = await lerJsonSeguro(req)
  if (falha) return falha

  const ip = req.headers.get('x-nf-client-connection-ip') || context?.ip || 'sem-ip'
  if (await excedeuLimite(`loja:${ip}`, 20, 60)) return erro(429, 'Muitas tentativas em pouco tempo. Aguarde alguns minutos.')

  const amb = ambienteAsaas(context)
  if (!asaasConfigurado()) return erro(503, 'O pagamento on-line ainda não está ligado. Fale com a nossa equipe pelo link da bio.')
  if (ofertaEncerrada()) return erro(410, 'Esta oferta já foi encerrada.')

  // ---------- itens ----------
  const pedidoItens = d.itens && typeof d.itens === 'object' ? d.itens : {}
  const itens = []
  for (const p of OFERTA.produtos) {
    const q = Number(pedidoItens[p.id] || 0)
    if (!q) continue
    if (!Number.isInteger(q) || q < 1 || q > OFERTA.maxPorCompra) return erro(400, `Quantidade inválida para ${p.nome}.`)
    const preco = precoDe(p, amb)
    if (preco == null) return erro(409, `${p.nome} ainda não está à venda.`)
    if (p.estoque != null && (await vendidos(p.id)) + q > p.estoque) return erro(409, `Não há unidades suficientes de ${p.nome}.`)
    itens.push({ id: p.id, nome: p.nome, ref: p.ref, imagem: p.imagem, quantidade: q, preco })
  }
  if (!itens.length) return erro(400, 'Escolha ao menos uma pregadeira.')

  const entrega = OFERTA.entrega.find((e) => e.id === d.entrega) || null
  if (!entrega) return erro(400, 'Escolha a forma de entrega.')

  // ---------- comprador ----------
  const erros = {}
  const c = d.comprador && typeof d.comprador === 'object' ? d.comprador : {}
  const comprador = {
    nome: txt(c.nome, 120),
    documento: digitos(c.documento),
    email: txt(c.email, 160).toLowerCase(),
    telefone: digitos(c.telefone),
    endereco: lerEndereco(c.endereco, 'end_', erros)
  }
  if (comprador.nome.length < 3) erros.nome = 'Informe o nome completo ou a razão social.'
  const doc = comprador.documento
  if (!(doc.length === 11 ? cpfValido(doc) : doc.length === 14 ? cnpjValido(doc) : false)) erros.documento = 'CPF ou CNPJ inválido.'
  if (!emailValido(comprador.email)) erros.email = 'E-mail inválido.'
  if (comprador.telefone.length < 10 || comprador.telefone.length > 11) erros.telefone = 'Informe DDD e número.'
  if (d.aceite !== true) erros.aceite = 'Confirme que leu as condições da venda.'
  if (Object.keys(erros).length) return erro(400, 'Confira os campos destacados.', erros)

  // ---------- checkout no Asaas ----------
  const origem = new URL(req.url).origin
  const numero = numeroPedido()
  const itensAsaas = []
  for (const it of itens) {
    itensAsaas.push({
      externalReference: it.id,
      name: it.nome.slice(0, 30),
      description: `Ref. ${it.ref} · Venda exclusiva Fuzza`.slice(0, 150),
      quantity: it.quantidade,
      value: it.preco,
      imageBase64: await imagemBase64(origem, it.imagem)
    })
  }
  if (entrega.valor > 0) {
    itensAsaas.push({
      externalReference: `entrega-${entrega.id}`,
      name: 'Entrega'.slice(0, 30),
      description: entrega.nome.slice(0, 150),
      quantity: 1,
      value: entrega.valor,
      imageBase64: itensAsaas[0].imageBase64
    })
  }
  const total = arred(itens.reduce((s, it) => s + it.preco * it.quantidade, 0) + (entrega.valor || 0))

  const end = comprador.endereco
  const corpo = {
    billingTypes: OFERTA.formasPagamento,
    chargeTypes: OFERTA.maxParcelas > 1 ? ['DETACHED', 'INSTALLMENT'] : ['DETACHED'],
    ...(OFERTA.maxParcelas > 1 ? { installment: { maxInstallmentCount: OFERTA.maxParcelas } } : {}),
    minutesToExpire: 60,
    externalReference: numero,
    callback: {
      successUrl: `${origem}/compra-confirmada.html?n=${numero}`,
      cancelUrl: `${origem}/pregadeiras-meite.html?status=cancelado`,
      expiredUrl: `${origem}/pregadeiras-meite.html?status=expirado`
    },
    items: itensAsaas,
    customerData: {
      name: comprador.nome,
      cpfCnpj: doc,
      email: comprador.email,
      phone: comprador.telefone,
      address: end.rua,
      ...(/^\d+$/.test(end.numero) ? { addressNumber: Number(end.numero) } : {}),
      complement: [/^\d+$/.test(end.numero) ? '' : end.numero, end.complemento].filter(Boolean).join(' ').slice(0, 255) || undefined,
      province: end.bairro,
      postalCode: end.cep
    }
  }

  let resp, corpoResp
  try {
    resp = await fetch(`${amb.api}/checkouts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'FuzzaSite/1.0',
        access_token: process.env.ASAAS_API_KEY
      },
      body: JSON.stringify(corpo)
    })
    corpoResp = await resp.json().catch(() => ({}))
  } catch (e) {
    console.error('[loja-checkout] falha de rede com o Asaas:', e.message)
    return erro(502, 'Não conseguimos abrir o pagamento agora. Tente de novo em alguns minutos.')
  }
  if (!resp.ok || !corpoResp.id) {
    const desc = Array.isArray(corpoResp.errors) ? corpoResp.errors.map((x) => `${x.code}: ${x.description}`).join(' | ') : ''
    console.error(`[loja-checkout] Asaas ${amb.nome} respondeu ${resp.status}: ${desc}`.slice(0, 600))
    // No sandbox mostramos o motivo do Asaas para facilitar o teste; em produção nunca.
    return erro(502, amb.teste && desc ? `Asaas (teste) recusou: ${desc}`.slice(0, 400) : 'Não conseguimos abrir o pagamento agora. Tente de novo em alguns minutos.')
  }

  const link = corpoResp.link || `https://${amb.teste ? 'sandbox.' : ''}asaas.com/checkoutSession/show?id=${encodeURIComponent(corpoResp.id)}`
  const st = lojaVendas()
  const pedido = {
    numero,
    criadoEm: new Date().toISOString(),
    ambiente: amb.nome,
    status: 'aguardando pagamento',
    checkoutId: corpoResp.id,
    comprador,
    itens: itens.map(({ imagem, ...resto }) => resto),
    entrega: { id: entrega.id, nome: entrega.nome, valor: entrega.valor || 0 },
    total
  }
  await st.setJSON(`pedidos/${numero}`, pedido)
  await st.set(`checkout/${corpoResp.id}`, numero)

  return json(200, { ok: true, numero, link })
}

export const config = { path: '/api/loja/checkout' }
