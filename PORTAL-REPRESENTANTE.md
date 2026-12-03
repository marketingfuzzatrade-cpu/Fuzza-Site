# Portal do Representante

Área restrita em `/representantes.html` para representantes comerciais criarem cadastro, entrarem e enviarem pedidos.
Cada pedido vai por e-mail para a Fuzza (padrão: adimari.nadai@fuzzatrade.com.br) com todos os dados do representante, e uma cópia vai para o representante.

## Páginas
- `site/representantes.html`: entrar, criar cadastro, esqueci a senha e criar nova senha.
- `site/pedido-representante.html`: formulário de pedido (só abre com login).
- `site/obrigado-pedido.html`: confirmação com o número do pedido.
- Ícone de login no cabeçalho e link "Área do representante" no rodapé de `site/index.html`.

## Como funciona por trás
- Funções do Netlify em `site/netlify/functions` (endereços `/api/rep/...`).
- Cadastros e cópia de cada pedido ficam no Netlify Blobs (armazenamento do próprio Netlify, sem banco externo).
  Lojas: `representantes`, `pedidos-representantes`, `portal-controle`. Dá para ver em Netlify > Blobs.
- Senhas guardadas com scrypt (nunca em texto). Sessão em cookie HttpOnly, Secure, SameSite=Strict, assinado, válido por 12 horas.
- Só cria cadastro quem tem o código de acesso (`REP_CODIGO_CONVITE`). Trocar o código não derruba quem já tem cadastro.
- Limite de tentativas no login, cadastro, pedidos e redefinição de senha.
- E-mail enviado pelo Resend (https://resend.com).

## DNS (Cloudflare) para o Resend
TXT `resend._domainkey` (chave DKIM mostrada no Resend), CNAME `send` → `send.forge.rmta.net` e CNAME `rsend` → `rsend-sae1.forge.rmta.net`, todos com proxy desligado (DNS only).

## Configuração no Netlify (Site configuration > Environment variables)
| Variável | O que colocar |
|---|---|
| `REP_CODIGO_CONVITE` | O código que a Fuzza passa aos representantes para criarem o cadastro. |
| `RESEND_API_KEY` | Chave da conta Resend. |
| `EMAIL_REMETENTE` | Ex.: `Portal do Representante <pedidos@fuzzatrade.com.br>` (domínio verificado no Resend). |
| `EMAIL_PEDIDOS` | Opcional. Para onde vão os pedidos. Sem ela, vai para adimari.nadai@fuzzatrade.com.br. Aceita vários, separados por vírgula. |

O segredo que assina a sessão é gerado sozinho na primeira vez e fica guardado no Netlify Blobs (opcionalmente dá para definir `SESSAO_SEGREDO` com 32+ caracteres).

Depois de salvar as variáveis, faça um novo deploy.

## Bloquear um representante
No Netlify Blobs, loja `representantes`, abra `rep/<email>` e troque `"status": "ativo"` por `"status": "bloqueado"`.
