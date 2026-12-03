// Entrega os números do painel para a TV.
// GET /api/painel/dados  (cabeçalho Authorization: Bearer PAINEL_CHAVE, ou ?k=PAINEL_CHAVE)
//
// Para não estourar o limite de requisições do Mercado Livre, o resultado fica guardado
// por 60 s: várias TVs/abas abertas fazem no máximo uma consulta por minuto ao ML.
// Os dias fechados do mês ficam salvos (um registro por dia) e só são recalculados
// nos 2 dias mais recentes, para pegar cancelamentos tardios.
import {
  loja, json, chaveConfere, chaveDoPedido, tokenValido, ml, emLotes,
  pedidosPagos, resumoPedidos, diaBR, somaDias, inicioDoDia, fimDoDia, horaBR
} from '../lib/painel-ml.mjs'

const CACHE_MS = 60_000
const DIAS_POR_EXECUCAO = 3

const minutoBR = (iso) => {
  const d = new Date(new Date(iso).getTime() - 3 * 3600_000)
  return d.getUTCHours() * 60 + d.getUTCMinutes()
}

function porHora(pedidos) {
  const h = new Array(24).fill(0)
  for (const p of pedidos) h[horaBR(p.date_created)] += Number(p.total_amount) || 0
  return h.map((v) => Math.round(v * 100) / 100)
}

async function resumoDoDia(s, dia, sellerId, token, hojeBR) {
  const chave = `dia/${dia}`
  const salvo = await s.get(chave, { type: 'json' })
  const recente = dia >= somaDias(hojeBR, -2)
  if (salvo && (!recente || Date.now() - salvo.calculadoEm < 3 * 3600_000)) return { ...salvo, novo: false }
  const { pedidos, completo } = await pedidosPagos(sellerId, inicioDoDia(dia), fimDoDia(dia), token)
  const r = {
    ...resumoPedidos(pedidos),
    porHora: porHora(pedidos),
    // [minuto do dia, valor] para comparar "ontem até este horário"
    vendas: pedidos.map((p) => [minutoBR(p.date_created), Math.round((Number(p.total_amount) || 0) * 100) / 100]),
    completo,
    calculadoEm: Date.now()
  }
  await s.setJSON(chave, r)
  return { ...r, novo: true }
}

