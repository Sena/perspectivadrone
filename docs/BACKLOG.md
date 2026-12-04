# BACKLOG — achados da QA

Achados fora do padrão **não se corrigem na hora**: entram aqui com id (`BUG-001`…),
evidência e (quando possível) o teste que reproduz. Correções pontuais da rodada de
pente fino ficam registradas em "Resolvidos nesta rodada".

Última atualização: 2026-11-07 (upgrade EmDash 1.4 + remoção das rotas órfãs do blog).

## Abertos

| Id | Área | Achado | Ação sugerida |
| --- | --- | --- | --- |
| BUG-001 | SEO | `/sitemap.xml` responde 200 com índice **vazio**: todas as collections estão com `has_seo = 0` em `_emdash_collections`. Ligar o flag não resolve: o EmDash geraria `/portfolio/<slug>` e `/services/<slug>`, rotas que **não existem** neste one-pager (e `/pages/<slug>` duplicaria as âncoras). Evidência: experimento local com `has_seo=1` gerou `sitemap-pages/portfolio/services.xml` com essas URLs (revertido em seguida). | Decidir entre: (a) sitemap custom no projeto listando `/` + âncoras + `/posts/*`; (b) criar rotas reais de detalhe por collection; (c) aceitar sitemap vazio. Não ligar `has_seo` sem (a)/(b). |
| BUG-002 | Dados | 5 linhas de mídia no D1 de produção apontam para objetos ausentes no R2 (404 no pull do sync): `01KPM8VRK0D0TAK2K5XQAHVGN9`, `01KPEX5YXBF09C1JYGPD0FD9WX`, `01KPEXG1CE551VHAC00DB85Y76`, `01KPEXMX1HGTWY7BASGRC2GBWS`, `01KPM8R8918XHNZQ9SPSSB87XX`. | Limpar as linhas órfãs pelo admin (ou SQL no D1) — cuidado para não remover mídia em uso. |
| BUG-003 | QA/CI | Flake de teardown do Playwright no Windows: `worker-N process did not exit within 300000ms after stop, force-killed` — 5× na rodada paralela do design e 4× na rodada serial (60/60 aprovados nos dois casos; o run encerra com **exit 1** e ganha ~5–15 min). A hipótese de `--workers=1` foi testada e **descartada**: a suíte completa com 1 worker também força-killa (15,6m vs 13,4m paralelo) — o hang é no *stop* do processo do worker, não na concorrência. | Acompanhar issue do Playwright (processos zumbis no Windows). Alternativas a testar: `globalTeardown` que encerre os workers pendentes sem sujar o exit code, ou `fullyParallel: false` com 1 arquivo por worker. Não bloqueia merge. |
| BUG-004 | Imagens | `/cdn-cgi/image/...` responde **1 px** de diferença na zona (`perspectivadrone.com.br`) vs `workers.dev` no mesmo build (`CDyViKDz`) — variante de transform por hostname. O CI testa em `workers.dev`, então a suíte não é afetada. | Considerar na fase de imagens (slots/srcset); se mexer em baseline, regenerar contra a URL que o CI usa. |
| BUG-005 | Infra | Cloudflare **Workers Builds** falhando na conta: `pnpm install --frozen-lockfile` morre com `ERROR packages field missing or empty`. **Causa-raiz**: o `pnpm-workspace.yaml` criado no upgrade (sem a chave `packages`) + pnpm 9.10 default do Workers Builds (o repo não fixava versão; o mini fixa pnpm 11.9 desde o início e nunca quebrou). Reproduzido local: pnpm 9.10 falha; 10.11 e 11.9 aceitam. | **Fix na branch `fix/cf-build-pnpm-workspace`**: `packages: ["."]` no workspace + `packageManager: pnpm@11.9.0` (paridade com o mini) + `better-sqlite3` removido (vestigial pós-1.3) + `pnpm/action-setup` sem `version` fixo. Validação: `--frozen-lockfile` OK em pnpm 9.10 e 11.9. |
| BUG-006 | Deploy | Produção está com **código 0.14** (deploy `50af724a`, 28/05) mas **schema já em 091**: as migrações 040→091 do 1.3 foram aplicadas no D1 de produção em 17/10 04:25–04:26Z, quando a version preview do 1.3 (`1d59a5e9`, `wrangler versions upload` com bindings de produção) recebeu o primeiro request — o runtime 1.3 auto-aplica migrações pendentes. Site funcionou (smoke OK em `/`, `/rss.xml`, `/sitemap.xml`, mídia). Não há rollback de migração. | Deployar o PR `chore/emdash-1.3` em breve para realinhar código/schema. **Lição para o runbook**: qualquer preview de branch com EmDash 1.x usando os bindings de produção migra o D1 de produção. |
| BUG-008 | Imagens | `CdnImage.astro` monta o `srcset` repetindo a **mesma URL** quando fora do hostname de produção (o fallback dev/workers.dev retorna o mesmo `src` para todas as larguras — descritores `320w…1920w` apontando para o mesmo arquivo). Os `widths` também são genéricos (hero pede até 2600 px, acima dos originais) e o `sizes` do grid usa 33vw para cards featured/landscape (~66vw reais). | **Resolvido** na branch `images/cdn-slots` (PR #34): slots medidos por local, `srcset` só na zona de produção e fallback sem descritores mentirosos. O cap na largura original foi descartado: geraria larguras fora da allowlist da zona (ver BUG-009). |
| BUG-009 | Imagens/Infra | A zona `perspectivadrone.com.br` responde **só as larguras que já conhece** em `/cdn-cgi/image`: `320, 600, 640, 768, 800, 1024, 1200, 1280, 1600, 1920, 2000, 2600` → 200; qualquer outra (ex.: `384, 576, 780, 900, 1088, 1440, 1536`) → página de bloqueio da WAF (403, \"Sorry, you have been blocked\"). Confirmado com `curl` (sempre a mesma mídia) e com navegador real (Playwright headful) — **não é detecção de bot**. A zona do mini (`limbus.com.br`) aceita qualquer largura; a restrição é desta zona. | A branch `images/cdn-slots` (PR #34) usa apenas as larguras permitidas. Para adotar a escada medida (384/576/780/1088/1536): liberar essas larguras na regra da zona (ação de dashboard) e então atualizar `src/utils/image-variants.ts`. Repro: `curl -o NUL -w \"%{http_code}\" \"https://perspectivadrone.com.br/cdn-cgi/image/width=1536,format=auto,quality=100/_emdash/api/media/file/01KPEX6096FA3B417MNS46RFRD.webp\"` → 403. |

| SEC-001 | Segurança | O token do upload viaja na **query string** (`?token=`) em `upload/status` e `upload/part`; ele vaza em log de acesso e em histórico. | Passar o token por header (`X-Upload-Token`) e aceitar a query só na transição; o hash em `tokenHash` já protege o armazenado. |
| SEC-002 | Segurança | O limite de `upload/start` (10/10 min) é um `Map` **em memória do isolate**: reinício do isolate zera e um burst distribuído passa por cima. `ctx.requestMeta.ip` nulo cai todo em "desconhecido" (um balde só). | Contar no KV/Durable Object (ou no rate limit do host) e separar os sem IP. |
| SEC-003 | Segurança | `status` é público e devolve `usedBytes`/`quotaBytes` — dá para medir o uso do site de fora. | Devolver só `active`/`closed` para o público e o uso no `admin/stats`. |
| SEC-004 | Segurança | `admin/meta` (permissão `plugins:read`) devolve `storageKey` de qualquer upload — a chave interna do R2 não é necessária no painel. | Devolver `id`/`filename`/`size`/`status` e resolver a chave só na rota de download. |

## Resolvidos nesta rodada (branch `qa/suite-e-docs`)

- **Seed inválido**: `seed/seed.json` era `{}` (falhava no `--validate` e não tinha schema). Agora é o export real do schema de produção (`npx emdash export-seed`), validado com `pnpm run seed:validate`.
- **Scripts quebrados no CLI 1.3**: `seed` e `deploy:prod` usavam `--remote --url`, flags que não existem mais (o seed vai embutido no build e só se aplica em banco vazio). `seed` virou `seed:validate`; `deploy:prod` = `astro build && wrangler deploy`; `bootstrap` (fluxo `data.db`) removido.
- **RSS**: `<language>` de `en-us` → `pt-BR`; link `atom:link` vinha com barra dupla (`...com.br//rss.xml`) — URL normalizada.
- **Cache hints**: `getSiteSettings`/`getMenu` trocados pelas variantes `*WithCacheHint` + `Astro.cache.set` em `Base.astro`, `index.astro`, `404.astro` e `posts/[slug].astro`; hints de conteúdo passaram a ser registrados também em `category/[slug]`, `tag/[slug]` e `search`.
- **Docs**: README e AGENTS.md atualizados (Astro 7, emdash 1.3, fluxo de banco local via `.wrangler`, `npx emdash dev` inexistente, `data.db` obsoleto, deploy sem seed remoto).

## Rodada do design (branch `design/refino-layout`, PR #35)

- Fontes self-hosted via API de Fonts do Astro (`<Font cssVariable>` no head): o bloco `fonts:` do `astro.config.mjs` estava **inerte** (sem `<Font>` não existe `@font-face` — zero no dev, no CSS do build e na produção); as fontes vinham só do `<link>` do Google. CSP limpa, peso 600 do DM Sans incluído.
- A11y: menu mobile com `inert`/`aria-expanded`/Escape/foco; cards do portfólio focáveis (Enter/Espaço abre o lightbox) e lightbox como `dialog` com foco gerenciado; labels do formulário com `for`/`id`; `alert()` → erro inline (`role="alert"`).
- `theme.css`: removida propriedade inválida (`object-cover: cover`), zoom duplicado do card (1.04 × 1.10), `scroll-padding-top` para a navbar fixa, bloco `prefers-reduced-motion`, tokens mortos/Tailwind unificados (`amber-400` → `--primary`).
- Baselines visuais regeneradas (só `homepage-full`; `hero-section` inalterado). Typecheck 0/0/0; suíte 60/60 nas rodadas paralela e serial.

## Limpeza pós-upgrade EmDash 1.4 (branch `chore/update-deps-emdash-1.4`)

- **BUG-007 resolvido**: removidas as rotas públicas órfãs do blog (`/posts`, `/category/*`, `/tag/*`, `/search`) e os componentes/utils usados só por elas (`PostCard`, `TagList`, `reading-time`). O `/rss.xml` foi mantido por enquanto (feed válido e vazio, já que `posts` não tem conteúdo).
- `pages/[slug].astro` agora responde **404 direto** com a página customizada (`Astro.response.status = 404` + `Astro.rewrite("/404")`), em vez de `302 → /404`. Guards cobrem as rotas removidas e o 404 sem redirect.
- `admin.hiddenNavItems` (EmDash 1.4) **não** foi aplicado: é configuração de build, não um controle do admin.
- O N+1 de `getEntryTerms` desapareceu junto com as rotas do blog; não há mais ocorrências no projeto.

