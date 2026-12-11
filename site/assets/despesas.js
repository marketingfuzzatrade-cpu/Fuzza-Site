/* Portal de Despesas | página do funcionário.
   Sem banco de dados: o rascunho e as fotos ficam no aparelho (IndexedDB) até o envio.
   No envio, o relatório e os comprovantes vão por e-mail para o financeiro, em partes se precisar. */
(function () {
  'use strict';
  var P = window.Portal, C = window.DespesasCalc, L = window.DespesasLocais;
  var $ = function (id) { return document.getElementById(id); };
  var msg = $('msg');
  var PTAX = ['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY', 'DKK', 'NOK', 'SEK'];
  var MOEDAS = [
    ['BRL', 'R$ Real'], ['USD', 'US$ Dólar'], ['EUR', '€ Euro'], ['PEN', 'Sol peruano'], ['CLP', 'Peso chileno'],
    ['ARS', 'Peso argentino'], ['COP', 'Peso colombiano'], ['MXN', 'Peso mexicano'], ['UYU', 'Peso uruguaio'],
    ['PYG', 'Guarani'], ['BOB', 'Boliviano'], ['GBP', '£ Libra'], ['OUTRA', 'Outra moeda']
  ];
  var LIMITE_PARTE = 3200000; // bytes de comprovantes por e-mail
  var sessao = { email: '', teste: false, destino: '' };
  var atual = null; // relatório aberto
  var gastoAberto = null, fotoNova = null, fotoRemovida = false;

  // ---------- utilidades ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function avisoG(t) { var m = $('g-msg'); m.textContent = t || ''; if (t) m.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  function aviso(t, ok) { msg.textContent = t || ''; msg.classList.toggle('ok', !!ok); if (t) msg.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  function ocupado(b, s) { b.classList.toggle('is-sending', s); b.disabled = s; }
  var brl = function (n) { return P.fmt.brl(Number(n) || 0); };
  var usd = function (n) { return 'US$ ' + (Number(n) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var dec = function (n, c) { return (Number(n) || 0).toLocaleString('pt-BR', { minimumFractionDigits: c == null ? 2 : c, maximumFractionDigits: c == null ? 2 : c }); };
  function lerNumero(v) {
    var s = String(v || '').trim().replace(/[^\d,.-]/g, '');
    if (!s) return 0;
    if (s.indexOf(',') > -1) s = s.replace(/\./g, '').replace(',', '.');
    else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
    var n = parseFloat(s); return isFinite(n) && n >= 0 ? n : 0;
  }
  function hoje() { var d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  function nomeDia(iso) {
    var d = new Date(iso + 'T12:00:00');
    return d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' });
  }
  function novoId(prefixo) {
    var a = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', s = '', r = new Uint8Array(6);
    crypto.getRandomValues(r); for (var i = 0; i < r.length; i++) s += a[r[i] % a.length];
    return prefixo + s;
  }

  // ---------- armazenamento no aparelho (IndexedDB) ----------
  var dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (ok, falha) {
      var r = indexedDB.open('fuzza-despesas', 1);
      r.onupgradeneeded = function () {
        var d = r.result;
        if (!d.objectStoreNames.contains('rel')) d.createObjectStore('rel', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('foto')) d.createObjectStore('foto', { keyPath: 'id' });
      };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { falha(r.error); };
    });
    return dbp;
  }
  function tx(loja, modo, fn) {
    return db().then(function (d) {
      return new Promise(function (ok, falha) {
        var t = d.transaction(loja, modo), st = t.objectStore(loja), res;
        var r = fn(st); if (r) r.onsuccess = function () { res = r.result; };
        t.oncomplete = function () { ok(res); }; t.onerror = function () { falha(t.error); }; t.onabort = function () { falha(t.error); };
      });
    });
  }
  var salvarRel = function (rel) { rel.atualizado = Date.now(); return tx('rel', 'readwrite', function (st) { return st.put(rel); }); };
  var lerRel = function (id) { return tx('rel', 'readonly', function (st) { return st.get(id); }); };
  var todosRel = function () { return tx('rel', 'readonly', function (st) { return st.getAll(); }); };
  var apagarRel = function (id) { return tx('rel', 'readwrite', function (st) { return st.delete(id); }); };
  var salvarFoto = function (id, blob, tipo) { return tx('foto', 'readwrite', function (st) { return st.put({ id: id, blob: blob, tipo: tipo }); }); };
  var lerFoto = function (id) { return tx('foto', 'readonly', function (st) { return st.get(id); }); };
  var apagarFoto = function (id) { return tx('foto', 'readwrite', function (st) { return st.delete(id); }); };

  var salvarTimer = null;
  function salvarDepois() {
    clearTimeout(salvarTimer);
    salvarTimer = setTimeout(function () { if (atual) salvarRel(atual).catch(function () { aviso('Não consegui salvar no aparelho. Confira se há espaço livre.'); }); }, 350);
  }

  // Reembolso de compra: algo comprado do próprio bolso, fora de viagem (sem diária nem adiantamento).
  function ehCompra(rel) { return !!rel && rel.tipo === 'compra'; }
  function tituloRel() { return atual && ehCompra(atual) ? 'Reembolso de compra' : (atual && atual.destino ? atual.destino : 'Novo relatório'); }

  // ---------- telas ----------
  var TELAS = ['carregando', 'fechado', 'entrar', 'lista', 'rel', 'revisar', 'enviado'];
  function tela(qual) {
    TELAS.forEach(function (t) { $('t-' + t).hidden = t !== qual; });
    var dentro = ['lista', 'rel', 'revisar', 'enviado'].indexOf(qual) > -1;
    $('topo-sessao').hidden = !dentro;
    $('sub').hidden = qual !== 'entrar' && qual !== 'lista';
    document.body.classList.toggle('modo-compra', !!(atual && ehCompra(atual)) && qual !== 'lista');
    $('titulo').textContent = qual === 'rel' || qual === 'revisar' ? tituloRel() : 'Relatório de Despesas';
    aviso('');
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('[data-ir]').forEach(function (b) {
    b.addEventListener('click', function () {
      var ir = b.getAttribute('data-ir');
      if (ir === 'lista') abrirLista(); else if (ir === 'rel') abrirRel(atual.id);
    });
  });

  // ---------- sessão ----------
  function iniciar() {
    P.api('/api/despesas/sessao').then(function (r) {
      sessao.teste = !!r.teste; $('aviso-teste').hidden = !r.teste;
      if (r.status === 503 || r.aberto === false) { tela('fechado'); return; }
      if (r.ok) { sessao.email = r.email; sessao.destino = r.destino || ''; $('quem').innerHTML = '<b>' + esc(r.email) + '</b>'; abrirLista(); return; }
      if (r.status === 0) { tela('entrar'); aviso(r.erro); return; }
      tela('entrar');
    });
  }

  var fEmail = $('f-email'), fCodigo = $('f-codigo');
  P.limparAoEditar(fEmail); P.limparAoEditar(fCodigo);
  fEmail.addEventListener('submit', function (e) {
    e.preventDefault(); P.limpar(fEmail); aviso('');
    var email = $('i-email').value.trim().toLowerCase();
    if (!P.emailValido(email)) { P.marcar(fEmail, 'email', 'Informe um e-mail válido.'); P.focarPrimeiroErro(fEmail); return; }
    var b = $('b-codigo'); ocupado(b, true);
    P.api('/api/despesas/codigo', { email: email, acesso: $('i-acesso').value.trim() }).then(function (r) {
      ocupado(b, false);
      if (!r.ok && r.campo === 'acesso') { P.marcar(fEmail, 'acesso', r.erro); P.focarPrimeiroErro(fEmail); return; }
      if (!r.ok) { aviso(r.erro || 'Não consegui mandar o código.'); return; }
      fEmail.hidden = true; fCodigo.hidden = false;
      var t = $('codigo-teste');
      if (r.teste && r.codigo) { t.hidden = false; t.innerHTML = 'Modo de teste, nenhum e-mail foi enviado. Seu código: <span class="codigo-mostra">' + esc(r.codigo) + '</span>'; }
      else { t.hidden = true; aviso(r.mensagem || '', true); }
      $('i-codigo').value = ''; $('i-codigo').focus();
    });
  });
  $('i-codigo').addEventListener('input', function (e) {
    var v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    e.target.value = v.length > 4 ? v.slice(0, 4) + '-' + v.slice(4) : v;
  });
  $('b-outro-email').addEventListener('click', function () { fCodigo.hidden = true; fEmail.hidden = false; aviso(''); $('i-email').focus(); });
  fCodigo.addEventListener('submit', function (e) {
    e.preventDefault(); P.limpar(fCodigo); aviso('');
    var codigo = $('i-codigo').value.replace(/[^A-Za-z0-9]/g, '');
    if (codigo.length !== 8) { P.marcar(fCodigo, 'codigo', 'O código tem 8 letras e números.'); P.focarPrimeiroErro(fCodigo); return; }
    var b = $('b-entrar'); ocupado(b, true);
    P.api('/api/despesas/entrar', { email: $('i-email').value.trim().toLowerCase(), codigo: codigo }).then(function (r) {
      ocupado(b, false);
      if (!r.ok) { aviso(r.erro || 'Não foi possível entrar.'); return; }
      iniciar();
    });
  });
  $('b-sair').addEventListener('click', function () {
    P.api('/api/despesas/sair', {}).then(function () { sessao.email = ''; fCodigo.hidden = true; fEmail.hidden = false; tela('entrar'); });
  });

  // ---------- lista ----------
  function meus() {
    return todosRel().then(function (l) {
      return (l || []).filter(function (r) { return r.dono === sessao.email; }).sort(function (a, b) { return (b.atualizado || 0) - (a.atualizado || 0); });
    });
  }
  function abrirLista() {
    atual = null;
    meus().then(function (l) {
      var box = $('lista');
      if (!l.length) { box.innerHTML = '<div class="vazio">Nenhum relatório ainda. Toque em <b>Nova viagem</b> ou em <b>Reembolso de compra</b> para começar.</div>'; }
      else {
        box.innerHTML = l.map(function (r) {
          var c = C.calcular(r), env = r.status === 'enviado';
          var compra = ehCompra(r);
          var dtsC = r.gastos.map(function (g) { return g.data; }).filter(Boolean).sort();
          var datas = compra ? (dtsC.length ? P.fmt.data(dtsC[0]) + (dtsC[dtsC.length - 1] !== dtsC[0] ? ' a ' + P.fmt.data(dtsC[dtsC.length - 1]) : '') : 'sem compras')
            : r.ida ? P.fmt.data(r.ida) + (r.volta ? ' a ' + P.fmt.data(r.volta) : '') : 'sem datas';
          var nomeR = compra ? 'Reembolso de compra' : (r.destino || 'Sem destino');
          return '<button type="button" class="rel-card" data-id="' + esc(r.id) + '"><span><b>' + esc(nomeR) + '</b><small>' + esc(datas) + ' · ' + r.gastos.length + (compra ? ' compra' : ' gasto') + (r.gastos.length === 1 ? '' : 's') + '</small>' +
            '<span class="tag' + (env ? ' ok' : '') + '">' + (env ? 'Enviado em ' + new Date(r.enviadoEm).toLocaleDateString('pt-BR') : (r.envio && r.envio.ok && r.envio.ok.length ? 'Envio pela metade' : 'Rascunho')) + '</span></span>' +
            '<span class="v">' + brl(c.totalGastos) + '</span></button>';
        }).join('');
        box.querySelectorAll('.rel-card').forEach(function (b) { b.addEventListener('click', function () { abrirRel(b.getAttribute('data-id')); }); });
      }
      tela('lista');
    }).catch(function () { tela('lista'); aviso('Este navegador não deixou salvar dados no aparelho. Tente outro navegador ou saia do modo anônimo.'); });
  }
  function novoRel(tipo) {
    var d = new Date(), ymd = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    meus().then(function (l) {
      var anterior = l[0] || {};
      var compra = tipo === 'compra';
      var rel = { id: (compra ? 'R' : 'D') + ymd + '-' + novoId(''), tipo: compra ? 'compra' : 'viagem', dono: sessao.email, criado: Date.now(), nome: anterior.nome || '', cargo: anterior.cargo || '', destino: '', pais: compra ? '' : 'BR', estado: '', cidade: '', regiao: 'BR', ida: '', volta: '', adiantamento: 0, adiantamentoMoeda: 'BRL', adiantamentoCotacao: 0, motivo: '', obs: '', pernoite: {}, dolar: {}, gastos: [], status: 'rascunho' };
      return salvarRel(rel).then(function () { abrirRel(rel.id); });
    });
  }
  $('b-novo').addEventListener('click', function () { novoRel('viagem'); });
  $('b-compra').addEventListener('click', function () { novoRel('compra'); });

  // ---------- relatório ----------
  var fV = $('f-viagem');
  var regSel = $('v-regiao');
  regSel.innerHTML = Object.keys(C.REGIOES).map(function (k) { var r = C.REGIOES[k]; return '<option value="' + k + '">' + esc(r.nome) + ' (' + (r.moeda === 'BRL' ? brl(r.limite) : usd(r.limite)) + ' por dia)</option>'; }).join('');
  function hintRegiao() {
    var r = C.REGIOES[regSel.value];
    var t = 'Almoço e janta próprios, somados, até ' + (r.moeda === 'BRL' ? brl(r.limite) : usd(r.limite)) + ' por dia com pernoite. O que passar disso é descontado do salário.';
    var pais = paisSel.value;
    if (pais && !L.REGIAO[pais]) t = 'A planilha do financeiro não diz qual diária vale para ' + L.nomePais(pais) + '. Escolha a região e confirme com o financeiro. ' + t;
    $('v-regiao-hint').textContent = t;
  }

  // ---------- país, estado e cidade ----------
  var paisSel = $('v-pais'), estSel = $('v-estado'), estTxt = $('v-estado-txt'), cidSel = $('v-cidade'), cidTxt = $('v-cidade-txt');
  (function () {
    var l = L.paises(), op = function (x) { return '<option value="' + x.c + '">' + esc(x.nome) + '</option>'; };
    paisSel.innerHTML = '<option value="">Escolha o país</option><optgroup label="Mais usados">' + l.primeiros.map(op).join('') + '</optgroup><optgroup label="Todos os países">' + l.todos.map(op).join('') + '</optgroup>';
  })();
  var cacheCidades = {};
  function cidadesBrasil(uf) {
    if (cacheCidades[uf]) return cacheCidades[uf];
    try { var salvo = JSON.parse(localStorage.getItem('fz-cid-' + uf) || 'null'); if (salvo && salvo.length) return (cacheCidades[uf] = Promise.resolve(salvo)); } catch (e) {}
    cacheCidades[uf] = fetch('https://servicodados.ibge.gov.br/api/v1/localidades/estados/' + uf + '/municipios?orderBy=nome')
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (j) {
        var l = (j || []).map(function (m) { return m.nome; }).filter(Boolean);
        if (!l.length) throw new Error();
        try { localStorage.setItem('fz-cid-' + uf, JSON.stringify(l)); } catch (e) {}
        return l;
      }).catch(function () { delete cacheCidades[uf]; return null; });
    return cacheCidades[uf];
  }
  function mostrarEstado(pais, valor) {
    var lista = L.ESTADOS[pais];
    estSel.hidden = !lista; estTxt.hidden = !!lista;
    $('v-estado-lbl').htmlFor = lista ? 'v-estado' : 'v-estado-txt';
    $('v-estado-lbl').innerHTML = lista ? (pais === 'BR' ? 'Estado' : 'Estado ou província') + ' <span class="req">*</span>' : 'Estado ou província';
    if (lista) {
      estSel.innerHTML = '<option value="">Escolha</option>' + lista.map(function (e) { return '<option value="' + esc(e[0]) + '">' + esc(e[1]) + '</option>'; }).join('');
      estSel.value = valor || ''; estSel.disabled = false;
    } else if (!pais) {
      estSel.hidden = false; estTxt.hidden = true; $('v-estado-lbl').htmlFor = 'v-estado';
      estSel.innerHTML = '<option value="">Escolha o país primeiro</option>'; estSel.disabled = true;
    } else { estTxt.value = valor || ''; }
  }
  // Cidade: lista do IBGE no Brasil; nos outros países (ou sem internet), digitada.
  function mostrarCidade(pais, uf, valor) {
    var hint = $('v-cidade-hint');
    hint.textContent = '';
    var digitar = function (msgHint) {
      cidSel.hidden = true; cidTxt.hidden = false; $('v-cidade-lbl').htmlFor = 'v-cidade-txt';
      cidTxt.value = valor || ''; if (msgHint) hint.textContent = msgHint;
    };
    if (pais && pais !== 'BR') { digitar(''); return Promise.resolve(); }
    cidSel.hidden = false; cidTxt.hidden = true; $('v-cidade-lbl').htmlFor = 'v-cidade';
    if (!pais || !uf) { cidSel.innerHTML = '<option value="">' + (pais ? 'Escolha o estado primeiro' : 'Escolha o país primeiro') + '</option>'; cidSel.disabled = true; return Promise.resolve(); }
    cidSel.disabled = true; cidSel.innerHTML = '<option value="">Carregando cidades…</option>';
    return cidadesBrasil(uf).then(function (l) {
      if (paisSel.value !== 'BR' || estSel.value !== uf) return;
      if (!l) { digitar('Não consegui carregar a lista de cidades agora. Digite o nome da cidade.'); return; }
      cidSel.disabled = false;
      cidSel.innerHTML = '<option value="">Escolha a cidade</option>' + l.map(function (n) { return '<option>' + esc(n) + '</option>'; }).join('') + '<option value="__outra">Outra (digitar)</option>';
      if (valor && l.indexOf(valor) > -1) { cidSel.value = valor; cidTxt.hidden = true; }
      else if (valor) { cidSel.value = '__outra'; cidTxt.hidden = false; cidTxt.value = valor; }
      else cidSel.value = '';
    });
  }
  paisSel.addEventListener('change', function () {
    var pais = paisSel.value;
    mostrarEstado(pais, ''); mostrarCidade(pais, '', '');
    if (L.REGIAO[pais]) regSel.value = L.REGIAO[pais];
    moedaDaRegiao();
  });
  estSel.addEventListener('change', function () { if (paisSel.value === 'BR') mostrarCidade('BR', estSel.value, ''); });
  cidSel.addEventListener('change', function () {
    cidTxt.hidden = cidSel.value !== '__outra';
    if (!cidTxt.hidden) { cidTxt.value = ''; cidTxt.focus(); }
  });
  regSel.addEventListener('change', function () { moedaDaRegiao(); });

  // ---------- adiantamento na moeda da região ----------
  var adMoeda = $('v-adiant-moeda');
  function moedaDaRegiao() {
    var m = C.REGIOES[regSel.value].moeda;
    if (adMoeda.value !== m) { adMoeda.value = m; mostrarAdiant(true); }
  }
  function mostrarAdiant(buscar) {
    var m = adMoeda.value;
    $('v-adiant-cot-box').hidden = m === 'BRL';
    $('v-adiant-m').textContent = m;
    if (m === 'BRL') { $('v-adiant-cot').value = ''; $('v-adiant-cot-hint').textContent = ''; atualizarHintAdiant(); return; }
    if (buscar) { $('v-adiant-cot').value = ''; if (atual) atual.adiantamentoCotacaoManual = false; buscarCotAdiant(); }
    atualizarHintAdiant();
  }
  function atualizarHintAdiant() {
    var m = adMoeda.value, v = lerNumero($('v-adiant').value), cot = lerNumero($('v-adiant-cot').value);
    $('v-adiant-hint').textContent = m !== 'BRL' && v && cot ? 'Em reais: ' + brl(C.r2(v * cot)) : (m !== 'BRL' ? 'Digite o valor na moeda em que você recebeu.' : '');
  }
  function buscarCotAdiant() {
    var m = adMoeda.value;
    if (!atual || m === 'BRL' || atual.adiantamentoCotacaoManual) return;
    var dia = $('v-ida').value || hoje(); if (dia > hoje()) dia = hoje();
    var hint = $('v-adiant-cot-hint');
    hint.textContent = 'Buscando a cotação do Banco Central…';
    ptax(m, menosDias(dia, 7), dia).then(function (t) {
      if (!atual || adMoeda.value !== m || atual.adiantamentoCotacaoManual) return;
      var v = cotacaoDoDia(t, dia);
      if (v) {
        $('v-adiant-cot').value = dec(v, 4);
        hint.textContent = 'Cotação de venda do Banco Central do dia ' + P.fmt.data(dia) + ' (ida) ou do último dia útil antes. Pode corrigir se o câmbio do adiantamento foi outro.';
      } else hint.textContent = 'Não achei a cotação do Banco Central agora. Digite a cotação usada no adiantamento.';
      lerViagem(); atualizarHintAdiant(); salvarDepois(); desenhar();
    });
  }
  adMoeda.addEventListener('change', function () { mostrarAdiant(true); });
  $('v-adiant-cot').addEventListener('input', function () { if (atual) atual.adiantamentoCotacaoManual = true; $('v-adiant-cot-hint').textContent = 'Cotação digitada por você.'; });
  $('v-adiant-cot').addEventListener('blur', function () { var n = lerNumero(this.value); this.value = n ? dec(n, 4) : ''; });

  function abrirRel(id) {
    lerRel(id).then(function (rel) {
      if (!rel) { abrirLista(); return; }
      atual = rel;
      if (rel.status === 'enviado') { mostrarEnviado(rel, null); return; }
      if (rel.pais == null) { rel.pais = 'BR'; rel.estado = ''; rel.cidade = rel.destino || ''; }
      $('v-nome').value = rel.nome || ''; $('v-cargo').value = rel.cargo || '';
      paisSel.value = rel.pais || ''; mostrarEstado(rel.pais, rel.estado);
      var cid = mostrarCidade(rel.pais, rel.estado, rel.cidade);
      regSel.value = rel.regiao || 'BR'; $('v-ida').value = rel.ida || ''; $('v-volta').value = rel.volta || '';
      adMoeda.value = rel.adiantamentoMoeda || 'BRL';
      $('v-adiant').value = rel.adiantamento ? dec(rel.adiantamento) : '';
      $('v-adiant-cot').value = rel.adiantamentoCotacao ? dec(rel.adiantamentoCotacao, 4) : '';
      $('v-adiant-cot-hint').textContent = rel.adiantamentoCotacaoManual ? 'Cotação digitada por você.' : '';
      mostrarAdiant(false);
      $('v-motivo').value = rel.motivo || ''; $('v-obs').value = rel.obs || '';
      hintRegiao(); P.limpar(fV);
      tela('rel'); desenhar();
      if (!ehCompra(rel)) { buscarDolar(); if (!rel.adiantamentoCotacao) buscarCotAdiant(); }
      cid.then(function () { if (atual === rel) { lerViagem(); $('titulo').textContent = tituloRel(); } });
    });
  }

  function lerViagem() {
    if (!atual) return;
    atual.nome = $('v-nome').value.trim(); atual.cargo = $('v-cargo').value.trim();
    atual.pais = paisSel.value;
    atual.estado = estTxt.hidden ? estSel.value : estTxt.value.trim();
    if (!cidSel.hidden && cidSel.disabled && /Carregando/.test(cidSel.textContent)) { /* lista chegando: mantém a cidade salva */ }
    else atual.cidade = (cidSel.hidden || cidSel.value === '__outra') ? cidTxt.value.trim() : cidSel.value;
    atual.destino = L.textoDestino(atual);
    atual.regiao = regSel.value; atual.ida = $('v-ida').value; atual.volta = $('v-volta').value;
    atual.adiantamentoMoeda = adMoeda.value;
    atual.adiantamento = lerNumero($('v-adiant').value);
    atual.adiantamentoCotacao = adMoeda.value === 'BRL' ? 0 : lerNumero($('v-adiant-cot').value);
    atual.motivo = $('v-motivo').value.trim(); atual.obs = $('v-obs').value.trim();
    if (ehCompra(atual)) { atual.pais = ''; atual.estado = ''; atual.cidade = ''; atual.destino = ''; atual.ida = ''; atual.volta = ''; atual.adiantamento = 0; atual.adiantamentoMoeda = 'BRL'; atual.adiantamentoCotacao = 0; }
  }
  fV.addEventListener('input', function () { lerViagem(); atualizarHintAdiant(); salvarDepois(); desenhar(); });
  fV.addEventListener('change', function (e) {
    lerViagem(); hintRegiao(); atualizarHintAdiant(); salvarDepois(); desenhar();
    var k = e.target.getAttribute('data-k');
    if (k === 'ida' || k === 'volta' || k === 'regiao' || k === 'pais') buscarDolar();
    if (k === 'ida') buscarCotAdiant();
    if (k === 'ida' && atual.ida && (!atual.volta || atual.volta < atual.ida)) { $('v-volta').value = atual.ida; lerViagem(); }
    $('titulo').textContent = tituloRel();
  });
  $('v-adiant').addEventListener('blur', function () { var n = lerNumero(this.value); this.value = n ? dec(n) : ''; });
  $('v-obs').addEventListener('input', function () { lerViagem(); salvarDepois(); });

  function linhaGasto(g) {
    var cat = C.CAT[g.categoria] ? C.CAT[g.categoria].nome : g.categoria;
    var foto = g.thumb ? '<img src="' + g.thumb + '" alt="">' : (g.temFoto ? '<span class="sem-foto" style="color:#a9afc2">PDF</span>' : '<span class="sem-foto">sem<br>recibo</span>');
    var orig = g.moeda === 'BRL' ? '' : '<small>' + esc(g.moeda) + ' ' + dec(g.valor) + '</small>';
    var titulo = ehCompra(atual) ? (g.descricao || cat) : cat;
    var sub = ehCompra(atual) ? P.fmt.data(g.data) : (g.descricao || '');
    return '<button type="button" class="gasto" data-g="' + esc(g.id) + '">' + foto + '<span class="t">' + esc(titulo) + '<small>' + esc(sub) + '</small></span><span class="v">' + brl(C.valorBrl(g)) + orig + '</span></button>';
  }
  function desenharCompra(c) {
    var lista = atual.gastos.slice().sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : 0; });
    $('dias-info').textContent = lista.length ? 'Toque numa compra para corrigir.' : 'Lance cada nota fiscal ou recibo separado: tire a foto da nota e informe o valor.';
    var dias = $('dias');
    dias.innerHTML = '<div class="dia">' + lista.map(linhaGasto).join('') + '<button type="button" class="btn-ghost add-gasto" data-add="">+ Adicionar compra</button></div>';
    dias.querySelector('[data-add]').addEventListener('click', function () { abrirGasto(null, ''); });
    dias.querySelectorAll('[data-g]').forEach(function (b) { b.addEventListener('click', function () { abrirGasto(b.getAttribute('data-g')); }); });
    $('resumo').innerHTML = resumoHtml(c);
  }
  function desenhar() {
    if (!atual) return;
    var c = C.calcular(atual), reg = c.regiao;
    if (ehCompra(atual)) { desenharCompra(c); return; }
    var dias = $('dias');
    $('dias-info').textContent = c.dias.length ? 'Toque num gasto para corrigir. A barra mostra quanto da diária de refeição (almoço + janta) já foi usado no dia.' : 'Preencha as datas de ida e volta para ver os dias.';
    var porData = {};
    atual.gastos.forEach(function (g) { (porData[g.data] = porData[g.data] || []).push(g); });
    dias.innerHTML = c.dias.map(function (d) {
      var usado = reg.moeda === 'BRL' ? d.refeicoesBrl : d.refeicoesMoeda;
      var pct = Math.min(100, reg.limite ? usado / reg.limite * 100 : 0);
      var classe = d.excessoBrl > 0 ? 'passou' : pct >= 80 ? 'alto' : '';
      var fmtL = reg.moeda === 'BRL' ? brl : usd;
      var medidor = d.pernoite
        ? '<div class="medidor" aria-hidden="true"><i class="' + classe + '" style="width:' + pct.toFixed(1) + '%"></i></div><div class="medidor-t"><span>Refeições: ' + fmtL(usado) + ' de ' + fmtL(reg.limite) + '</span>' +
          (d.excessoBrl > 0 ? '<span class="passou">Passou ' + fmtL(d.excessoMoeda) + (reg.moeda !== 'BRL' ? ' (' + brl(d.excessoBrl) + ')' : '') + '</span>' : (reg.moeda !== 'BRL' && d.refeicoesBrl > 0 && !d.dolar ? '<span class="passou">Falta a cotação do dólar</span>' : '<span></span>')) + '</div>'
        : '<div class="medidor-t"><span>Dia sem pernoite: a diária não vale.</span><span></span></div>';
      var lista = (porData[d.dia] || []).map(linhaGasto).join('');
      var dentro = atual.ida && atual.volta && d.dia >= atual.ida && d.dia <= atual.volta;
      return '<div class="dia"><div class="dia-h"><b>' + esc(nomeDia(d.dia)) + (dentro ? '' : ' (fora das datas)') + '</b>' +
        '<label class="check"><input type="checkbox" data-pernoite="' + d.dia + '"' + (d.pernoite ? ' checked' : '') + '><span>Pernoite</span></label></div>' +
        medidor + lista + '<button type="button" class="btn-ghost add-gasto" data-add="' + d.dia + '">+ Adicionar gasto</button></div>';
    }).join('');
    dias.querySelectorAll('[data-pernoite]').forEach(function (i) {
      i.addEventListener('change', function () { atual.pernoite[i.getAttribute('data-pernoite')] = i.checked; salvarDepois(); desenhar(); });
    });
    dias.querySelectorAll('[data-add]').forEach(function (b) { b.addEventListener('click', function () { abrirGasto(null, b.getAttribute('data-add')); }); });
    dias.querySelectorAll('[data-g]').forEach(function (b) { b.addEventListener('click', function () { abrirGasto(b.getAttribute('data-g')); }); });
    $('resumo').innerHTML = resumoHtml(c);
  }

  function resumoHtml(c) {
    if (ehCompra(atual)) return '<ul class="linhas"><li class="forte"><span>Valor a receber</span><span>' + brl(c.aReceber) + '</span></li></ul>';
    var rec = c.aReceber >= 0 ? '<li class="forte"><span>Valor a receber</span><span>' + brl(c.aReceber) + '</span></li>' : '<li class="forte ruim"><span>Valor a devolver</span><span>' + brl(-c.aReceber) + '</span></li>';
    return '<ul class="linhas"><li><span>Total dos gastos</span><span>' + brl(c.totalGastos) + '</span></li><li><span>Adiantamento' + (c.adiantamentoMoeda !== 'BRL' && c.adiantamentoOriginal ? ' <small>(' + (c.adiantamentoMoeda === 'USD' ? 'US$ ' : '€ ') + dec(c.adiantamentoOriginal) + (c.adiantamentoCotacao ? ' × ' + dec(c.adiantamentoCotacao, 4) : ', falta a cotação') + ')</small>' : '') + '</span><span>− ' + brl(c.adiantamento) + '</span></li>' + rec +
      '<li class="' + (c.diferencaDiaria > 0 ? 'ruim' : '') + '"><span>Diferença de diária (desconto no salário)</span><span>' + brl(c.diferencaDiaria) + '</span></li></ul>';
  }

  // ---------- cotação do Banco Central (PTAX) ----------
  function bcData(iso) { var p = iso.split('-'); return p[1] + '-' + p[2] + '-' + p[0]; }
  function menosDias(iso, n) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); }
  var cachePtax = {};
  function ptax(moeda, ini, fim) {
    var k = moeda + ini + fim; if (cachePtax[k]) return cachePtax[k];
    var url = 'https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)' +
      "?@moeda='" + moeda + "'&@dataInicial='" + bcData(ini) + "'&@dataFinalCotacao='" + bcData(fim) + "'&$format=json&$select=cotacaoVenda,dataHoraCotacao,tipoBoletim";
    cachePtax[k] = fetch(url).then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).then(function (j) {
      var out = {};
      (j.value || []).forEach(function (v) {
        var dia = String(v.dataHoraCotacao).slice(0, 10);
        if (v.tipoBoletim === 'Fechamento' || !out[dia]) out[dia] = Number(v.cotacaoVenda);
      });
      return out;
    }).catch(function () { delete cachePtax[k]; return null; });
    return cachePtax[k];
  }
  // Cotação de fechamento do dia, ou do último dia útil antes dele.
  function cotacaoDoDia(tabela, dia) {
    var melhor = 0, chave = '';
    Object.keys(tabela || {}).forEach(function (k) { if (k <= dia && k >= chave) { chave = k; melhor = tabela[k]; } });
    return melhor;
  }
  function buscarDolar() {
    if (!atual || !atual.ida || !atual.volta) return;
    var fim = atual.volta > hoje() ? hoje() : atual.volta;
    if (fim < atual.ida) return;
    ptax('USD', menosDias(atual.ida, 7), fim).then(function (t) {
      if (!t || !atual) return;
      var mudou = false;
      C.diasDaViagem(atual.ida, atual.volta).forEach(function (dia) {
        var v = cotacaoDoDia(t, dia);
        if (v && atual.dolar[dia] !== v) { atual.dolar[dia] = v; mudou = true; }
      });
      if (mudou) { salvarDepois(); desenhar(); }
    });
  }

  // ---------- gasto ----------
  var fG = $('f-gasto');
  $('g-cat').innerHTML = C.CATEGORIAS.map(function (c) { return '<option value="' + c.id + '">' + esc(c.nome) + '</option>'; }).join('');
  $('g-moeda').innerHTML = MOEDAS.map(function (m) { return '<option value="' + m[0] + '">' + (m[0] === 'OUTRA' ? '' : m[0] + ' · ') + esc(m[1]) + '</option>'; }).join('');
  P.limparAoEditar(fG);

  function moedaEscolhida() {
    var m = $('g-moeda').value;
    if (m === 'OUTRA') m = $('g-outra').value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
    return m;
  }
  function atualizarMoeda(buscar) {
    var sel = $('g-moeda').value, m = moedaEscolhida();
    $('g-outra-box').hidden = sel !== 'OUTRA';
    $('g-cot-box').hidden = m === 'BRL';
    fG.querySelectorAll('.g-m').forEach(function (s) { s.textContent = m || 'unidade'; });
    var hint = $('g-cot-hint');
    if (m === 'BRL') { totalGasto(); return; }
    if (PTAX.indexOf(m) > -1) {
      hint.textContent = 'Cotação de venda do Banco Central (PTAX) do dia. Pode corrigir se o seu câmbio foi outro.';
      if (buscar) {
        var dia = $('g-data').value || hoje(); if (dia > hoje()) dia = hoje();
        hint.textContent = 'Buscando a cotação do Banco Central…';
        ptax(m, menosDias(dia, 7), dia).then(function (t) {
          var v = cotacaoDoDia(t, dia);
          if (v) { $('g-cot').value = dec(v, 4); hint.textContent = 'Cotação de venda do Banco Central (PTAX) de ' + P.fmt.data(dia) + ' ou do último dia útil antes. Pode corrigir se o seu câmbio foi outro.'; }
          else hint.textContent = 'Não achei a cotação do Banco Central agora. Digite a cotação do seu câmbio.';
          totalGasto();
        });
      }
    } else {
      hint.innerHTML = 'O Banco Central não publica cotação automática desta moeda. Use o <a href="https://www.bcb.gov.br/conversao" target="_blank" rel="noopener noreferrer">conversor do Banco Central</a> com a data do gasto, ou marque a opção abaixo e informe quanto saiu em reais.';
    }
    totalGasto();
  }
  function totalGasto() {
    var m = moedaEscolhida(), v = lerNumero($('g-valor').value), cot = m === 'BRL' ? 1 : lerNumero($('g-cot').value);
    if ($('g-sei-brl').checked && m !== 'BRL') { var b = lerNumero($('g-brl').value); if (b && v) { cot = b / v; $('g-cot').value = dec(cot, 6); } }
    var t = $('g-total');
    if (!v) { t.innerHTML = '<span>Total em reais</span><span class="v">—</span>'; return; }
    t.innerHTML = '<span>Total em reais' + (m !== 'BRL' && cot ? '<small>' + esc(m) + ' ' + dec(v) + ' × ' + dec(cot, 4) + '</small>' : '') + '</span><span class="v">' + (m === 'BRL' || cot ? brl(C.r2(v * cot)) : '—') + '</span>';
  }
  $('g-moeda').addEventListener('change', function () { atualizarMoeda(true); });
  $('g-outra').addEventListener('input', function () { atualizarMoeda(false); });
  $('g-data').addEventListener('change', function () { if (PTAX.indexOf(moedaEscolhida()) > -1) atualizarMoeda(true); });
  ['g-valor', 'g-cot', 'g-brl'].forEach(function (id) { $(id).addEventListener('input', totalGasto); });
  $('g-sei-brl').addEventListener('change', function () { $('g-brl-box').hidden = !this.checked; $('g-cot').readOnly = this.checked; if (this.checked) $('g-brl').focus(); totalGasto(); });
  $('g-sem').addEventListener('change', function () {
    $('g-sem-box').hidden = !this.checked;
    // Marcar "sem comprovante" tira a foto que estava no gasto.
    if (this.checked) { fotoNova = null; fotoRemovida = true; previaFoto(''); $('g-sem-motivo').focus(); P.marcar(fG, 'comprovante', ''); avisoG(''); }
  });

  function previaFoto(thumb, ehPdf, nome) {
    var box = $('g-foto-previa');
    if (thumb) box.innerHTML = '<img src="' + thumb + '" alt="Comprovante">';
    else if (ehPdf) box.innerHTML = '<span class="pdf">PDF: ' + esc(nome || 'comprovante') + '</span>';
    else box.innerHTML = '';
  }

  function abrirGasto(id, dia) {
    var g = id ? atual.gastos.find(function (x) { return x.id === id; }) : null;
    gastoAberto = g; fotoNova = null; fotoRemovida = false;
    P.limpar(fG); avisoG('');
    var compra = ehCompra(atual);
    $('g-titulo').textContent = compra ? (g ? 'Corrigir compra' : 'Nova compra') : (g ? 'Corrigir gasto' : 'Novo gasto');
    $('g-salvar-txt').textContent = compra ? 'Salvar compra' : 'Salvar gasto';
    $('g-excluir').textContent = compra ? 'Excluir compra' : 'Excluir gasto';
    $('g-desc').placeholder = compra ? 'Ex.: Cabo de rede para a sala de reunião' : 'Ex.: Restaurante perto do cliente';
    $('g-excluir').hidden = !g;
    $('g-data').value = g ? g.data : (dia || atual.ida || hoje());
    $('g-cat').value = g ? g.categoria : (compra ? 'outros' : 'almoco');
    $('g-desc').value = g ? g.descricao : '';
    var padrao = compra || atual.regiao === 'BR' ? 'BRL' : 'USD';
    var m = g ? g.moeda : (atual.ultimaMoeda || padrao);
    var conhecida = MOEDAS.some(function (x) { return x[0] === m; });
    $('g-moeda').value = conhecida ? m : 'OUTRA'; $('g-outra').value = conhecida ? '' : m;
    $('g-valor').value = g ? dec(g.valor) : '';
    $('g-cot').value = g && g.moeda !== 'BRL' ? dec(g.cotacao, 4) : (!g && m !== 'BRL' && atual.ultimaCotacao && atual.ultimaCotacao[m] ? dec(atual.ultimaCotacao[m], 4) : '');
    $('g-sei-brl').checked = false; $('g-brl-box').hidden = true; $('g-brl').value = ''; $('g-cot').readOnly = false;
    $('g-sem').checked = !!(g && g.semComprovante); $('g-sem-box').hidden = !$('g-sem').checked; $('g-sem-motivo').value = g ? g.semComprovante || '' : '';
    previaFoto(g && g.thumb, g && g.temFoto && !g.thumb, g && g.nomeArquivo);
    atualizarMoeda(!g && !$('g-cot').value);
    $('sheet-fundo').hidden = false; fG.hidden = false;
    document.body.style.overflow = 'hidden';
    setTimeout(function () { (g ? $('g-valor') : $('g-cat')).focus(); }, 50);
  }
  function fecharGasto() { fG.hidden = true; $('sheet-fundo').hidden = true; document.body.style.overflow = ''; gastoAberto = null; fotoNova = null; }
  $('g-fechar').addEventListener('click', fecharGasto);
  $('sheet-fundo').addEventListener('click', fecharGasto);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !fG.hidden) fecharGasto(); });

  // Foto: diminui para no máximo 1600 px e JPEG, para caber no e-mail. PDF vai como está.
  function lerImagem(arquivo) {
    if (window.createImageBitmap) {
      return createImageBitmap(arquivo, { imageOrientation: 'from-image' }).catch(function () { return createImageBitmap(arquivo); }).catch(function () { return viaDataUrl(arquivo); });
    }
    return viaDataUrl(arquivo);
  }
  function viaDataUrl(arquivo) {
    return new Promise(function (ok, falha) {
      var fr = new FileReader();
      fr.onload = function () { var img = new Image(); img.onload = function () { ok(img); }; img.onerror = falha; img.src = fr.result; };
      fr.onerror = falha; fr.readAsDataURL(arquivo);
    });
  }
  function desenharEm(img, max, tipo, qualidade) {
    var w = img.width, h = img.height, k = Math.min(1, max / Math.max(w, h));
    var cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    var ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(img, 0, 0, cv.width, cv.height);
    return cv;
  }
  function prepararFoto(arquivo) {
    if (!arquivo) return;
    avisoG('');
    if (arquivo.type === 'application/pdf' || /\.pdf$/i.test(arquivo.name)) {
      if (arquivo.size > 2800000) { avisoG('Este PDF tem mais de 2,8 MB e não cabe no e-mail. Tire uma foto do comprovante ou use um PDF menor.'); return; }
      fotoNova = { blob: arquivo, tipo: 'application/pdf', thumb: '', nome: arquivo.name }; fotoRemovida = false; P.marcar(fG, 'comprovante', '');
      $('g-sem').checked = false; $('g-sem-box').hidden = true; previaFoto('', true, arquivo.name); return;
    }
    $('g-foto-previa').innerHTML = '<span class="hint">Preparando a foto…</span>';
    lerImagem(arquivo).then(function (img) {
      var cv = desenharEm(img, 1600);
      var mini = desenharEm(img, 240).toDataURL('image/jpeg', 0.6);
      cv.toBlob(function (blob) {
        if (!blob) { avisoG('Não consegui ler esta foto. Tente de novo.'); previaFoto(''); return; }
        fotoNova = { blob: blob, tipo: 'image/jpeg', thumb: mini, nome: 'foto.jpg' }; fotoRemovida = false; P.marcar(fG, 'comprovante', '');
        $('g-sem').checked = false; $('g-sem-box').hidden = true; previaFoto(mini);
      }, 'image/jpeg', 0.72);
    }).catch(function () { avisoG('Não consegui abrir este arquivo. Use uma foto (JPG ou PNG) ou um PDF.'); previaFoto(''); });
  }
  $('g-foto-cam').addEventListener('change', function () { prepararFoto(this.files[0]); this.value = ''; });
  $('g-foto-arq').addEventListener('change', function () { prepararFoto(this.files[0]); this.value = ''; });

  fG.addEventListener('submit', function (e) {
    e.preventDefault(); P.limpar(fG); avisoG('');
    var m = moedaEscolhida(), ok = true;
    var g = {
      id: gastoAberto ? gastoAberto.id : novoId('g'),
      data: $('g-data').value, categoria: $('g-cat').value, descricao: $('g-desc').value.trim(),
      moeda: m, valor: lerNumero($('g-valor').value), cotacao: m === 'BRL' ? 1 : lerNumero($('g-cot').value),
      semComprovante: $('g-sem').checked ? $('g-sem-motivo').value.trim() : ''
    };
    if (ehCompra(atual)) {
      g.categoria = 'outros';
      if (!g.descricao) ok = !P.marcar(fG, 'descricao', 'Diga o que você comprou.') && ok;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(g.data)) ok = !P.marcar(fG, 'data', 'Escolha o dia.') && ok;
    if (!(g.valor > 0)) ok = !P.marcar(fG, 'valor', 'Informe o valor.') && ok;
    if (!/^[A-Z]{3}$/.test(m)) { avisoG('Informe o código da moeda com 3 letras (ex.: BOB).'); ok = false; }
    if (m !== 'BRL' && !(g.cotacao > 0)) ok = !P.marcar(fG, 'cotacao', 'Informe a cotação.') && ok;
    var temFoto = !!fotoNova || (gastoAberto && gastoAberto.temFoto && !fotoRemovida);
    if (!temFoto && !$('g-sem').checked) { P.marcar(fG, 'comprovante', 'Falta o comprovante.'); avisoG('Tire a foto do comprovante, escolha o arquivo ou marque "Estou sem o comprovante".'); ok = false; }
    if ($('g-sem').checked && !temFoto && !g.semComprovante) ok = !P.marcar(fG, 'sem', 'Explique por que está sem o comprovante.') && ok;
    if (!ok) { P.focarPrimeiroErro(fG); return; }
    if (temFoto) g.semComprovante = '';
    g.temFoto = temFoto;
    g.thumb = fotoNova ? fotoNova.thumb : (gastoAberto ? gastoAberto.thumb : '');
    g.nomeArquivo = fotoNova ? fotoNova.nome : (gastoAberto ? gastoAberto.nomeArquivo : '');
    var passo = fotoNova ? salvarFoto(atual.id + '/' + g.id, fotoNova.blob, fotoNova.tipo) : Promise.resolve();
    passo.then(function () {
      var i = atual.gastos.findIndex(function (x) { return x.id === g.id; });
      if (i > -1) atual.gastos[i] = g; else atual.gastos.push(g);
      atual.ultimaMoeda = $('g-moeda').value === 'OUTRA' ? m : $('g-moeda').value;
      if (m !== 'BRL') { atual.ultimaCotacao = atual.ultimaCotacao || {}; atual.ultimaCotacao[m] = g.cotacao; }
      atual.envio = null;
      return salvarRel(atual);
    }).then(function () { fecharGasto(); desenhar(); }).catch(function () { avisoG('Não consegui salvar no aparelho. Confira se há espaço livre.'); });
  });
  $('g-excluir').addEventListener('click', function () {
    if (!gastoAberto || !confirm('Excluir este gasto?')) return;
    var id = gastoAberto.id;
    atual.gastos = atual.gastos.filter(function (x) { return x.id !== id; });
    atual.envio = null;
    apagarFoto(atual.id + '/' + id).catch(function () {}).then(function () { return salvarRel(atual); }).then(function () { fecharGasto(); desenhar(); });
  });
  $('b-excluir-enviado').addEventListener('click', function () {
    if (!atual || !confirm('Tirar este relatório da lista deste aparelho? O e-mail enviado não muda.')) return;
    var rel = atual;
    Promise.all(rel.gastos.map(function (g) { return apagarFoto(rel.id + '/' + g.id).catch(function () {}); }))
      .then(function () { return apagarRel(rel.id); }).then(abrirLista);
  });
  $('b-excluir-rel').addEventListener('click', function () {
    if (!atual || !confirm('Excluir este relatório e as fotos dele deste aparelho?')) return;
    var rel = atual;
    Promise.all(rel.gastos.map(function (g) { return apagarFoto(rel.id + '/' + g.id).catch(function () {}); }))
      .then(function () { return apagarRel(rel.id); }).then(abrirLista);
  });

  // ---------- revisar e enviar ----------
  function pendencias(rel) {
    var p = [];
    if (!rel.nome) p.push('Informe o seu nome.');
    if (ehCompra(rel)) {
      if (!rel.gastos.length) p.push('Lance pelo menos uma compra.');
      return p;
    }
    if (!rel.pais) p.push('Escolha o país.');
    else if (L.ESTADOS[rel.pais] && !rel.estado) p.push('Escolha o estado.');
    if (!rel.cidade) p.push('Informe a cidade.');
    if (!rel.ida || !rel.volta) p.push('Informe as datas de ida e volta.');
    else if (rel.volta < rel.ida) p.push('A volta está antes da ida.');
    if (!rel.gastos.length) p.push('Lance pelo menos um gasto.');
    var c = C.calcular(rel);
    if (c.semCotacaoAdiantamento) p.push('Falta a cotação do adiantamento em ' + c.adiantamentoMoeda + '.');
    if (c.semDolar.length) p.push('Falta a cotação do dólar em ' + c.semDolar.map(P.fmt.data).join(', ') + '. Confira a internet e abra o relatório de novo.');
    return p;
  }
  $('b-revisar').addEventListener('click', function () {
    lerViagem(); salvarRel(atual);
    var p = pendencias(atual), c = C.calcular(atual);
    var semRecibo = atual.gastos.filter(function (g) { return !g.temFoto; }).length;
    var fotos = atual.gastos.filter(function (g) { return g.temFoto; }).length;
    $('revisao').innerHTML =
      '<dl class="perfil" style="margin-bottom:18px"><div><dt>Funcionário</dt><dd>' + esc(atual.nome || '—') + '</dd></div>' +
      (ehCompra(atual) ? '<div><dt>Tipo</dt><dd>Reembolso de compra</dd></div>'
        : '<div><dt>Destino</dt><dd>' + esc(atual.destino || '—') + '</dd></div><div><dt>Viagem</dt><dd>' + esc(P.fmt.data(atual.ida)) + ' a ' + esc(P.fmt.data(atual.volta)) + '</dd></div>') +
      '<div><dt>' + (ehCompra(atual) ? 'Compras' : 'Gastos') + '</dt><dd>' + atual.gastos.length + ' (' + fotos + ' com comprovante' + (semRecibo ? ', ' + semRecibo + ' sem' : '') + ')</dd></div></dl>' +
      resumoHtml(c) +
      '<p class="sec-d" style="margin:16px 0 18px">Vai para <b>' + esc(sessao.destino || 'o financeiro') + '</b>, com cópia para <b>' + esc(sessao.email) + '</b>. Os comprovantes vão em anexo, numerados.</p>' +
      (p.length ? '<div class="pend">Antes de enviar:<ul>' + p.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '');
    $('b-enviar').hidden = !!p.length;
    $('b-enviar-txt').textContent = atual.envio && atual.envio.ok && atual.envio.ok.length ? 'Continuar o envio' : 'Enviar ao financeiro';
    $('progresso').textContent = '';
    tela('revisar');
  });

  // Separa os comprovantes em partes que cabem num e-mail.
  function montarPartes(rel) {
    var ids = rel.gastos.filter(function (g) { return g.temFoto; }).map(function (g) { return g.id; });
    return Promise.all(ids.map(function (id) { return lerFoto(rel.id + '/' + id).then(function (f) { return { id: id, f: f }; }); })).then(function (lista) {
      var faltando = lista.filter(function (x) { return !x.f; });
      if (faltando.length) throw new Error('Não achei ' + faltando.length + ' foto(s) neste aparelho. Abra os gastos e tire a foto de novo.');
      var partes = [[]], tam = 0;
      lista.forEach(function (x) {
        var s = x.f.blob.size;
        if (tam + s > LIMITE_PARTE && partes[partes.length - 1].length) { partes.push([]); tam = 0; }
        partes[partes.length - 1].push(x); tam += s;
      });
      return partes;
    });
  }
  function dadosEnvio(rel) {
    return JSON.stringify({
      id: rel.id, tipo: ehCompra(rel) ? 'compra' : 'viagem', nome: rel.nome, cargo: rel.cargo, destino: rel.destino, pais: rel.pais || '', estado: rel.estado || '', cidade: rel.cidade || '', regiao: rel.regiao, ida: rel.ida, volta: rel.volta,
      motivo: rel.motivo, obs: rel.obs, adiantamento: rel.adiantamento, adiantamentoMoeda: rel.adiantamentoMoeda || 'BRL', adiantamentoCotacao: rel.adiantamentoCotacao || 0, pernoite: rel.pernoite, dolar: rel.dolar,
      gastos: rel.gastos.map(function (g) { return { id: g.id, data: g.data, categoria: g.categoria, descricao: g.descricao, moeda: g.moeda, valor: g.valor, cotacao: g.cotacao, comprovante: !!g.temFoto, semComprovante: g.semComprovante || '' }; })
    });
  }
  function enviarParte(rel, n, total, itens) {
    var fd = new FormData();
    fd.append('dados', dadosEnvio(rel)); fd.append('parte', String(n)); fd.append('partes', String(total));
    itens.forEach(function (x) { fd.append('c_' + x.id, x.f.blob, x.id + (x.f.tipo === 'application/pdf' ? '.pdf' : '.jpg')); });
    return fetch('/api/despesas/enviar', { method: 'POST', credentials: 'same-origin', body: fd, headers: { Accept: 'application/json' } })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j.status = r.status; return j; }); })
      .catch(function () { return { ok: false, status: 0, erro: 'Sem conexão. O rascunho continua salvo; tente de novo quando tiver internet.' }; });
  }
  $('b-enviar').addEventListener('click', function () {
    var b = $('b-enviar'), rel = atual; ocupado(b, true); aviso('');
    var prog = $('progresso'), previas = [];
    prog.textContent = 'Preparando os comprovantes…';
    montarPartes(rel).then(function (partes) {
      var total = partes.length;
      // Se mudou o número de partes (gasto novo), recomeça o envio.
      if (!rel.envio || rel.envio.partes !== total) rel.envio = { partes: total, ok: [] };
      var i = 0;
      function proxima() {
        while (i < total && rel.envio.ok.indexOf(i + 1) > -1) i++;
        if (i >= total) return Promise.resolve(true);
        var n = i + 1;
        prog.textContent = total > 1 ? 'Enviando a parte ' + n + ' de ' + total + '…' : 'Enviando…';
        return enviarParte(rel, n, total, partes[i]).then(function (r) {
          if (!r.ok) {
            if (r.status === 401) { tela('entrar'); aviso(r.erro || 'Sua sessão acabou. Entre de novo; o rascunho continua salvo.'); return false; }
            throw new Error(r.erro || 'O envio falhou. Tente de novo.');
          }
          if (r.teste && r.email) previas.push(r.email);
          rel.envio.ok.push(n);
          return salvarRel(rel).then(function () { i++; return proxima(); });
        });
      }
      return proxima();
    }).then(function (terminou) {
      ocupado(b, false);
      if (!terminou) return;
      rel.status = 'enviado'; rel.enviadoEm = Date.now(); rel.teste = sessao.teste;
      // Depois do envio de verdade, as fotos saem do aparelho (o funcionário recebeu cópia por e-mail).
      var limpar = sessao.teste ? Promise.resolve() : Promise.all(rel.gastos.map(function (g) { return apagarFoto(rel.id + '/' + g.id).catch(function () {}); }));
      return limpar.then(function () { return salvarRel(rel); }).then(function () { mostrarEnviado(rel, previas); });
    }).catch(function (e) {
      ocupado(b, false); prog.textContent = '';
      salvarRel(rel).catch(function () {});
      aviso(e.message || 'O envio falhou. Tente de novo.');
      $('b-enviar-txt').textContent = rel.envio && rel.envio.ok.length ? 'Continuar o envio' : 'Enviar ao financeiro';
    });
  });

  function mostrarEnviado(rel, previas) {
    atual = rel;
    var c = C.calcular(rel);
    $('enviado-titulo').textContent = rel.teste ? 'Teste concluído' : 'Relatório enviado';
    $('enviado-texto').textContent = rel.teste
      ? 'No modo de teste nada foi enviado. Abaixo está o e-mail como o financeiro receberia.'
      : 'O financeiro recebeu o relatório e você recebeu uma cópia no seu e-mail. Total dos gastos: ' + brl(c.totalGastos) + '.';
    $('enviado-numero').textContent = rel.id;
    var box = $('previa');
    if (previas && previas.length) {
      box.hidden = false;
      box.innerHTML = previas.map(function (p) {
        var anexos = (p.anexos || []).map(function (a) { return esc(a.nome) + ' (' + Math.max(1, Math.round(a.tamanho / 1024)) + ' KB)'; }).join(', ');
        return '<div class="previa-email glass" style="padding:0;margin-bottom:16px"><div class="previa-cab">Para: <b>' + esc(p.para) + '</b> · Cópia: <b>' + esc(p.copia) + '</b><br>Assunto: <b>' + esc(p.assunto) + '</b><br>Anexos: ' + (anexos || 'nenhum') + '</div>' +
          '<div class="previa-corpo">' + limparHtml(p.html) + '</div></div>';
      }).join('');
    } else { box.hidden = true; box.innerHTML = ''; }
    tela('enviado');
  }
  // O e-mail vem do nosso servidor; mesmo assim, tira qualquer script antes de mostrar.
  function limparHtml(h) {
    var d = new DOMParser().parseFromString(String(h || ''), 'text/html');
    d.querySelectorAll('script,iframe,object,embed,link,meta,title').forEach(function (n) { n.remove(); });
    d.querySelectorAll('*').forEach(function (n) { Array.prototype.slice.call(n.attributes).forEach(function (a) { if (/^on/i.test(a.name)) n.removeAttribute(a.name); }); });
    return d.body.innerHTML;
  }

  iniciar();
})();