async function montar(t) {
  const s = loja()
  const agora = new Date()
  const hoje = diaBR(agora)
  const ontem = somaDias(hoje, -1)
  const avisos = []
  const tok = t.access_token
  const seller = t.user_id

  // ----- hoje (sempre ao vivo) -----
  const hojeRes = await pedidosPagos(seller, inicioDoDia(hoje), agora.toISOString(), tok)
  const resHoje = resumoPedidos(hojeRes.pedidos)
  if (!hojeRes.completo) avisos.push('Muitos pedidos hoje: parte dos números de hoje está estimada.')

  // ----- ontem + dias do mês -----
  const diasDoMes = []
  for (let d = `${hoje.slice(0, 8)}01`; d < hoje; d = somaDias(d, 1)) diasDoMes.push(d)
  const precisa = new Set([ontem, ...diasDoMes])
  const resumos = {}
  let calculados = 0
  for (const d of [...precisa].sort().reverse()) {
    const salvo = await s.get(`dia/${d}`, { type: 'json' })
    const recente = d >= somaDias(hoje, -2)
    const valido = salvo && (!recente || Date.now() - salvo.calculadoEm < 3 * 3600_000)
    if (valido) { resumos[d] = salvo; continue }
    if (calculados >= DIAS_POR_EXECUCAO) { if (salvo) resumos[d] = salvo; continue }
    resumos[d] = await resumoDoDia(s, d, seller, tok, hoje)
    calculados++
  }
  const minAgora = minutoBR(agora.toISOString())
  const rOntem = resumos[ontem]
  const ontemAteAgora = rOntem
    ? rOntem.vendas.filter(([m]) => m <= minAgora).reduce((a, [, v]) => ({ faturamento: a.faturamento + v, pedidos: a.pedidos + 1 }), { faturamento: 0, pedidos: 0 })
    : null

  const mes = { faturamento: resHoje.faturamento, pedidos: resHoje.pedidos, unidades: resHoje.unidades, diasCalculados: 1, diasTotal: diasDoMes.length + 1 }
  for (const d of diasDoMes) {
    if (!resumos[d]) continue
    mes.faturamento += resumos[d].faturamento
    mes.pedidos += resumos[d].pedidos
    mes.unidades += resumos[d].unidades
    mes.diasCalculados++
  }
  mes.faturamento = Math.round(mes.faturamento * 100) / 100
  mes.completo = mes.diasCalculados === mes.diasTotal
  if (!mes.completo) avisos.push(`Somando o mês: ${mes.diasCalculados} de ${mes.diasTotal} dias já calculados.`)

  // ----- mais vendidos hoje + últimas vendas -----
  const itens = new Map()
  for (const p of hojeRes.pedidos) {
    for (const it of p.order_items || []) {
      const id = it.item?.id
      if (!id) continue
      const atual = itens.get(id) || { id, titulo: it.item.title, unidades: 0, faturamento: 0 }
      atual.unidades += Number(it.quantity) || 0
      atual.faturamento += (Number(it.unit_price) || 0) * (Number(it.quantity) || 0)
      itens.set(id, atual)
    }
  }
  const maisVendidos = [...itens.values()].sort((a, b) => b.unidades - a.unidades || b.faturamento - a.faturamento).slice(0, 5)
  if (maisVendidos.length) {
    try {
      const fotos = await ml(`/items?ids=${maisVendidos.map((i) => i.id).join(',')}&attributes=id,secure_thumbnail,thumbnail`, tok)
      const mapa = new Map(fotos.filter((f) => f.code === 200).map((f) => [f.body.id, f.body.secure_thumbnail || f.body.thumbnail]))
      for (const i of maisVendidos) i.foto = mapa.get(i.id) || null
    } catch { /* sem fotos, segue */ }
  }
  const ultimas = hojeRes.pedidos.slice(0, 8).map((p) => ({
    quando: p.date_created,
    titulo: p.order_items?.[0]?.item?.title || 'Pedido',
    unidades: (p.order_items || []).reduce((a, i) => a + (Number(i.quantity) || 0), 0),
    valor: Number(p.total_amount) || 0
  }))

  // ----- atenção: perguntas e reclamações -----
  const [perguntas, reclamacoes] = await emLotes([
    async () => {
      try { return (await ml(`/questions/search?seller_id=${seller}&status=UNANSWERED&api_version=4&limit=1`, tok)).total ?? null } catch (e) { console.error(e.message); return null }
    },
    async () => {
      try { return (await ml('/post-purchase/v1/claims/search?status=opened&limit=1', tok)).paging?.total ?? null } catch (e) { console.error(e.message); return null }
    }
  ], 2)

  const metaMes = Number(process.env.META_MES) || null
  const metaDia = Number(process.env.META_DIA) || null

  return {
    conectado: true,
    demo: false,
    loja: t.nickname || null,
    geradoEm: agora.toISOString(),
    hoje: { ...resHoje, ticket: resHoje.pedidos ? resHoje.faturamento / resHoje.pedidos : 0, porHora: porHora(hojeRes.pedidos) },
    ontem: rOntem ? { faturamento: rOntem.faturamento, pedidos: rOntem.pedidos, porHora: rOntem.porHora, ateAgora: ontemAteAgora } : null,
    mes,
    metas: { dia: metaDia, mes: metaMes },
    maisVendidos,
    ultimas,
    perguntas,
    reclamacoes,
    avisos
  }
}

export default async (req) => {
  if (!chaveConfere(chaveDoPedido(req), process.env.PAINEL_CHAVE)) return json(401, { erro: 'chave' })
  const s = loja()
  const cache = await s.get('cache', { type: 'json' })
  if (cache && Date.now() - cache.em < CACHE_MS) return json(200, cache.dados)

  let t
  try {
    t = await tokenValido()
  } catch (e) {
    console.error('token', e.message)
    if (cache) return json(200, { ...cache.dados, avisos: [...(cache.dados.avisos || []), 'Sem acesso ao Mercado Livre agora; mostrando os últimos dados.'] })
    return json(200, { conectado: false, motivo: 'token' })
  }
  if (!t) return json(200, { conectado: false, motivo: 'sem-conta' })

  try {
    const dados = await montar(t)
    await s.setJSON('cache', { em: Date.now(), dados })
    return json(200, dados)
  } catch (e) {
    console.error('dados', e.message)
    if (cache) return json(200, { ...cache.dados, avisos: [...(cache.dados.avisos || []), 'Falha ao atualizar; mostrando os últimos dados.'] })
    return json(502, { erro: 'Não foi possível ler o Mercado Livre agora.' })
  }
}

export const config = { path: '/api/painel/dados' }
