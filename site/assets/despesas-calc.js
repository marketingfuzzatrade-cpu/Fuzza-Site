/* Portal de Despesas | regras de cálculo (as mesmas da planilha do financeiro).
   Este arquivo é usado pela página (navegador) e pela função de envio (servidor),
   para o total que o funcionário vê ser o mesmo que chega no e-mail. */
(function (raiz) {
  'use strict';

  // Diária para refeições próprias (almoço + janta), por dia com pernoite.
  var REGIOES = {
    BR: { nome: 'Brasil', moeda: 'BRL', limite: 300 },
    AS: { nome: 'América do Sul / África', moeda: 'USD', limite: 80 },
    EU: { nome: 'EUA / Europa', moeda: 'USD', limite: 100 }
  };

  // conta: true = entra na diária (refeição própria).
  var CATEGORIAS = [
    { id: 'hospedagem', nome: 'Hospedagem (com café)' },
    { id: 'passagem', nome: 'Passagem' },
    { id: 'locacao', nome: 'Locação de veículo' },
    { id: 'combustivel', nome: 'Combustível' },
    { id: 'pedagio', nome: 'Pedágio' },
    { id: 'almoco', nome: 'Almoço', conta: true },
    { id: 'janta', nome: 'Janta', conta: true },
    { id: 'terceiros', nome: 'Refeição de terceiros (almoço/janta)' },
    { id: 'outros', nome: 'Outros gastos' }
  ];
  var CAT = {};
  CATEGORIAS.forEach(function (c) { CAT[c.id] = c; });

  var r2 = function (n) { return Math.round((Number(n) || 0) * 100) / 100; };
  var num = function (v) { var n = Number(v); return isFinite(n) ? n : 0; };

  // Lista os dias da viagem (AAAA-MM-DD), da ida até a volta. Máximo de 60 dias.
  function diasDaViagem(ida, volta) {
    var out = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ida || '') || !/^\d{4}-\d{2}-\d{2}$/.test(volta || '')) return out;
    var d = new Date(ida + 'T12:00:00Z'), fim = new Date(volta + 'T12:00:00Z');
    while (d <= fim && out.length < 60) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
    return out;
  }

  // Valor do gasto em reais.
  function valorBrl(g) {
    if (!g) return 0;
    if (g.moeda === 'BRL') return r2(g.valor);
    return r2(num(g.valor) * num(g.cotacao));
  }

  // Cotação do dólar para um dia (ou o dia útil anterior mais próximo que tiver).
  function dolarDoDia(rel, dia) {
    var c = (rel && rel.dolar) || {}, melhor = 0, chave = '';
    Object.keys(c).forEach(function (k) { if (k <= dia && k >= chave && num(c[k]) > 0) { chave = k; melhor = num(c[k]); } });
    if (!melhor) Object.keys(c).forEach(function (k) { if (!melhor && num(c[k]) > 0) melhor = num(c[k]); });
    return melhor;
  }

  // Dia com pernoite? Padrão: todos os dias da viagem, menos o dia da volta.
  function temPernoite(rel, dia) {
    var p = (rel && rel.pernoite) || {};
    if (Object.prototype.hasOwnProperty.call(p, dia)) return !!p[dia];
    return dia !== rel.volta;
  }

  function calcular(rel) {
    var reg = REGIOES[rel && rel.regiao] || REGIOES.BR;
    var gastos = (rel && Array.isArray(rel.gastos)) ? rel.gastos : [];
    // Reembolso de compra (fora de viagem): só soma as notas. Sem diária e sem adiantamento.
    if (rel && rel.tipo === 'compra') {
      var tot = 0, porCat = {};
      gastos.forEach(function (g) { var v = valorBrl(g); tot += v; porCat[g.categoria] = r2((porCat[g.categoria] || 0) + v); });
      tot = r2(tot);
      return {
        compra: true, regiao: reg, dias: [], porCategoria: porCat,
        totalGastos: tot, adiantamento: 0, adiantamentoMoeda: 'BRL', adiantamentoOriginal: 0, adiantamentoCotacao: 1,
        semCotacaoAdiantamento: false, aReceber: tot, diferencaDiaria: 0, semDolar: []
      };
    }
    var dias = diasDaViagem(rel.ida, rel.volta);
    var porDia = {}, total = 0, porCategoria = {};
    gastos.forEach(function (g) {
      var v = valorBrl(g);
      total += v;
      porCategoria[g.categoria] = r2((porCategoria[g.categoria] || 0) + v);
      if (!porDia[g.data]) porDia[g.data] = [];
      porDia[g.data].push(g);
    });
    // Dias com gasto fora do período também aparecem.
    Object.keys(porDia).forEach(function (d) { if (dias.indexOf(d) < 0) dias.push(d); });
    dias.sort();

    var desconto = 0, semDolar = [];
    var listaDias = dias.map(function (dia) {
      var lista = porDia[dia] || [];
      var refeicoesBrl = 0;
      lista.forEach(function (g) { if (CAT[g.categoria] && CAT[g.categoria].conta) refeicoesBrl += valorBrl(g); });
      refeicoesBrl = r2(refeicoesBrl);
      var pernoite = temPernoite(rel, dia);
      var dolar = dolarDoDia(rel, dia);
      var refeicoesMoeda = reg.moeda === 'BRL' ? refeicoesBrl : (dolar ? r2(refeicoesBrl / dolar) : 0);
      var excessoMoeda = 0, excessoBrl = 0;
      if (pernoite && refeicoesBrl > 0) {
        if (reg.moeda !== 'BRL' && !dolar) semDolar.push(dia);
        excessoMoeda = r2(Math.max(0, refeicoesMoeda - reg.limite));
        excessoBrl = reg.moeda === 'BRL' ? excessoMoeda : r2(excessoMoeda * dolar);
      }
      desconto += excessoBrl;
      return {
        dia: dia, pernoite: pernoite, gastos: lista, totalBrl: r2(lista.reduce(function (s, g) { return s + valorBrl(g); }, 0)),
        refeicoesBrl: refeicoesBrl, refeicoesMoeda: refeicoesMoeda, dolar: dolar,
        excessoMoeda: excessoMoeda, excessoBrl: excessoBrl
      };
    });

    total = r2(total);
    // Adiantamento: na moeda em que foi recebido, convertido para reais pela cotação do dia da ida.
    var aMoeda = /^(BRL|USD|EUR)$/.test(rel.adiantamentoMoeda || '') ? rel.adiantamentoMoeda : 'BRL';
    var aOrig = r2(rel.adiantamento);
    var aCot = aMoeda === 'BRL' ? 1 : num(rel.adiantamentoCotacao);
    var adiantamento = r2(aOrig * aCot);
    return {
      regiao: reg, dias: listaDias, porCategoria: porCategoria,
      totalGastos: total, adiantamento: adiantamento,
      adiantamentoMoeda: aMoeda, adiantamentoOriginal: aOrig, adiantamentoCotacao: aCot,
      semCotacaoAdiantamento: aMoeda !== 'BRL' && aOrig > 0 && !(aCot > 0),
      aReceber: r2(total - adiantamento),
      diferencaDiaria: r2(desconto),
      semDolar: semDolar
    };
  }

  raiz.DespesasCalc = { REGIOES: REGIOES, CATEGORIAS: CATEGORIAS, CAT: CAT, r2: r2, diasDaViagem: diasDaViagem, valorBrl: valorBrl, dolarDoDia: dolarDoDia, temPernoite: temPernoite, calcular: calcular };
})(typeof window !== 'undefined' ? window : globalThis);
