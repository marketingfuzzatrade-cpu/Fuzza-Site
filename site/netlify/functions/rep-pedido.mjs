// POST /api/rep/pedido : recebe o pedido do representante logado, guarda uma cópia
// e manda tudo para a Fuzza pelo formulário "pedido-representante" do Netlify Forms (e-mail configurado no Netlify).
import {
  lerJsonSeguro, erro, json, txt, txtLongo, digitos, cnpjValido, emailValido, lerEndereco, lojas,
  repDaSessao, excedeuLimite, enviarFormulario, emLinhas, enviarSmtp, smtpConfigurado, esc, fmtCpf, fmtCnpj, fmtTel, fmtEndereco, fmtData, fmtCep
} from '../lib/comum.mjs'
import { randomBytes } from 'node:crypto'

const UNIDADES = ['un', 'pç', 'cx', 'm²', 'm', 'kg', 'jogo', 'kit', 'pallet']
const CONDICOES = ['À vista', 'Antecipado', '28 dias', '28/42 dias', '28/56 dias', '30/60 dias', '28/56/84 dias', '30/60/90 dias', 'Outra']
const FORMAS = ['Boleto', 'PIX', 'Transferência', 'Cartão', 'Outra']
const FRETES = ['CIF (frete por conta da Fuzza)', 'FOB (frete por conta do cliente)', 'A combinar']

const brl = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const num = (v) => {
  if (typeof v === 'number') return v
  const s = String(v ?? '').trim().replace(/\s|R\$/g, '')
  if (!s) return NaN
  return Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s)
}
const fmtQtd = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 })

