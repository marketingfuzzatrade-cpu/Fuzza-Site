// POST /api/despesas/enviar : recebe o relatório (e uma leva de comprovantes) e manda por e-mail
// para o financeiro, com cópia para o funcionário. Os comprovantes vão em várias partes quando
// passam do tamanho de um envio: cada parte é um e-mail, e todas levam o mesmo número de relatório.
// Nada fica guardado no servidor depois do envio.
import { json, erro, txt, txtLongo, esc, fmtData, enviarSmtp, excedeuLimite } from '../lib/comum.mjs'
import { modo, funcionarioDaSessao, destino, origemOk } from '../lib/despesas.mjs'
import '../../assets/despesas-calc.js'

const C = globalThis.DespesasCalc
const MAX_DADOS = 300_000
const MAX_ARQUIVO = 3_000_000
const MAX_PARTE = 4_600_000
const MAX_GASTOS = 400
const ISO = /^\d{4}-\d{2}-\d{2}$/

const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const usd = (n) => 'US$ ' + Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const dec = (n, c = 2) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c })
const numero = (v, max) => { const n = Number(v); return isFinite(n) && n >= 0 && n <= max ? Math.round(n * 1e6) / 1e6 : 0 }

function tipoArquivo(buf) {
  if (buf.length < 12) return null
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { ext: 'png', mime: 'image/png' }
  if (buf.slice(0, 4).toString() === '%PDF') return { ext: 'pdf', mime: 'application/pdf' }
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return { ext: 'webp', mime: 'image/webp' }
  return null
}

// Limpa o relatório que veio do celular. Os totais são sempre recalculados aqui.
function lerRelatorio(d) {
  const rel = {
    id: txt(d.id, 40).replace(/[^A-Za-z0-9-]/g, ''),
    tipo: d.tipo === 'compra' ? 'compra' : 'viagem',
    nome: txt(d.nome, 120),
    cargo: txt(d.cargo, 80),
    destino: txt(d.destino, 160),
    pais: /^[A-Z]{2}$/.test(d.pais || '') ? d.pais : '',
    estado: txt(d.estado, 80),
    cidade: txt(d.cidade, 120),
    regiao: C.REGIOES[d.regiao] ? d.regiao : 'BR',
    ida: ISO.test(d.ida) ? d.ida : '',
    volta: ISO.test(d.volta) ? d.volta : '',
    motivo: txtLongo(d.motivo, 600),
    obs: txtLongo(d.obs, 1500),
    adiantamento: numero(d.adiantamento, 1e7),
    adiantamentoMoeda: /^(BRL|USD|EUR)$/.test(d.adiantamentoMoeda || '') ? d.adiantamentoMoeda : 'BRL',
    adiantamentoCotacao: numero(d.adiantamentoCotacao, 1000),
    pernoite: {},
    dolar: {},
    gastos: []
  }
  if (d.pernoite && typeof d.pernoite === 'object') {
    for (const [k, v] of Object.entries(d.pernoite).slice(0, 70)) if (ISO.test(k)) rel.pernoite[k] = !!v
  }
  if (d.dolar && typeof d.dolar === 'object') {
    for (const [k, v] of Object.entries(d.dolar).slice(0, 90)) if (ISO.test(k)) rel.dolar[k] = numero(v, 100)
  }
  const gastos = Array.isArray(d.gastos) ? d.gastos.slice(0, MAX_GASTOS) : []
  for (const g of gastos) {
    if (!g || typeof g !== 'object') continue
    const moeda = /^[A-Z]{3}$/.test(g.moeda) ? g.moeda : 'BRL'
    rel.gastos.push({
      id: txt(g.id, 40).replace(/[^A-Za-z0-9_-]/g, ''),
      data: ISO.test(g.data) ? g.data : rel.ida,
      categoria: C.CAT[g.categoria] ? g.categoria : 'outros',
      descricao: txt(g.descricao, 200),
      moeda,
      valor: numero(g.valor, 1e7),
      cotacao: moeda === 'BRL' ? 1 : numero(g.cotacao, 1e5),
      comprovante: !!g.comprovante,
      semComprovante: txt(g.semComprovante, 200)
    })
  }
  // Reembolso de compra: fora de viagem, sem destino, datas, diária nem adiantamento.
  if (rel.tipo === 'compra') {
    Object.assign(rel, { destino: '', pais: '', estado: '', cidade: '', ida: '', volta: '', adiantamento: 0, adiantamentoMoeda: 'BRL', adiantamentoCotacao: 0, pernoite: {}, dolar: {} })
    for (const g of rel.gastos) g.categoria = 'outros'
  }
  // Ordem fixa (data, depois a ordem de lançamento), para os números dos comprovantes baterem em todas as partes.
  rel.gastos = rel.gastos.map((g, i) => ({ ...g, _i: i })).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a._i - b._i))
  rel.gastos.forEach((g, i) => { g.n = i + 1; delete g._i })
  return rel
}

