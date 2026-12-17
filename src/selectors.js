/**
 * src/selectors.js
 * Todos os seletores CSS, heurísticas de extração e flag DEBUG para o TEC Concursos.
 * Mantenha este arquivo isolado para facilitar ajustes caso o HTML do TEC mude.
 */
(function (root) {
  'use strict';

  const DEBUG = true;

  function log(...args) {
    if (DEBUG) {
      console.log('[TEC-SRS][selectors]', ...args);
    }
  }

  /**
   * Seletores configuráveis com múltiplos fallbacks.
   * Se o TEC alterar classes CSS, basta atualizar estas listas.
   */
  const SELECTORS = {
    // Container principal da questão atual
    questionContainer: [
      '.questao-enunciado',
      '.questao-container',
      '[class*="questao-conteudo"]',
      'article.questao',
      'main'
    ],

    // ID da questão no cabeçalho (ex: "#2489102" ou "Questão 2489102")
    questionId: [
      '.id-questao',
      '.questao-cabecalho-id',
      '[class*="id-questao"]',
      'a[href*="/questoes/"]',
      '.questao-numero'
    ],

    // Disciplina (matéria)
    disciplina: [
      '.questao-cabecalho-materia',
      '.questao-materia',
      '[class*="materia"] a',
      '[class*="disciplina"] a',
      '[class*="materia"]',
      '[class*="disciplina"]',
      '.breadcrumb li:nth-child(1)',
      '.questao-cabecalho-informacoes a:first-of-type'
    ],

    // Assunto / tópico
    assunto: [
      '.questao-cabecalho-assunto',
      '.questao-assunto',
      '[class*="assunto"] a',
      '[class*="assunto"]',
      '.breadcrumb li:nth-child(2)',
      '.questao-cabecalho-informacoes a:nth-of-type(2)'
    ],

    // Bloco de feedback após responder a questão ("Você acertou" / "Você errou" / gabarito)
    feedbackContainer: [
      '.questao-gabarito',
      '.questao-feedback',
      '.questao-resolucao-feedback',
      '.mensagem-gabarito',
      '[class*="gabarito-mensagem"]',
      '[class*="questao-acertou"]',
      '[class*="questao-errou"]',
      '[class*="feedback-acerto"]',
      '[class*="feedback-erro"]',
      '.alert-success',
      '.alert-danger'
    ],

    // Indicadores explícitos de acerto por classe CSS
    acertoSignals: [
      '.questao-acertou',
      '.acertou',
      '.gabarito-correto',
      '[class*="acertou"]',
      '[class*="correto"].questao-feedback'
    ],

    // Indicadores explícitos de erro por classe CSS
    erroSignals: [
      '.questao-errou',
      '.errou',
      '.gabarito-incorreto',
      '.gabarito-errado',
      '[class*="errou"]',
      '[class*="incorreto"].questao-feedback'
    ]
  };

  // Expressões regulares de fallback baseadas no texto visível do feedback
  const TEXT_PATTERNS = {
    acerto: [
      /você\s+acertou/i,
      /parabéns.*acertou/i,
      /resposta\s+correta/i,
      /gabarito\s+correto/i
    ],
    erro: [
      /você\s+errou/i,
      /ops.*errou/i,
      /resposta\s+incorreta/i,
      /resposta\s+errada/i,
      /gabarito\s+incorreto/i
    ]
  };

  /**
   * Retorna o primeiro elemento visível que casar com a lista de seletores.
   */
  function queryFirst(selectors, scope = document) {
    for (const sel of selectors) {
      try {
        const el = scope.querySelector(sel);
        if (el && isVisible(el)) {
          return el;
        }
      } catch (_) {
        // Ignora seletor inválido
      }
    }
    return null;
  }

  /**
   * Verifica se um elemento está visível no layout.
   */
  function isVisible(el) {
    if (!el || !(el instanceof Element)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0;
  }

  /**
   * Limpa espaços extras de um texto.
   */
  function cleanText(text) {
    return (text || '').replace(/\s+/g, ' ').trim();
  }

  /**
   * Extrai o ID numérico da questão a partir da URL ou do DOM.
   */
  function extractQuestionId() {
    // 1. Tenta pela URL: /questoes/2489102 ou ?id=2489102 ou /cadernos/.../questoes/2489102
    const url = window.location.href;
    const urlPatterns = [
      /\/questoes\/(\d+)/i,
      /[?&](?:id|questao|idQuestao)=(\d+)/i,
      /#(\d{5,})/
    ];
    for (const re of urlPatterns) {
      const m = url.match(re);
      if (m && m[1]) {
        return m[1];
      }
    }

    // 2. Tenta pelos seletores no DOM
    for (const sel of SELECTORS.questionId) {
      try {
        const els = document.querySelectorAll(sel);
        for (const el of els) {
          if (!isVisible(el)) continue;
          const href = el.getAttribute && el.getAttribute('href');
          if (href) {
            const hm = href.match(/\/questoes\/(\d+)/i);
            if (hm && hm[1]) return hm[1];
          }
          const txt = cleanText(el.textContent);
          const tm = txt.match(/#?(\d{5,})/);
          if (tm && tm[1]) return tm[1];
        }
      } catch (_) {
        // Ignora
      }
    }

    return null;
  }

  /**
   * Monta a URL direta da questão no TEC Concursos.
   */
  function buildQuestionUrl(id) {
    if (id) {
      return `https://www.tecconcursos.com.br/questoes/${id}`;
    }
    return window.location.href;
  }

  /**
   * Extrai disciplina e assunto do cabeçalho da questão.
   */
  function extractMetadata() {
    const discEl = queryFirst(SELECTORS.disciplina);
    const assEl = queryFirst(SELECTORS.assunto);

    let disciplina = discEl ? cleanText(discEl.textContent) : '';
    let assunto = assEl ? cleanText(assEl.textContent) : '';

    // Limpeza comum (remove separadores como "»", "-", ">")
    disciplina = disciplina.replace(/^[»›>\-\s]+|[»›>\-\s]+$/g, '');
    assunto = assunto.replace(/^[»›>\-\s]+|[»›>\-\s]+$/g, '');

    if (!disciplina) {
      disciplina = 'Sem Disciplina';
    }
    if (!assunto || assunto === disciplina) {
      assunto = 'Geral';
    }

    return { disciplina, assunto };
  }

  /**
   * Detecta se a questão atual já foi respondida e qual foi o resultado ('acerto' | 'erro' | null).
   */
  function extractResult() {
    // 1. Verifica sinais explícitos de classe CSS
    const acertoEl = queryFirst(SELECTORS.acertoSignals);
    if (acertoEl) {
      const txt = cleanText(acertoEl.textContent);
      // Confirma que não é um falso positivo contendo texto de erro
      if (!TEXT_PATTERNS.erro.some((re) => re.test(txt))) {
        return { resultado: 'acerto', source: 'css-signal', element: acertoEl };
      }
    }

    const erroEl = queryFirst(SELECTORS.erroSignals);
    if (erroEl) {
      const txt = cleanText(erroEl.textContent);
      if (!TEXT_PATTERNS.acerto.some((re) => re.test(txt))) {
        return { resultado: 'erro', source: 'css-signal', element: erroEl };
      }
    }

    // 2. Fallback: inspeciona containers de feedback por texto visível
    for (const sel of SELECTORS.feedbackContainer) {
      try {
        const els = document.querySelectorAll(sel);
        for (const el of els) {
          if (!isVisible(el)) continue;
          const txt = cleanText(el.textContent);
          if (!txt) continue;

          if (TEXT_PATTERNS.acerto.some((re) => re.test(txt))) {
            return { resultado: 'acerto', source: `text:${sel}`, element: el };
          }
          if (TEXT_PATTERNS.erro.some((re) => re.test(txt))) {
            return { resultado: 'erro', source: `text:${sel}`, element: el };
          }
        }
      } catch (_) {
        // Ignora
      }
    }

    return null;
  }

  /**
   * Snapshot completo da questão atualmente visível na tela.
   * Retorna null se não houver questão identificada ou se ainda não foi respondida.
   */
  function detectAnsweredQuestion() {
    const resultInfo = extractResult();
    if (!resultInfo) {
      return null;
    }

    const id = extractQuestionId();
    if (!id) {
      log('Resultado detectado, mas ID da questão não foi encontrado.', resultInfo);
      return null;
    }

    const { disciplina, assunto } = extractMetadata();
    const url = buildQuestionUrl(id);

    const payload = {
      id,
      url,
      disciplina,
      assunto,
      resultado: resultInfo.resultado,
      _debugSource: resultInfo.source
    };

    log('Questão respondida detectada:', payload);
    return payload;
  }

  root.TecSRS = root.TecSRS || {};
  root.TecSRS.Selectors = {
    DEBUG,
    SELECTORS,
    TEXT_PATTERNS,
    log,
    extractQuestionId,
    extractMetadata,
    extractResult,
    detectAnsweredQuestion
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
