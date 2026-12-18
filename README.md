# Anymous ISO Downloader

Aplicação gráfica para transferir as ISOs do **Anymous OS** diretamente do
GitHub, com retoma, junção das partes, verificação SHA-256 e gravação do
ficheiro final na pasta escolhida — incluindo uma pen **Ventoy**.

## Edições

| Edição | Como abrir | ISO |
|---|---|---|
| Completa | atalho **Anymous ISO Downloader** | `Anymous-18.1-r4-amd64.iso` (2 partes) |
| Mini | atalho **Anymous ISO Downloader (mini)** | `Anymous-18.5-mini-amd64.iso` (1 ficheiro) |

A edição é escolhida pela variável `ANYMOUS_ISO_EDITION=mini` (o atalho da mini
já a define). As URLs, tamanhos e hashes de cada edição estão em
`src/constants.js`.

> A app nunca usa `dd` e nunca altera partições. Apenas cria ficheiros dentro
> da pasta que escolheres.

## O que faz

- Descarrega as duas partes oficiais da release `v18.1-r4` em paralelo
  (32 ligações por parte, 64 no total), com timeouts curtos e retoma imediata quando uma ligação cai depois de ter transferido dados.
- Retoma automaticamente cada faixa a partir do byte onde ficou, mesmo depois
  de fechar a app ou perder a ligação.
- Junta os fragmentos numa única ISO e verifica:
  - SHA-256 de cada parte;
  - SHA-256 do ficheiro final.
- Só mostra o nome final `Anymous-18.1-r4-amd64.iso` depois de a verificação
  passar. Durante o processo existe um `.part`.
- Deteta montagens Ventoy (`/media/...`, `/run/media/...`, `/mnt/...` ou
  letras de unidade no Windows) e permite escolhê-las com um clique.
- Interface própria em português (pt-PT), tema escuro, com seletor de pastas
  integrado (não depende do diálogo nativo do sistema).
- Ícone próprio (disco ISO + seta de transferência).

## Ficheiros gerados

| Ficheiro | Destino |
|---|---|
| `dist/anymous-iso-downloader_1.0.2_amd64.deb` | Debian/Anymous |
| `dist/Anymous-ISO-Downloader-1.0.2-Setup.exe` | Instalador Windows x64 (recomendado) |
| `dist/Anymous-ISO-Downloader-1.0.2-win64.zip` | Windows x64 portátil (contém `AnymousISO.exe`) |
| `dist/linux/...` | Aplicação Linux não empacotada |
| `dist/win/app/...` | Aplicação Windows não empacotada |
| `dist/SHA256SUMS.txt` | Hashes dos artefactos gerados |

## Instalar no Anymous/Debian

```bash
sudo apt install ./dist/anymous-iso-downloader_1.0.2_amd64.deb
```

Depois abre **Anymous ISO Downloader** no menu de aplicações, ou executa:

```bash
anymous-iso-downloader
```

O pacote instala em `/opt/anymous-iso-downloader`, cria o atalho
`/usr/share/applications/anymous-iso-downloader.desktop` e o ícone em
`/usr/share/icons/hicolor/512x512/apps`.

## Windows

### Instalador (recomendado)

1. Executa `Anymous-ISO-Downloader-1.0.2-Setup.exe`.
2. O instalador é por utilizador (não pede administrador) e instala em
   `%LOCALAPPDATA%\Programs\Anymous ISO Downloader`.
3. No fim, podes abrir a app imediatamente. São criados atalhos no ambiente de
   trabalho e no menu Iniciar, além de uma entrada em Aplicações instaladas
   para desinstalar.

### Versão portátil

1. Extrai **todo** o conteúdo do ZIP `Anymous-ISO-Downloader-1.0.2-win64.zip`.
2. Executa `AnymousISO.exe`.

Em qualquer dos casos, se o SmartScreen avisar, usa
**Mais informações → Executar mesmo assim** (a app não é assinada). O ZIP
contém `LEIA-ME.txt` com as mesmas instruções.

## Como usar

1. Escolhe a pasta de destino.
   - Para o Ventoy, escolhe a pasta da pen drive (ex.: `E:\` ou
     `/media/aycher/E23A-69781`).
   - Se preferires, descarrega para o disco do sistema e copia o `.iso` no fim
     com o gestor de ficheiros. A app não precisa de `dd`.
2. Clica em **Descarregar**.
3. Podes **Pausar**, **Cancelar** e **Retomar**; os fragmentos ficam na pasta
   oculta `.anymous-iso-downloader`.
4. No fim, a app junta as partes, verifica o SHA-256 e mostra
   `Anymous-18.1-r4-amd64.iso`.

### Espaço necessário

Durante a transferência são precisos cerca de **8 GB livres**:
fragmentos temporários (~3,9 GB) + ISO final (~3,9 GB). No fim, os fragmentos
são apagados. Se a pen não tiver espaço, escolhe o disco do sistema e copia a
ISO para o Ventoy depois.

### Hashes

```
ISO final:
fd0a42a0b2c1cdea9e7dec876626bbab8259517b77e8cbdab05f5563d005b3b7

part-00:
712273074e4939024c467764685ee4c67a4775c97ec4e82351a08fcc2af7b0ad

part-01:
8ae30baffe031e6fd769def71df736b0e5fb3fb107255371a3494a6e5dd8adab
```

Tamanho final: **3.897.638.912 bytes** (3,90 GB / 3,63 GiB).

## Desenvolver e construir

Requisitos no Linux:

- Node.js 20+ e npm;
- `rsvg-convert` (librsvg2-bin);
- `dpkg-deb` e `zip`;
- `makensis` (pacote `nsis`) para o instalador `.exe`; sem ele, só é gerado o
  ZIP portátil;
- rede para o npm e para o Electron.

```bash
npm install
npm test                 # testa o motor com um servidor local (sem GitHub)
npm run icons            # gera assets/icon.png, assets/icon.ico e renderer/icon.png
npm run build:linux       # gera o .deb (ou scripts/build-deb-manual.sh offline)
npm run build:win         # gera o ZIP com o .exe (requer @electron/packager)
npm run build:win:manual  # gera ZIP + Setup.exe offline com o ZIP oficial do Electron
```

### Estrutura

```
main.js                 processo principal Electron + IPC
preload.js              ponte segura para o renderer
src/constants.js        URLs, tamanhos e hashes da release
src/downloader.js       motor: faixas, retoma, junção e SHA-256
renderer/               interface (HTML/CSS/JS)
scripts/build-linux.sh  empacotamento .deb
scripts/build-win.sh    empacotamento Windows (ZIP + instalador NSIS)
packaging/installer.nsi instalador Windows
test/downloader.test.js testes do motor com servidor HTTP local
```

### Notas técnicas

- Cada parte é dividida em 16 faixas. O estado fica em
  `<destino>/.anymous-iso-downloader/state.json`; o tamanho real dos
  fragmentos é a fonte de verdade para retomar.
- A junção é feita por leitura sequencial dos fragmentos, com hash de cada
  parte enquanto escreve. No fim, a ISO é lida outra vez para o SHA-256 global.
- O ficheiro final só é renomeado de `.part` para `.iso` depois de o hash
  global coincidir.
- A app usa `contextIsolation`, `nodeIntegration: false`, `sandbox: true` e uma
  CSP restritiva; não carrega conteúdo remoto.
- No Linux, o `chrome-sandbox` do Electron é instalado com modo `4755` pelo
  `postinst` (necessário para o sandbox do Chromium).

## Licença

MIT.