function erros(rel) {
  const e = {}
  if (!rel.id) e.id = 'Relatório sem número.'
  if (!rel.nome) e.nome = 'Informe o seu nome.'
  if (rel.tipo === 'compra') {
    if (!rel.gastos.length) e.gastos = 'O reembolso não tem compras.'
  } else {
    if (!rel.destino) e.destino = 'Informe o destino.'
    if (rel.adiantamentoMoeda !== 'BRL' && rel.adiantamento > 0 && !(rel.adiantamentoCotacao > 0)) e.adiantamento = 'Falta a cotação do adiantamento.'
    if (!rel.ida || !rel.volta || rel.volta < rel.ida) e.datas = 'Confira as datas de ida e volta.'
    if (!rel.gastos.length) e.gastos = 'O relatório não tem gastos.'
  }
  for (const g of rel.gastos) {
    if (!ISO.test(g.data || '')) { e.gastos = 'Há um gasto sem data.'; break }
    if (rel.tipo === 'compra' && !g.descricao) { e.gastos = 'Há uma compra sem descrição.'; break }
    if (!(g.valor > 0)) { e.gastos = 'Há um gasto sem valor.'; break }
    if (g.moeda !== 'BRL' && !(g.cotacao > 0)) { e.gastos = 'Há um gasto em outra moeda sem a cotação.'; break }
    if (!g.comprovante && !g.semComprovante) { e.gastos = 'Há um gasto sem comprovante e sem explicação.'; break }
  }
  return e
}

const nomePais = (c) => { try { return new Intl.DisplayNames(['pt-BR'], { type: 'region' }).of(c) || c } catch { return c } }
// "US$ 500,00 × 5,5686" quando o adiantamento veio em outra moeda.
const adiantOrig = (c) => c.adiantamentoMoeda === 'BRL' || !c.adiantamentoOriginal ? '' : `${c.adiantamentoMoeda === 'USD' ? 'US$' : '€'} ${dec(c.adiantamentoOriginal)} × ${dec(c.adiantamentoCotacao, 4)}`
const nomeCat = (id) => (C.CAT[id] ? C.CAT[id].nome : id)
const pad = (n) => String(n).padStart(2, '0')
const nomeComprovante = (g, ext, compra) => `${pad(g.n)}_${g.data}_${compra ? 'nota' : g.categoria}.${ext}`

