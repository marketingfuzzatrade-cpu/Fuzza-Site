/* Portal do Representante | utilidades compartilhadas (máscaras, validação, chamadas à API) */
(function (w) {
  'use strict';
  var dig = function (v) { return String(v || '').replace(/\D/g, ''); };

  function cpfValido(v) {
    var c = dig(v), s = 0, d, i;
    if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
    for (i = 0; i < 9; i++) s += +c[i] * (10 - i);
    d = (s * 10) % 11 % 10; if (d !== +c[9]) return false;
    s = 0; for (i = 0; i < 10; i++) s += +c[i] * (11 - i);
    d = (s * 10) % 11 % 10; return d === +c[10];
  }
  function cnpjValido(v) {
    var c = dig(v);
    if (c.length !== 14 || /^(\d)\1{13}$/.test(c)) return false;
    function calc(n) {
      var p = n === 12 ? [5,4,3,2,9,8,7,6,5,4,3,2] : [6,5,4,3,2,9,8,7,6,5,4,3,2], s = 0;
      for (var i = 0; i < n; i++) s += +c[i] * p[i];
      var r = s % 11; return r < 2 ? 0 : 11 - r;
    }
    return calc(12) === +c[12] && calc(13) === +c[13];
  }
  var emailValido = function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v); };

  var MASCARAS = {
    cpf: function (d) { d = d.slice(0, 11); return d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1-$2'); },
    cnpj: function (d) { d = d.slice(0, 14); return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2'); },
    cep: function (d) { d = d.slice(0, 8); return d.replace(/^(\d{5})(\d)/, '$1-$2'); },
    tel: function (d) {
      d = d.slice(0, 11);
      if (d.length <= 2) return d.length ? '(' + d : '';
      if (d.length <= 6) return '(' + d.slice(0, 2) + ') ' + d.slice(2);
      if (d.length <= 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
      return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
    }
  };
  // Aplica máscara em todo input com data-mask="cpf|cnpj|cep|tel".
  function mascaras(raiz) {
    (raiz || document).querySelectorAll('input[data-mask]').forEach(function (el) {
      if (el.dataset.maskOn) return; el.dataset.maskOn = '1';
      var f = MASCARAS[el.dataset.mask];
      el.addEventListener('input', function () { el.value = f(dig(el.value)); });
    });
  }

  // Mostra/oculta erro de um campo pelo atributo data-k.
  function marcar(form, chave, msg) {
    var el = form.querySelector('[data-k="' + chave + '"]');
    if (!el) return false;
    var box = el.closest('.field') || el.parentNode;
    var p = box.querySelector('.ferr');
    if (!p) { p = document.createElement('p'); p.className = 'ferr'; p.setAttribute('role', 'alert'); box.appendChild(p); }
    p.textContent = msg || '';
    box.classList.toggle('bad', !!msg);
    if (msg) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
    return true;
  }
  function limpar(form) {
    form.querySelectorAll('.field.bad').forEach(function (b) { b.classList.remove('bad'); });
    form.querySelectorAll('.ferr').forEach(function (p) { p.textContent = ''; });
    form.querySelectorAll('[aria-invalid]').forEach(function (e) { e.removeAttribute('aria-invalid'); });
  }
  function focarPrimeiroErro(form) {
    var b = form.querySelector('.field.bad input, .field.bad select, .field.bad textarea');
    if (b) { b.focus({ preventScroll: true }); b.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  }
  // Limpa o erro assim que a pessoa mexe no campo.
  function limparAoEditar(form) {
    form.addEventListener('input', function (e) {
      var k = e.target.getAttribute && e.target.getAttribute('data-k');
      if (k) marcar(form, k, '');
    });
  }

  function api(caminho, corpo) {
    var op = { method: corpo ? 'POST' : 'GET', credentials: 'same-origin', headers: { Accept: 'application/json' } };
    if (corpo) { op.headers['Content-Type'] = 'application/json'; op.body = JSON.stringify(corpo); }
    return fetch(caminho, op).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { j.status = r.status; return j; });
    }).catch(function () { return { ok: false, status: 0, erro: 'Sem conexão. Confira a internet e tente de novo.' }; });
  }

  // Preenche rua/bairro/cidade/UF a partir do CEP (ViaCEP). prefixo = 'end_' | 'fat_' | 'ent_'
  function cepAuto(form, prefixo) {
    var cep = form.querySelector('[data-k="' + prefixo + 'cep"]');
    if (!cep) return;
    var ultimo = '';
    cep.addEventListener('input', function () {
      var d = dig(cep.value);
      if (d.length !== 8 || d === ultimo) return;
      ultimo = d;
      fetch('https://viacep.com.br/ws/' + d + '/json/').then(function (r) { return r.json(); }).then(function (j) {
        if (!j || j.erro) { marcar(form, prefixo + 'cep', 'CEP não encontrado. Preencha o endereço manualmente.'); return; }
        var put = function (k, v) { var el = form.querySelector('[data-k="' + prefixo + k + '"]'); if (el && v && !el.value) { el.value = v; marcar(form, prefixo + k, ''); } };
        put('rua', j.logradouro); put('bairro', j.bairro); put('cidade', j.localidade); put('uf', j.uf);
        var n = form.querySelector('[data-k="' + prefixo + 'numero"]'); if (n && !n.value) n.focus();
      }).catch(function () {});
    });
  }
  function lerEndereco(form, prefixo) {
    var v = function (k) { var el = form.querySelector('[data-k="' + prefixo + k + '"]'); return el ? el.value.trim() : ''; };
    return { cep: dig(v('cep')), rua: v('rua'), numero: v('numero'), complemento: v('complemento'), bairro: v('bairro'), cidade: v('cidade'), uf: v('uf') };
  }
  function checarEndereco(form, prefixo) {
    var e = lerEndereco(form, prefixo), ok = true;
    if (e.cep.length !== 8) ok = !marcar(form, prefixo + 'cep', 'CEP inválido.') && ok;
    ['rua', 'numero', 'bairro', 'cidade', 'uf'].forEach(function (k) { if (!e[k]) ok = !marcar(form, prefixo + k, 'Obrigatório.') && ok; });
    return ok;
  }

  // Botão de mostrar/ocultar senha.
  function olhoSenha(raiz) {
    (raiz || document).querySelectorAll('.pw button').forEach(function (b) {
      b.addEventListener('click', function () {
        var i = b.parentNode.querySelector('input'), mostrar = i.type === 'password';
        i.type = mostrar ? 'text' : 'password';
        b.setAttribute('aria-pressed', mostrar ? 'true' : 'false');
        b.setAttribute('aria-label', mostrar ? 'Ocultar senha' : 'Mostrar senha');
      });
    });
  }

  var UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
  function opcoesUf(sel) {
    sel.innerHTML = '<option value="">UF</option>' + UFS.map(function (u) { return '<option>' + u + '</option>'; }).join('');
  }

  var fmt = {
    cpf: function (d) { return MASCARAS.cpf(dig(d)); }, cnpj: function (d) { return MASCARAS.cnpj(dig(d)); },
    cep: function (d) { return MASCARAS.cep(dig(d)); }, tel: function (d) { return MASCARAS.tel(dig(d)); },
    data: function (iso) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; },
    brl: function (n) { return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
  };

  w.Portal = { dig: dig, cpfValido: cpfValido, cnpjValido: cnpjValido, emailValido: emailValido, mascaras: mascaras, marcar: marcar, limpar: limpar,
    focarPrimeiroErro: focarPrimeiroErro, limparAoEditar: limparAoEditar, api: api, cepAuto: cepAuto, lerEndereco: lerEndereco,
    checarEndereco: checarEndereco, olhoSenha: olhoSenha, opcoesUf: opcoesUf, UFS: UFS, fmt: fmt };
})(window);
