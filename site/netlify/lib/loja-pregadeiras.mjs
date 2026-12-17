// Venda exclusiva das pregadeiras pneumáticas Meite (Fuzza).
// TUDO o que muda na oferta fica aqui: preço, parcelas, formas de pagamento, entrega, prazo e estoque.
// O preço que vale é SEMPRE o deste arquivo (o navegador só mostra; quem cobra é a função).
// Nada de chave do Asaas aqui: ela fica na variável de ambiente ASAAS_API_KEY do Netlify.
import { getStore } from '@netlify/blobs'

export const OFERTA = {
  id: 'pregadeiras-meite',
  titulo: 'Venda exclusiva Fuzza: pregadeiras pneumáticas Meite',

  // Data e hora (horário de Brasília) em que a venda fecha. null = sem prazo.
  // Exemplo: '2027-01-31T23:59:00-03:00'
  encerraEm: null,

  // Formas de pagamento no checkout do Asaas: 'PIX' e/ou 'CREDIT_CARD' (o checkout do Asaas não tem boleto).
  formasPagamento: ['CREDIT_CARD'],
  // Parcelas no cartão (1 = só à vista). Máximo do Asaas: 21.
  maxParcelas: 10,

  // Quantas unidades de cada produto uma pessoa pode levar por compra.
  maxPorCompra: 5,

  // Como o comprador recebe. valor = custo somado ao pedido (0 = grátis).
  // A primeira opção é a que vem marcada.
  entrega: [
    { id: 'retirada', nome: 'Retirada ou entrega a combinar', detalhe: 'Você combina a retirada ou a entrega direto com o vendedor depois da compra.', valor: 0 }
  ],

  produtos: [
    {
      id: 'cn55',
      nome: 'Pregadeira Meite CN55', // até 30 caracteres (limite do Asaas)
      ref: 'CN55 21/4',
      resumo: 'Para pregos de 25 a 57 mm. Leve e ágil para cercas, paletes, caixarias e forros.',
      // Preço por unidade em reais. null = ainda sem preço (o botão de compra fica desligado em produção).
      preco: 1577,
      precoDe: null, // preço "de" riscado, opcional
      estoque: null, // unidades à venda nesta oferta. null = sem limite
      imagem: 'assets/loja/meite/cn55-checkout.jpg',
      ficha: [
        ['Marca', 'Meite'],
        ['Modelo', 'CN55 21/4'],
        ['Tipo', 'Pneumática, para pregos em bobina'],
        ['Pregos compatíveis', '25 a 57 mm'],
        ['Diâmetro dos pregos', 'Ø 2,1 a 2,5 mm'],
        ['Pressão de operação', '85 a 120 psi (5,9 a 8,3 bar)'],
        ['Entrada de ar', '1/4"'],
        ['Peso', '2,75 kg'],
        ['Dimensões (C x L x A)', '27 x 13,1 x 28,3 cm'],
        ['Origem', 'China']
      ]
    },
    {
      id: 'cn70b',
      nome: 'Pregadeira Meite CN70B',
      ref: 'CN70B 23/4',
      resumo: 'Para pregos de 45 a 70 mm. Mais força para estruturas, paletes pesados e madeiramento.',
      preco: 1577,
      precoDe: null,
      estoque: null,
      imagem: 'assets/loja/meite/cn70b-checkout.jpg',
      ficha: [
        ['Marca', 'Meite'],
        ['Modelo', 'CN70B 23/4'],
        ['Tipo', 'Pneumática, para pregos em bobina'],
        ['Pregos compatíveis', '45 a 70 mm'],
        ['Diâmetro dos pregos', 'Ø 2,3 a 2,5 mm'],
        ['Pressão de operação', '85 a 120 psi (5,9 a 8,3 bar)'],
        ['Entrada de ar', '1/4"'],
        ['Peso', '3,84 kg'],
        ['Dimensões (C x L x A)', '33,6 x 14,3 x 31,8 cm'],
        ['Origem', 'China']
      ]
    }
  ],

  // Só no ambiente de teste (sandbox do Asaas): preço fictício usado enquanto `preco` for null,
  // para dar para testar o pagamento antes de a oferta ter preço. Nunca aparece em produção.
  precoTeste: 10
}

// ---------- ambiente do Asaas ----------
// Produção do Asaas só quando: o deploy é o de produção do site E ASAAS_AMBIENTE=producao.
// Prévias (Deploy Previews) e qualquer outra combinação usam o sandbox.
export function ambienteAsaas(context) {
  const ctx = context?.deploy?.context
  const prod = ctx === 'production' && String(process.env.ASAAS_AMBIENTE || '').toLowerCase() === 'producao'
  return prod
    ? { nome: 'producao', api: 'https://api.asaas.com/v3', teste: false }
    : { nome: 'sandbox', api: 'https://api-sandbox.asaas.com/v3', teste: true }
}

export const asaasConfigurado = () => Boolean(process.env.ASAAS_API_KEY)

export function ofertaEncerrada(agora = Date.now()) {
  return Boolean(OFERTA.encerraEm) && agora > Date.parse(OFERTA.encerraEm)
}

// Preço efetivo de um produto no ambiente atual (null = não está à venda).
export function precoDe(produto, amb) {
  if (typeof produto.preco === 'number' && produto.preco > 0) return produto.preco
  return amb.teste ? OFERTA.precoTeste : null
}

// ---------- pedidos e vendas (Netlify Blobs) ----------
// pedidos/<numero>   : o pedido (comprador, itens, status)
// checkout/<id>      : número do pedido de cada checkout do Asaas
// eventos/<id>       : eventos do webhook já tratados (o Asaas pode mandar o mesmo evento 2 vezes)
// vendidos/<produto> : unidades pagas, para controlar o estoque da oferta
export const lojaVendas = () => getStore({ name: 'loja-vendas', consistency: 'strong' })

export async function vendidos(id) {
  try { return Number(await lojaVendas().get(`vendidos/${id}`)) || 0 } catch { return 0 }
}