function htmlRelatorio(rel, calc, email, quando) {
  const reg = calc.regiao
  const lim = reg.moeda === 'BRL' ? brl(reg.limite) : usd(reg.limite)
  const td = 'style="padding:6px 8px;border-bottom:1px solid #e3e5ec;vertical-align:top"'
  const tdr = 'style="padding:6px 8px;border-bottom:1px solid #e3e5ec;text-align:right;white-space:nowrap;vertical-align:top"'
  const th = 'style="padding:6px 8px;background:#13162a;color:#fff;text-align:left;font-weight:600"'
  const linhas = rel.gastos.map((g) => {
    const v = C.valorBrl(g)
    const orig = g.moeda === 'BRL' ? '' : `${g.moeda} ${dec(g.valor)} × ${dec(g.cotacao, 4)}`
    const comp = g.comprovante ? `nº ${pad(g.n)}` : `<span style="color:#b42318">sem comprovante: ${esc(g.semComprovante)}</span>`
    return `<tr><td ${td}>${pad(g.n)}</td><td ${td}>${esc(fmtData(g.data))}</td><td ${td}>${esc(nomeCat(g.categoria))}${g.descricao ? `<br><span style="color:#5b6275">${esc(g.descricao)}</span>` : ''}</td><td ${tdr}>${esc(orig)}</td><td ${tdr}><b>${brl(v)}</b></td><td ${td}>${comp}</td></tr>`
  }).join('')
  const dias = calc.dias.map((d) => {
    const ref = reg.moeda === 'BRL' ? brl(d.refeicoesBrl) : `${usd(d.refeicoesMoeda)}<br><span style="color:#5b6275">${brl(d.refeicoesBrl)}</span>`
    const exc = d.excessoBrl > 0 ? `<b style="color:#b42318">${reg.moeda === 'BRL' ? '' : usd(d.excessoMoeda) + ' = '}${brl(d.excessoBrl)}</b>` : '—'
    return `<tr><td ${td}>${esc(fmtData(d.dia))}</td><td ${td}>${d.pernoite ? 'Sim' : 'Não'}</td><td ${tdr}>${brl(d.totalBrl)}</td><td ${tdr}>${ref}</td><td ${tdr}>${reg.moeda === 'BRL' ? '' : d.dolar ? dec(d.dolar, 4) : '<span style="color:#b42318">falta</span>'}</td><td ${tdr}>${exc}</td></tr>`
  }).join('')
  const receber = calc.aReceber >= 0
    ? `Valor a receber<br><b style="font-size:18px">${brl(calc.aReceber)}</b>`
    : `Valor a devolver<br><b style="font-size:18px;color:#b42318">${brl(-calc.aReceber)}</b>`
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório de despesas ${esc(rel.id)}</title></head>
<body style="margin:0;padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#13162a;background:#fff">
<div style="max-width:860px;margin:0 auto">
<p style="margin:0 0 4px;font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#8a6d00">Fuzza Trade | Relatório de despesas</p>
<h1 style="margin:0 0 12px;font-size:22px">${esc(rel.nome)} · ${esc(rel.destino)}</h1>
<table style="border-collapse:collapse;margin:0 0 16px;font-size:14px">
<tr><td style="padding:2px 16px 2px 0;color:#5b6275">Relatório</td><td><b>${esc(rel.id)}</b></td></tr>
<tr><td style="padding:2px 16px 2px 0;color:#5b6275">Funcionário</td><td>${esc(rel.nome)}${rel.cargo ? ` (${esc(rel.cargo)})` : ''} · ${esc(email)}</td></tr>
<tr><td style="padding:2px 16px 2px 0;color:#5b6275">Destino</td><td>${esc([rel.cidade, rel.estado].filter(Boolean).join(', ') || rel.destino)}${rel.pais ? ` · ${esc(nomePais(rel.pais))}` : ''}</td></tr>
<tr><td style="padding:2px 16px 2px 0;color:#5b6275">Viagem</td><td>${esc(fmtData(rel.ida))} a ${esc(fmtData(rel.volta))} · ${esc(reg.nome)}</td></tr>
<tr><td style="padding:2px 16px 2px 0;color:#5b6275">Diária de refeição</td><td>${lim} por dia com pernoite (almoço + janta)</td></tr>
${rel.motivo ? `<tr><td style="padding:2px 16px 2px 0;color:#5b6275;vertical-align:top">Motivo</td><td>${esc(rel.motivo).replace(/\n/g, '<br>')}</td></tr>` : ''}
<tr><td style="padding:2px 16px 2px 0;color:#5b6275">Enviado em</td><td>${esc(quando)}</td></tr>
</table>
<table style="border-collapse:collapse;width:100%;margin:0 0 18px;background:#f4f6fb;border-radius:8px">
<tr><td style="padding:10px 12px">Total dos gastos<br><b style="font-size:18px">${brl(calc.totalGastos)}</b></td>
<td style="padding:10px 12px">Adiantamento<br><b style="font-size:18px">${brl(calc.adiantamento)}</b>${adiantOrig(calc) ? `<br><span style="font-size:12px;color:#5b6275">${esc(adiantOrig(calc))}</span>` : ''}</td>
<td style="padding:10px 12px">${receber}</td>
<td style="padding:10px 12px">Diferença de diária (desconto)<br><b style="font-size:18px;color:${calc.diferencaDiaria > 0 ? '#b42318' : '#13162a'}">${brl(calc.diferencaDiaria)}</b></td></tr>
</table>
${calc.semDolar.length ? `<p style="color:#b42318">Atenção: faltou a cotação do dólar em ${calc.semDolar.map(fmtData).join(', ')}. A diferença de diária desses dias não foi calculada.</p>` : ''}
<h2 style="font-size:16px;margin:18px 0 8px">Gastos</h2>
<table style="border-collapse:collapse;width:100%;font-size:13px">
<tr><th ${th}>Nº</th><th ${th}>Data</th><th ${th}>Categoria</th><th ${th}>Moeda original</th><th ${th}>Valor (R$)</th><th ${th}>Comprovante</th></tr>
${linhas}
</table>
<h2 style="font-size:16px;margin:18px 0 8px">Diária por dia</h2>
<table style="border-collapse:collapse;width:100%;font-size:13px">
<tr><th ${th}>Dia</th><th ${th}>Pernoite</th><th ${th}>Gastos do dia</th><th ${th}>Refeições próprias</th><th ${th}>Dólar (PTAX)</th><th ${th}>Passou da diária</th></tr>
${dias}
</table>
${rel.obs ? `<h2 style="font-size:16px;margin:18px 0 8px">Observações</h2><p>${esc(rel.obs).replace(/\n/g, '<br>')}</p>` : ''}
<p style="margin:20px 0 0;font-size:12px;color:#5b6275">Os comprovantes vão anexados com o mesmo número da tabela (ex.: 01_2025-03-05_almoco.jpg). Valores em outra moeda foram convertidos pela cotação informada no lançamento. Refeição de terceiros não entra na diária.</p>
</div></body></html>`
}

// Período das notas de um reembolso de compra: "05/12/2026" ou "02/12/2026 a 09/12/2026".
function periodoCompras(rel) {
  const d = rel.gastos.map((g) => g.data).filter(Boolean).sort()
  if (!d.length) return ''
  return d[0] === d[d.length - 1] ? fmtData(d[0]) : `${fmtData(d[0])} a ${fmtData(d[d.length - 1])}`
}

function htmlCompra(rel, calc, email, quando) {
  const td = 'style="padding:6px 8px;border-bottom:1px solid #e3e5ec;vertical-align:top"'
  const tdr = 'style="padding:6px 8px;border-bottom:1px solid #e3e5ec;text-align:right;white-space:nowrap;vertical-align:top"'
  const th = 'style="padding:6px 8px;background:#13162a;color:#fff;text-align:left;font-weight:600"'
  const linhas = rel.gastos.map((g) => {
    const orig = g.moeda === 'BRL' ? '' : `${g.moeda} ${dec(g.valor)} × ${dec(g.cotacao, 4)}`
    const comp = g.comprovante ? `nº ${pad(g.n)}` : `<span style="color:#b42318">sem comprovante: ${esc(g.semComprovante)}</span>`
    return `<tr><td ${td}>${pad(g.n)}</td><td ${td}>${esc(fmtData(g.data))}</td><td ${td}>${esc(g.descricao)}</td><td ${tdr}>${esc(orig)}</td><td ${tdr}><b>${brl(C.valorBrl(g))}</b></td><td ${td}>${comp}</td></tr>`
  }).join('')
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Reembolso de compra ${esc(rel.id)}</title></head>
<body style="margin:0;padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#13162a;background:#fff">
<div style="max-width:860px;margin:0 auto">
<p style="margin:0 0 4px;font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#8a6d00">Fuzza Trade | Reembolso de compra</p>
<h1 style="margin:0 0 12px;font-size:22px">${esc(rel.nome)} · Reembolso de compra</h1>
<table style="border-collapse:collapse;margin:0 0 16px;font-size:14px">
<tr><td style="padding:2px 16px 2px 0;color:#5b6275">Pedido</td><td><b>${esc(rel.id)}</b></td></tr>
<tr><td style="padding:2px 16px 2px 0;color:#5b6275">Funcionário</td><td>${esc(rel.nome)}${rel.cargo ? ` (${esc(rel.cargo)})` : ''} · ${esc(email)}</td></tr>
<tr><td style="padding:2px 16px 2px 0;color:#5b6275">Data das notas</td><td>${esc(periodoCompras(rel))}</td></tr>
${rel.motivo ? `<tr><td style="padding:2px 16px 2px 0;color:#5b6275;vertical-align:top">Para que foi</td><td>${esc(rel.motivo).replace(/\n/g, '<br>')}</td></tr>` : ''}
<tr><td style="padding:2px 16px 2px 0;color:#5b6275">Enviado em</td><td>${esc(quando)}</td></tr>
</table>
<table style="border-collapse:collapse;width:100%;margin:0 0 18px;background:#f4f6fb;border-radius:8px">
<tr><td style="padding:10px 12px">Valor a reembolsar<br><b style="font-size:18px">${brl(calc.aReceber)}</b></td></tr>
</table>
<h2 style="font-size:16px;margin:18px 0 8px">Compras</h2>
<table style="border-collapse:collapse;width:100%;font-size:13px">
<tr><th ${th}>Nº</th><th ${th}>Data</th><th ${th}>O que foi comprado</th><th ${th}>Moeda original</th><th ${th}>Valor (R$)</th><th ${th}>Comprovante</th></tr>
${linhas}
</table>
${rel.obs ? `<h2 style="font-size:16px;margin:18px 0 8px">Observações</h2><p>${esc(rel.obs).replace(/\n/g, '<br>')}</p>` : ''}
<p style="margin:20px 0 0;font-size:12px;color:#5b6275">Compra feita pelo funcionário com dinheiro próprio, fora de viagem. As notas vão anexadas com o mesmo número da tabela.</p>
</div></body></html>`
}

