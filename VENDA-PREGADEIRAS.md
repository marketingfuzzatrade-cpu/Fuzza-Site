# Venda exclusiva Fuzza: pregadeiras Meite (pagamento pelo Asaas)

Página: `/pregadeiras-meite.html` (fora do menu e com `noindex`; divulgue pelo link).
Depois do pagamento o comprador volta para `/compra-confirmada.html`.

## Como funciona

1. A página lê preços e condições de `/api/loja/oferta`.
2. O comprador escolhe a quantidade, a entrega e preenche os dados (nome, CPF ou CNPJ, e-mail, celular, endereço).
3. `/api/loja/checkout` confere tudo, calcula o total com os preços do servidor e cria um **Checkout do Asaas** (hoje só cartão; o PIX é combinado direto com o vendedor). O comprador é levado para a página de pagamento do Asaas, já com os dados preenchidos.
4. Quando o Asaas confirma o pagamento, ele avisa `/api/loja/asaas-webhook`. Só esse aviso confirma a venda. A função:
   - marca o pedido como pago e conta as unidades vendidas (para o estoque da oferta);
   - manda um aviso para a equipe pelo formulário **venda-loja** do Netlify Forms;
   - manda o comprovante do pedido para o comprador por e-mail (se o SMTP já usado no portal estiver configurado).

Pedidos ficam guardados no Netlify Blobs, loja `loja-vendas`.

## Onde mudar a oferta

Tudo fica em `site/netlify/lib/loja-pregadeiras.mjs`: preço de cada pregadeira (`preco`), preço "de" (`precoDe`), estoque, parcelas no cartão (`maxParcelas`), formas de pagamento (hoje só `CREDIT_CARD`; também aceita `PIX`; o Checkout do Asaas não tem boleto), opções de entrega e data de fim (`encerraEm`).

Enquanto `preco` for `null`, a pregadeira aparece como "Preço em breve" e não pode ser comprada no site publicado. Nas prévias (sandbox) é usado um preço fictício de R$ 10,00 para testar.

## Variáveis de ambiente (Netlify > Project configuration > Environment variables)

Só o Jer configura. **Nunca** coloque a chave no código nem mande pelo chat.

| Variável | O que é |
| --- | --- |
| `ASAAS_API_KEY` | Chave de API do Asaas. Comece com a chave do **sandbox** (conta em sandbox.asaas.com). |
| `ASAAS_WEBHOOK_TOKEN` | Uma senha longa (32 caracteres ou mais) inventada por você. A mesma vai no cadastro do webhook no Asaas. |
| `ASAAS_AMBIENTE` | Deixe vazio enquanto testa. Coloque `producao` (e troque a chave pela de produção) só quando for vender de verdade. |

Segurança extra: as prévias do Netlify (Deploy Previews) **sempre** usam o sandbox, mesmo com `ASAAS_AMBIENTE=producao`.

## Configurar no Asaas

1. **Webhook** (Integrações > Webhooks > Adicionar):
   - URL: `https://fuzzatrade.com.br/api/loja/asaas-webhook` (no teste, use a URL da prévia do Netlify)
   - Token de autenticação: o mesmo valor de `ASAAS_WEBHOOK_TOKEN`
   - Versão da API: v3; tipo de envio: sequencial
   - Eventos: `CHECKOUT_PAID`, `CHECKOUT_CANCELED`, `CHECKOUT_EXPIRED`
2. **Dados comerciais**: confira se o site cadastrado na conta é `fuzzatrade.com.br`. O Asaas pode recusar a volta para um domínio diferente do cadastrado.

## Aviso de venda por e-mail

No Netlify: Project configuration > Notifications > Form submission notifications > adicionar e-mail para o formulário **venda-loja** (o `venda-loja-teste` recebe os avisos das prévias).

## Testar localmente

```
cd site
npm install
node netlify/teste-loja.mjs            # 21 testes com Asaas, Blobs e Forms simulados
node netlify/teste-loja.mjs servidor   # site em http://localhost:8899/pregadeiras-meite.html
```

Dados de teste: use só dados fictícios (CPF de exemplo 529.982.247-25, e-mail @exemplo.com). No sandbox do Asaas o PIX e o cartão são simulados e nada é cobrado.

## Pendências antes de publicar

- Preço de cada pregadeira, parcelas, frete ou retirada, prazo da oferta e estoque.
- Confirmar o que vem na caixa (fotos mostram óculos de proteção, chave Allen e um saquinho de acessórios) e se sai nota fiscal no CPF/CNPJ do comprador.
