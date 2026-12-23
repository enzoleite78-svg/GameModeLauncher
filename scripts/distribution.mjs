import { readFile } from 'node:fs/promises';
import { build, Platform } from 'electron-builder';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
// A versão publicada leva a chave do Google: a pessoa só clica em "Entrar no Google". Quem compila para si pode usar --sem-chave.
const embedded = /[\w-]{10,}\.apps\.googleusercontent\.com/.test(await readFile(new URL('../dist/main/index.cjs', import.meta.url), 'utf8'));
if (!embedded && !process.argv.includes('--sem-chave')) throw new Error('Este build está sem a chave do Google. Defina LAUNCHER_GOOGLE_KEY com o caminho do arquivo e rode "npm run dist" de novo, ou use "npm run dist -- --sem-chave".');
// O repositório é informado pelo dono do projeto. O build local também
// funciona antes de existir uma página de releases.
const repository = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url ?? '';
const match = /^(?:git\+)?https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(repository);
// Só o GameModeHub e o botão Atualizar baixam o instalador. Ele fica num depósito à parte, e a página do launcher mostra só o Hub.
const publish = match ? { provider: 'github', owner: match[1], repo: match[2] + '-Arquivos', releaseType: 'release' } : null;

await build({
  targets: Platform.WINDOWS.createTarget(['nsis']),
  publish: 'never',
  config: {
    appId: 'com.gamemodelauncher.launcher',
    productName: pkg.build.productName,
    // O nome de distribuição fica no pacote. O perfil do Electron em dev mantém o nome original.
    extraMetadata: { productName: pkg.build.productName },
    directories: { output: process.env.LAUNCHER_SAIDA || 'release' },
    files: ['dist/**/*', '!**/*.glb', '!**/retro3d/**', '!**/*.map'],
    extraResources: ['LICENSE', 'README.md'],
    asarUnpack: ['**/node_modules/koffi/**', '**/*.node'],
    // Koffi fornece binários prontos para as arquiteturas Windows suportadas.
    npmRebuild: false,
    publish,
    win: {
      icon: 'build/icon.ico',
      // A primeira distribuição é sem assinatura. Mantém a edição de ícone e metadados.
      signtoolOptions: { sign: null },
    },
    nsis: {
      oneClick: true,
      perMachine: false,
      allowElevation: false,
      packElevateHelper: false,
      include: 'build/updates.nsh',
      artifactName: '${productName}-${version}-Instalador.${ext}',
    },
  },
});
