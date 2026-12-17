// GET /api/loja/oferta : dados públicos da venda das pregadeiras (preço, disponibilidade, entrega).
// A página lê daqui para mostrar sempre o mesmo preço que a função de pagamento cobra.
import { json } from '../lib/comum.mjs'
import { OFERTA, ambienteAsaas, asaasConfigurado, ofertaEncerrada, precoDe, vendidos } from '../lib/loja-pregadeiras.mjs'

export default async (req, context) => {
  if (req.method !== 'GET') return json(405, { ok: false, erro: 'Método não permitido.' })
  const amb = ambienteAsaas(context)
  const encerrada = ofertaEncerrada()
  const produtos = []
  for (const p of OFERTA.produtos) {
    const preco = precoDe(p, amb)
    const v = p.estoque == null ? 0 : await vendidos(p.id)
    const restam = p.estoque == null ? null : Math.max(0, p.estoque - v)
    produtos.push({
      id: p.id, nome: p.nome, ref: p.ref, resumo: p.resumo, ficha: p.ficha,
      preco, precoDe: amb.teste && p.preco == null ? null : p.precoDe,
      restam,
      disponivel: !encerrada && preco != null && restam !== 0
    })
  }
  return json(200, {
    ok: true,
    teste: amb.teste,
    pagamentoLigado: asaasConfigurado(),
    encerrada,
    encerraEm: OFERTA.encerraEm,
    formasPagamento: OFERTA.formasPagamento,
    maxParcelas: OFERTA.maxParcelas,
    maxPorCompra: OFERTA.maxPorCompra,
    entrega: OFERTA.entrega,
    produtos
  })
}

export const config = { path: '/api/loja/oferta' }
