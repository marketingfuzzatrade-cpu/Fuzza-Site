// POST /api/rep/cadastro : cria o cadastro do representante e já abre a sessão.
import {
  lerJsonSeguro, erro, json, txt, digitos, cpfValido, cnpjValido, emailValido, UFS, lerEndereco,
  gerarHash, senhaForte, iguaisSeguro, lojas, criarCookieSessao, excedeuLimite, repPublico,
  enviarEmail, destinoPedidos, esc, fmtCpf, fmtCnpj, fmtTel, fmtEndereco, fmtData
} from '../lib/comum.mjs'

export default async (req, context) => {
  const { dados: d, falha } = await lerJsonSeguro(req)
  if (falha) return falha

  const convite = process.env.REP_CODIGO_CONVITE
  if (!convite) return erro(503, 'O cadastro de representantes ainda não foi liberado. Fale com a Fuzza.')
  if (!process.env.SESSAO_SEGREDO) return erro(503, 'Portal em configuração. Tente mais tarde.')

  if (await excedeuLimite(`cadastro:${context?.ip || 'x'}`, 10, 60)) {
    return erro(429, 'Muitas tentativas. Aguarde alguns minutos e tente de novo.')
  }

  const erros = {}
  if (!iguaisSeguro(txt(d.convite, 80), convite)) erros.convite = 'Código de acesso inválido.'

  const rep = {
    nome: txt(d.nome, 120),
    razaoSocial: txt(d.razaoSocial, 160),
    nomeFantasia: txt(d.nomeFantasia, 120),
    cnpj: digitos(d.cnpj),
    cpf: digitos(d.cpf),
    nascimento: txt(d.nascimento, 10),
    email: txt(d.email, 160).toLowerCase(),
    whatsapp: digitos(d.whatsapp),
    telefone: digitos(d.telefone),
    core: txt(d.core, 30),
    endereco: lerEndereco(d.endereco, 'end_', erros),
    regiao: {
      ufs: Array.isArray(d?.regiao?.ufs) ? [...new Set(d.regiao.ufs.map((u) => txt(u, 2).toUpperCase()).filter((u) => UFS.includes(u)))] : [],
      descricao: txt(d?.regiao?.descricao, 400)
    }
  }

  if (rep.nome.length < 5 || !rep.nome.includes(' ')) erros.nome = 'Informe o nome completo.'
  if (!rep.nomeFantasia) erros.nomeFantasia = 'Obrigatório.'
  if (!cnpjValido(rep.cnpj)) erros.cnpj = 'CNPJ inválido.'
  if (!cpfValido(rep.cpf)) erros.cpf = 'CPF inválido.'
  const nasc = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rep.nascimento)
  if (!nasc) erros.nascimento = 'Data inválida.'
  else {
    const dt = new Date(`${rep.nascimento}T12:00:00Z`)
    const idade = (Date.now() - dt.getTime()) / (365.25 * 24 * 3600 * 1000)
    if (isNaN(idade) || idade < 18 || idade > 100) erros.nascimento = 'Data inválida (é preciso ter 18 anos ou mais).'
  }
  if (!emailValido(rep.email)) erros.email = 'E-mail inválido.'
  if (rep.whatsapp.length < 10 || rep.whatsapp.length > 11) erros.whatsapp = 'Informe DDD e número.'
  if (rep.telefone && (rep.telefone.length < 10 || rep.telefone.length > 11)) erros.telefone = 'Telefone inválido.'
  if (!rep.regiao.ufs.length) erros.regiao_ufs = 'Escolha ao menos um estado.'
  if (!rep.regiao.descricao) erros.regiao_descricao = 'Descreva as cidades ou regiões que você atende.'
  if (!senhaForte(d.senha)) erros.senha = 'Use 8 caracteres ou mais, com letras e números.'
  if (d.senha !== d.senha2) erros.senha2 = 'As senhas não conferem.'
  if (d.lgpd !== true) erros.lgpd = 'É preciso aceitar para continuar.'

  if (Object.keys(erros).length) return erro(422, 'Confira os campos destacados.', erros)

  const st = lojas.reps()
  if (await st.get(`rep/${rep.email}`)) return erro(409, 'Já existe um cadastro com este e-mail. Use a aba Entrar.', { email: 'E-mail já cadastrado.' })
  if (await st.get(`cpf/${rep.cpf}`)) return erro(409, 'Já existe um cadastro com este CPF. Use a aba Entrar.', { cpf: 'CPF já cadastrado.' })

  const agora = new Date().toISOString()
  const registro = {
    ...rep,
    status: 'ativo',
    criadoEm: agora,
    aceiteLgpdEm: agora,
    versaoSessao: 1,
    senhaHash: await gerarHash(d.senha)
  }
  await st.setJSON(`rep/${rep.email}`, registro)
  await st.set(`cpf/${rep.cpf}`, rep.email)

  // Aviso à Fuzza de que um novo representante se cadastrou (melhor esforço: não trava o cadastro).
  const linhas = [
    ['Nome', rep.nome], ['Nome fantasia', rep.nomeFantasia], ['Razão social', rep.razaoSocial || '-'],
    ['CNPJ', fmtCnpj(rep.cnpj)], ['CPF', fmtCpf(rep.cpf)], ['Nascimento', fmtData(rep.nascimento)],
    ['E-mail', rep.email], ['WhatsApp', fmtTel(rep.whatsapp)], ['Telefone', rep.telefone ? fmtTel(rep.telefone) : '-'],
    ['Registro no Core', rep.core || '-'], ['Endereço', fmtEndereco(rep.endereco)],
    ['Estados', rep.regiao.ufs.join(', ')], ['Região de atuação', rep.regiao.descricao]
  ]
  await enviarEmail({
    para: destinoPedidos(),
    assunto: `Novo representante cadastrado: ${rep.nome} (${rep.nomeFantasia})`,
    responderPara: rep.email,
    texto: `Novo cadastro no Portal do Representante\n\n${linhas.map(([k, v]) => `${k}: ${v}`).join('\n')}`,
    html: `<p>Novo cadastro no Portal do Representante da Fuzza Trade.</p><table cellpadding="6" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px">${linhas.map(([k, v]) => `<tr><td style="color:#555;border-bottom:1px solid #eee"><b>${esc(k)}</b></td><td style="border-bottom:1px solid #eee">${esc(v)}</td></tr>`).join('')}</table>`
  }).catch(() => {})

  return json(201, { ok: true, rep: repPublico(registro) }, { 'Set-Cookie': criarCookieSessao(rep.email, 1) })
}

export const config = { path: '/api/rep/cadastro' }