export default async (req, context) => {
  const { dados: d, falha } = await lerJsonSeguro(req)
  if (falha) return falha
  const rep = await repDaSessao(req)
  if (!rep) return erro(401, 'Sua sessão expirou. Entre de novo para enviar o pedido.')
  if (await excedeuLimite(`pedido:${rep.email}`, 30, 60)) return erro(429, 'Muitos pedidos em pouco tempo. Aguarde alguns minutos.')

  const erros = {}
  const c = d.cliente && typeof d.cliente === 'object' ? d.cliente : {}
  const cliente = {
    razaoSocial: txt(c.razaoSocial, 160),
    nomeFantasia: txt(c.nomeFantasia, 120),
    cnpj: digitos(c.cnpj),
    ieIsento: c.ieIsento === true,
    ie: txt(c.ie, 20),
    comprador: txt(c.comprador, 120),
    telefone: digitos(c.telefone),
    email: txt(c.email, 160).toLowerCase(),
    emailNfe: txt(c.emailNfe, 160).toLowerCase(),
    enderecoFaturamento: lerEndereco(c.enderecoFaturamento, 'fat_', erros),
    entregaIgual: c.entregaIgual !== false,
    enderecoEntrega: null,
    horarioRecebimento: txt(c.horarioRecebimento, 120),
    obsEntrega: txt(c.obsEntrega, 300)
  }
  if (!cliente.entregaIgual) cliente.enderecoEntrega = lerEndereco(c.enderecoEntrega, 'ent_', erros)

  if (!cliente.razaoSocial) erros.cli_razaoSocial = 'Obrigatório.'
  if (!cnpjValido(cliente.cnpj)) erros.cli_cnpj = 'CNPJ inválido.'
  if (!cliente.ieIsento && !/^[0-9A-Za-z.\-/]{2,20}$/.test(cliente.ie)) erros.cli_ie = 'Informe a IE ou marque "Isento".'
  if (!cliente.comprador) erros.cli_comprador = 'Obrigatório.'
  if (cliente.telefone.length < 10 || cliente.telefone.length > 11) erros.cli_telefone = 'Informe DDD e número.'
  if (!emailValido(cliente.email)) erros.cli_email = 'E-mail inválido.'
  if (cliente.emailNfe && !emailValido(cliente.emailNfe)) erros.cli_emailNfe = 'E-mail inválido.'

  const brutos = Array.isArray(d.itens) ? d.itens.slice(0, 100) : []
  const itens = []
  brutos.forEach((it, i) => {
    const o = it && typeof it === 'object' ? it : {}
    const item = {
      codigo: txt(o.codigo, 40),
      descricao: txt(o.descricao, 200),
      acabamento: txt(o.acabamento, 80),
      unidade: UNIDADES.includes(o.unidade) ? o.unidade : 'un',
      quantidade: num(o.quantidade),
      preco: String(o.preco ?? '').trim() === '' ? null : num(o.preco),
      desconto: String(o.desconto ?? '').trim() === '' ? 0 : num(o.desconto)
    }
    if (!item.descricao) erros[`item_${i}_descricao`] = 'Descreva o produto.'
    if (!(item.quantidade > 0) || item.quantidade > 1e7) erros[`item_${i}_quantidade`] = 'Quantidade inválida.'
    if (item.preco !== null && !(item.preco >= 0 && item.preco < 1e8)) erros[`item_${i}_preco`] = 'Preço inválido.'
    if (!(item.desconto >= 0 && item.desconto <= 100)) erros[`item_${i}_desconto`] = 'Desconto entre 0 e 100%.'
    item.total = item.preco !== null && item.quantidade > 0 ? Math.round(item.quantidade * item.preco * (1 - item.desconto / 100) * 100) / 100 : null
    itens.push(item)
  })
  if (!itens.length) erros.itens = 'Adicione ao menos um produto.'

  const k = d.condicoes && typeof d.condicoes === 'object' ? d.condicoes : {}
  const condicoes = {
    tabelaPreco: txt(k.tabelaPreco, 60),
    condicaoPagamento: CONDICOES.includes(k.condicaoPagamento) ? k.condicaoPagamento : '',
    condicaoOutra: txt(k.condicaoOutra, 120),
    formaPagamento: FORMAS.includes(k.formaPagamento) ? k.formaPagamento : '',
    frete: FRETES.includes(k.frete) ? k.frete : '',
    transportadora: txt(k.transportadora, 120),
    prazoEntrega: txt(k.prazoEntrega, 10),
    ordemCompra: txt(k.ordemCompra, 40),
    observacoes: txtLongo(k.observacoes, 2000)
  }
  if (!condicoes.condicaoPagamento) erros.cond_condicaoPagamento = 'Escolha a condição de pagamento.'
  if (condicoes.condicaoPagamento === 'Outra' && !condicoes.condicaoOutra) erros.cond_condicaoOutra = 'Descreva a condição.'
  if (!condicoes.formaPagamento) erros.cond_formaPagamento = 'Escolha a forma de pagamento.'
  if (!condicoes.frete) erros.cond_frete = 'Escolha o tipo de frete.'
  if (condicoes.prazoEntrega && !/^\d{4}-\d{2}-\d{2}$/.test(condicoes.prazoEntrega)) erros.cond_prazoEntrega = 'Data inválida.'
  if (d.confirmacao !== true) erros.confirmacao = 'Confirme que os dados foram conferidos com o cliente.'

  if (Object.keys(erros).length) return erro(422, 'Confira os campos destacados.', erros)

  const agora = new Date()
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora).replace(/-/g, '')
  const numero = `${dia}-${randomBytes(3).toString('hex').toUpperCase()}`
  const quando = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }).format(agora)
  const comPreco = itens.filter((i) => i.total !== null)
  const totalGeral = comPreco.reduce((s, i) => s + i.total, 0)
  const totalTexto = comPreco.length ? `${brl(totalGeral)}${comPreco.length < itens.length ? ' (só dos itens com preço informado)' : ''}` : 'Preços a definir pela Fuzza'

  const { senhaHash, versaoSessao, ...repDados } = rep
  const pedido = { numero, criadoEm: agora.toISOString(), representante: repDados, cliente, itens, condicoes, totalGeral: comPreco.length ? totalGeral : null }
  await lojas.pedidos().setJSON(`pedido/${numero}`, pedido)

  // ---------- aviso para a Fuzza ----------
  const secRep = [
    ['Nome', rep.nome], ['Nome fantasia', rep.nomeFantasia], ['Razão social', rep.razaoSocial || '-'],
    ['CNPJ', fmtCnpj(rep.cnpj)], ['CPF', fmtCpf(rep.cpf)], ['Nascimento', fmtData(rep.nascimento)],
    ['E-mail', rep.email], ['WhatsApp', fmtTel(rep.whatsapp)], ['Telefone', rep.telefone ? fmtTel(rep.telefone) : '-'],
    ['Registro no Core', rep.core || '-'], ['Endereço', fmtEndereco(rep.endereco)],
    ['Estados de atuação', (rep.regiao?.ufs || []).join(', ')], ['Região de atuação', rep.regiao?.descricao || '-']
  ]
  const secCli = [
    ['Razão social', cliente.razaoSocial], ['Nome fantasia', cliente.nomeFantasia || '-'], ['CNPJ', fmtCnpj(cliente.cnpj)],
    ['Inscrição estadual', cliente.ieIsento ? 'Isento' : cliente.ie], ['Comprador / contato', cliente.comprador],
    ['Telefone', fmtTel(cliente.telefone)], ['E-mail', cliente.email], ['E-mail para NF-e', cliente.emailNfe || cliente.email],
    ['Endereço de faturamento', fmtEndereco(cliente.enderecoFaturamento)],
    ['Endereço de entrega', cliente.entregaIgual ? 'Mesmo do faturamento' : fmtEndereco(cliente.enderecoEntrega)],
    ['Horário de recebimento', cliente.horarioRecebimento || '-'], ['Observações de entrega', cliente.obsEntrega || '-']
  ]
  const secCond = [
    ['Condição de pagamento', condicoes.condicaoPagamento === 'Outra' ? `Outra: ${condicoes.condicaoOutra}` : condicoes.condicaoPagamento],
    ['Forma de pagamento', condicoes.formaPagamento], ['Tabela de preço', condicoes.tabelaPreco || '-'],
    ['Frete', condicoes.frete], ['Transportadora', condicoes.transportadora || '-'],
    ['Entrega desejada até', condicoes.prazoEntrega ? fmtData(condicoes.prazoEntrega) : '-'],
    ['Nº do pedido de compra do cliente', condicoes.ordemCompra || '-']
  ]

  const linhaItens = itens.map((it, i) => `${i + 1}. ${it.codigo ? `[${it.codigo}] ` : ''}${it.descricao}${it.acabamento ? ` (${it.acabamento})` : ''} | ${fmtQtd(it.quantidade)} ${it.unidade} | ${it.preco === null ? 'preço a definir' : brl(it.preco)}${it.desconto ? ` | desc. ${fmtQtd(it.desconto)}%` : ''}${it.total === null ? '' : ` | total ${brl(it.total)}`}\t`).join('\n')

  const envio = await enviarFormulario(req, context, 'pedido-representante', {
    subject: `Pedido ${numero} | ${cliente.razaoSocial} | Rep. ${rep.nome}`,
    numero,
    enviado_em: quando,
    email: rep.email,
    cliente: emLinhas(secCli),
    produtos: `${linhaItens}\nTOTAL: ${totalTexto}\t`,
    pagamento_entrega: emLinhas(secCond),
    observacoes: condicoes.observacoes || '-',
    representante: emLinhas(secRep)
  })
  if (!envio.ok) {
    console.error('[rep-pedido] aviso não enviado:', envio.motivo)
    await lojas.pedidos().setJSON(`pedido/${numero}`, { ...pedido, avisoEnviado: false, falhaAviso: envio.motivo })
    return json(502, { ok: false, numero, erro: `Seu pedido foi salvo com o número ${numero}, mas não conseguimos avisar a Fuzza agora. Avise a equipe da Fuzza informando esse número.` })
  }

  // ---------- cópia para o representante (melhor esforço: se falhar, o pedido segue valendo) ----------
  let copia = false
  if (smtpConfigurado()) {
    const teste = context?.deploy?.context && context.deploy.context !== 'production'
    const r = await enviarSmtp({
      para: rep.email,
      assunto: `${teste ? '[TESTE] ' : ''}Cópia do seu pedido ${numero} | ${cliente.razaoSocial}`,
      html: htmlCopia({ numero, quando, rep, itens, totalTexto, condicoes, secCli, secCond }),
      texto: [
        `Olá, ${rep.nome.split(' ')[0]}. Recebemos o seu pedido e ele já está com a equipe comercial da Fuzza.`,
        `PEDIDO Nº ${numero} | enviado em ${quando}`,
        `== CLIENTE A FATURAR ==\n${secCli.map(([a, b]) => `${a}: ${b}`).join('\n')}`,
        `== PRODUTOS ==\n${linhaItens.replace(/\t/g, '')}\nTOTAL: ${totalTexto}`,
        `== PAGAMENTO E ENTREGA ==\n${secCond.map(([a, b]) => `${a}: ${b}`).join('\n')}`,
        condicoes.observacoes ? `== OBSERVAÇÕES ==\n${condicoes.observacoes}` : '',
        'Este e-mail é automático. Para falar sobre o pedido, procure a equipe comercial da Fuzza informando o número acima.'
      ].filter(Boolean).join('\n\n')
    })
    copia = r.ok
    if (!r.ok) console.error('[rep-pedido] cópia ao representante não enviada:', r.motivo)
  }

  return json(200, { ok: true, numero, copia })
}

