# Painel de vendas Mercado Livre (TV do administrativo)

Página escondida do site da Fuzza (`https://fuzzatrade.com.br/painel-vendas?k=CHAVE`), em tela cheia,
feita para ser lida de longe, que mostra as vendas do Mercado Livre e se atualiza sozinha a cada 1 minuto.
Não tem link em nenhuma página, não entra no sitemap, tem `noindex` e só abre com a chave no link.

Arquivos: `site/painel-vendas.html`, `site/netlify/functions/painel-*.mjs`, `site/netlify/lib/painel-ml.mjs`.

## O que aparece

- Faturamento, pedidos, ticket médio e unidades **de hoje**, comparados com **ontem até o mesmo horário**
- Faturamento por hora (barras de hoje, linha de ontem)
- Acumulado do mês, projeção do mês e barra da meta (se `META_MES` estiver preenchida)
- 5 mais vendidos do dia (com foto do anúncio) e as últimas vendas
- Perguntas sem resposta e reclamações abertas (fica amarelo/vermelho quando há pendência)
- Aviso na tela e destaque no número quando entra uma venda nova

Conta só pedidos **pagos** (`order.status=paid`), pelo horário de Brasília, valor `total_amount` do pedido
(sem frete pago pelo comprador e sem descontar tarifas do ML).

## Como funciona

```
TV (navegador) ──/api/painel/dados──> Netlify Function ──> API oficial do Mercado Livre
                                   │
                                   └── Netlify Blobs: tokens da conta, cache de 60 s, resumo de cada dia do mês
```

- A TV nunca fala direto com o Mercado Livre e nunca vê os tokens.
- Com várias telas abertas, o ML é consultado no máximo 1 vez por minuto (cache).
- Os dias já fechados do mês ficam salvos; só os 2 últimos dias são recalculados (cancelamentos tardios).
- O link é protegido por uma chave (`?k=...`) e a página tem `noindex`.
- Sem a conta conectada (ou com `?demo=1`), a página mostra **dados de exemplo** com a faixa "Dados de exemplo".

## Variáveis de ambiente (Netlify > site fuzzatrade > Site configuration > Environment variables)

| Nome | O que é |
|---|---|
| `ML_CLIENT_ID` | "App ID" do aplicativo no DevCenter do Mercado Livre |
| `ML_CLIENT_SECRET` | "Secret key" do aplicativo |
| `PAINEL_CHAVE` | senha do link da TV (`https://fuzzatrade.com.br/painel-vendas?k=PAINEL_CHAVE`) |
| `PAINEL_CHAVE_ADMIN` | senha usada para conectar a conta (`/api/painel/conectar?k=PAINEL_CHAVE_ADMIN`) |
| `META_MES` | opcional, meta de faturamento do mês em reais (ex.: `150000`) |
| `META_DIA` | opcional, meta do dia em reais (ex.: `5000`) |
| `ML_REDIRECT_URI` | opcional, força o endereço de retorno (padrão: o domínio onde o link de conexão foi aberto) |

Nunca coloque essas chaves no código: o repositório é público.

## Passo a passo da instalação

1. **Mercado Livre, criar o aplicativo** (logado com a conta vendedora, ou um usuário administrador dela):
   https://developers.mercadolivre.com.br/devcenter > Criar aplicação.
   - Nome: `Painel TV Fuzza`; descrição curta.
   - **URI de redirect**: `https://fuzzatrade.com.br/api/painel/retorno`
   - Escopos: **Leitura** e **Acesso offline** (não precisa de escrita). Tópicos/notificações: nenhum.
   - Salve e copie o **App ID** e a **Secret key**.
2. **Netlify, variáveis** no site `fuzzatrade`: cadastre as variáveis da tabela acima e faça um novo deploy.
3. **Conectar a conta** (uma vez só): abra `https://fuzzatrade.com.br/api/painel/conectar?k=SUA_PAINEL_CHAVE_ADMIN`
   no navegador logado na conta vendedora do ML e clique em **Autorizar**. Deve aparecer "Conta conectada".
4. **TV**: abra `https://fuzzatrade.com.br/painel-vendas?k=SUA_PAINEL_CHAVE` em tela cheia.

A conexão se renova sozinha. Só precisa refazer o passo 3 se alguém trocar a senha da conta do ML,
revogar o aplicativo ou o painel ficar mais de 6 meses sem ser aberto.

## Teste local (sem internet)

```
cd site
npm install
node netlify/teste-painel.mjs
```

Simula o Mercado Livre e o Netlify Blobs e confere chave, renovação de token, totais e cache.
