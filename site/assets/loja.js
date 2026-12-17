/* Venda exclusiva Kazza Shop (pregadeiras Meite): monta os produtos a partir de /api/loja/oferta,
   cuida do carrinho e envia o pedido para /api/loja/checkout, que devolve o link de pagamento do Asaas. */
(function () {
  'use strict'
  var $ = function (s, r) { return (r || document).querySelector(s) }
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)) }
  var brl = function (n) { return Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) }
  var dig = function (s) { return String(s || '').replace(/\D/g, '') }
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] }) }

  var FOTOS = {
    cn55: [['cn55-principal', 'Pregadeira Meite CN55, vista lateral'], ['cn55-etiqueta', 'Etiqueta CN55 no magazine de pregos'], ['detalhe-bico', 'Bico com protetor transparente'], ['detalhe-entrada-ar', 'Engate de ar de 1/4 polegada'], ['acessorios', 'Acessórios que vêm na caixa']],
    cn70b: [['cn70b-principal', 'Pregadeira Meite CN70B, vista lateral'], ['cn70b-etiqueta', 'Etiqueta CN70B no magazine de pregos'], ['detalhe-bico', 'Bico com protetor transparente'], ['detalhe-entrada-ar', 'Engate de ar de 1/4 polegada'], ['acessorios', 'Acessórios que vêm na caixa']]
  }
  var F = function (n, p) { return 'assets/loja/meite/' + n + (p ? '-p' : '') + '.webp' }

  var oferta = null
  var carrinho = {}
  var entregaId = null

  // ---------- volta do Asaas (cancelado / expirado) ----------
  var st = (location.search.match(/[?&]status=(cancelado|expirado)/) || [])[1]
  if (st) {
    var av = $('#aviso-volta')
    av.textContent = st === 'cancelado'
      ? 'O pagamento foi cancelado e nada foi cobrado. Se quiser, é só escolher de novo e tentar outra vez.'
      : 'O tempo para pagar acabou e nada foi cobrado. Escolha de novo para gerar um novo pagamento.'
    history.replaceState(null, '', location.pathname + '#comprar')
  }

  // ---------- carregar oferta ----------
  fetch('/api/loja/oferta', { headers: { Accept: 'application/json' } })
    .then(function (r) { return r.json() })
    .then(function (d) { if (!d || !d.ok) throw new Error(); oferta = d; montar() })
    .catch(function () {
      $('#produtos').innerHTML = '<p class="notice">Não conseguimos carregar os preços agora. Atualize a página em alguns instantes.</p>'
    })

  function montar() {
    if (oferta.teste) $('#faixa-teste').hidden = false
    if (oferta.encerraEm) {
      var fim = new Date(oferta.encerraEm)
      var txt = fim.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })
      $('#selo-prazo').textContent = ' · até ' + txt
      $('#faq-prazo').textContent = 'Sim. É uma venda exclusiva, válida até ' + fim.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }) + ' (horário de Brasília) ou enquanto durar o estoque.'
    }
    var formas = oferta.formasPagamento.map(function (f) { return f === 'PIX' ? 'PIX' : 'cartão de crédito' + (oferta.maxParcelas > 1 ? ' em até ' + oferta.maxParcelas + 'x' : '') }).join(' ou ')
    $$('.formas-txt').forEach(function (el) { el.textContent = formas })
    $('#formas').textContent = 'Você paga com ' + formas + ' na página segura do Asaas.'
    $('#faq-entrega').textContent = oferta.entrega.map(function (e) { return e.nome + (e.valor ? ' (' + brl(e.valor) + ')' : ' (sem custo)') + '. ' + (e.detalhe || '') }).join(' ')

    $('#produtos').innerHTML = oferta.produtos.map(cartao).join('')
    oferta.produtos.forEach(function (p) { carrinho[p.id] = 0 })
    ligarCartoes()

    entregaId = oferta.entrega[0] && oferta.entrega[0].id
    $('#entregas').innerHTML = oferta.entrega.map(function (e, i) {
      return '<label class="opc"><input type="radio" name="entrega" value="' + esc(e.id) + '"' + (i === 0 ? ' checked' : '') + '><span><b>' + esc(e.nome) + '</b><small>' + esc(e.detalhe || '') + '</small></span><em>' + (e.valor ? brl(e.valor) : 'Sem custo') + '</em></label>'
    }).join('')
    $$('#entregas input').forEach(function (r) { r.addEventListener('change', function () { entregaId = r.value; atualizar() }) })
    atualizar()
  }

  function cartao(p) {
    var fotos = FOTOS[p.id] || []
    var preco
    if (p.preco == null) preco = '<p class="preco em-breve">Preço em breve</p>'
    else preco = '<p class="preco">' + (p.precoDe ? '<s>' + brl(p.precoDe) + '</s>' : '') + '<b>' + brl(p.preco) + '</b>' +
      (oferta.maxParcelas > 1 && oferta.formasPagamento.indexOf('CREDIT_CARD') > -1 ? '<small>ou ' + oferta.maxParcelas + 'x de ' + brl(p.preco / oferta.maxParcelas) + ' no cartão</small>' : '<small>' + (oferta.formasPagamento.indexOf('PIX') > -1 ? 'no PIX ou no cartão' : 'no cartão') + '</small>') + '</p>'
    var restam = p.restam != null && p.restam > 0 && p.restam <= 10 ? '<p class="restam">Restam ' + p.restam + ' unidade' + (p.restam > 1 ? 's' : '') + '</p>' : ''
    var acao
    if (oferta.encerrada) acao = '<p class="notice">Esta oferta foi encerrada.</p>'
    else if (p.restam === 0) acao = '<p class="notice">Esgotada.</p>'
    else if (!p.disponivel) acao = '<p class="notice">Em breve. Fale com a nossa equipe pelo link da bio.</p>'
    else acao = '<div class="compra"><div class="qtd" aria-label="Quantidade de ' + esc(p.nome) + '"><button type="button" data-menos="' + p.id + '" aria-label="Diminuir">−</button><output id="q-' + p.id + '" aria-live="polite">0</output><button type="button" data-mais="' + p.id + '" aria-label="Aumentar">+</button></div>' +
      '<button type="button" class="btn-primary" data-comprar="' + p.id + '"><span>Comprar</span><span class="dot"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"></path></svg></span></button></div>'
    return '<article class="glass prod" id="p-' + p.id + '">' +
      '<div class="galeria"><button type="button" class="g-main" data-zoom="' + F(fotos[0][0]) + '" aria-label="Ampliar foto"><img src="' + F(fotos[0][0]) + '" alt="' + esc(fotos[0][1]) + '" width="1000" height="1000"></button>' +
      '<div class="g-mini" role="list">' + fotos.map(function (f, i) {
        return '<button type="button" role="listitem" data-foto="' + F(f[0]) + '" data-alt="' + esc(f[1]) + '"' + (i === 0 ? ' aria-current="true"' : '') + ' aria-label="' + esc(f[1]) + '"><img src="' + F(f[0], true) + '" alt="" width="480" height="480" loading="lazy"></button>'
      }).join('') + '</div></div>' +
      '<div class="info"><p class="ref">Ref. ' + esc(p.ref) + '</p><h2>' + esc(p.nome.replace('Pregadeira ', 'Pregadeira pneumática ')) + '</h2><p class="resumo-p">' + esc(p.resumo) + '</p>' + preco + restam + acao +
      '<details class="ficha"><summary>Ficha técnica<span class="chev" aria-hidden="true">⌄</span></summary><dl>' + p.ficha.map(function (l) { return '<div><dt>' + esc(l[0]) + '</dt><dd>' + esc(l[1]) + '</dd></div>' }).join('') + '</dl></details>' +
      '</div></article>'
  }

  function ligarCartoes() {
    $$('[data-foto]').forEach(function (b) {
      b.addEventListener('click', function () {
        var art = b.closest('.prod')
        var main = $('.g-main', art)
        $('img', main).src = b.getAttribute('data-foto')
        $('img', main).alt = b.getAttribute('data-alt')
        main.setAttribute('data-zoom', b.getAttribute('data-foto'))
        $$('[data-foto]', art).forEach(function (x) { x.removeAttribute('aria-current') })
        b.setAttribute('aria-current', 'true')
      })
    })
    var dlg = $('#zoom')
    $$('[data-zoom]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!dlg.showModal) return
        $('#zoom-img').src = b.getAttribute('data-zoom')
        $('#zoom-img').alt = $('img', b).alt
        dlg.showModal()
      })
    })
    $('.zoom-x').addEventListener('click', function () { dlg.close() })
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close() })

    $$('[data-mais]').forEach(function (b) { b.addEventListener('click', function () { mudar(b.getAttribute('data-mais'), 1) }) })
    $$('[data-menos]').forEach(function (b) { b.addEventListener('click', function () { mudar(b.getAttribute('data-menos'), -1) }) })
    $$('[data-comprar]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-comprar')
        if (!carrinho[id]) mudar(id, 1)
        var ck = $('#checkout')
        ck.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
        setTimeout(function () { $('#f-nome').focus({ preventScroll: true }) }, 450)
      })
    })
  }

  function produto(id) { for (var i = 0; i < oferta.produtos.length; i++) if (oferta.produtos[i].id === id) return oferta.produtos[i] }

  function mudar(id, delta) {
    var p = produto(id)
    var max = oferta.maxPorCompra
    if (p.restam != null) max = Math.min(max, p.restam)
    carrinho[id] = Math.max(0, Math.min(max, (carrinho[id] || 0) + delta))
    atualizar()
  }

  function atualizar() {
    var itens = 0, total = 0, linhas = []
    oferta.produtos.forEach(function (p) {
      var q = carrinho[p.id] || 0
      var o = $('#q-' + p.id)
      if (o) o.textContent = q
      if (q && p.preco != null) {
        itens += q; total += q * p.preco
        linhas.push('<div class="linha"><span><b>' + q + ' x</b> ' + esc(p.nome) + '</span><span>' + brl(q * p.preco) + '</span></div>')
      }
    })
    var ent = oferta.entrega.filter(function (e) { return e.id === entregaId })[0]
    if (ent && ent.valor && itens) { total += ent.valor; linhas.push('<div class="linha"><span>Entrega</span><span>' + brl(ent.valor) + '</span></div>') }
    $('#resumo').innerHTML = linhas.join('') || '<p class="sec-d">Escolha a quantidade em uma das pregadeiras acima.</p>'
    $('#total').textContent = brl(total)
    $('#parc').textContent = oferta.maxParcelas > 1 && total ? 'ou até ' + oferta.maxParcelas + 'x de ' + brl(total / oferta.maxParcelas) + ' no cartão' : ''
    $('#checkout').hidden = !itens
    var barra = $('#barra')
    barra.hidden = !itens || pagarVisivel
    $('#barra-q').textContent = itens + (itens === 1 ? ' item' : ' itens')
    $('#barra-t').textContent = brl(total)
  }

  // A barra do carrinho some quando o botão de pagar já está na tela.
  var pagarVisivel = false
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) {
      pagarVisivel = es[0].isIntersecting
      if (oferta) atualizar()
    }).observe($('#b-pagar'))
  }

  // ---------- máscaras ----------
  function mascaraDoc(v) {
    var d = dig(v).slice(0, 14)
    if (d.length <= 11) return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2')
    return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2')
  }
  function mascaraTel(v) {
    var d = dig(v).slice(0, 11)
    if (d.length > 10) return d.replace(/^(\d{2})(\d{5})(\d{0,4}).*/, '($1) $2-$3')
    if (d.length > 6) return d.replace(/^(\d{2})(\d{4})(\d{0,4}).*/, '($1) $2-$3')
    if (d.length > 2) return d.replace(/^(\d{2})(\d*)/, '($1) $2')
    return d
  }
  $('#f-doc').addEventListener('input', function (e) { e.target.value = mascaraDoc(e.target.value) })
  $('#f-tel').addEventListener('input', function (e) { e.target.value = mascaraTel(e.target.value) })
  $('#f-uf').addEventListener('input', function (e) { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })
  $('#f-cep').addEventListener('input', function (e) {
    var d = dig(e.target.value).slice(0, 8)
    e.target.value = d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5) : d
    if (d.length === 8) {
      fetch('https://viacep.com.br/ws/' + d + '/json/').then(function (r) { return r.json() }).then(function (c) {
        if (!c || c.erro) return
        if (c.logradouro && !$('#f-rua').value) $('#f-rua').value = c.logradouro
        if (c.bairro && !$('#f-bairro').value) $('#f-bairro').value = c.bairro
        if (c.localidade) $('#f-cidade').value = c.localidade
        if (c.uf) $('#f-uf').value = c.uf
        if (!$('#f-num').value) $('#f-num').focus()
      }).catch(function () {})
    }
  })

  // ---------- envio ----------
  function limparErros() {
    $('#msg').textContent = ''
    $$('.ferr').forEach(function (p) { p.textContent = '' })
    $$('.field.bad').forEach(function (f) { f.classList.remove('bad') })
  }
  function mostrarErros(campos) {
    var primeiro = null
    Object.keys(campos || {}).forEach(function (k) {
      var p = $('[data-err="' + k + '"]')
      if (!p) return
      p.textContent = campos[k]
      var f = p.closest('.field'); if (f) f.classList.add('bad')
      if (!primeiro) primeiro = f ? $('input', f) : $('#f-aceite')
    })
    if (primeiro) primeiro.focus()
  }
  var v = function (id) { return $(id).value.trim() }

  $('#frm').addEventListener('submit', function (e) {
    e.preventDefault()
    limparErros()
    var btn = $('#b-pagar')
    var corpo = {
      itens: carrinho,
      entrega: entregaId,
      aceite: $('#f-aceite').checked,
      comprador: {
        nome: v('#f-nome'), documento: dig(v('#f-doc')), email: v('#f-email'), telefone: dig(v('#f-tel')),
        endereco: { cep: dig(v('#f-cep')), rua: v('#f-rua'), numero: v('#f-num'), complemento: v('#f-comp'), bairro: v('#f-bairro'), cidade: v('#f-cidade'), uf: v('#f-uf') }
      }
    }
    btn.classList.add('is-sending'); $('span', btn).textContent = 'Abrindo o pagamento...'
    fetch('/api/loja/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
      .then(function (r) { return r.json().catch(function () { return { ok: false } }) })
      .then(function (d) {
        if (d && d.ok && d.link) { location.href = d.link; return }
        btn.classList.remove('is-sending'); $('span', btn).textContent = 'Ir para o pagamento'
        $('#msg').textContent = (d && d.erro) || 'Não conseguimos abrir o pagamento. Tente de novo.'
        if (d && d.campos) mostrarErros(d.campos)
        else $('#msg').scrollIntoView({ block: 'center' })
      })
      .catch(function () {
        btn.classList.remove('is-sending'); $('span', btn).textContent = 'Ir para o pagamento'
        $('#msg').textContent = 'Sem conexão. Confira a sua internet e tente de novo.'
      })
  })
})()