function htmlCopia({ numero, quando, rep, itens, totalTexto, condicoes, secCli, secCond }) {
  const tabela = (linhas) => `<table cellpadding="6" style="border-collapse:collapse;width:100%;font-size:14px">${linhas.map(([a, b]) => `<tr><td style="width:38%;color:#555;border-bottom:1px solid #eee;vertical-align:top"><b>${esc(a)}</b></td><td style="border-bottom:1px solid #eee">${esc(b)}</td></tr>`).join('')}</table>`
  const titulo = (t) => `<h2 style="margin:26px 0 8px;font-size:16px;color:#13162a;border-left:4px solid #fbbf26;padding-left:8px">${esc(t)}</h2>`
  const th = (t, al = 'left') => `<th style="text-align:${al};padding:6px;background:#13162a;color:#fff;font-size:13px">${t}</th>`
  const td = (t, al = 'left') => `<td style="text-align:${al};padding:6px;border-bottom:1px solid #eee;font-size:14px;vertical-align:top">${t}</td>`
  const tabItens = `<table cellpadding="0" style="border-collapse:collapse;width:100%">
<tr>${th('#')}${th('Código')}${th('Produto')}${th('Qtd', 'right')}${th('Un')}${th('Preço un.', 'right')}${th('Desc.', 'right')}${th('Total', 'right')}</tr>
${itens.map((it, i) => `<tr>${td(i + 1)}${td(esc(it.codigo || '-'))}${td(esc(it.descricao) + (it.acabamento ? `<br><span style="color:#777">${esc(it.acabamento)}</span>` : ''))}${td(fmtQtd(it.quantidade), 'right')}${td(esc(it.unidade))}${td(it.preco === null ? 'a definir' : brl(it.preco), 'right')}${td(it.desconto ? `${fmtQtd(it.desconto)}%` : '-', 'right')}${td(it.total === null ? '-' : brl(it.total), 'right')}</tr>`).join('')}
<tr><td colspan="7" style="text-align:right;padding:8px 6px;font-weight:bold">Total do pedido</td><td style="text-align:right;padding:8px 6px;font-weight:bold">${esc(totalTexto)}</td></tr></table>`
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#222;max-width:820px">
<p style="margin:0 0 4px;font-size:13px;color:#777">Portal do Representante · Fuzza Trade</p>
<h1 style="margin:0 0 6px;font-size:22px;color:#13162a">Cópia do pedido Nº ${esc(numero)}</h1>
<p style="margin:0 0 4px;color:#555">Olá, ${esc(rep.nome.split(' ')[0])}. Recebemos o seu pedido, enviado em ${esc(quando)}, e ele já está com a equipe comercial da Fuzza.</p>
${titulo('Cliente a faturar')}${tabela(secCli)}
${titulo('Produtos')}${tabItens}
${titulo('Pagamento e entrega')}${tabela(secCond)}
${condicoes.observacoes ? `${titulo('Observações do pedido')}<p style="white-space:pre-wrap;font-size:14px">${esc(condicoes.observacoes)}</p>` : ''}
<p style="margin-top:24px;font-size:12px;color:#888">Este e-mail é automático. Para falar sobre o pedido, procure a equipe comercial da Fuzza informando o número acima.</p></div>`
}

export const config = { path: '/api/rep/pedido' }
