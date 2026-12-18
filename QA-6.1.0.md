# Media Collector 6.1.0 — carrossel misto e qualidade de Reels

## Validação real no Brave

| Cenário | Resultado |
|---|---|
| Carrossel misto de 20 itens | 20 concluídos, 0 falhas. Posição inicial e final no slide 5. |
| Arquivos do carrossel | 9 JPEG e 11 MP4, 20 hashes distintos e 20 decodificações completas. |
| Fotos | 783 × 1044 a 3072 × 4096, conforme as variantes declaradas. |
| Vídeos | 720 × 960, H.264. Dez arquivos com áudio AAC e um sem faixa de áudio. |
| Reel com captura incompleta | MP4 direto 720 × 1280, H.264/AAC, vídeo de 49,67 s e decodificação integral. |
| Mesmo Reel com captura completa | MP4 1080 × 1920, VP9/AAC, vídeo de 49,68 s e decodificação integral. |

A comparação do Reel usou o formato Original e a preferência de qualidade Máxima disponível. O player oferecia 1080 × 1920 e os metadados continham o MP4 direto de 720 × 1280. A extensão selecionou a captura quando o intervalo de reprodução ficou completo. Ao baixar o carrossel, o inventário da página continha os 20 itens e a extensão resolveu o vínculo com a publicação aberta, mesmo com links de recomendações no elemento principal. As opções diretas dos vídeos do carrossel estavam declaradas em 720 × 960. O teste não comprova captura em 1080p para slides que não foram reproduzidos.

Todos os arquivos finais foram confirmados na pasta Downloads. Nenhum título, URL de publicação ou nome de arquivo de conteúdo foi incluído neste relatório.

## Regressão antes da integração com main

- 241 testes JavaScript passaram.
- 76 testes Python passaram.
- 17 cenários controlados no Brave passaram.
- Grade de Salvos com 21 cartões e 21 botões independentes passou em teste controlado.
- A cópia 6.1.0 instalada recebeu as mudanças em `instagram-inline.js` e `mse-client.js`. O auxiliar e a versão base 6.0 não foram alterados.
- Resultados registrados antes da integração com main.

## Integração com main e instalação

A 6.1 foi desenvolvida a partir da linha estável local. A integração com a 6.0 publicada no PR #4 preserva as proteções de vínculo entre player, quadro, documento, publicação e slide, o cancelamento explícito de lotes e a distinção de falhas internas, o auxiliar legado e a validação de áudio em capturas temporárias. Mantém o formato Original como padrão, a ausência de corte dimensional obrigatório para vídeo e a descoberta de carrosséis sem avançar slides.

A suíte de integração passou com 264 testes JavaScript, 80 testes Python, 17 cenários controlados no Brave e 21 cartões na grade controlada de Salvos.

O Ardia carregou a extensão 6.1.0 sem compactação a partir da pasta compartilhada com o Brave. A interface de diagnóstico confirmou comunicação via protocolo 57, FFmpeg/FFprobe e criação, verificação e remoção de um arquivo temporário na pasta Downloads.
