# Portal de Despesas

Página: `/despesas.html` (sem link no site por enquanto).

Funcionários (técnicos em viagem e internos) lançam os gastos da viagem pelo celular, com a foto de cada comprovante. No fim, o relatório vai por e-mail para o financeiro (`cobranca@fuzzatrade.com.br`), com cópia para o funcionário.

## Sem banco de dados

- **Rascunho e fotos** ficam no próprio celular (IndexedDB do navegador) até o envio. Trocar de aparelho ou limpar os dados do navegador apaga o rascunho.
- **Arquivo**: a caixa `cobranca@` passa a ser o arquivo. Cada relatório chega com:
  - o resumo no corpo do e-mail;
  - `relatorio-<número>.html`, para imprimir ou salvar em PDF;
  - `relatorio-<número>.csv`, que abre no Excel;
  - os comprovantes numerados, por exemplo `03_2025-03-05_almoco.jpg`.
- **Muitas fotos**: o envio é dividido em vários e-mails ("parte 1 de 3"), com cerca de 3 MB de comprovantes em cada.
- **Netlify Blobs** guarda só os códigos de entrada (10 minutos) e os limites de tentativas, na loja `despesas-controle`.
- Depois de um envio de verdade, as fotos são apagadas do celular. O funcionário fica com a cópia no e-mail.

## Entrada sem senha

O funcionário informa o e-mail e recebe um código de 8 letras e números:

- vale por 10 minutos, uma única vez, com até 5 tentativas;
- a sessão dura 14 dias no aparelho;
- a cada pedido, o servidor confere de novo se o e-mail ainda está liberado, então tirar alguém da lista corta o acesso na hora.

## Três modos

| Onde | Modo | O que acontece |
|---|---|---|
| Prévias do Netlify (deploy preview, branch) | teste | Nenhum e-mail sai. O código aparece na tela, e o relatório aparece como prévia do e-mail. Qualquer e-mail entra. |
| Produção sem `DESPESAS_ATIVO=1` | desligado | A página avisa que o portal ainda não abriu. |
| Produção com `DESPESAS_ATIVO=1` | ativo | O código e o relatório vão por e-mail de verdade. |

## Variáveis de ambiente (Netlify)

| Variável | Para quê |
|---|---|
| `DESPESAS_ATIVO` | `1` abre o portal em produção. |
| `DESPESAS_EMAILS` | Lista de e-mails liberados, separados por vírgula. Serve para técnicos com e-mail pessoal. |
| `DESPESAS_DOMINIOS` | Domínios liberados, por exemplo `fuzzatrade.com.br`. |
| `DESPESAS_CODIGO_ACESSO` | Código da empresa. Quem entra pelo domínio precisa digitá-lo no login (maiúsculas, espaços e hífens não importam). Quem está em `DESPESAS_EMAILS` não precisa. |
| `DESPESAS_DESTINO` | Para onde vai o relatório. Padrão: `cobranca@fuzzatrade.com.br`. |
| `SMTP_*` | A mesma caixa de envio do Portal do Representante. |

## Regras de cálculo

O arquivo `site/assets/despesas-calc.js` é o mesmo na página e no servidor.

- **Diária de refeição**: almoço mais janta próprios, por dia **com pernoite**:
  - Brasil: R$ 300;
  - América do Sul e África: US$ 80;
  - EUA e Europa: US$ 100.

  O que passar entra em "Diferença de diária", que é descontada do salário.
- **Pernoite**: por padrão, todos os dias da viagem menos o da volta. O funcionário pode mudar dia a dia.
- **Refeição de terceiros**: não entra na diária.
- **Outra moeda**:
  - USD, EUR e as outras moedas da PTAX: a cotação de venda do Banco Central do dia (ou do último dia útil antes) é preenchida sozinha.
  - PEN, CLP, ARS e outras: o funcionário digita a cotação ou o valor em reais que saiu no cartão. O Banco Central não publica essas moedas na PTAX.
- **Adiantamento**: vem na moeda da região da diária (real no Brasil, dólar fora), e o funcionário pode trocar para real, dólar ou euro. Fora do real, a cotação de venda do Banco Central do dia da ida (ou do último dia útil antes) é preenchida sozinha e pode ser corrigida. O relatório mostra "US$ 500,00 × 5,5686" e o valor em reais.
- **Destino**: país, depois estado e cidade. O país escolhe a região da diária sozinho quando a planilha a define (Brasil; América do Sul e África; EUA e Europa). Nos outros países (México, América Central, Ásia) o funcionário escolhe a região e vê um aviso para confirmar com o financeiro. As cidades do Brasil vêm do IBGE, buscadas pelo navegador do funcionário (`servicodados.ibge.gov.br`, liberado no CSP do `_headers`); fora do Brasil, ou se o IBGE não responder, a cidade é digitada.
- **Comprovante**: foto (vira JPG de até 1600 px) ou PDF de até 2,8 MB. Os avisos da janela do gasto aparecem dentro dela.
- **Totais**:
  - Valor a receber = total dos gastos − adiantamento. Se der negativo, o funcionário devolve.
- **Recálculo no servidor**: o servidor recalcula tudo e ignora os totais que vierem do celular.

### A confirmar com o financeiro

- A diária vale só em dia com pernoite? E em dia sem pernoite há limite?
- Cotação do dia do gasto, ou do dia do adiantamento ou da fatura?
- O adiantamento em dólar é convertido pela cotação do dia da ida ou pela do câmbio feito pela empresa?
- Qual diária vale para México, América Central e Ásia?
- O comprovante em papel ainda precisa ser entregue?

## Arquivos

- `site/despesas.html`, `site/assets/despesas.js`, `site/assets/despesas.css`, `site/assets/despesas-calc.js`, `site/assets/despesas-locais.js` (países, estados e regiões)
- `site/netlify/lib/despesas.mjs`: modos, lista de liberados, código, sessão
- `site/netlify/functions/desp-codigo.mjs`, `desp-entrar.mjs`, `desp-sessao.mjs`, `desp-sair.mjs`, `desp-enviar.mjs` (rotas `/api/despesas/*`)
- `site/netlify/lib/comum.mjs`: `enviarSmtp` passou a aceitar anexos, cópia e responder-para
