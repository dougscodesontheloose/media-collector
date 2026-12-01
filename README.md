# Media Collector

Extensão experimental de coleta de mídia para navegadores Chromium. Ela ajuda a localizar e salvar fotos, vídeos e áudio que uma página já disponibiliza ao navegador. O processamento e o histórico são locais. O projeto não inclui telemetria, analytics, rastreamento, coleta remota de dados ou serviço externo de extração.

**Repositório:** <https://github.com/dougscodesontheloose/media-collector> · **Versão:** 5.5.0 · **Estado:** candidata experimental; a faixa mínima de vídeos e os destinos persistentes foram atualizados, mas a validação real em macOS e em páginas sociais ainda está pendente. Consulte a [especificação funcional](#especificação-funcional-consolidada) e a [validação atual](#validação-e-limites-conhecidos).

Use a extensão somente com conteúdo que você tenha direito de salvar e respeite as regras e permissões do site. Ela não contorna DRM, paywalls ou controles de acesso.

## O que faz

- Procura imagens e players na página aberta, inclusive em páginas dinâmicas e em quadros que o navegador permita inspecionar.
- Mantém a descoberta genérica de imagens e vídeos no painel lateral, sem botão flutuante sobre páginas comuns. O limite global de vídeos é independente do filtro de imagens, começa em 500 px e pode ser ajustado de 0 a 1000 px em passos de 100 px; vale para Web, redes sociais, menu de contexto e análise local.
- Mostra controles discretos nas publicações acessíveis de Instagram, X, Reddit, Facebook e LinkedIn.
- Em carrosséis do Instagram, tenta enfileirar de uma vez as imagens e vídeos-filhos grandes já renderizados no post. Se o site ainda só tiver carregado o slide atual, mantém o avanço visual como fallback.
- Mantém um painel lateral para revisar candidatos, selecionar itens, acompanhar a fila e consultar falhas. No Facebook e LinkedIn, “Descobrir mais” só amplia a lista; “Baixar tudo” enfileira os itens já identificados sem iniciar outra descoberta.
- Identifica arquivos diretos e tenta processar manifestos HLS e DASH sob demanda, quando não criptografados e quando os dados disponíveis bastam para reconstruí-los.
- Observa tráfego de mídia reconhecível e, por ação do usuário, pode tentar capturas temporárias de players MSE compatíveis.
- Mantém destino configurável e persistente em todos os caminhos de download. Com o auxiliar disponível, lotes mistos encaminham cada item ao destino salvo sem usar `Save As` por arquivo. Se o caminho nativo falhar, a fila pausa e oferece tentar a publicação no destino salvo ou escolher explicitamente um destino do navegador para aquele item, sem alterar a preferência persistente. Escrita real na pasta e comportamento dos diálogos em macOS ainda precisam de verificação manual.

Esses recursos não garantem a captura de todos os itens de um perfil ou site. Links temporários, players fechados, formatos incompatíveis, expiração de URLs, conteúdo protegido e mudanças nas páginas podem impedir a detecção ou o download.


## Privacidade e comunicação de rede

Privacidade é um requisito do projeto. O Media Collector não tem conta, servidor do projeto, backend de extração, analytics, telemetria, rastreamento nem relatório de falhas remoto. Não envia URLs visitadas, histórico, conteúdo das páginas, nomes de arquivos, preferências ou resultados de downloads a serviços de métricas, diagnóstico ou extração. O código executável necessário à extensão é empacotado localmente; ela não baixa código remoto.

Preferências, fila, histórico e observações temporárias ficam no armazenamento local do navegador. A extensão não pede senha, não usa a API de cookies e não exporta cookies, histórico ou cache. O auxiliar opcional também não importa cookies do navegador. A sessão que já está aberta pode ser usada pelo próprio navegador para carregar a página e, quando possível, baixar a mídia selecionada.

**Limite de rede:** abrir páginas e buscar a mídia exige comunicação com o site que a publica e com os servidores/CDNs que a hospedam. O auxiliar local e ferramentas que você instalar, como `yt-dlp`, também podem fazer requisições diretamente a esses hosts. Eles recebem os metadados normais dessas requisições, como endereço IP e cabeçalhos HTTP, e podem manter seus próprios registros conforme as políticas deles. Esse tráfego é necessário para acessar a origem; o Media Collector não o encaminha por um servidor próprio nem o usa para telemetria.

