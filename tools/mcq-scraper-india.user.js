// ==UserScript==
// @name         MCQ Scraper (India Free & Paid Exam Portals) — Multi-Page Accumulator
// @namespace    http://tampermonkey.net/*
// @author       augurer
// @version      1.5.1
// @license      GNU AGPLv3
// @description  Accumulate questions safely. Dynamically splits single block paragraph options on GKToday into standalone elements.
// @match        *://*/*
// @grant        GM_registerMenuCommand
// @grant        GM_setValue
// @grant        GM_getValue
// @icon         https://greasyfork.org/rails/active_storage/blobs/redirect/eyJfcmFpbHMiOnsiZGF0YSI6MzAwMTA4LCJwdXIiOiJibG9iX2lkIn19--605f4e8cf982d315f23ba58b18944579b2458e08/Stylized%20inbox%20tray%20with%20bold%20letters%20app%20icon..png?locale=en
// ==/UserScript==

(function () {
  'use strict';

  // ── ⛔ EXCLUDE/BLOCK SITE STORAGE SYSTEM ───────────────────────────────────
  // ── 🇮🇳 INDIAN MCQ WEBSITE FILTER (FREE + PAID EXAM PORTALS) ─────────────
  const CURRENT_HOST = location.hostname.replace(/^www\./i, '').toLowerCase();
  const INDIAN_MCQ_DOMAINS = [
    'indiabix.com', 'gktoday.in', 'gkseries.com', 'examveda.com', 'gk-hindi.in', 'gkindia.com',
    'sanfoundry.com', 'geeksforgeeks.org', 'javatpoint.com', 'tpointtech.com', 'mcqquestions.net',
    'toppr.com', 'doubtnut.com', 'vedantu.com', 'byjus.com', 'meritnation.com', 'learncbse.in',
    'jagranjosh.com', 'fresherslive.com', 'sawaal.com', 'careerride.com', 'testbook.com',
    'oliveboard.in', 'gradeup.co', 'byjusexamprep.com', 'adda247.com', 'practicemock.com',
    'ixambee.com', 'affairscloud.com', 'bankersadda.com', 'sscadda.com', 'cracku.in', '2iim.com',
    'hitbullseye.com', 'careerlauncher.com', 'time4education.com', 'prepp.in', 'embibe.com',
    'pw.live', 'physicswallah.live', 'unacademy.com', 'drishtiias.com', 'visionias.in',
    'insightsonindia.com', 'iasbaba.com', 'clearias.com', 'forumias.com', 'nextias.com',
    'vajiramandravi.com', 'shankariasacademy.com', 'studyiq.com', 'khanglobalstudies.com',
    'rojgarwithankit.com', 'utkarsh.com', 'exampur.com', 'wifistudy.com', 'guidely.in',
    'smartkeeda.com', 'qmaths.in', 'ssccglpinnacle.com', 'tcyonline.com', 'edugorilla.com',
    'youth4work.com', 'mockers.in', 'selfstudys.com'
  ];
  const isIndianDomain = /\.(in|co\.in|org\.in|edu\.in|ac\.in|gov\.in|nic\.in)$/i.test(CURRENT_HOST) ||
    INDIAN_MCQ_DOMAINS.some(d => CURRENT_HOST === d || CURRENT_HOST.endsWith('.' + d));
  if (!isIndianDomain) return;

  const EXCLUDE_KEY = 'mcq_scraper_excluded_sites_v6';
  const INJECTED_SITES_KEY = 'mcq_scraper_injected_database_v7';

  let blockedSites = [];
  try { blockedSites = JSON.parse(localStorage.getItem(EXCLUDE_KEY)) || []; } catch(e) { blockedSites = []; }
  if (Array.isArray(blockedSites) && blockedSites.includes(CURRENT_HOST)) return;

  let injectedDatabase = {};
  try { injectedDatabase = JSON.parse(localStorage.getItem(INJECTED_SITES_KEY)) || {}; } catch(e) { injectedDatabase = {}; }

  // ── 🧠 INTELLIGENT ADAPTIVE PATTERN DETECTOR ───────────────────────────────
  function detectMCQPatternsOnPage() {
    // If the user manually injected custom CSS overrides here, trust the intent and activate
    if (injectedDatabase[CURRENT_HOST]) return true;

    const pageText = document.body.innerText || "";

    // 1. Sequential Option Verification (Checks for clusters like A AND B/C to verify a true layout)
    const hasEnglishSequence = (
        (/[A-B]\s*[.)-]\s+[A-Za-z0-9]/i.test(pageText) && /[C-D]\s*[.)-]\s+[A-Za-z0-9]/i.test(pageText)) ||
        (/\([A-B]\)/i.test(pageText) && /\([C-D]\)/i.test(pageText)) ||
        (/Option\s+[A-B]/i.test(pageText) && /Option\s+[C-D]/i.test(pageText)) ||
        (/\[A\]|\[B\]/i.test(pageText) && /\[C\]|\[D\]/i.test(pageText)) // Fix for GKToday text blocks
    );

    const hasHindiSequence = (
        (/[क-ख]\s*[.)-]/i.test(pageText) && /[ग-घ]\s*[.)-]/i.test(pageText)) ||
        (/\([क-ख]\)/i.test(pageText) && /\([ग-घ]\)/i.test(pageText)) ||
        (/उत्तर\s*:/i.test(pageText) && /[क-घ]\s*[.)-]/i.test(pageText))
    );

    // 2. Structural Quiz Component Verification (Evaluates forms and class layouts)
    const radioButtons = document.querySelectorAll('input[type="radio"]');
    const uniqueGroups = new Set(Array.from(radioButtons).map(r => r.name).filter(Boolean));

    // True quizzes have grouped radio buttons (at least 1 question cluster with 4 options total)
    const hasInteractiveQuiz = uniqueGroups.size >= 1 && radioButtons.length >= 4;

    // Hard target checks for recognized systemic site selectors
    const hasKnownVendorSelectors = document.querySelectorAll(
        '.wp_quiz_question, .bix-td-qtxt, .question-wrapper, .question-main, .mcq-question, .option-Text, .bix-td-option-val'
    ).length >= 2;

    // Must satisfy at least one comprehensive evaluation block to mount the interface
    return hasEnglishSequence || hasHindiSequence || hasInteractiveQuiz || hasKnownVendorSelectors;
  }

  // Retry once after 2s for paid/SPA test portals that hydrate quiz DOM late
  if (!detectMCQPatternsOnPage()) {
    setTimeout(() => {
      if (detectMCQPatternsOnPage() && !document.getElementById('mcq-scraper-panel')) {
        if (typeof GM_registerMenuCommand === 'function') {
          GM_registerMenuCommand('Open MCQ Scraper (Delayed Quiz Detected)', () => {
            if (typeof handlePageCollection === 'function') handlePageCollection();
          });
        }
      }
    }, 2000);
    return;
  }

  // State
  let collected = [];
  let genericSel = { question: '', option: '', answer: '', explanation: '' };
  let pickTarget = null;

  // Site type detection
  function isIndiaBix() { return location.hostname.includes('indiabix.com'); }
  function isGKToday() { return location.hostname.includes('gktoday.in'); }
  function isGKSeries() { return location.hostname.includes('gkseries.com'); }
  function isExamVeda() { return location.hostname.includes('examveda.com'); }
  function isGKBlaster() { return location.hostname.includes('gk-hindi.in'); }
  function isGKIndia() { return location.hostname.includes('gkindia.com'); }
  function isInjectedSite() { return !!injectedDatabase[CURRENT_HOST]; }

  function probe(selectors) {
    for (const sel of selectors) {
      try {
        const els = document.querySelectorAll(sel);
        if (els.length > 0) return { sel, els: [...els] };
      } catch (_) {}
    }
    return null;
  }

  // ── Core Wrapper ─────────────────────────────────────────────────────────────
  function handlePageCollection() {
    let n = 0;
    if (isIndiaBix()) n = collectIndiaBix();
    else if (isGKToday()) n = collectGKTodayUpdated();
    else if (isGKSeries()) n = collectGKSeries();
    else if (isExamVeda()) n = collectExamVeda();
    else if (isGKBlaster()) n = collectGKBlaster();
    else if (isGKIndia()) n = collectGKIndia();
    else if (isInjectedSite()) n = collectInjectedSite();
    else n = collectUniversally();

    sessionStorage.setItem('mcq_collected', JSON.stringify(collected));
    updateCount();
    setStatus(`✓ Added ${n} new questions!`, '#a6e3a1');
  }

  // ── 👑 REWRITTEN GKTODAY STRING PARSER (SPLITTER ENGINE) ───────────────────
  function collectGKTodayUpdated() {
    let added = 0;
    const questionBlocks = document.querySelectorAll('.wp_quiz_question, [class*="wp_quiz_question"]');

    questionBlocks.forEach((qEl) => {
      let rawText = qEl.textContent.trim();

      if (/^\s*[\[\(]?\s*[A-E]\s*[\]\)]/i.test(rawText) || /^\s*[A-E]\s*[.\-)]/i.test(rawText)) {
        return;
      }

      const question = cleanPrefixes(rawText);
      if (!question || collected.some(item => item.question === question)) return;

      let optionsBlockString = "";
      let rawAnswerBlock = "";
      let explanation = "";

      let nextNode = qEl.nextElementSibling;
      for (let k = 0; k < 5 && nextNode; k++) {
        let nodeText = nextNode.textContent.trim();

        if (/\[A\]|\[B\]|\(A\)|\(B\)/i.test(nodeText) && !nodeText.toLowerCase().includes("notes:")) {
          optionsBlockString = nodeText;
        }
        if (nextNode.classList.contains('wp_basic_quiz_answer') || nextNode.className.includes('quiz_answer') || nextNode.classList.contains('correct_answer')) {
          rawAnswerBlock = nodeText;
        }
        if (nextNode.classList.contains('wp_quiz_explanation') || nextNode.className.includes('explanation')) {
          explanation = cleanPrefixes(nodeText);
        }
        nextNode = nextNode.nextElementSibling;
      }

      let parsedOptions = [];
      if (optionsBlockString) {
        let matches = optionsBlockString.match(/[\[\(]?[A-E][\]\)]?[^\[\(]+/gi);
        if (matches) {
          parsedOptions = matches.map(opt => {
            return opt.replace(/^[\[\(]?[A-E][\]\)?.\s*-]*/i, '').trim();
          }).filter(t => t !== "");
        }
      }

      let answerText = "";
      let answerMatch = rawAnswerBlock.match(/[A-E]\s*\[(.*?)\]/i);
      if (answerMatch) {
        answerText = answerMatch[1].trim();
      } else {
        answerText = rawAnswerBlock.replace(/^[A-D]\s*[.)-]\s*/i, '').replace(/^(Correct\s*Answer|Answer|Ans)\s*[:.-]\s*/i, '').trim();
      }

      if (rawAnswerBlock.toLowerCase().includes("notes:") && !explanation) {
        let parts = rawAnswerBlock.split(/notes\s*:/i);
        if (parts.length > 1) explanation = parts[1].trim();
      }

      collected.push({
        question,
        answer: answerText || 'View Solution',
        options: parsedOptions,
        explanation: explanation || 'GKToday Overhaul'
      });
      added++;
    });

    return added;
  }

  // ── Rest of Coded Scrapers (Kept totally safe and untouched) ──
  function collectIndiaBix() {
    const q = probe(['.bix-td-qtxt', '.qtxt', 'td.qtxt']); const opt = probe(['.bix-td-option-val', '.option-val', 'td.bix-op-txt']); const ans = probe(['input.jq-hdnakq', 'input[class*="hdnakq"]']); const exp = probe(['.bix-ans-description', '.ans-description', 'div.bix-div-ans p']); if (!q) return 0; let added = 0;
    q.els.forEach((qEl, i) => {
      const question = cleanPrefixes(qEl.textContent); if (!question || collected.some(item => item.question === question)) return;
      let node = qEl.parentElement; let container = null; for (let d = 0; d < 8 && node; d++) { if (opt && node.querySelector(opt.sel)) { container = node; break; } node = node.parentNode; }
      let options = []; if (container && opt) { options = [...container.querySelectorAll(opt.sel)].map(el => cleanPrefixes(el.textContent)); }
      const answerLetter = ans && ans.els[i] ? ans.els[i].value.trim().toUpperCase() : ''; const answerIdx = answerLetter.charCodeAt(0) - 65;
      const answerText = (options.length > 0 && answerIdx >= 0 && options[answerIdx]) ? options[answerIdx] : answerLetter;
      const explanation = exp && exp.els[i] ? cleanPrefixes(exp.els[i].textContent) : ''; collected.push({ question, answer: answerText, options, explanation }); added++;
    }); return added;
  }
  function collectGKSeries() {
    const mcqBlocks = document.querySelectorAll('.question-wrapper, .mcq, .question-block'); let added = 0;
    if (mcqBlocks.length > 0) {
      mcqBlocks.forEach((block) => {
        const qEl = block.querySelector('.question, .mcq-question, h2, p'); if (!qEl) return; const question = cleanPrefixes(qEl.textContent); if (!question || collected.some(item => item.question === question)) return;
        let options = [...block.querySelectorAll('.option, .mcq-option, li, label')].map(el => cleanPrefixes(el.textContent));
        const ansEl = block.querySelector('.answer, .correct-answer, .solution, .collapse'); let answerText = ansEl ? cleanPrefixes(ansEl.textContent) : '';
        const expEl = block.querySelector('.explanation, .solution-text, .collapse p'); let explanation = expEl ? cleanPrefixes(expEl.textContent) : '';
        options = options.map(opt => opt.replace(/^[A-D\d]\s*[.)-]\s*/i, '').trim()); answerText = answerText.replace(/^[A-D\d]\s*[.)-]\s*/i, '').replace(/^Answer\s*:\s*/i, '').replace(/^Option\s*/i, '').trim();
        if (answerText.length === 1 && /^[A-D]$/i.test(answerText)) { const idx = answerText.toUpperCase().charCodeAt(0) - 65; if (options[idx]) answerText = options[idx]; }
        collected.push({ question, answer: answerText, options, explanation }); added++;
      });
    } return added;
  }
  function collectExamVeda() {
    const blocks = document.querySelectorAll('.question-main, article.question'); let added = 0;
    if (blocks.length > 0) {
      blocks.forEach((block) => {
        const qEl = block.querySelector('.question-text, h2, p'); if (!qEl) return; const question = cleanPrefixes(qEl.textContent); if (!question || collected.some(item => item.question === question)) return;
        let optionEls = [...block.querySelectorAll('.option-Text, label, li')].filter(el => !el.closest('.answer_container'));
        let rawOptions = optionEls.map(el => el.textContent.trim().replace(/^[A-E]\s*[.)-]\s*/i, '').trim()).filter(t => t !== "");
        const ansEl = block.querySelector('.answer_container strong, .answer_container b, .answer_container .correct-answer, .answer_container'); let answerText = '';
        if (ansEl) { let fullAnsText = ansEl.textContent.trim(); let match = fullAnsText.match(/Option\s*([A-E])/i) || fullAnsText.match(/Answer\s*:\s*([A-E])/i) || fullAnsText.match(/\b([A-E])\b/); answerText = match ? match[1].toUpperCase() : fullAnsText.replace(/^(Answer|Ans|Correct|Option)\s*[:.-]\s*/i, '').trim(); }
        if (answerText.length === 1 && /^[A-E]$/i.test(answerText)) { const idx = answerText.toUpperCase().charCodeAt(0) - 65; let fallbackBlock = [...block.querySelectorAll('.option-Text, label, li')].filter(el => !el.closest('.answer_container')); if (fallbackBlock[idx]) answerText = fallbackBlock[idx].textContent.replace(/^[A-E]\s*[.)-]\s*/i, '').trim(); }
        const expEl = block.querySelector('.explanation-text, .answer_container p'); let explanation = expEl ? cleanPrefixes(expEl.textContent) : '';
        collected.push({ question, answer: answerText, options: rawOptions, explanation }); added++;
      });
    } return added;
  }
  function collectGKBlaster() {
    let added = 0; const qEls = document.querySelectorAll('p, div.text, .entry-content p'); let activeQuestion = null; let activeOptions = [];
    qEls.forEach((el) => {
      let text = el.textContent.trim(); if (!text) return;
      if (/^(Q|प्र|प्रश्न|\d+)[.\d]*\s*[-.)]/i.test(text) || text.endsWith('?') || text.endsWith('हैं?')) {
        if (activeQuestion && activeOptions.length > 0 && !collected.some(item => item.question === activeQuestion)) { collected.push({ question: activeQuestion, answer: activeOptions[0] || 'None', options: activeOptions, explanation: 'GK Blaster Language Pool' }); added++; }
        activeQuestion = cleanPrefixes(text); activeOptions = [];
      } else if (activeQuestion && (/^[A-Dक-घ]\s*[-.)]/i.test(text) || /^\([A-Dक-घ]\)/i.test(text))) { activeOptions.push(text.replace(/^[A-Dक-घ]\s*[-.)]/i, '').replace(/^\([A-Dक-घ]\)/, '').trim()); }
      else if (activeQuestion && (text.startsWith('उत्तर') || text.startsWith('Ans') || text.startsWith('Answer'))) {
        let answerText = text.replace(/^(उत्तर|Ans|Answer)\s*[:.-]\s*/i, '').trim(); if (answerText.length === 1 && /^[A-D]$/i.test(answerText)) { let idx = answerText.toUpperCase().charCodeAt(0) - 65; if (activeOptions[idx]) answerText = activeOptions[idx]; }
        if (!collected.some(item => item.question === activeQuestion)) { collected.push({ question: activeQuestion, answer: answerText, options: activeOptions, explanation: 'GK Blaster Language Pool' }); added++; }
        activeQuestion = null; activeOptions = [];
      }
    }); return added;
  }
  function collectGKIndia() {
    const blocks = document.querySelectorAll('.post, .entry, .card-body, div[id*="post"], div[class*="question"]'); let added = 0;
    const entries = document.querySelectorAll('p, div.entry-content p, li, h2'); let activeQ = null; let activeOpts = []; let activeAns = ''; let activeExp = '';
    entries.forEach((el) => {
      if (el.closest('#mcq-panel') || el.closest('#mcq-min-btn')) return;
      let text = el.textContent.trim(); if (!text) return;
      if (/^(Q|Question|\d+)[.\d]*\s*[-.)]/i.test(text) || text.endsWith('?') || text.endsWith('हैं?')) {
        if (activeQ && activeOpts.length > 0 && !collected.some(item => item.question === activeQ)) { collected.push({ question: activeQ, answer: activeAns || activeOpts[0], options: activeOpts, explanation: activeExp || 'GKIndia Pool' }); added++; }
        activeQ = cleanPrefixes(text); activeOpts = []; activeAns = ''; activeExp = '';
      } else if (activeQ && (/^[A-E]\s*[-.)]/i.test(text) || /^\([A-E]\)/i.test(text) || el.tagName === 'LI')) { let cleanOpt = text.replace(/^[A-E]\s*[-.)]/i, '').replace(/^\([A-E]\)/, '').trim(); if (cleanOpt && !activeOpts.includes(cleanOpt)) activeOpts.push(cleanOpt); }
      else if (activeQ && (/^(Answer|Ans|Correct|Solution)\s*[:.-]/i.test(text))) {
        let cleanText = text.replace(/^(Answer|Ans|Correct|Solution|Explanation)\s*[:.-]\s*/i, '').replace(/^Option\s*/i, '').trim(); if (cleanText.length === 1 && /^[A-E]$/i.test(cleanText)) { let idx = cleanText.toUpperCase().charCodeAt(0) - 65; if (activeOpts[idx]) cleanText = activeOpts[idx]; }
        if (text.toLowerCase().includes('explanation')) activeExp = cleanText; else activeAns = cleanText;
      }
    });
    if (added === 0 && blocks.length > 0) {
      blocks.forEach((block) => {
        const qEl = block.querySelector('h2, p, strong, [class*="question"]'); if (!qEl) return; const question = cleanPrefixes(qEl.textContent); if (!question || collected.some(item => item.question === question)) return;
        let options = [...block.querySelectorAll('li, label, [class*="option"]')].map(el => cleanPrefixes(el.textContent)); options = options.map(opt => opt.replace(/^[A-E]\s*[.)-]\s*/i, '').trim());
        const ansEl = block.querySelector('.answer, .correct, [class*="answer"]'); let answerText = ansEl ? cleanPrefixes(ansEl.textContent) : ''; answerText = answerText.replace(/^[A-E]\s*[.)-]\s*/i, '').replace(/^Answer\s*:\s*/i, '').trim();
        collected.push({ question, answer: answerText, options, explanation: 'GKIndia Segment' }); added++;
      });
    } return added;
  }
  function collectInjectedSite() {
    const config = injectedDatabase[CURRENT_HOST]; if (!config || !config.question || !config.option) return 0; const qEls = [...document.querySelectorAll(config.question)]; let added = 0;
    qEls.forEach((qEl) => {
      const question = cleanPrefixes(qEl.textContent); if (!question || collected.some(item => item.question === question)) return;
      let node = qEl.parentElement; let container = null; for (let d = 0; d < 8 && node; d++) { if (node.querySelector(config.option)) { container = node; break; } node = node.parentNode; }
      let options = [], answerText = '', explanation = '';
      if (container) {
        options = [...container.querySelectorAll(config.option)].map(el => cleanPrefixes(el.textContent));
        if (config.answer) answerText = cleanPrefixes((container.querySelector(config.answer) || {}).textContent || '');
        if (config.explanation) explanation = cleanPrefixes((container.querySelector(config.explanation) || {}).textContent || '');
      }
      if (answerText.length === 1 && /^[A-E]$/i.test(answerText)) { const idx = answerText.toUpperCase().charCodeAt(0) - 65; if (options[idx]) answerText = options[idx]; }
      collected.push({ question, answer: answerText || (options[0] || ''), options, explanation: explanation || 'Injected AI Route' }); added++;
    }); return added;
  }
  function collectUniversally() {
    let added = 0; const allElements = document.querySelectorAll('p, div, li, h2, h3, td, .question, .option'); let currentQuestion = null; let currentOptions = []; let currentAnswer = ''; let currentExplanation = '';
    allElements.forEach((el) => {
      if (el.closest('#mcq-panel') || el.closest('#mcq-min-btn') || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
      let text = el.textContent.trim(); if (!text || text.length > 600) return; const isQuestion = /^(Q|प्र|प्रश्न|\d+)[.\d]*\s*[-.)]/i.test(text) || text.endsWith('?') || text.endsWith('हैं?');
      if (isQuestion) {
        if (currentQuestion && currentOptions.length > 0 && !collected.some(item => item.question === currentQuestion)) { collected.push({ question: currentQuestion, answer: currentAnswer || currentOptions[0], options: currentOptions, explanation: currentExplanation || 'Universal Pool' }); added++; }
        currentQuestion = cleanPrefixes(text); currentOptions = []; currentAnswer = ''; currentExplanation = '';
      } else if (currentQuestion && (/^[A-Eक-घ\d]\s*[-.)]/i.test(text) || /^\([A-Eक-घ\d]\)/i.test(text) || el.classList.contains('option') || el.tagName === 'LI')) {
        let cleanOpt = text.replace(/^[A-Eक-घ\d]\s*[-.)]/i, '').replace(/^\([A-Eक-घ\d]\)/, '').trim(); if (cleanOpt && !currentOptions.includes(cleanOpt) && currentOptions.length < 7) currentOptions.push(cleanOpt);
      } else if (currentQuestion && (/^(Answer|Ans|Correct|उत्तर|स्पष्टीकरण)\s*[:.-]/i.test(text) || el.classList.contains('answer') || el.classList.contains('solution'))) {
        let cleanAnsText = text.replace(/^(Answer|Ans|Correct|Correct Answer|उत्तर|Explanation)\s*[:.-]\s*/i, '').replace(/^Option\s*/i, '').trim(); if (cleanAnsText.length === 1 && /^[A-E]$/i.test(cleanAnsText)) { let idx = cleanAnsText.toUpperCase().charCodeAt(0) - 65; if (currentOptions[idx]) cleanAnsText = currentOptions[idx]; }
        if (text.startsWith('Explanation') || text.startsWith('स्पष्टीकरण')) currentExplanation = cleanAnsText; else currentAnswer = cleanAnsText;
      }
    });
    if (currentQuestion && currentOptions.length > 0 && !collected.some(item => item.question === currentQuestion)) { collected.push({ question: currentQuestion, answer: currentAnswer || currentOptions[0], options: currentOptions, explanation: currentExplanation || 'Universal Pool' }); added++; }
    if (added === 0) return collectGenericFallback(); return added;
  }
  function collectGenericFallback() {
    const { question: qSel, option: optSel, answer: ansSel, explanation: expSel } = genericSel; if (!qSel || !optSel) return 0; const qEls = [...document.querySelectorAll(qSel)]; let added = 0;
    qEls.forEach((qEl) => {
      const question = cleanPrefixes(qEl.textContent); if (!question || collected.some(item => item.question === question)) return;
      let node = qEl.parentElement; let container = null; for (let d = 0; d < 8 && node; d++) { if (node.querySelector(optSel)) { container = node; break; } node = node.parentNode; }
      let options = [], answerText = '', explanation = ''; if (container) { options = [...container.querySelectorAll(optSel)].map(el => cleanPrefixes(el.textContent)); answerText = ansSel ? cleanPrefixes((container.querySelector(ansSel) || {}).textContent || '') : ''; explanation = expSel ? cleanPrefixes((container.querySelector(expSel) || {}).textContent || '') : ''; }
      collected.push({ question, answer: answerText, options, explanation }); added++;
    }); return added;
  }

  // ── 🔍 AUTO-ANALYZER CORE ──────────────────────────────────────────────────
  function runAutoSiteAnalysis() {
    setStatus("Analyzing structure...", "#fab387");
    const qCandidate = ['.question', '[class*="question-text"]', '[id*="question"]', 'h3.query', '.mcq-q']; const optCandidate = ['.option', '.mcq-option', 'label.choice', 'li.option', '.bix-td-option-val']; const ansCandidate = ['.answer', '.solution', '.correct-answer', '.answer_container', '.collapse']; const expCandidate = ['.explanation', '.solution-text', '.ans-description']; let foundQ = '', foundOpt = '', foundAns = '', foundExp = '';
    qCandidate.forEach(sel => { if(document.querySelector(sel)) foundQ = sel; }); optCandidate.forEach(sel => { if(document.querySelector(sel)) foundOpt = sel; }); ansCandidate.forEach(sel => { if(document.querySelector(sel)) foundAns = sel; }); expCandidate.forEach(sel => { if(document.querySelector(sel)) foundExp = sel; });
    if (!foundQ) foundQ = document.querySelector('h3') ? 'h3' : 'p'; if (!foundOpt) foundOpt = document.querySelector('li') ? 'li' : 'label'; openInjectionPopup(foundQ, foundOpt, foundAns, foundExp);
  }

  function openInjectionPopup(q, opt, ans, exp) {
    if (document.getElementById('mcq-popup-overlay')) return;
    const overlay = document.createElement('div'); overlay.id = 'mcq-popup-overlay';
    overlay.innerHTML = `<div id="mcq-popup-box"><h3>⚙️ Inject Custom Site Selectors</h3><div class="popup-field"><label>Question Selector:</label><input type="text" id="pop-q" value="${q}"></div><div class="popup-field"><label>Option Selector:</label><input type="text" id="pop-opt" value="${opt}"></div><div class="popup-field"><label>Answer Box (Optional):</label><input type="text" id="pop-ans" value="${ans}"></div><div class="popup-field"><label>Explanation (Optional):</label><input type="text" id="pop-exp" value="${exp}"></div><div class="popup-actions"><button id="pop-save" class="pop-btn save">Inject & Save</button><button id="pop-close" class="pop-btn cancel">Cancel</button></div></div>`;
    const popupStyle = document.createElement('style'); popupStyle.id = 'mcq-popup-styles'; popupStyle.textContent = `#mcq-popup-overlay{position:fixed;inset:0;background:rgba(17,17,27,0.7);backdrop-filter:blur(4px);z-index:2147483647;display:flex;align-items:center;justify-content:center;font-family:monospace;color:#cdd6f4;}#mcq-popup-box{background:#1e1e2e;padding:20px;border-radius:12px;border:1px solid #45475a;width:310px;}.popup-field{display:flex;flex-direction:column;gap:4px;margin-bottom:10px;}.popup-field label{font-size:11px;color:#cba6f7;}.popup-field input{background:#313244;border:1px solid #45475a;border-radius:6px;padding:6px 8px;color:#cdd6f4;font-family:inherit;font-size:12px;}.popup-actions{display:flex;gap:8px;margin-top:14px;}.pop-btn{flex:1;padding:8px;border:none;border-radius:6px;font-weight:bold;cursor:pointer;font-family:inherit;font-size:12px;}.pop-btn.save{background:#a6e3a1;color:#11111b;}.pop-btn.cancel{background:#313244;color:#cdd6f4;border:1px solid #45475a;}`;
    document.head.appendChild(popupStyle); document.body.appendChild(overlay);
    document.getElementById('pop-save').onclick = () => {
      const finalConfig = { question: document.getElementById('pop-q').value.trim(), option: document.getElementById('pop-opt').value.trim(), answer: document.getElementById('pop-ans').value.trim(), explanation: document.getElementById('pop-exp').value.trim() }; if (!finalConfig.question || !finalConfig.option) { alert("Fields can't be empty!"); return; }
      injectedDatabase[CURRENT_HOST] = finalConfig; localStorage.setItem(INJECTED_SITES_KEY, JSON.stringify(injectedDatabase)); location.reload();
    };
    document.getElementById('pop-close').onclick = () => { overlay.remove(); popupStyle.remove(); setStatus("Ready."); };
  }

  window.addEventListener('keydown', e => { if (e.altKey && e.shiftKey && e.key.toUpperCase() === 'A') { e.preventDefault(); runAutoSiteAnalysis(); } });

  // Format Helpers
  function startPicking(field) {
    pickTarget = field; document.getElementById('mcq-panel').classList.add('mcq-picking'); setStatus(`Click a "${field}" element…`, '#b45309');
    function onHover(e) { if (e.target.closest('#mcq-panel') || e.target.closest('#mcq-min-btn')) return; document.querySelectorAll('.mcq-hl').forEach(el => el.classList.remove('mcq-hl')); e.target.classList.add('mcq-hl'); e.stopPropagation(); }
    document.addEventListener('mouseover', onHover, true);
    document.addEventListener('click', function onClick(e) {
      if (e.target.closest('#mcq-panel') || e.target.closest('#mcq-min-btn')) return; e.preventDefault(); e.stopPropagation();
      let sel = e.target.id ? '#' + CSS.escape(e.target.id) : e.target.tagName.toLowerCase(); if (!e.target.id && e.target.classList.length) sel += '.' + e.target.classList[0];
      genericSel[field] = sel; const display = document.getElementById(`mcq-sel-${field}`); if (display) display.textContent = sel;
      document.querySelectorAll('.mcq-hl').forEach(el => el.classList.remove('mcq-hl')); document.getElementById('mcq-panel').classList.remove('mcq-picking');
      document.removeEventListener('mouseover', onHover, true); document.removeEventListener('click', onClick, true); setStatus(`✓ Registered ${field}`);
      sessionStorage.setItem('mcq_generic_selectors', JSON.stringify(genericSel));
    }, true);
  }

  function prepareText(text) { if (!text) return ''; let val = String(text).replace(/[\r\n\t\v\f\u00A0\u1680\u180E\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]/g, ' ').replace(/\s+/g, ' ').replace(/"/g, '').replace(/;/g, ' - ').replace(/\|/g, ' - '); return val.trim(); }
  function cleanPrefixes(text) { if (!text) return ''; let val = text.replace(/[\r\n\t\v\f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(Q|Question|प्र|प्रश्न)?\s*\d+\s*[.\-)]\s*/i, ''); return val.replace(/^\s*Answer\s*:\s*/i, '').trim(); }
  function setStatus(msg, color = '#047857') { const el = document.getElementById('mcq-status'); if (el) { el.textContent = msg; el.style.color = color; } }
  function updateCount() { const el = document.getElementById('mcq-count'); const elMin = document.getElementById('mcq-count-min'); if (el) el.textContent = collected.length; if (elMin) elMin.textContent = collected.length; }

  function downloadCSV() {
    if (!collected.length) { setStatus('Nothing collected yet!', '#dc2626'); return; }
    let csvContent = "Question; Correct Answer | Option 1 | Option 2 | Option 3| Explanation\n";
    collected.forEach(({ question, answer, options, explanation }) => {
      const cleanQuestion = prepareText(question); const cleanAnswer = prepareText(answer); const cleanExplanation = prepareText(explanation);
      let wrongOptions = options.map(opt => prepareText(opt)).filter(opt => opt.toLowerCase() !== cleanAnswer.toLowerCase() && opt !== '');
      while (wrongOptions.length < 3) wrongOptions.push(`Wrong Option ${wrongOptions.length + 1}`); wrongOptions = wrongOptions.slice(0, 3);
      csvContent += `${cleanQuestion}; ${cleanAnswer} | ${wrongOptions.join(' | ')} | ${cleanExplanation}\n`;
    });
    const blob = new Blob([csvContent], { type: 'text/plain;charset=utf-8;' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `mcq-master-sync-${Date.now()}.csv`; a.click(); URL.revokeObjectURL(url);
  }

  // UI Assembly (Modern Card UI/UX)
  function buildUI() {
    const isIb = isIndiaBix(); const isGk = isGKToday(); const isGs = isGKSeries(); const isEv = isExamVeda(); const isGkB = isGKBlaster(); const isGi = isGKIndia(); const isInjected = isInjectedSite();
    const isAutoMode = (isIb || isGk || isGs || isEv || isGkB || isGi || isInjected);
    const modeLabel = isIb ? 'IndiaBix' : isGk ? 'GKToday' : isGs ? 'GKSeries' : isEv ? 'ExamVeda' : isGkB ? 'GK-Hindi' : isGi ? 'GKIndia' : isInjected ? 'Custom Site' : 'Auto Detect';

    const panel = document.createElement('div'); panel.id = 'mcq-panel';
    panel.innerHTML = `
      <div id="mcq-header">
        <div class="mcq-brand">
          <span class="mcq-title">MCQ Collector</span>
          <span class="mcq-mode-tag">${modeLabel}</span>
        </div>
        <div class="mcq-head-actions">
          <button id="mcq-exclude-btn" class="mcq-icon-btn mcq-danger-icon" title="Disable on this site" style="display: ${isAutoMode && !isInjected ? 'none' : 'inline-flex'};">Block</button>
          <button id="mcq-toggle" class="mcq-icon-btn" title="Minimize">—</button>
        </div>
      </div>
      <div id="mcq-body">
        <div id="mcq-status" class="mcq-status-bar">Ready to collect from ${CURRENT_HOST}</div>
        <div class="mcq-primary-stack">
          <button class="mcqb mcqb-primary" id="mcq-btn-collect">Collect This Page</button>
          <button class="mcqb mcqb-secondary" id="mcq-btn-analyze" style="display:${isAutoMode ? 'none' : 'block'};">Auto-Detect Selectors</button>
        </div>
        <div id="mcq-manual-wrap" style="display:${isAutoMode ? 'none' : 'block'}">
          <div id="mcq-manual-header">Custom Element Picker</div>
          <div id="mcq-generic">${['question','option','answer','explanation'].map(f => `<div class="mcq-pick-row"><span class="mcq-field-label">${f}</span><code id="mcq-sel-${f}" class="mcq-sel-val">—</code><button class="mcqb mcqb-pick-btn mcq-pick" data-field="${f}">Pick</button></div>`).join('')}</div>
        </div>
        <div class="mcq-footer-card">
          <div class="mcq-stash-meta">
            <span class="mcq-stash-label">Stashed Across Pages</span>
            <span class="mcq-stash-num"><b id="mcq-count">0</b> Qs</span>
          </div>
          <div class="mcq-footer-btns">
            <button class="mcqb mcqb-clear" id="mcq-btn-clear">Clear</button>
            <button class="mcqb mcqb-export" id="mcq-btn-dl">Download CSV</button>
          </div>
        </div>
      </div>
    `;

    const minBtn = document.createElement('div');
    minBtn.id = 'mcq-min-btn';
    minBtn.innerHTML = `<span>MCQs</span><span id="mcq-badge"><b id="mcq-count-min">0</b></span>`;

    const style = document.createElement('style');
    style.textContent = `
      #mcq-panel{position:fixed;bottom:18px;right:18px;z-index:2147483646;width:308px;background:rgba(255,255,255,0.97);backdrop-filter:blur(12px);color:#0f172a;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;font-size:13px;border-radius:16px;box-shadow:0 16px 40px rgba(15,23,42,0.18),0 0 0 1px rgba(148,163,184,0.35);overflow:hidden;transition:transform .18s ease,opacity .18s ease;}
      #mcq-header{display:flex;justify-content:space-between;align-items:center;padding:12px 14px;background:linear-gradient(135deg,#f8fafc,#eef2ff);border-bottom:1px solid #e2e8f0;}
      .mcq-brand{display:flex;align-items:center;gap:8px;}
      .mcq-title{font-weight:700;font-size:14px;color:#0f172a;letter-spacing:-0.01em;}
      .mcq-mode-tag{font-size:10px;font-weight:700;padding:2px 7px;border-radius:999px;background:#dbeafe;color:#1d4ed8;text-transform:uppercase;letter-spacing:0.03em;}
      .mcq-head-actions{display:flex;align-items:center;gap:6px;}
      .mcq-icon-btn{background:#ffffff;border:1px solid #cbd5e1;color:#475569;border-radius:8px;padding:3px 8px;font-size:11px;font-weight:600;cursor:pointer;line-height:1.4;}
      .mcq-icon-btn:hover{background:#f1f5f9;color:#0f172a;}
      .mcq-danger-icon{color:#dc2626;border-color:#fecaca;background:#fef2f2;}
      .mcq-danger-icon:hover{background:#fee2e2;color:#b91c1c;}
      #mcq-body{padding:12px 14px;}
      .mcq-status-bar{background:#f1f5f9;border:1px solid #e2e8f0;border-radius:9px;padding:7px 10px;font-size:11px;font-weight:600;color:#0f766e!important;margin-bottom:10px;min-height:16px;}
      .mcq-primary-stack{display:flex;flex-direction:column;gap:7px;margin-bottom:10px;}
      .mcqb{display:block;width:100%;padding:9px 12px;border-radius:10px;font-family:inherit;font-size:12px;font-weight:700;cursor:pointer;border:1px solid transparent;transition:all .15s ease;text-align:center;}
      .mcqb-primary{background:linear-gradient(135deg,#2563eb,#1d4ed8);color:#ffffff;box-shadow:0 4px 12px rgba(37,99,235,0.28);}
      .mcqb-primary:hover{filter:brightness(1.06);transform:translateY(-1px);}
      .mcqb-secondary{background:#f8fafc;color:#1e293b;border-color:#cbd5e1;}
      .mcqb-secondary:hover{background:#f1f5f9;}
      #mcq-manual-wrap{background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:9px 10px;margin-bottom:10px;}
      #mcq-manual-header{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#64748b;margin-bottom:6px;}
      .mcq-pick-row{display:flex;align-items:center;gap:6px;margin-bottom:5px;}
      .mcq-pick-row:last-child{margin-bottom:0;}
      .mcq-field-label{color:#334155;font-size:11px;font-weight:600;width:72px;flex-shrink:0;text-transform:capitalize;}
      .mcq-sel-val{background:#ffffff;border:1px solid #e2e8f0;border-radius:6px;padding:2px 6px;color:#0f172a;font-family:ui-monospace,Consolas,monospace;font-size:10px;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      .mcqb-pick-btn{width:auto;padding:3px 9px;font-size:11px;border-radius:6px;background:#ffffff;border-color:#cbd5e1;color:#2563eb;}
      .mcqb-pick-btn:hover{background:#eff6ff;border-color:#93c5fd;}
      .mcq-footer-card{background:#f8fafc;border:1px solid #e2e8f0;border-radius:11px;padding:10px;}
      .mcq-stash-meta{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;}
      .mcq-stash-label{font-size:11px;color:#64748b;font-weight:600;}
      .mcq-stash-num{font-size:13px;color:#0f172a;font-weight:700;}
      .mcq-footer-btns{display:flex;gap:8px;}
      .mcqb-clear{flex:0 0 auto;width:auto;padding:8px 12px;background:#ffffff;color:#dc2626;border-color:#fecaca;}
      .mcqb-clear:hover{background:#fef2f2;}
      .mcqb-export{flex:1;background:linear-gradient(135deg,#059669,#047857);color:#ffffff;box-shadow:0 3px 10px rgba(5,150,105,0.22);}
      .mcqb-export:hover{filter:brightness(1.06);}
      #mcq-min-btn{position:fixed;bottom:18px;right:18px;z-index:2147483646;background:#1d4ed8;color:#ffffff;padding:9px 14px;border-radius:999px;display:none;align-items:center;gap:8px;font-family:system-ui,sans-serif;font-size:12px;font-weight:700;cursor:pointer;box-shadow:0 6px 20px rgba(29,78,216,0.35);border:1px solid #93c5fd;user-select:none;}
      #mcq-badge{background:#ffffff;color:#1d4ed8;font-size:11px;padding:1px 7px;border-radius:999px;font-weight:800;}
      #mcq-panel.mcq-picking *{cursor:crosshair!important;}
      .mcq-hl{outline:2px solid #2563eb!important;background:rgba(37,99,235,0.12)!important;}
    `;

    document.head.appendChild(style); document.body.appendChild(panel); document.body.appendChild(minBtn);
    if (localStorage.getItem('mcq_panel_minimized') === '1') { panel.style.display = 'none'; minBtn.style.display = 'flex'; }

    const analyzeBtn = document.getElementById('mcq-btn-analyze'); if (analyzeBtn) analyzeBtn.onclick = runAutoSiteAnalysis;
    document.getElementById('mcq-exclude-btn').onclick = () => {
      if (isInjected) { if (confirm("Delete custom injected parameters for this site?")) { delete injectedDatabase[CURRENT_HOST]; localStorage.setItem(INJECTED_SITES_KEY, JSON.stringify(injectedDatabase)); location.reload(); } return; }
      if (confirm(`Block MCQ Scraper on "${CURRENT_HOST}"?`)) { try { let currentList = JSON.parse(localStorage.getItem(EXCLUDE_KEY)) || []; if (!currentList.includes(CURRENT_HOST)) { currentList.push(CURRENT_HOST); localStorage.setItem(EXCLUDE_KEY, JSON.stringify(currentList)); } location.reload(); } catch(e) {} }
    };
    document.getElementById('mcq-toggle').onclick = () => { panel.style.display = 'none'; minBtn.style.display = 'flex'; localStorage.setItem('mcq_panel_minimized', '1'); };
    minBtn.onclick = () => { minBtn.style.display = 'none'; panel.style.display = 'block'; localStorage.setItem('mcq_panel_minimized', '0'); };
    document.getElementById('mcq-btn-collect').onclick = handlePageCollection;
    panel.querySelectorAll('.mcq-pick').forEach(btn => { btn.onclick = () => startPicking(btn.dataset.field); });
    document.getElementById('mcq-btn-clear').onclick = () => { collected = []; sessionStorage.removeItem('mcq_collected'); updateCount(); setStatus('Stash cleared.'); };
    document.getElementById('mcq-btn-dl').onclick = downloadCSV;
  }

  function init() {
    buildUI();
    const prev = sessionStorage.getItem('mcq_collected'); if (prev) { try { collected = JSON.parse(prev); } catch (_) {} }
    const prevSels = sessionStorage.getItem('mcq_generic_selectors'); if (prevSels) { try { genericSel = JSON.parse(prevSels); Object.keys(genericSel).forEach(f => { const d = document.getElementById(`mcq-sel-${f}`); if (d && genericSel[f]) d.textContent = genericSel[f]; }); } catch (_) {} }
    updateCount();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

/* ---------- Inject CSS ---------- */
  const storedAccent = getStored(STORAGE_KEYS.color, DEFAULT_ACCENT);
  const storedWidth  = getStored(STORAGE_KEYS.width, DEFAULT_WIDTH);
  const storedFont   = getStored(STORAGE_KEYS.font, 'system-ui');

  const style = document.createElement('style');
  style.textContent = `
:root {
  --la-accent: ${storedAccent};
  --la-bg: rgba(255, 255, 255, 0.75);
  --la-fg: #1e293b;
  --la-muted: #64748b;
  --la-border: rgba(226, 232, 240, 0.8);
  --la-item-bg: rgba(255, 255, 255, 0.5);
  --la-item-hover: rgba(241, 245, 249, 0.9);
  --la-shadow: rgba(15, 23, 42, 0.08);
  --la-blur: blur(16px) saturate(180%);
}

@media (prefers-color-scheme: dark) {
  :root {
    --la-bg: rgba(15, 23, 42, 0.75);
    --la-fg: #f1f5f9;
    --la-muted: #94a3b8;
    --la-border: rgba(51, 65, 85, 0.5);
    --la-item-bg: rgba(30, 41, 59, 0.4);
    --la-item-hover: rgba(51, 65, 85, 0.6);
    --la-shadow: rgba(0, 0, 0, 0.4);
  }
}

#la-toggle-tab {
  position: fixed;
  top: 50%;
  right: 0;
  transform: translateY(-50%);
  width: 32px;
  height: 64px;
  background: var(--la-accent);
  color: #fff;
  font-size: 20px;
  font-weight: 600;
  text-align: center;
  line-height: 64px;
  border-radius: 12px 0 0 12px;
  cursor: pointer;
  z-index: 2147483650;
  box-shadow: 0 4px 20px var(--la-shadow);
  will-change: width, background-color;
  transition: width 0.15s ease, background-color 0.15s ease;
}

#la-toggle-tab:hover {
  width: 38px;
}

@media(max-width:420px){
  #la-toggle-tab { width: 28px; height: 54px; line-height: 54px; }
  #la-toggle-tab:hover { width: 32px; }
}

#la-sidebar {
  position: fixed;
  right: 0;
  top: 50%;
  transform: translate(100%, -50%);
  opacity: 0;
  will-change: transform, opacity, width;
  transition: transform .25s cubic-bezier(.16, 1, .3, 1), opacity .25s, width 0.15s;
  min-width: ${MIN_WIDTH}px;
  width: ${storedWidth}px;
  max-width: 90vw;
  max-height: 85vh;
  background: var(--la-bg);
  backdrop-filter: var(--la-blur);
  -webkit-backdrop-filter: var(--la-blur);
  color: var(--la-fg);
  font-family: ${storedFont};
  border: 1px solid var(--la-border);
  border-radius: 16px 0 0 16px;
  box-shadow: 0 20px 40px var(--la-shadow);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  z-index: 2147483647;
}

#la-sidebar.open {
  opacity: 1;
}

#la-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 16px;
  border-bottom: 1px solid var(--la-border);
  cursor: grab;
  user-select: none;
}

#la-header:active {
  cursor: grabbing;
}

#la-title {
  font-weight: 600;
  font-size: 14px;
  display: flex;
  gap: 10px;
  align-items: center;
  letter-spacing: -0.01em;
}

.la-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--la-accent);
  box-shadow: 0 0 8px var(--la-accent);
}

#la-controls {
  display: flex;
  gap: 6px;
  align-items: center;
}

.la-btn {
  background: var(--la-item-bg);
  border: 1px solid var(--la-border);
  padding: 6px 12px;
  border-radius: 8px;
  color: var(--la-fg);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  outline: none;
  transition: all 0.15s ease;
}

.la-btn:hover {
  background: var(--la-accent);
  border-color: var(--la-accent);
  color: #fff;
  transform: translateY(-1px);
}

.la-btn.accent {
  border-color: var(--la-accent);
  color: var(--la-accent);
}

.la-btn.accent:hover {
  background: var(--la-accent);
  color: #fff;
}

.la-btn[disabled] {
  opacity: .4;
  cursor: not-allowed;
  transform: none !important;
}

#la-list {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 12px;
}

.la-item {
  background: var(--la-item-bg);
  border: 1px solid var(--la-border);
  padding: 10px 14px;
  border-radius: 10px;
  margin-bottom: 8px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  transition: background-color 0.15s, border-color 0.15s, box-shadow 0.15s;
}

.la-item:hover {
  background: var(--la-item-hover);
  border-color: var(--la-accent);
  box-shadow: 0 4px 12px var(--la-shadow);
}

.la-item .title {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
}

.la-item .meta {
  font-size: 11px;
  color: var(--la-muted);
  margin-top: 4px;
}

.pdf-btn {
  background: var(--la-accent);
  color: #fff;
  border: none;
  padding: 6px 12px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  margin-left: 8px;
  transition: opacity 0.15s, transform 0.1s;
}

.pdf-btn:hover {
  filter: brightness(1.05);
}

.pdf-btn:active {
  transform: scale(0.97);
}

.small {
  font-size: 12px;
  padding: 4px 8px;
}

#la-footer {
  padding: 10px 16px;
  border-top: 1px solid var(--la-border);
  font-size: 11px;
  color: var(--la-muted);
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: rgba(0, 0, 0, 0.02);
}

#la-accordion {
  padding: 12px;
  border-top: 1px solid var(--la-border);
}

#la-accordion-toggle {
  display: flex;
  gap: 8px;
  font-size: 12px;
  font-weight: 500;
  color: var(--la-muted);
  cursor: pointer;
  user-select: none;
  transition: color 0.15s;
}

#la-accordion-toggle:hover {
  color: var(--la-fg);
}

#la-accordion-content {
  overflow: hidden;
  max-height: 0;
  transition: max-height .25s cubic-bezier(.16, 1, .3, 1);
  padding-top: 0;
}

.icon-muted {
  opacity: .8;
}

.la-highlight {
  background: var(--la-accent) !important;
  color: #fff !important;
  border-radius: 4px;
  padding: 1px 3px;
  box-shadow: 0 2px 8px var(--la-accent);
}

/* --- Added Print Media Query to Strip Elements Natively --- */
@media print {
  #la-toggle-tab, #la-sidebar, #la-header, #la-list, #la-accordion, #la-footer, .la-highlight {
    display: none !important;
    opacity: 0 !important;
    visibility: hidden !important;
  }
}
`;
  document.head.appendChild(style);
})();