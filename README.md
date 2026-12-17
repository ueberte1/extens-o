# TEC Concursos — Revisão Espaçada (SM-2)

Extensão do Google Chrome (Manifest V3, zero build step) que monitora passivamente a resolução de questões no **TEC Concursos**, contabiliza estatísticas diárias e por disciplina e gerencia uma fila de revisão espaçada (**algoritmo SM-2**) diretamente no **Chrome Side Panel**.

## Funcionalidades
- **Monitoramento passivo (SPA):** Usa `MutationObserver` com *debounce* e detecção de mudança de URL, sem automatizar cliques nem fazer requisições extras.
- **Deduplicação:** Re-renderizações do DOM na mesma questão não contabilizam o mesmo acerto/erro duas vezes.
- **UI isolada em Shadow DOM:** Os avisos exibidos na página do TEC não herdam nem quebram o CSS do site.
- **Revisão Espaçada (SM-2):** 4 níveis (*Errei*, *Difícil*, *Bom*, *Fácil*) com datas em fuso local (`YYYY-MM-DD`).
- **Chrome Side Panel:**
  - **Revisar Hoje:** Fila vencida ordenada das mais atrasadas primeiro, com prévia de intervalo em cada botão e link direto para a questão.
  - **Todas:** Busca, filtro por status e remoção.
  - **Estatísticas:** Resumo do dia, acumulado geral e ranking de disciplinas pela pior taxa de acerto.
  - **Backup:** Toggle de salvamento automático ao errar, Exportar/Importar JSON com validação de schema e limpeza de dados.
- **Badge automático:** Atualiza via `chrome.alarms` (a cada 60 min), na inicialização e ao salvar dados.

---

## Como carregar no Google Chrome
1. Abra `chrome://extensions` no Chrome.
2. Ative o **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** (*Load unpacked*).
4. Selecione a pasta `tec-srs-extension/`.
5. Clique no ícone da extensão na barra do Chrome para abrir o **Side Panel**.

---

## Como rodar os testes unitários (SM-2)
Requer apenas Node.js instalado (sem `npm install`):

```bash
node tests/srs.test.js
```

---

## Como ajustar seletores no TEC Concursos (`src/selectors.js`)
Todos os seletores CSS e heurísticas de texto estão isolados em `src/selectors.js`, com `const DEBUG = true;` habilitado por padrão para exibir logs no Console (`[TEC-SRS][selectors]` e `[TEC-SRS][content]`).

Se alguma informação não for detectada em uma página específica do TEC:
1. Abra uma questão no TEC Concursos e pressione `F12` para abrir o **DevTools**.
2. Verifique a aba **Console** filtrando por `[TEC-SRS]`.
3. Inspecione os seguintes elementos na página e adicione suas classes/seletores em `SELECTORS` dentro de `src/selectors.js`:
   - **ID da questão (`SELECTORS.questionId`):** Elemento do cabeçalho que mostra o número/ID (ex.: `#2489102`) ou link `a[href*="/questoes/"]`.
   - **Disciplina (`SELECTORS.disciplina`):** Link ou texto da matéria no cabeçalho/breadcrumb da questão.
   - **Assunto (`SELECTORS.assunto`):** Link ou texto do assunto logo abaixo ou ao lado da disciplina.
   - **Feedback de acerto/erro (`SELECTORS.feedbackContainer`, `SELECTORS.acertoSignals`, `SELECTORS.erroSignals`):** Bloco que aparece após clicar em "Responder" (contendo mensagens como *"Você acertou"* ou *"Você errou"*).
4. Após editar `src/selectors.js`, clique no botão **Recarregar** da extensão em `chrome://extensions` e recarregue a aba do TEC.
5. Quando estiver tudo validado, você pode alterar `const DEBUG = false;` em `src/selectors.js` para silenciar os logs.