function csvRelatorio(rel, calc) {
  const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`
  const linhas = [['Nº', 'Data', 'Categoria', 'Descrição', 'Moeda', 'Valor original', 'Cotação (R$)', 'Valor (R$)', 'Comprovante'].map(q).join(';')]
  for (const g of rel.gastos) {
    linhas.push([pad(g.n), fmtData(g.data), nomeCat(g.categoria), g.descricao, g.moeda, dec(g.valor), dec(g.cotacao, 4), dec(C.valorBrl(g)), g.comprovante ? 'sim' : `não: ${g.semComprovante}`].map(q).join(';'))
  }
  linhas.push('')
  linhas.push([q('Total dos gastos'), q(dec(calc.totalGastos))].join(';'))
  if (rel.tipo !== 'compra') linhas.push([q('Adiantamento'), q(dec(calc.adiantamento)), q(adiantOrig(calc))].join(';'))
  linhas.push([q('Valor a receber'), q(dec(calc.aReceber))].join(';'))
  if (rel.tipo !== 'compra') linhas.push([q('Diferença de diária'), q(dec(calc.diferencaDiaria))].join(';'))
  return '﻿' + linhas.join('\r\n')
}

export default async (req, context) => {
  if (req.method !== 'POST') return erro(405, 'Método não permitido.')
  const md = modo(context)
  if (md === 'desligado') return erro(503, 'O portal de despesas ainda não está aberto.')
  if (!origemOk(req)) return erro(403, 'Origem não permitida.')
  const ct = (req.headers.get('content-type') || '').toLowerCase()
  if (!ct.startsWith('multipart/form-data')) return erro(415, 'Formato inválido.')

  const f = await funcionarioDaSessao(req, context)
  if (!f) return erro(401, 'Sua sessão acabou. Entre de novo; o rascunho continua salvo no aparelho.')
  if (await excedeuLimite(`desp-enviar:${f.email}`, 60, 60)) return erro(429, 'Muitos envios seguidos. Aguarde um pouco.')

  let form
  try { form = await req.formData() } catch { return erro(400, 'Envio incompleto. Tente de novo.') }
  const bruto = form.get('dados')
  if (typeof bruto !== 'string' || bruto.length > MAX_DADOS) return erro(400, 'Dados inválidos.')
  let d
  try { d = JSON.parse(bruto) } catch { return erro(400, 'Dados inválidos.') }
  if (!d || typeof d !== 'object') return erro(400, 'Dados inválidos.')

  const rel = lerRelatorio(d)
  const e = erros(rel)
  if (Object.keys(e).length) return erro(400, Object.values(e)[0], e)
  const calc = C.calcular(rel)

  const parte = Math.max(1, Math.min(50, parseInt(form.get('parte'), 10) || 1))
  const partes = Math.max(parte, Math.min(50, parseInt(form.get('partes'), 10) || 1))

  // Comprovantes desta parte: campos "c_<id do gasto>".
  const porId = new Map(rel.gastos.map((g) => [g.id, g]))
  const anexos = []
  let soma = 0
  for (const [campo, valor] of form.entries()) {
    if (!campo.startsWith('c_') || typeof valor === 'string') continue
    const g = porId.get(campo.slice(2))
    if (!g || !g.comprovante) return erro(400, 'Comprovante que não pertence a nenhum gasto.')
    if (valor.size > MAX_ARQUIVO) return erro(413, `O comprovante nº ${pad(g.n)} é grande demais.`)
    soma += valor.size
    if (soma > MAX_PARTE) return erro(413, 'Esta parte do envio ficou grande demais.')
    const buf = Buffer.from(await valor.arrayBuffer())
    const tipo = tipoArquivo(buf)
    if (!tipo) return erro(415, `O comprovante nº ${pad(g.n)} não é foto (JPG/PNG) nem PDF.`)
    anexos.push({ filename: nomeComprovante(g, tipo.ext, rel.tipo === 'compra'), content: buf, contentType: tipo.mime })
  }
  anexos.sort((a, b) => (a.filename < b.filename ? -1 : 1))

  const quando = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })
  const sufixo = partes > 1 ? ` (parte ${parte} de ${partes})` : ''
  const teste = md === 'teste' ? '[TESTE] ' : ''
  const compra = rel.tipo === 'compra'
  const assunto = compra
    ? `${teste}Reembolso de compra ${rel.id} | ${rel.nome} | ${periodoCompras(rel)} | ${brl(calc.aReceber)}${sufixo}`
    : `${teste}Relatório de despesas ${rel.id} | ${rel.nome} | ${rel.destino} | ${fmtData(rel.ida)} a ${fmtData(rel.volta)}${sufixo}`

  let html, texto
  if (parte === 1) {
    html = compra ? htmlCompra(rel, calc, f.email, quando) : htmlRelatorio(rel, calc, f.email, quando)
    texto = compra
      ? `Reembolso de compra ${rel.id}\n${rel.nome} (${f.email})\nData das notas: ${periodoCompras(rel)}\nValor a reembolsar: ${brl(calc.aReceber)}\n\nO pedido completo está no anexo .html e na planilha .csv.`
      : `Relatório de despesas ${rel.id}\n${rel.nome} (${f.email})\n${rel.destino}, ${fmtData(rel.ida)} a ${fmtData(rel.volta)}\nTotal dos gastos: ${brl(calc.totalGastos)}\nAdiantamento: ${brl(calc.adiantamento)}\nValor a receber: ${brl(calc.aReceber)}\nDiferença de diária: ${brl(calc.diferencaDiaria)}\n\nO relatório completo está no anexo .html e na planilha .csv.`
    const base = `${compra ? 'reembolso' : 'relatorio'}-${rel.id}`
    anexos.unshift(
      { filename: `${base}.html`, content: Buffer.from(html, 'utf8'), contentType: 'text/html; charset=utf-8' },
      { filename: `${base}.csv`, content: Buffer.from(csvRelatorio(rel, calc), 'utf8'), contentType: 'text/csv; charset=utf-8' }
    )
  } else {
    const nomes = anexos.map((a) => a.filename)
    html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#13162a"><p>Continuação do ${compra ? 'reembolso de compra' : 'relatório de despesas'} <b>${esc(rel.id)}</b> (${esc([rel.nome, rel.destino].filter(Boolean).join(', '))}).</p><p>Comprovantes desta parte:<br>${nomes.map(esc).join('<br>')}</p></div>`
    texto = `Continuação do ${compra ? 'reembolso de compra' : 'relatório de despesas'} ${rel.id} (${[rel.nome, rel.destino].filter(Boolean).join(', ')}).\nComprovantes desta parte:\n${nomes.join('\n')}`
  }

  const para = destino()
  if (md === 'teste') {
    return json(200, {
      ok: true, teste: true, parte, partes,
      email: { para, copia: f.email, assunto, html, anexos: anexos.map((a) => ({ nome: a.filename, tamanho: a.content.length })) },
      totais: { totalGastos: calc.totalGastos, aReceber: calc.aReceber, diferencaDiaria: calc.diferencaDiaria }
    })
  }

  const env = await enviarSmtp({ para, copia: f.email, responderPara: f.email, remetente: 'Fuzza Trade | Despesas', assunto, html, texto, anexos })
  if (!env.ok) {
    console.error('desp-enviar', rel.id, parte, env.motivo)
    return erro(502, 'O e-mail não saiu. O rascunho continua salvo; tente de novo em alguns minutos.')
  }
  return json(200, { ok: true, parte, partes, totais: { totalGastos: calc.totalGastos, aReceber: calc.aReceber, diferencaDiaria: calc.diferencaDiaria } })
}

export const config = { path: '/api/despesas/enviar' }
