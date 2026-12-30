# Guia das novidades

O que mudou na **1.9.0**, onde fica e como testar. Ela foi publicada em 30/12/2026. A 1.8.1 não tem nada disto.

Marque o que deu certo e anote o que estranhar.

Você já usou a 1.8.10 e disse que está tudo funcionando. Esta lista serve para conferir com calma, item por item.

**Comece por estes**, que são os mais importantes:
1. [ ] [Pastas de saves](#13-pastas-de-saves-dos-emuladores), com um jogo **sem importância**.
2. [ ] [Baixar um emulador](#12-baixar-o-emulador-que-falta).
3. [ ] [Controles nos emuladores](#9-controles-nos-emuladores).
4. [ ] [Pausa e fechar o jogo](#1-pausa-e-fechar-o-jogo).
5. [ ] [Conquistas do RetroAchievements](#14-conquistas-do-retroachievements): precisa da sua chave.
6. [ ] [Consertos de última hora](#16-consertos-de-última-hora): entraram depois da 1.8.10.

**Cuidado com os saves:** antes de mexer em pastas ou na nuvem, copie a pasta do save para outro lugar.

## 1. Pausa e fechar o jogo
**O que é:** o menu do botão Home cobre a tela inteira, até a barra do Windows. Fechar o jogo agora faz uma pergunta só. Pode vir uma segunda, se algum programa que o jogo abriu continuar aberto.

**Como testar**
- [ ] Abra um jogo e aperte Home. Não pode sobrar nada do Windows em volta.
- [ ] Salve dentro do jogo e escolha **Fechar jogo**. Confirme uma vez. O jogo fecha e o launcher volta.
- [ ] Faça o mesmo no RetroArch e em um port. Pode levar até uns 15 segundos, para o save terminar de gravar.
- [ ] Se vier a segunda pergunta, leia os nomes antes de confirmar.
- [ ] Abra o jogo de novo e veja se o save está lá.
- [ ] Com um jogo aberto, escolha suspender o PC pelo menu. Ele pergunta antes. Depois de voltar, o jogo continua?

Com o menu aberto, o jogo fica parado. No Retrô, isso só vale para o emulador que o launcher abriu; se não der para parar, o menu avisa que ele continua rodando. Se um dia o jogo não voltar a rodar, o launcher pergunta de novo antes de fechar, suspender ou desligar.

O que não foi salvo dentro do jogo se perde.

## 2. Teclado, som e tela do Retrô
- [ ] Passe por um campo de texto: o teclado **não** abre. Aperte A nele: abre.
- [ ] Ande pelos jogos: o som está mais grave.
- [ ] No Retrô, o primeiro filtro é **Últimos jogados**, com o mais recente na frente. Quem nunca jogou no Retrô começa no primeiro console e ouve o som dele ao abrir.
- [ ] Ande pelos filtros dos consoles, no alto, até o fim e de volta. O controle passa por todos, sem pular nenhum, e o escolhido fica inteiro na tela.
- [ ] O texto não passa por cima da caixa.
- [ ] Dá para chegar ao seu perfil pelo controle e abrir.

## 3. Fundo da Biblioteca
**Onde fica:** modo PC → **Biblioteca** → **Fundo**, no alto. Tudo se muda ali: o botão **Tirar som** do alto saiu.

**O que tem:** cores, 10 papéis de parede animados, um vídeo seu em MP4 e uma foto sua.

- [ ] Escolha um papel. Ele se mexe e a tela continua lisa?
- [ ] Escolha **Minha foto**. Em **Tamanho da foto**, teste **Preencher** (corta o que sobra) e **Mostrar inteira** (pode deixar faixas nos lados).
- [ ] Escolha **Meu vídeo** e **Com som**. O som entra, e a música do launcher espera.
- [ ] Em **Som do vídeo**, mude para **Sem som**. A música volta.
- [ ] Com o som ligado, abra um jogo: o vídeo e a música param.
- [ ] Clique em outra janela, com o launcher à vista. O vídeo para e a música do launcher toca.

O vídeo e a foto ficam onde estão. Se você mudar o arquivo de lugar, escolha de novo.

## 4. Medidor por cima do jogo
**O que é:** números no canto da tela enquanto você joga: processador, placa de vídeo, memória, temperatura da placa e outros.

**Onde fica:** com um jogo aberto, Home + Y → **Desempenho**.

- [ ] Escolha **Básico**. Os números aparecem no canto.
- [ ] Troque o canto e o tamanho. Teste **Completo** e **Personalizado**.
- [ ] Abra o menu Home: o medidor some e depois volta.
- [ ] Teste um jogo de PC e um emulador.

Bom saber:
- Se não aparecer num jogo, mude o vídeo do jogo para **janela sem borda**.
- O que a sua placa não informa não aparece.
- A temperatura do processador não aparece: o Windows só mostra com um programa extra de sistema, e o launcher não instala isso.

## 5. FPS
O Windows só mostra o FPS para contas autorizadas. O launcher pede isso **uma vez**, e só se você apertar o botão. A permissão vale para todos os programas da sua conta, não só para o launcher.

Deixe um mouse por perto e siga a ordem:
1. [ ] Home + Y → **Desempenho** → **Ativar FPS**. No aviso do Windows, responda **Não**. O launcher diz que nada mudou.
2. [ ] Aperte **Ativar FPS** de novo e responda **Sim**. Ele pede para sair da conta.
3. [ ] Feche tudo, **saia da conta do Windows** e entre de novo.
4. [ ] Abra um jogo com o medidor em **Só FPS**. O número aparece? Faz sentido?
5. [ ] Teste também um emulador.
6. [ ] Em **Desempenho**, use **Remover permissão** e responda **Sim**. Só vale depois de sair da conta de novo.
7. [ ] Entre e confira que o botão **Ativar FPS** voltou. Se quiser o FPS, ative outra vez.

Se o botão Remover não aparecer, a permissão já existia antes e o launcher não mexe nela.

## 6. Jogos do Google Drive
**O que é:** o launcher mostra os jogos que você guardou no seu Drive e instala os que você escolher. Agora é só entrar na conta.

**Onde fica:** **Configurações** → **Nuvem e Google Drive** → **2. Jogos**.

1. [ ] Escolha **Escolher a pasta dos jogos** e depois **Abrir o Google**.
2. [ ] Entre com a conta que tem os jogos. A senha é digitada só na página do Google.
3. [ ] Apareceu "O Google não verificou este app"? **Avançado** → **Acessar**.
4. [ ] Deixe marcada a permissão do Google Drive.
5. [ ] De volta ao launcher, escolha uma pasta pequena e **Procurar jogos agora**.
6. [ ] No Retrô, instale um jogo pequeno e abra.
7. [ ] Confira que a nuvem dos saves continua ligada.
8. [ ] Olhe os nomes: não sobra ".side" nem ".ini" no fim.
9. [ ] Olhe as capas, principalmente de Game Boy e Game Boy Color. Mais jogos devem ter capa agora, e as que faltam por causa da internet são tentadas de novo sozinhas.

Bom saber:
- São duas ligações separadas: a dos saves e a dos jogos. Dá para usar só uma.
- O Google fala do Drive inteiro, mas o launcher só lê e só procura jogos nas pastas que você escolher. Ele não muda nem apaga nada lá.
- Jogos modificados por fãs (hacks), protótipos e os "minis" de PSP continuam sem capa.
- Apareceu "Acesso bloqueado"? O Google não liberou essa conta. Cancele e avise.

Como guardar os jogos no Drive está em [preparar os jogos](compilar-testar-publicar.md#como-preparar-os-jogos-no-drive).

## 7. Franquias sozinhas
**O que é:** quando aparece jogo novo, o launcher junta os da mesma franquia. Usa só o que a Steam já guardou no seu PC.

**Onde fica:** **Biblioteca** → **Franquias** → **Organizar sozinho**. Já vem ligado.

- [ ] Quando aparecer o aviso, escolha **Ver**. Os grupos fazem sentido?
- [ ] Use **Desfazer**, ali mesmo. O que foi desfeito não pode voltar sozinho.
- [ ] Apague uma franquia que ele criou, feche e abra o launcher: ela não volta.
- [ ] Veja as **Sugestões**: ele só faz se você aceitar.

As franquias que você criou não mudam sozinhas. O Desfazer só vale até fechar o launcher e não mexe no que você já mudou depois.

## 8. Saves
**O que é:** em jogo com nuvem da Steam, a Steam continua cuidando do save. O launcher guarda **mais uma cópia** no seu Google Drive. Ele não traz essa cópia sozinho: só se você pedir.

**Onde fica:** na página do jogo, na parte dos saves. O botão se chama **Ter também no GameModeSync**. Se o launcher não tiver certeza de que o GameModeSync usa a mesma nuvem, ele se chama **Guardar também no Google Drive**.

**Teste primeiro num jogo sem importância:**
1. [ ] Copie a pasta do save para outro lugar, por garantia.
2. [ ] Aperte o botão, confira se a pasta é a certa e conecte.
3. [ ] Se aparecer "Já existe na nuvem", só junte se for o mesmo jogo.
4. [ ] Jogue um pouco, salve e feche. Espere a Steam terminar. A tela deve mostrar o save em dia.
5. [ ] Veja se o jogo aparece no GameModeSync.

**No outro PC**
1. [ ] Abra o jogo pela Steam uma vez, para ela trazer o save, e feche.
2. [ ] Na página do jogo, use o mesmo botão e junte com o que já está na nuvem.
3. [ ] Jogue nos dois PCs, um de cada vez. O save continua certo?

Jogo que já estava na nuvem do launcher continua como antes. Para mudar, use **Só guardar cópia…** na página dele, em cada PC.

**A pergunta "Qual save fica?"**
Aparece quando há dois saves diferentes ou algo estranho, como um save antigo de volta ou outra conta da Steam.
- Só um continua valendo. Os dois progressos **não são somados**.
- O que perde fica guardado: o da nuvem em **Versões**, o deste PC em **Cópias neste PC**.
- Cada jogo guarda até 20 versões para sempre. Se estiver cheio, a tela avisa: se continuar mesmo assim, a da nuvem pode sumir depois de um tempo.
- Não tem certeza? **Decidir depois**. Nada é trocado nem enviado enquanto você não escolher.
- Em **Versões**, **Guardada por segurança** é uma cópia que o launcher separou sozinho porque o save mudou de um jeito que ele não reconheceu. Quer ficar com ela? Aperte **Guardar**.
- As datas ajudam, mas confira o lugar em que você parou.

**Conflito na Steam**
Se a Steam achar dois saves diferentes, abra o jogo por ela e escolha lá. Enquanto isso, nada vai para o Drive. Já escolheu e o aviso continua? Feche e abra a Steam e tente de novo.

**Cuidado:** se a Steam trouxer um save antigo que este PC e o Drive nunca viram, o launcher não tem como saber. Se o progresso parecer velho, feche sem salvar e olhe em **Versões**.

Só ligue os jogos importantes depois que este teste der certo.

## 9. Controles nos emuladores
**O que é:** ao abrir um jogo do Retrô, o launcher já deixa o emulador pronto para o controle que está na sua mão. Trocou de controle? Ele acerta na próxima vez que você abrir um jogo. Quem abriu o jogo é o jogador 1.

**Onde fica**
- **Configurações** → **Controles** → **Emuladores**: todos os emuladores numa lista e a chave **Configurar os controles sozinho**, que já vem ligada.
- No Retrô, **Consoles, Emuladores e Jogos** → **Emuladores** → botão **Controle** de cada um.

**Quais emuladores**

| O launcher configura | Jogadores |
| :--- | :--- |
| Dolphin (GameCube e Wii) | até 4 |
| Cemu (Wii U) | até 4, só controle tipo Xbox |
| RPCS3 (PS3) | até 4, menos o controle do Switch |
| PCSX2 (PS2) e DuckStation (PS1) | até 2 |
| Azahar (3DS) | 1 |

- **Já reconhecem sozinhos**, e o launcher não mexe: RetroArch, xemu, Xenia, Vita3K e Flycast. PPSSPP, Mesen e mGBA também, com controle tipo Xbox.
- **Ficam de fora:** Ryujinx, melonDS e Snes9x. Eles guardam o controle por códigos que mudam de um aparelho para outro. Configure uma vez dentro deles.

**Antes de testar**
- Abra o PCSX2, o DuckStation, o Azahar e o Cemu **uma vez** cada, sem jogo, e feche. É para eles criarem a própria configuração. Os baixados pelo launcher já vêm prontos.
- Deixe os emuladores fechados: com eles abertos, o launcher não muda nada.

**A pergunta "Quem cuida do controle?"**
Aparece uma vez por emulador, só se você já tinha configurado o controle nele.
- **Usar o do launcher:** ele cuida daqui para a frente. O que você tinha fica guardado.
- **Deixar como está:** ele não mexe nesse emulador.
- **B:** o jogo abre como está e a pergunta volta quando você reabrir o launcher.

**Mudar os botões**
- Em **Controle**, escolha o tipo (Xbox, PlayStation, Nintendo…) e aperte A no botão que quer trocar. Cada tipo de controle guarda os seus.
- O normal é valer o **lugar** do botão. No 3DS e no Wii U, o A fica à direita, então num controle Xbox ele é o B.
- **Seguir a letra** muda isso: o A do console passa a ser o A do seu controle. A opção só aparece quando faz diferença; no controle PlayStation, que não tem letras, nunca.
- **Restaurar padrão** volta os botões. **Desfazer** devolve o que havia antes no emulador, e daí o launcher não mexe mais nele até você escolher **Usar o do launcher**.
- As trocas valem na próxima vez que o emulador abrir.
- Elas só vão para a nuvem se **Guardar os dados do launcher** estiver ligado.

**8BitDo com o A à direita:** se o A e o B, ou o X e o Y, saírem trocados, vá em **Configurações** → **Controles** e escolha o tipo **Nintendo** para ele.

**Como testar**

Dolphin
1. [ ] Abra um jogo de **GameCube**. Teste os botões, os dois analógicos e os gatilhos.
2. [ ] Abra um jogo de **Wii**. Pelo padrão, o analógico direito aponta para a tela, o gatilho direito é o B e o botão da direita balança o controle.

Azahar
1. [ ] Abra um jogo de 3DS. O A do jogo é o botão da direita.
2. [ ] Com um controle Xbox, ligue **Seguir a letra** e abra de novo. Agora o A do jogo é o A do seu controle.

Cemu
1. [ ] Com um controle tipo Xbox, abra um jogo de Wii U e teste os botões.
2. [ ] Só com um DualSense, sem Steam Input: o jogo abre, e um aviso diz que o Cemu não aceita daqui.

PCSX2
1. [ ] Abra um jogo de PS2 e teste os botões, os analógicos e a vibração.

Trocar de controle
1. [ ] Feche o jogo, desligue o controle e ligue outro de marca diferente.
2. [ ] Abra o mesmo jogo com ele. Funciona sem configurar nada?

Dois controles
1. [ ] Ligue dois e abra um jogo de dois jogadores no Dolphin ou no PCSX2.
2. [ ] O jogador 1 é quem abriu o jogo? Repita abrindo com o outro controle.

Desfazer
1. [ ] Num emulador que você já tinha configurado, escolha **Usar o do launcher** e jogue.
2. [ ] Feche, vá em **Controle** e use **Desfazer**.
3. [ ] Abra o emulador: o seu controle de antes voltou?

Se algo der errado, o jogo abre mesmo assim, com o controle como estava.

## 10. Emuladores em tela cheia
**O que é:** todos os emuladores que o launcher conhece agora abrem direto em tela cheia. Dolphin, RPCS3 e Flycast abriam em janela.

- [ ] Abra um jogo no Dolphin, um no RPCS3 e um no Flycast. Abriram em tela cheia?
- [ ] Se tiver o Vita3K, teste também.

Bom saber:
- O Vita3K só obedece nas versões de 30/10/2026 em diante. Se abrir em janela, atualize.
- Se você já tinha mudado os argumentos de um emulador, eles ficam como estavam.
- Emulador cadastrado como personalizado também fica como você deixou.

## 11. Jogos do Vita3K
**O que é:** se o jogo já está instalado no Vita3K, o launcher abre o instalado. Antes, ele mandava instalar de novo, e o Vita3K apagava a pasta do jogo para isso.

1. [ ] Abra um jogo já instalado. Ele começa direto, sem instalar.
2. [ ] Feche e abra de novo. O que estava lá continua?
3. [ ] Abra um jogo que ainda não está instalado. Ele instala só nessa primeira vez.

Se o launcher não tiver certeza, ele **não abre** o jogo e diz o que fazer. É de propósito, para não apagar nada.

## 12. Baixar o emulador que falta
**O que é:** abriu um jogo e não tem o emulador? O launcher oferece baixar, do site oficial. Nada é baixado sem o seu sim. São 16 emuladores.

**Onde fica:** a pergunta aparece ao abrir ou instalar um jogo do Retrô. Também em **Consoles, Emuladores e Jogos** → **Baixar emulador**.

1. [ ] Escolha um emulador que você **não** tem e um jogo pequeno dele. Abra o jogo.
2. [ ] Leia a pergunta: de onde vem, o tamanho e o disco. Confirme.
3. [ ] O download aparece em Downloads. No fim, o jogo abre?
4. [ ] O controle já funciona?
5. [ ] Comece outro e cancele no meio. Nada fica para trás.

Bom saber:
- Ele fica em **GameModeLauncher** → **Emuladores**, no disco que você escolher. Um emulador que você já tem nunca é trocado.
- **Switch não tem download:** os projetos originais foram encerrados.
- **BIOS e sistema do console** (PS1, PS2, PS3, PS Vita, Xbox) o launcher não baixa. Ele diz o que falta.
- O launcher não atualiza o emulador depois.

## 13. Pastas de saves dos emuladores
**O que é:** uma tela que mostra onde cada emulador guarda os saves e se eles estão na nuvem.

**Onde fica:** **Configurações** → **Nuvem e Google Drive** → **Pastas de saves dos emuladores**.

**Teste com um jogo sem importância, e copie a pasta do save antes.**
1. [ ] Veja a lista. As pastas estão certas?
2. [ ] Use **Arrumar tudo**. Ele não move nem apaga nenhum save.
3. [ ] Na lista para ligar à nuvem, desmarque o que não quiser. Se aparecer o aviso de arquivos .zip, confira: podem ser jogos, e eles iriam para o seu Drive.
4. [ ] Pasta errada? **Não é esta? Escolher pasta**. Aponte para uma pasta qualquer: ele explica por que não é a certa.
5. [ ] Jogue, salve e feche. O save aparece em dia?

**Usar assim mesmo** serve para insistir numa pasta que o launcher não reconheceu. Só use se tiver certeza.

**Se aparecer que a nuvem parou:** o emulador passou a usar outra pasta. O launcher **nunca troca sozinho** uma pasta ligada à nuvem: ele para e avisa. Confira se a pasta nova é a certa e use **Ligar de novo**. Se os saves forem diferentes, ele pergunta qual fica.

- [ ] Tem emulador em disco externo? Abra o launcher com o disco desligado. As pastas dele não podem mudar.

## 14. Conquistas do RetroAchievements
**O que é:** se a conta não funciona, o launcher agora diz o que está errado. A chave que estava salva era curta demais. Se você já arrumou, vá direto ao passo 3.

1. [ ] No site do RetroAchievements, abra as configurações (Settings) → **Keys** e copie a **Web API Key**. Ela tem 32 letras e números e **não é a sua senha**.
2. [ ] No launcher, abra **Conquistas** e escolha **Arrumar minha conta**. Informe o usuário e a chave.
3. [ ] As conquistas aparecem? O total no alto diz em quantos jogos.

Entrar na conta pelo emulador não basta: o launcher precisa da chave.

## 15. Cores no tema claro
- [ ] Ligue o tema claro e passe por **Controles**, **Conquistas** e as outras telas. Dá para ler tudo?
- [ ] Em **Controles**, a **Vibração** mostra **Ligada** ou **Desligada**.

## 16. Consertos de última hora
Entraram depois da 1.8.10, que foi a que você testou.
- [ ] Abra o teclado da tela. O **Espaço** está largo e **Enter · Pronto** cabe na tecla?
- [ ] Quando aparecer **A Steam precisa da sua atenção**, o aviso fica na frente de tudo no launcher. Ele some quando o jogo abre?
- [ ] No tema claro, abra a página de um jogo. Dá para ler todos os textos?
- [ ] No tema escuro, abra um jogo com imagem bem clara e veja também o Início e a Vitrine. O menu do alto, os filtros e as etiquetas aparecem bem?
- [ ] Na página de um jogo do Retrô, veja **Entrar no Google**, **Conectar à nuvem** e as abas de **Mídias**, nos dois temas. Em um jogo do Drive, veja **Desinstalar** com a estante 3D no tema claro. Dá para ler tudo?
