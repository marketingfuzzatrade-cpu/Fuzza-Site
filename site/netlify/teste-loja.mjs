// Teste local da venda exclusiva (pregadeiras) com Asaas, Netlify Blobs e Netlify Forms simulados.
// Não chama nada de verdade. Uso (na pasta site): npm install && node netlify/teste-loja.mjs
//   node netlify/teste-loja.mjs           -> roda os testes e mostra o resultado
//   node netlify/teste-loja.mjs servidor  -> sobe o site em http://localhost:8899 com as funções simuladas
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = fileURLToPath(new URL('..', import.meta.url))
const PORTA = 8899
const blobs = new Map()
const asaas = []
const forms = []
let falharAsaas = false
process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({ edgeURL: 'http://blobs.local', uncachedEdgeURL: 'http://blobs.local', token: 't', siteID: 'site' })).toString('base64')
Object.assign(process.env, { ASAAS_API_KEY: '$aact_chave_ficticia_de_teste', ASAAS_WEBHOOK_TOKEN: 'token-ficticio-de-teste-com-mais-de-32-caracteres' })

const fetchReal = globalThis.fetch
globalThis.fetch = async (url, opt = {}) => {
  const u = new URL(url)
  const m = (opt.method || 'GET').toUpperCase()
  if (u.host === 'blobs.local') {
    const key = decodeURIComponent(u.pathname.split('/').slice(3).join('/'))
    if (m === 'GET') { const b = blobs.get(key); return b != null ? new Response(b) : new Response(null, { status: 404 }) }
    if (m === 'PUT') { blobs.set(key, await new Response(opt.body).text()); return new Response(null, { status: 200 }) }
    if (m === 'DELETE') { blobs.delete(key); return new Response(null, { status: 204 }) }
  }
  if (u.host === 'api-sandbox.asaas.com' || u.host === 'api.asaas.com') {
    const corpo = JSON.parse(opt.body)
    asaas.push({ host: u.host, path: u.pathname, headers: opt.headers, corpo })
    if (falharAsaas) return Response.json({ errors: [{ code: 'invalid_object', description: 'Erro simulado' }] }, { status: 400 })
    const id = `ck-${asaas.length}`
    return Response.json({ id, link: `https://sandbox.asaas.com/checkoutSession/show/${id}`, status: 'ACTIVE' })
  }
  if (u.host === `localhost:${PORTA}`) {
    if (u.pathname === '/formularios-portal.html' && m === 'POST') {
      forms.push(Object.fromEntries(new URLSearchParams(await new Response(opt.body).text())))
      return new Response('ok')
    }
    try { return new Response(await readFile(join(RAIZ, u.pathname))) } catch { return new Response(null, { status: 404 }) }
  }
  return fetchReal(url, opt)
}

const fn = {
  '/api/loja/oferta': (await import('./functions/loja-oferta.mjs')).default,
  '/api/loja/checkout': (await import('./functions/loja-checkout.mjs')).default,
  '/api/loja/asaas-webhook': (await import('./functions/loja-asaas-webhook.mjs')).default
}
const context = { deploy: { context: 'deploy-preview' }, ip: '127.0.0.1' }
const TIPOS = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' }

