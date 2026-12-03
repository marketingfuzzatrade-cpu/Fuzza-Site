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

## Configuração no Netlify (Site configuration > Environment variables)
| Variável | O que colocar |
|---|---|
| `SESSAO_SEGREDO` | Texto aleatório com 32+ caracteres (ex.: gerado em https://www.uuidgenerator.net/ juntando 2 UUIDs). Não compartilhe. |
| `REP_CODIGO_CONVITE` | O código que a Fuzza passa aos representantes para criarem o cadastro. |
| `RESEND_API_KEY` | Chave da conta Resend. |
| `EMAIL_REMETENTE` | Ex.: `Portal do Representante <pedidos@fuzzatrade.com.br>` (domínio verificado no Resend). |
| `EMAIL_PEDIDOS` | Opcional. Para onde vão os pedidos. Sem ela, vai para adimari.nadai@fuzzatrade.com.br. Aceita vários, separados por vírgula. |

Depois de salvar as variáveis, faça um novo deploy.

## Bloquear um representante
No Netlify Blobs, loja `representantes`, abra `rep/<email>` e troque `"status": "ativo"` por `"status": "bloqueado"`.
