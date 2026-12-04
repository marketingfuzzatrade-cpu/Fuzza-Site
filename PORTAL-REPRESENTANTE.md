# Portal do Representante

Área restrita em `/representantes.html` para representantes comerciais criarem cadastro, entrarem e enviarem pedidos.
Cada pedido chega por e-mail à Fuzza (Adimari) com todos os dados do representante, pelo mesmo recurso dos formulários de contato e vagas (Netlify Forms). Não precisa de caixa de e-mail, senha de SMTP nem serviço externo.

## Páginas
- `site/representantes.html`: entrar, criar cadastro, esqueci a senha e criar nova senha.
- `site/pedido-representante.html`: formulário de pedido (só abre com login).
- `site/obrigado-pedido.html`: confirmação com o número do pedido.
- `site/formularios-portal.html`: página interna que só declara os formulários para o Netlify. Não mexer nos nomes dos campos.
- Ícone de login no cabeçalho e link "Área do representante" no rodapé de `site/index.html`.

## Como funciona por trás
- Funções do Netlify em `site/netlify/functions` (endereços `/api/rep/...`).
- Cadastros e cópia de cada pedido ficam no Netlify Blobs (armazenamento do próprio Netlify).
  Lojas: `representantes`, `pedidos-representantes`, `portal-controle`. Dá para ver em Netlify > Blobs.
- Senhas guardadas com scrypt (nunca em texto). Sessão em cookie HttpOnly, Secure, SameSite=Strict, assinado, válido por 12 horas.
- Só cria cadastro quem tem o código de acesso (`REP_CODIGO_CONVITE`). Trocar o código não derruba quem já tem cadastro.
- Limite de tentativas no login, cadastro, pedidos e redefinição de senha.
- Depois de validar o login e os dados, a função envia uma submissão para um formulário do Netlify Forms. O Netlify manda o e-mail.

## Formulários (Netlify > Forms)
| Formulário | Quando chega | Para quem configurar |
|---|---|---|
| `pedido-representante` | A cada pedido enviado | Adimari (adimari.nadai@fuzzatrade.com.br) |
| `cadastro-representante` | A cada novo cadastro | Adimari ou o comercial |
| `senha-representante` | Quando um representante pede nova senha | Quem vai encaminhar o link ao representante |
| `...-teste` (os três) | Mesmos avisos, mas vindos das prévias (Deploy Previews) | marketing@fuzzatrade.com.br |

Configurar em Project configuration > Notifications > Emails and webhooks > Form submission notifications > Add notification > Email notification, escolhendo o formulário.

### Esqueci a senha
O representante pede em "Esqueci minha senha". O link de nova senha chega para a equipe da Fuzza (formulário `senha-representante`), que encaminha **somente para o e-mail do cadastro** que aparece no aviso. O link vale 48 horas e só funciona uma vez.

## Variáveis no Netlify (Project configuration > Environment variables)
| Variável | O que colocar |
|---|---|
| `REP_CODIGO_CONVITE` | O código que a Fuzza passa aos representantes para criarem o cadastro. |
| `SESSAO_SEGREDO` | Opcional. Se não existir, o segredo da sessão é gerado sozinho e guardado no Netlify Blobs. |
| `SMTP_HOST` | `mail.fuzzatrade.com.br` (cópia do pedido para o representante) |
| `SMTP_PORTA` | `465` (SSL) |
| `SMTP_USUARIO` | `pedidos@fuzzatrade.com.br` |
| `SMTP_SENHA` | A senha da caixa pedidos@. Marcar como secreta. Nunca colar em chat ou e-mail. |

Depois de mudar variáveis, faça um novo deploy.

## Bloquear um representante
No Netlify Blobs, loja `representantes`, abra `rep/<email>` e troque `"status": "ativo"` por `"status": "bloqueado"`.

## Observações
- O representante recebe uma cópia do pedido por e-mail, enviada pela caixa pedidos@fuzzatrade.com.br (SMTP da W2Z). Se o SMTP falhar ou não estiver configurado, o pedido vale do mesmo jeito: o aviso para a Fuzza não depende da cópia. Nas prévias, o assunto da cópia começa com [TESTE].
- Nos planos atuais do Netlify (por créditos), envios de formulário são gratuitos e sem limite.