const servidor = http.createServer(async (rq, rs) => {
  const url = new URL(rq.url, `http://localhost:${PORTA}`)
  if (fn[url.pathname]) {
    const partes = []; for await (const p of rq) partes.push(p)
    const req = new Request(url, { method: rq.method, headers: rq.headers, body: rq.method === 'GET' ? undefined : Buffer.concat(partes) })
    const r = await fn[url.pathname](req, context)
    rs.writeHead(r.status, Object.fromEntries(r.headers)); rs.end(Buffer.from(await r.arrayBuffer())); return
  }
  try {
    const caminho = url.pathname === '/' ? '/pregadeiras-meite.html' : url.pathname
    const b = await readFile(join(RAIZ, decodeURIComponent(caminho)))
    rs.writeHead(200, { 'Content-Type': TIPOS[extname(caminho)] || 'application/octet-stream' }); rs.end(b)
  } catch { rs.writeHead(404); rs.end('404') }
})
await new Promise((ok) => servidor.listen(PORTA, ok))
if (process.argv[2] === 'servidor') {
  console.log(`Site de teste em http://localhost:${PORTA}/pregadeiras-meite.html`)
} else {
  let falhas = 0
  const confere = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FALHOU'} ${msg}`); if (!cond) falhas++ }
  const B = `http://localhost:${PORTA}`
  const post = (p, corpo, extra = {}) => fetchReal(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: B, ...extra }, body: JSON.stringify(corpo) })
  const comprador = { nome: 'Cliente Ficticio Teste', documento: '52998224725', email: 'cliente@exemplo.com', telefone: '11999990000', endereco: { cep: '01001000', rua: 'Praça Exemplo', numero: '100', complemento: '', bairro: 'Centro', cidade: 'São Paulo', uf: 'SP' } }

  const of = await (await fetchReal(B + '/api/loja/oferta')).json()
  confere(of.ok && of.teste && of.produtos.length === 2, 'oferta: 2 produtos em modo de teste')
  confere(of.produtos.every((p) => p.disponivel), 'oferta: produtos disponíveis')
  confere(of.produtos.find((p) => p.id === 'cn55').preco === 1570 && of.produtos.find((p) => p.id === 'cn70b').preco === 1687, 'oferta: CN55 R$ 1.570 e CN70B R$ 1.687')

  let r = await post('/api/loja/checkout', { itens: { cn55: 1 }, entrega: 'retirada', aceite: true, comprador: { ...comprador, documento: '11111111111' } })
  let d = await r.json()
  confere(r.status === 400 && d.campos?.documento, 'checkout: recusa CPF inválido')

  r = await post('/api/loja/checkout', { itens: { cn55: 9 }, entrega: 'retirada', aceite: true, comprador })
  confere(r.status === 400, 'checkout: recusa quantidade acima do limite')

  r = await post('/api/loja/checkout', { itens: { cn55: 2, cn70b: 1 }, entrega: 'retirada', aceite: true, comprador }, { Origin: 'https://site-malicioso.exemplo' })
  confere(r.status === 403, 'checkout: recusa chamada de outro site')

  r = await post('/api/loja/checkout', { itens: { cn55: 2, cn70b: 1 }, entrega: 'retirada', aceite: true, comprador })
  d = await r.json()
  const env = asaas.at(-1)
  confere(r.status === 200 && d.ok && /^FZ-\d{8}-[0-9A-F]{6}$/.test(d.numero) && d.link.includes('sandbox.asaas.com'), 'checkout: cria o pagamento e devolve o link do sandbox')
  confere(env.host === 'api-sandbox.asaas.com' && env.headers.access_token === process.env.ASAAS_API_KEY, 'checkout: usa o sandbox com a chave da variável de ambiente')
  confere(env.corpo.items.length === 2 && env.corpo.items.every((i) => i.imageBase64.length > 1000 && i.name.length <= 30), 'checkout: itens com foto e nome no limite do Asaas')
  confere(env.corpo.items[0].value === 1570 && env.corpo.items[0].quantity === 2, 'checkout: preço vem do servidor, não do navegador')
  confere(env.corpo.externalReference === d.numero && env.corpo.callback.successUrl.endsWith(`compra-confirmada.html?n=${d.numero}`), 'checkout: número do pedido e volta para o site')
  confere(env.corpo.customerData.cpfCnpj === '52998224725' && env.corpo.customerData.addressNumber === 100, 'checkout: dados do comprador vão preenchidos')
  confere(JSON.stringify(env.corpo.billingTypes) === '["CREDIT_CARD"]' && JSON.stringify(env.corpo.chargeTypes) === '["DETACHED","INSTALLMENT"]' && env.corpo.installment.maxInstallmentCount === 10, 'checkout: só cartão, em até 10x')
  const numero = d.numero

  // webhook
  const ev = (event, id) => ({ id, event, checkout: { id: env.corpo && `ck-${asaas.length}`, status: 'PAID' } })
  r = await post('/api/loja/asaas-webhook', ev('CHECKOUT_PAID', 'evt_1'), { 'asaas-access-token': 'token-errado' })
  confere(r.status === 401, 'webhook: recusa token errado')
  r = await post('/api/loja/asaas-webhook', ev('CHECKOUT_PAID', 'evt_1'), { 'asaas-access-token': process.env.ASAAS_WEBHOOK_TOKEN })
  confere(r.status === 200, 'webhook: aceita pagamento confirmado')
  const ped = JSON.parse(blobs.get(`pedidos/${numero}`))
  confere(ped.status === 'pago', 'webhook: pedido marcado como pago')
  confere(blobs.get('vendidos/cn55') === '2' && blobs.get('vendidos/cn70b') === '1', 'webhook: conta as unidades vendidas')
  confere(forms.length === 1 && forms[0]['form-name'] === 'venda-loja-teste' && forms[0].subject.startsWith('[TESTE]'), 'webhook: avisa a equipe no formulário de teste')
  r = await post('/api/loja/asaas-webhook', ev('CHECKOUT_PAID', 'evt_1'), { 'asaas-access-token': process.env.ASAAS_WEBHOOK_TOKEN })
  confere(r.status === 200 && blobs.get('vendidos/cn55') === '2' && forms.length === 1, 'webhook: evento repetido não conta duas vezes')
  r = await post('/api/loja/asaas-webhook', { id: 'evt_x', event: 'PAYMENT_CREATED', payment: {} }, { 'asaas-access-token': process.env.ASAAS_WEBHOOK_TOKEN })
  confere(r.status === 200, 'webhook: ignora outros eventos sem travar a fila')

  falharAsaas = true
  r = await post('/api/loja/checkout', { itens: { cn70b: 1 }, entrega: 'retirada', aceite: true, comprador })
  confere(r.status === 502, 'checkout: erro do Asaas vira mensagem amigável')

  servidor.close()
  console.log(falhas ? `\n${falhas} teste(s) falharam.` : '\nTodos os testes passaram.')
  process.exit(falhas ? 1 : 0)
}
