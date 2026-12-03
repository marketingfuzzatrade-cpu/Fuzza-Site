// Teste local com Mercado Livre e Netlify Blobs simulados (não chama nada de verdade).
// Uso (na pasta site): npm install && node netlify/teste-painel.mjs
const blobs = new Map()
let etagN = 0
process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({ edgeURL: 'http://blobs.local', uncachedEdgeURL: 'http://blobs.local', token: 't', siteID: 'site' })).toString('base64')
Object.assign(process.env, { ML_CLIENT_ID: 'id', ML_CLIENT_SECRET: 'sec', PAINEL_CHAVE: 'tv123', PAINEL_CHAVE_ADMIN: 'adm', META_MES: '500000' })
const chamadas = []
const agora = Date.now()
function pedido(i, minutosAtras, valor) {
  return { id: i, total_amount: valor, date_created: new Date(agora - minutosAtras * 60000).toISOString(), order_items: [{ item: { id: 'MLB' + (i % 3), title: 'Produto ' + (i % 3) }, quantity: 1 + (i % 2), unit_price: valor / (1 + (i % 2)) }] }
}
const todos = Array.from({ length: 4000 }, (_, i) => pedido(i, i * 7, 100 + (i % 9) * 50))
globalThis.fetch = async (url, opt = {}) => {
  const u = new URL(url); if (process.env.DBG) console.log('F', String(url), opt.method)
  if (u.host === 'blobs.local') {
    const key = decodeURIComponent(u.pathname.split('/').slice(3).join('/'))
    const m = (opt.method || 'GET').toUpperCase()
    if (m === 'GET') { const b = blobs.get(key); return b ? new Response(b.v, { headers: { etag: b.e } }) : new Response(null, { status: 404 }) }
    if (m === 'PUT') {
      const h = new Headers(opt.headers); const im = h.get('if-match')
      if (im && blobs.get(key)?.e !== im) return new Response(null, { status: 412 })
      const e = '"' + (++etagN) + '"'; blobs.set(key, { v: await new Response(opt.body).text(), e }); return new Response(null, { status: 200, headers: { etag: e } })
    }
    if (m === 'DELETE') { blobs.delete(key); return new Response(null, { status: 204 }) }
  }
  chamadas.push(u.pathname + u.search)
  if (u.pathname === '/oauth/token') return Response.json({ access_token: 'novo', refresh_token: 'r2', expires_in: 21600, user_id: 1 })
  if (u.pathname === '/orders/search') {
    const de = Date.parse(u.searchParams.get('order.date_created.from')), ate = Date.parse(u.searchParams.get('order.date_created.to'))
    const f = todos.filter((p) => { const t = Date.parse(p.date_created); return t >= de && t <= ate })
    const off = +u.searchParams.get('offset')
    return Response.json({ paging: { total: f.length }, results: f.slice(off, off + 50) })
  }
  if (u.pathname === '/items') return Response.json(u.searchParams.get('ids').split(',').map((id) => ({ code: 200, body: { id, secure_thumbnail: 'https://http2.mlstatic.com/x.jpg' } })))
  if (u.pathname === '/questions/search') return Response.json({ total: 3 })
  if (u.pathname.startsWith('/post-purchase')) return Response.json({ paging: { total: 1 } })
  return new Response('?', { status: 404 })
}
const { default: dados } = await import('./functions/painel-dados.mjs')
const pedir = (k) => dados(new Request('https://x.netlify.app/api/dados', { headers: { authorization: 'Bearer ' + k } }))
console.log('sem chave ->', (await pedir('errada')).status)
console.log('sem conta ->', JSON.stringify(await (await pedir('tv123')).json()))
blobs.set('tokens', { v: JSON.stringify({ access_token: 'velho', refresh_token: 'r1', user_id: 1, expira_em: Date.now() - 1000, nickname: 'LOJA' }), e: '"x"' })
const r = await (await pedir('tv123')).json(); if (!r.hoje) { console.log(r, [...blobs.keys()], chamadas); process.exit(1) }
console.log('hoje', r.hoje.pedidos, r.hoje.faturamento, 'ontemAteAgora', JSON.stringify(r.ontem?.ateAgora), 'mes', JSON.stringify(r.mes))
console.log('top', r.maisVendidos.map((i) => i.titulo + ':' + i.unidades + (i.foto ? '📷' : '')).join(' | '), 'perg', r.perguntas, 'recl', r.reclamacoes, 'avisos', r.avisos)
console.log('token renovado?', JSON.parse(blobs.get('tokens').v).refresh_token, 'chamadas ML', chamadas.length)
const n = chamadas.length; await pedir('tv123'); console.log('2ª chamada usa cache (0 novas):', chamadas.length - n)
