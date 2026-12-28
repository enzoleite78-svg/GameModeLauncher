# Guia das novidades

O que mudou, onde fica e como testar. Ainda **não foi publicado**: a 1.8.1 não tem nada disto. Use o instalador de teste mais novo.

Marque o que deu certo e anote o que estranhar.

## 1. Pausa e fechar o jogo
**O que é:** o menu do botão Home cobre a tela inteira, até a barra do Windows. Fechar o jogo agora faz uma pergunta só. Pode vir uma segunda, se algum programa que o jogo abriu continuar aberto.

**Como testar**
- [ ] Abra um jogo e aperte Home. Não pode sobrar nada do Windows em volta.
- [ ] Salve dentro do jogo e escolha **Fechar jogo**. Confirme uma vez. O jogo fecha e o launcher volta.
- [ ] Faça o mesmo no RetroArch e em um port. Pode levar até uns 15 segundos, para o save terminar de gravar.
- [ ] Se vier a segunda pergunta, leia os nomes antes de confirmar.
- [ ] Abra o jogo de novo e veja se o save está lá.

O que não foi salvo dentro do jogo se perde.

## 2. Teclado, som e tela do Retrô
- [ ] Passe por um campo de texto: o teclado **não** abre. Aperte A nele: abre.
- [ ] Ande pelos jogos: o som está mais grave.
- [ ] No Retrô, o primeiro filtro é **Últimos jogados**, com o mais recente na frente. Quem nunca jogou no Retrô começa no primeiro console e ouve o som dele ao abrir.
- [ ] O texto não passa por cima da caixa.
- [ ] Dá para chegar ao seu perfil pelo controle e abrir.

## 3. Fundo da Biblioteca
**Onde fica:** modo PC → **Biblioteca** → **Fundo**, no alto.

**O que tem:** cores, 10 papéis de parede animados e um vídeo seu, em MP4.

- [ ] Escolha um papel. Ele se mexe e a tela continua lisa?
- [ ] Escolha **Meu vídeo**. O som entra, e a música do launcher espera.
- [ ] Use **Tirar som**. A música volta.
- [ ] Abra um jogo: o vídeo e a música param.
- [ ] Clique em outra janela, com o launcher à vista. O vídeo para e a música do launcher toca.

O vídeo fica onde está. Se você mudar o arquivo de lugar, escolha de novo.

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

Bom saber:
- São duas ligações separadas: a dos saves e a dos jogos. Dá para usar só uma.
- O Google fala do Drive inteiro, mas o launcher só lê e só procura jogos nas pastas que você escolher. Ele não muda nem apaga nada lá.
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