A versão 5.5.0 é uma candidata experimental. O suporte de Facebook e LinkedIn se limita ao que a página aberta expõe na sessão atual. Botões de publicação, seleções individuais e lotes encaminham a preferência persistente escolhida; gravação real pelo auxiliar e os diálogos do navegador/macOS ainda não foram confirmados manualmente. Se a origem ou o destino não puderem ser usados pelo auxiliar, a fila pausa e oferece alternativas explícitas sem trocar a preferência salva. Se a gravação nativa já começou e o resultado ficar desconhecido, a fila permanece pausada até a pessoa verificar o destino; não inicia outra tentativa automaticamente.

## Especificação funcional consolidada

Esta seção registra o que o Media Collector **deve fazer** para orientar auditorias, correções e versões futuras. Ela consolida os objetivos do produto e as decisões de arquitetura; não afirma que todas as capacidades já estejam implementadas ou validadas. O estado real por cenário fica em [Validação e limites conhecidos](#validação-e-limites-conhecidos).

### Requisitos de experiência e navegação

- **UX-01 — Ação contextual sem interferência:** a extensão não deve cobrir controles, deslocar conteúdo, capturar eventos da página ou colocar um botão sobre cada elemento visual encontrado. A lista do painel é o lugar para candidatos ambíguos e inspeção em lote.
- **UX-02 — Sem botão flutuante na web geral:** páginas comuns não recebem botão de hover; a descoberta fica no painel lateral. Manter os botões próprios nas redes sociais suportadas, associados a cada publicação e acessíveis por teclado.
- **UX-03 — Miniaturas e interface:** capas de vídeos do YouTube podem aparecer como candidatas revisáveis no painel. Poster, thumbnail, avatar, logo, ícone, seta, indicador, botão e outro elemento de interface não podem ser confundidos com o arquivo de vídeo ou com uma imagem editorial baixável. Se não houver associação confiável, deixar a pessoa revisar o candidato no painel.
- **UX-04 — Filtro dimensional ajustável:** oferecer slider de tamanho mínimo de imagem em passos de 100 px: **100, 200, 300, 400, 500, 600, 700, 800, 900, 1000 e acima de 1000 px**, aplicado inclusivamente às dimensões verificadas. Em uma instalação nova, o slider começa em 100 px e a caixa do filtro permanece desligada; preferências existentes são preservadas. Áudio não usa filtro dimensional.
- **UX-05 — Atualização da aba:** disponibilizar ação para atualizar a coleta da aba ativa após navegação comum ou SPA, sem exigir reinstalar ou reabrir a extensão.
- **UX-06 — Adaptação visual:** integrar os controles ao site, sem substituir o desenho do site. No Instagram, usar o controle discreto off-white com símbolo vermelho; no X, manter o atalho integrado à barra de ações; em Facebook e LinkedIn, usar botão discreto junto às ações da publicação ou no canto inferior direito dela.
- **UX-07 — Estado compreensível:** distinguir encontrado, verificando, na fila, baixando, processando, pausado, salvo, incompleto e falhou. Uma fila iniciada ou um arquivo criado não bastam para declarar sucesso.

### Requisitos da web aberta

- **WEB-01 — Página variável:** adaptar a coleta ao que a página realmente expõe, sem presumir uma estrutura única de site. O painel deve permitir atualizar e revisar os candidatos encontrados.
- **WEB-02 — Imagens:** identificar `<img>`, `<picture>`, `srcset`, lazy loading e imagens de fundo quando o navegador e a página permitirem; apresentar resoluções alternativas quando verificáveis; deduplicar a mesma origem. Não prometer acesso a fontes que a página não disponibiliza.
- **WEB-03 — Vídeos:** expor um limite dimensional global de 0 a 1000 px em passos de 100 px, com 500 px como padrão. Largura e altura precisam ser estritamente maiores que o limite; zero aceita dimensões positivas verificadas. Aplicar o valor à descoberta, à leitura direta, a qualidades HLS/DASH, ao menu de contexto, à análise local e à revalidação no download, inclusive nas redes sociais. Preferências antigas são arredondadas para baixo ao passo de 100 mais próximo (por exemplo, 540 → 500).
- **WEB-03 — Players:** procurar fontes diretas de `<video>`/`<audio>`, `<source>`, metadados e respostas de mídia observáveis. Considerar iframes e Shadow DOM aberto quando houver permissão e associação segura. A inspeção de rede deve gerar candidatos revisáveis, não baixar automaticamente todo recurso da página.
- **WEB-04 — Formatos de vídeo e áudio:** reconhecer arquivos diretos e tentar HLS/DASH quando manifestos, segmentos e trilhas estiverem completos e sem proteção. Lidar com vídeo e áudio separados, respostas parciais e ranges apenas quando for possível validar ordem, cobertura e integridade. `blob:`/MSE só podem ser processados em fluxos suportados, com ação explícita do usuário e buffer suficiente.
- **WEB-05 — Formato final:** MP4 é o padrão dos atalhos rápidos. O painel pode oferecer MP4, WebM, original e formatos de áudio. Só converter quando o processamento local realmente produzir o contêiner e codec escolhidos; nunca renomear bytes incompatíveis para aparentar MP4. Se não for possível converter, informar e preservar o original quando viável.
- **WEB-06 — Limites honestos:** a presença de um player não garante uma fonte salvável. DRM, fontes criptografadas, autenticação que o processo local não possui, URLs expiradas, segmentos ausentes, CORS, quadros inacessíveis e codecs incompatíveis devem produzir um motivo claro. Não contornar DRM, paywall ou controle de acesso.

### Adaptadores sociais

- **IG-01 — Ações individuais:** permitir baixar a foto, vídeo, Reel ou Story atual que esteja acessível na sessão. O Story deve ser associado ao conteúdo exibido, inclusive na troca entre Stories; se ele apenas compartilhar um Reel, o atalho tenta salvar o Story exibido e não promete baixar o Reel completo.
- **IG-02 — Carrossel:** oferecer download de todos os itens do post num único acionamento e também a opção individual por item. Primeiro coletar filhos já renderizados e associados ao post; usar navegação visual como fallback apenas quando necessário. Não percorrer slide por slide se todos os itens já estão disponíveis no DOM.
- **IG-03 — Perfil e feed:** oferecer “Baixar tudo” no perfil e “Baixar posts carregados” no feed, incluindo fotos e vídeos acessíveis, sem filtro de tipo para a ação de tudo. Percorrer apenas conteúdo que a página consiga carregar com a sessão aberta; permitir limite configurável, progresso, pausa, retomada e cancelamento; reportar itens ignorados e coleta parcial. Nunca declarar perfil completo se a rolagem foi interrompida, se a página parou de carregar ou se houve falhas.
- **X-01 — Ação no post:** oferecer um botão discreto na área de ações do post, associado ao post atualmente exibido. Baixar imagem, GIF ou vídeo correspondente; ao escolher vídeo, não entregar apenas o poster.
- **X-02 — Variantes e timeline:** selecionar uma variante de vídeo verificável, não misturar mídia de posts pré-carregados e atualizar a associação em navegação SPA. Se a origem direta não puder ser determinada, apresentar a fonte no painel para verificação.
- **RED-01 — Publicações:** oferecer ações para fotos, galerias, GIFs e vídeos do Reddit, associados ao post atual.
- **RED-02 — Vídeo e áudio:** quando vídeo e áudio forem trilhas separadas (por exemplo, DASH), combiná-los localmente apenas se as trilhas forem completas e sincronizáveis; validar o arquivo final, não apenas a conclusão da fila.
- **SOC-01 — Facebook e LinkedIn:** iniciar a lista lateral com mídias carregadas na página aberta e adicionar os botões separados “Descobrir mais” e “Baixar tudo”. Descobrir percorre conteúdo acessível e atualiza a lista sem enfileirar. Baixar tudo enfileira somente os candidatos já descobertos e não inicia varredura.
- **SOC-02 — Mídia social acessível:** associar fotos, carrosséis, vídeos, Reels e Stories à publicação ou visualização atual quando esses elementos estiverem expostos na sessão aberta. Não contornar autenticação, DRM, acesso privado ou endpoints internos. Se o carrossel ou a sequência de Stories ainda não tiver carregado todos os itens, informar que o resultado é parcial.

### Fila, destino e nomes

- **DL-01 — Controle da fila:** seleção individual ou em lote, progresso de descoberta e download, pausa/retomada, cancelamento, nova tentativa, deduplicação e mensagens específicas por item. Não chamar uma coleta parcial de completa.
- **DL-02 — Pastas simples:** agrupar tudo em `Media Collector/Instagram`, `Media Collector/X.com`, `Media Collector/Reddit`, `Media Collector/Facebook`, `Media Collector/LinkedIn` ou `Media Collector/Web geral`. Não criar subpastas por perfil, post, Story, Reel ou tipo de mídia; não criar arquivos `.txt` com URLs.
- **DL-03 — Destino escolhido:** permitir configurar uma pasta padrão persistente, usar a pasta Downloads do navegador ou selecionar outro destino para uma fila específica, quando o ambiente e o auxiliar local derem suporte. Aplicar a preferência a todos os pontos de download, incluindo ações sociais e lotes com várias mídias, sem abrir um diálogo por arquivo quando o auxiliar local estiver disponível. Informar se um modo não está disponível; não redirecionar silenciosamente para outra pasta.
- **DL-04 — Nomes úteis:** usar o perfil/autor quando conhecido, origem e identificador estável de post/mídia/posição quando disponíveis. Evitar nomes genéricos como `Mídia 1`; remover parâmetros assinados e segredos do nome; resolver colisões sem sobrescrever arquivos.
- **DL-05 — Confirmação:** conferir tipo, dimensões, duração, presença de áudio e integridade quando os dados forem acessíveis. Mostrar arquivo/pasta e estado real depois do download.

### Privacidade e limites de acesso

- **PRIV-01:** processar e manter estado no dispositivo sempre que possível; não usar servidor próprio de extração, telemetria ou código remoto.
- **PRIV-02:** não pedir senha, ler/exportar cookies pela API de cookies nem coletar histórico/cache do navegador. Algumas requisições feitas pela extensão podem usar a sessão já aberta; isso deve ser declarado, limitado à obtenção da mídia escolhida e nunca registrado em relatórios. O auxiliar `yt-dlp` não recebe cookies exportados.
- **PRIV-03:** solicitar somente as permissões necessárias e explicar as permissões amplas de host no [guia de segurança](SECURITY.md). O acesso a conteúdo autenticado deve continuar sujeito à sessão, disponibilidade e regras do próprio serviço; não usar endpoints privados ou APIs não autorizadas para contornar essas barreiras.
- **PRIV-04:** manter auxiliar, `yt-dlp` e FFmpeg opcionais. Restringir destinos de rede e validar arquivos antes de publicar no destino. Não afirmar que o auxiliar elimina todos os limites de segurança ou compatibilidade.

### Critérios de aceite para auditorias futuras

Uma capacidade só deve ser marcada **Validada** quando testada na versão identificada, com o resultado observado e artefato verificado quando aplicável. A suíte simulada é evidência de lógica, não prova de compatibilidade no site.

| Grupo | Cenários mínimos para fechar a validação |
| --- | --- |
| Web / inventário | Imagem editorial, miniatura comum, capa do YouTube, logo/avatar, botão de interface e Shadow DOM aberto; verificar que os candidatos continuam no painel e que a página comum não recebe botão flutuante. |
| Web / vídeo | MP4/WebM direto; HLS; DASH com áudio separado; resposta parcial; `blob:`/MSE em player compatível; mudança de fonte; iframe acessível e inacessível; erro/expiração; validar codec, duração, áudio e integridade. |
| Instagram | Foto, carrossel com filhos já renderizados, carrossel com fallback, feed com vídeo, Reel, Story de foto, Story de vídeo e perfil interrompido/limitado; verificar associação e estado parcial. |
| X | Foto, GIF, vídeo com poster, vídeo antes/depois do play, mais de um post/player na tela e navegação SPA; comparar arquivos de mesmo post sem presumir equivalência interna. |
| Reddit | Foto, galeria, GIF servido como vídeo, DASH com áudio separado, erro e post com várias mídias. |
| Facebook e LinkedIn | Fotos, carrossel, vídeo direto e temporário, Reels/Stories quando acessíveis, descoberta apenas dos itens carregados após “Descobrir mais”, “Baixar tudo” sem nova varredura e associação do botão à publicação correta; conferir atualização do feed e rolagem restaurada. |
| Fila e destino | Pasta personalizada, Downloads do navegador, nome, colisão, duplicata, pausa, retomada, cancelamento, falha parcial e recuperação; verificar bytes no destino final. |
| Privacidade | Revisar permissões, dependências, tráfego, logs, estado local, auxiliar e ausência de telemetria/código remoto; repetir testes de restrição de rede documentados em `SECURITY.md`. |

A validação prática desta rodada deve usar o perfil real do Chrome ou Brave que o usuário apontar, inclusive se estiver autenticado. Não criar perfis isolados. Resultados de sessões isoladas anteriores são somente evidência histórica; não substituem a validação no navegador escolhido para esta rodada.

## Instalar no Chrome ou Brave

1. Baixe o código pelo botão **Code → Download ZIP** ou clone o repositório:

   ```sh
   git clone https://github.com/dougscodesontheloose/media-collector.git
   cd media-collector
   ```

2. Abra `chrome://extensions/` no Chrome ou `brave://extensions/` no Brave.
3. Ative **Modo do desenvolvedor** e selecione **Carregar sem compactação**.
4. Escolha a pasta que contém `manifest.json`.
5. Fixe o ícone da extensão, abra o painel e recarregue as abas que já estavam abertas.

Ao carregar outra pasta de build, o navegador pode atribuir um novo ID à extensão. Use esse ID no registro do auxiliar abaixo antes de testar destinos nativos; o instalador preserva os IDs já permitidos.

Para atualizar uma instalação clonada, execute `git pull` na pasta e use **Recarregar** na página de extensões. Recarregue também as páginas do navegador para atualizar os content scripts.

## Auxiliar nativo opcional no macOS

Sem o auxiliar, os downloads usam o mecanismo do navegador e podem obedecer à preferência global de perguntar onde salvar. O auxiliar local é necessário para gravar diretamente em uma pasta persistente sem abrir esse diálogo, para processamento adicional e para análise de páginas com `yt-dlp`. Ele é opcional e não recebe cookies exportados pelo Media Collector. A análise com `yt-dlp` depende de fontes acessíveis pelas ferramentas instaladas; não promete compatibilidade universal.

Instale `yt-dlp`, `ffmpeg` e `ffprobe` no sistema e confirme que os executáveis estão no `PATH` ou nos diretórios conhecidos pelo auxiliar. Com a extensão carregada, copie o ID exibido na página de extensões e registre o host:

```sh
python3 native/install.py --browser chrome --extension-id SEU_ID_DA_EXTENSAO
python3 native/install.py --browser brave --extension-id SEU_ID_DA_EXTENSAO
```

No macOS, o Brave configura o Native Messaging para consultar `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/`, o mesmo diretório padrão do Chrome. Portanto, `--browser brave` é um alias explícito para esse registro compartilhado; não cria um manifesto duplicado. O instalador mantém IDs de extensão já autorizados no manifesto. O caminho consta no [código-fonte do Brave](https://github.com/brave/brave-core/blob/master/app/brave_main_delegate.cc#L847-L888). Um handshake foi confirmado em um perfil Brave isolado numa rodada anterior; isso não confirma a allowlist nem a gravação pelo destino nativo desta candidata 5.5.0.

## Uso

1. Abra a página que contém a mídia.
2. Em páginas comuns, abra o painel lateral para revisar e baixar candidatos. Não há botão flutuante sobre as imagens.
3. Em uma publicação social suportada, use o botão discreto associado ao post. Ele enfileira as mídias expostas nessa publicação; se a página não tiver carregado todos os slides, a extensão informa o resultado parcial.
4. No Facebook e LinkedIn, use “Descobrir mais” para carregar itens adicionais e “Baixar tudo” para enfileirar os candidatos que já aparecem na lista. Vídeos temporários com associação segura também entram no lote; os demais ficam informados como pendências.
5. Use o painel para escolher mídias, definir formato e destino, acompanhar a fila e conferir o estado final. Uma notificação de fila iniciada não significa que o arquivo foi salvo.

No Instagram, os atalhos podem aparecer em publicações, Reels e Stories acessíveis na sessão; Stories/Reels podem usar buffers temporários do player. No X, o atalho associa fontes ao post e ao poster exibidos. No Reddit, fotos, galerias, GIFs publicados como vídeo e algumas fontes DASH podem ser detectados. Facebook e LinkedIn têm botões por publicação e descoberta no painel para conteúdo acessível; nenhum fluxo desses dois sites foi validado em uma página real nesta versão.

Na web geral, o painel pode filtrar imagens por dimensões e mostrar candidatos de rede quando a resposta tem tipo ou extensão reconhecível. O limite de vídeo se aplica aos candidatos, metadados diretos, opções HLS/DASH, revalidação de download e análise local com `yt-dlp`. Imagens pequenas, ícones e botões podem continuar visíveis como candidatos no painel, mas nenhum deles recebe botão flutuante na página.

## Onde os arquivos ficam

O destino escolhido fica memorizado entre páginas e reinicializações: use **Escolher pasta para os downloads** para selecionar uma pasta ou marque **Salvar diretamente em Downloads (~/Downloads)**. A preferência é encaminhada pela fila a ações de publicação, seleções e lotes mistos. Com o helper disponível, o caminho direto grava no destino persistente sem depender de `Save As` por item. Se a confirmação nativa se perder depois do início, a fila fica pausada e orienta conferir a pasta antes de repetir. Se a gravação pelo stream falhar, a fila pausa; a pessoa pode tentar a transferência temporária com publicação no destino salvo ou escolher `Save As` para aquele item. A escolha pontual não altera a preferência persistente. Se o helper não puder publicar, o arquivo não é contado como salvo. A escrita real em pasta, o seletor macOS e o diálogo Save As continuam sem validação manual nesta versão. As categorias são `Instagram`, `X.com`, `Reddit`, `Facebook`, `LinkedIn` e `Web geral`; a configuração fica em `~/Library/Application Support/Media Collector/destinations.json`. **Salvar seleção em…** continua sendo uma escolha pontual para aquela fila.

Os nomes incluem dados disponíveis da origem, como perfil, domínio, tipo e identificador da publicação. Títulos e parâmetros temporários da URL não são necessários para reconstruir o nome. Colisões recebem sufixos para evitar sobrescrever arquivos existentes.

## Formatos e limites técnicos

- O formato rápido padrão é MP4. O painel oferece outras opções quando o tipo e o processamento permitem.
- HLS/DASH só é processado quando o manifesto, os segmentos e as faixas podem ser identificados e baixados sem proteção. Vídeo e áudio separados podem ser reunidos quando o parser encontra ambas as faixas.
- Players MSE e `blob:` não são URLs de arquivo. A extensão pode observar fragmentos temporários em alguns players; a captura depende de a observação começar a tempo, de haver dados suficientes e de o vídeo e o áudio serem verificáveis.
- Um vídeo pode estar visível e ainda assim não ter uma fonte salvável. Arquivos incompletos, apenas thumbnails, segmentos isolados, fontes ambíguas ou protegidas devem ser informados como indisponíveis em vez de serem apresentados como vídeo concluído.
- O auxiliar usa ferramentas do sistema para algumas análises e downloads de página. Essas ferramentas e a extensão acessam o site/CDN necessário para buscar a mídia; “local” significa que o projeto não encaminha o conteúdo por um servidor próprio.

## Permissões

O manifesto solicita acesso amplo a páginas HTTP e HTTPS para inspecionar mídia, observar respostas de rede e inserir controles nos sites. Isso dá à extensão acesso ao conteúdo das páginas visitadas enquanto estiver habilitada. O acesso a `file://` não é concedido.

| Permissão | Finalidade no projeto |
| --- | --- |
| `scripting` | Inspecionar a aba e quadros acessíveis quando o usuário atualiza ou analisa a página. |
| `downloads` | Criar e acompanhar downloads do navegador. |
| `contextMenus` | Oferecer atalhos de download no menu contextual. |
| `storage` | Guardar preferências, fila, histórico local e observações temporárias de mídia. |
| `webRequest` | Observar metadados de respostas HTTP para reconhecer candidatos de mídia. O código não precisa ler cookies para essa observação. |
| `offscreen` | Processar operações que não podem rodar diretamente no service worker. |
| `sidePanel` | Exibir o painel lateral do Media Collector. |
| `nativeMessaging` | Comunicar-se com o auxiliar opcional instalado pelo usuário. |
| Hosts `http://*/*`, `https://*/*` | Executar os detectores e observar recursos em sites e CDNs. |
| Opcionais `notifications`, `downloads.open` | Notificar conclusão ou abrir um arquivo quando o usuário habilitar esses recursos. |

O navegador permite restringir o acesso a sites específicos. Essa restrição pode impedir detecção em páginas ou CDNs não autorizados. Revise as permissões na página de extensões antes de habilitar o projeto.

## Desenvolvimento e testes

Não é necessário instalar pacotes npm para executar os testes incluídos:

```sh
node --test testes/*.test.js
python3 -B testes/native_destination_test.py
```

Para reconstruir o parser de streaming com a árvore travada, use `npm ci` e `npm run build:streams`. O lockfile também permite repetir a auditoria de dependências com `npm audit`.

Os testes automatizados exercitam lógica e integrações simuladas. Eles não substituem a validação ao vivo em cada site. Uma validação manual futura deve usar o navegador e a janela/perfil indicados pelo usuário, sem criar perfil isolado.

## Validação e limites conhecidos

Em 01/12/2026, na árvore **5.5.0**, passaram `node --test testes/*.test.js` (**181/181**) e `python3 -B -m unittest discover -s testes -p '*_test.py'` (**39/39**). Também passaram verificações de sintaxe JavaScript/Python e parsing JSON de manifesto e pacotes. Fixtures cobrem os limites de imagem e vídeo, cache HLS/DASH reagindo ao slider, rejeição de qualidades sem dimensões confirmadas, confirmação dimensional do menu de contexto, validação do protocolo nativo e destinos em lotes mistos. Esses resultados validam lógica simulada; não reproduzem o relato de prompts por arquivo na interação real. Sites reais de Facebook/LinkedIn, helper e seletor no macOS, gravações efetivas em Downloads/pasta própria e comportamento do diálogo Save As do navegador continuam sem validação manual. O handshake e a allowlist do ID runtime 5.5.0 ainda não foram confirmados num navegador com essa build carregada. Os totais de 163 JS/22 Python são históricos da 5.4.0; 143 JS/33 Python (23/11) e 149 JS/35 Python (24/11) são históricos da 5.3.0 ou anteriores.

| Área | Evidência registrada | Limite atual |
| --- | --- | --- |
| Botão flutuante / miniaturas | Em 5.5.0, páginas genéricas não recebem botão flutuante; a lista de imagens e candidatos continua no painel. Botões próprios das redes sociais permanecem associados às publicações. | A regressão automatizada confirma a remoção do caminho genérico e a preservação do inventário; o comportamento ainda não foi conferido manualmente no Chrome em sites variados. O limiar de hover de 600 × 600 px da 5.2.0 é histórico e não se aplica ao fluxo atual. |
| Web aberta | Em teste histórico no Brave 158, com perfil isolado e interface gráfica, um PNG e um MP4 de fixture foram baixados e comparados por SHA-256; `ffprobe` confirmou H.264 + AAC, 640 × 360 e 3 s no MP4. | Esse teste é anterior à remoção do botão genérico e não valida a navegação da 5.5.0. Não cobre amostra representativa, iframes cross-origin, HLS/DASH público, faixas separadas em player real ou fontes em APIs próprias. |
| X | Dois posts públicos foram baixados em rodada anterior no Chrome isolado. | Num teste histórico, `x.com/NASA` terminou em página de erro do navegador no Brave isolado. Não houve verificação de mídia nem download na revisão atual. Os sucessos anteriores são históricos e não validam o bridge atual. |
| Instagram | Testes automatizados atuais cobrem associação MSE no feed, vídeos em slides diferentes, eviction, expiração e troca de `blob:`; um teste confirma coleta de mídias-filhas já expostas sem avançar slides. | A inspeção de perfil/Reels e controles descrita em registros anteriores é histórica e não prova o comportamento ao vivo da 5.5.0. Stories, feed com vídeo e carrossel real seguem sem download validado nesta versão; mídias não carregadas podem exigir fallback e gerar resultado parcial. |
| Reddit | Testes simulados atuais cobrem resolução de fontes e um manifesto DASH sintético. | Desafio anti-bot e redirecionamento de login ocorreram em uma sessão anterior. Não houve validação ao vivo do Reddit nesta revisão 5.5.0. |
| Facebook e LinkedIn | Em 5.5.0, o painel lista mídias expostas na aba; “Descobrir mais” percorre conteúdo acessível sem enfileirar e “Baixar tudo” usa apenas candidatos já descobertos. MSE associado e destino persistente têm testes de worker/fixtures. | DOM ao vivo, associação por publicação, Reels/Stories e carrosséis não foram verificados em páginas reais. Um vídeo temporário sem associação estável permanece como pendência, e conteúdo ainda não carregado pode gerar resultado parcial. |
| Native Messaging e destino 5.5.0 | Testes verificam propagação do destino Downloads/pasta própria em lote misto, sem `saveAs:true` no caminho nativo bem-sucedido; uma alternativa de Save As aparece somente após escolha explícita e é pontual. | O relato de prompts por arquivo no Mac ainda não foi reproduzido na interação real. Helper, seletor macOS, escrita física e diálogo Save As do navegador continuam sem verificação manual; os testes usam fixtures. |
| Navegador apontado pelo usuário | A documentação de uso descreve a carga da extensão e o fluxo de destino persistente. | A instalação da candidata e os fluxos reais da 5.5.0 não foram executados nesta rodada. Não houve validação manual em página social, no seletor de pasta macOS, em escrita real ou no diálogo Save As do navegador. |
| Permissões, rede e Native Messaging | Manifesto e caminhos principais foram inspecionados estaticamente; não há APIs de cookies/histórico/cache. O auxiliar exige IP global para downloads HTTP(S), fixa o endereço validado na conexão direta e usa proxy local autenticado por tarefa no fluxo `yt-dlp`. Testes cobrem o registro do host e a manutenção da allowlist. | A barreira de rede foi testada por unit tests e smoke local de HTTP/CONNECT; não é firewall do sistema nem valida todo protocolo ou plugin. O handshake e a allowlist do ID runtime da 5.5.0 não foram verificados num navegador com essa build carregada; o painel exibe o ID atual e gera o comando de instalação correspondente. |

Quando uma mídia falhar, registre apenas o site, o formato observado, o estado do player e a mensagem de erro. Não publique cookies, tokens, URLs assinadas, conteúdo privado ou arquivos baixados.

## Licença

O código original do Media Collector é oferecido sob MIT; consulte [`LICENSE`](LICENSE). Componentes de terceiros incluídos mantêm suas próprias licenças e avisos em [`LICENCAS/`](LICENCAS/):

| Componente incluído | Versão registrada | Licença |
| --- | --- | --- |
| `@ffmpeg/ffmpeg` | 0.12.15 | MIT |
| `@ffmpeg/core` (WebAssembly) | 0.12.10 | GPL-2.0-or-later |
| `@ffmpeg/types` | 0.12.4 | MIT |
| `m3u8-parser` | 7.2.0 | Apache-2.0 |
| `mpd-parser` | 1.3.1 | Apache-2.0 |
| `@xmldom/xmldom` | 0.8.15 | MIT |
| Transitive e build (`@babel/runtime`, `@videojs/vhs-utils`, `global`, `dom-walk`, `min-document`, `process`, `esbuild`) | Consulte `package-lock.json` e `LICENCAS/LEIA-ME.txt` | MIT |

O wrapper `@ffmpeg/ffmpeg` está sob MIT, mas o núcleo WebAssembly segue a licença do FFmpeg e das bibliotecas compiladas nele. Portanto, o repositório **não** declara que todos os componentes incorporados são exclusivamente MIT. Consulte os termos de cada dependência antes de redistribuir uma build combinada. Veja também a [documentação oficial de licenças do ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm/blob/main/apps/website/docs/faq.md).

## Segurança

Não inclua cookies, senhas, URLs assinadas ou amostras privadas em issues. Veja [`SECURITY.md`](SECURITY.md) para permissões e limites, e [`DEPENDENCY_AUDIT.md`](DEPENDENCY_AUDIT.md) para o resultado da auditoria npm e seus componentes fora de escopo.
