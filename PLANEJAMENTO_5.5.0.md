# Planejamento da versão 5.5.0

**Estado:** implementação concluída; validação real em sites e no macOS pendente
**Data de abertura:** 01/12/2026

## Objetivos e comportamento aprovado

### 1. Limite global de vídeos

- Disponibilizar no painel um controle global de 0 a 1000 px, em passos de 100 px, com 500 px como padrão.
- Aplicar o mesmo valor à descoberta, dimensões de vídeo direto, qualidades HLS/DASH, menu de contexto, redes sociais, análise local e revalidação antes do download.
- Exigir largura e altura estritamente maiores que o valor selecionado. Em zero, aceitar apenas dimensões positivas verificadas.
- Arredondar preferências antigas para baixo ao passo de 100 mais próximo; por exemplo, 540 px vira 500 px.
- Persistir o valor de forma independente das preferências de imagem.

### 2. Limite de imagens

- Oferecer valores de 100 a 1000 px em passos de 100 e uma opção acima de 1000 px.
- Aplicar o limite inclusivamente às dimensões verificadas da imagem.
- Em instalação nova, exibir 100 px como início do slider e manter a caixa de filtro desligada. Preservar as preferências existentes.

### 3. Respeitar o destino persistente

- Corrigir o relato de que **Salvar diretamente em Downloads** podia continuar abrindo uma pergunta de destino por arquivo em **Baixar seleção**.
- Aplicar Downloads ou a pasta personalizada salva a todos os itens e rotas, inclusive lotes mistos de imagens e vídeos.
- Se o auxiliar não puder confirmar o destino, manter a fila pausada, apresentar diagnóstico e exigir escolha explícita. Não trocar de pasta silenciosamente nem afirmar que gravação real foi confirmada.

## Critérios de aceite

- Vídeos usam o mesmo limite global em Web, redes sociais, menu contextual e análise local; dimensões iguais ao limite não passam, e zero exige dimensões positivas verificadas.
- Mudanças no slider filtram novamente opções HLS/DASH em cache e removem qualidade selecionada que deixou de ser elegível. Opções sem dimensões verificáveis não são enfileiradas como qualificadas.
- O slider de imagens mantém a escala 100–1000 e acima de 1000, com filtro desligado em instalação nova e preferências salvas preservadas.
- Um lote misto encaminha cada arquivo ao destino persistente sem `Save As` por arquivo quando o caminho nativo é confirmado.
- Falha ou ausência do auxiliar mantém o destino salvo e exige ação explícita. Um resultado nativo desconhecido após iniciar permanece pausado para evitar uma repetição que possa duplicar o arquivo.
- Testes automatizados e validação manual são relatados separadamente.

## Evidência de entrada

- Captura de 01/12/2026: filtro de imagens ativo em 200 × 200 px, com a observação de que vídeos exigiam mais de 500 × 500 px.
- Relato do usuário: marcar **Salvar diretamente em Downloads** não impediu perguntas de destino para cada arquivo de **Baixar seleção**.

## Implementação e verificação registradas

- Filtro de imagens inclusivo em passos de 100 px, de 100 a 1000 e acima de 1000; nova instalação mostra 100 px com o checkbox desligado, mantendo preferências existentes.
- Limite global de vídeo de 0 a 1000 px, passos de 100, padrão 500, aplicado às rotas Web, sociais, de contexto e análise local; preferências antigas são arredondadas para baixo.
- Destino persistente propagado para lotes mistos e rotas de análise local. Quando o auxiliar não confirma a escrita, o fluxo pausa e aguarda escolha explícita; casos desconhecidos após iniciar pedem verificação antes de nova tentativa.
- Suítes executadas: JavaScript **181/181** e Python unittest discovery **39/39**. Teste direcionado de destino: **25/25**. Verificações de sintaxe JavaScript/Python e parsing JSON de manifesto e pacotes passaram. Os testes usam fixtures; não confirmam gravação física.
- Permanecem sem validação ao vivo: sites reais, incluindo DOM de Facebook/LinkedIn; helper e seletor nativos no macOS; gravações em Downloads/pasta personalizada; e comportamento real do diálogo Save As do navegador.
