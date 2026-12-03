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

## Envio de e-mail
O portal envia pela caixa de e-mail da própria Fuzza (servidor mail.fuzzatrade.com.br, já autorizado no SPF do domínio).
Alternativa: Resend (precisa de 3 registros no DNS do Cloudflare de quem administra o domínio).

## Configuração no Netlify (Project configuration > Environment variables)
| Variável | O que colocar |
|---|---|
| `REP_CODIGO_CONVITE` | O código que a Fuzza passa aos representantes para criarem o cadastro. Marcar como secreta. |
| `SMTP_HOST` | `mail.fuzzatrade.com.br` |
| `SMTP_PORTA` | `465` (SSL). Use `587` se o provedor pedir STARTTLS. |
| `SMTP_USUARIO` | O endereço da caixa que envia (ex.: pedidos@fuzzatrade.com.br). |
| `SMTP_SENHA` | A senha dessa caixa. Marcar como secreta. |
| `EMAIL_PEDIDOS` | Para onde vão os pedidos. Padrão: adimari.nadai@fuzzatrade.com.br. Vários separados por vírgula. |
| `EMAIL_PEDIDOS_TESTE` | Opcional. Nas prévias (Deploy Previews), os pedidos vão para este e-mail em vez do real. |
| `EMAIL_NOME_REMETENTE` | Opcional. Nome que aparece no remetente. |
| `RESEND_API_KEY`, `EMAIL_REMETENTE` | Só se trocar para o Resend (sem `SMTP_HOST`). |

O segredo que assina a sessão é gerado sozinho na primeira vez e fica guardado no Netlify Blobs (opcionalmente dá para definir `SESSAO_SEGREDO` com 32+ caracteres).

Depois de salvar as variáveis, faça um novo deploy.

## Bloquear um representante
No Netlify Blobs, loja `representantes`, abra `rep/<email>` e troque `"status": "ativo"` por `"status": "bloqueado"`.
