/**
 * src/dom.js
 * Helper seguro para construir DOM (sem innerHTML). Expõe globalThis.TecSRS.DOM.h
 */
(function (root) {
  'use strict';

  /**
   * h('div', { class: 'x', text: 'oi', data: {id: 1}, on: { click: fn } }, filho1, filho2)
   */
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k === 'on') {
        for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
      } else if (k === 'data') {
        for (const [dk, dv] of Object.entries(v)) el.dataset[dk] = String(dv);
      } else {
        el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      el.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  root.TecSRS = root.TecSRS || {};
  root.TecSRS.DOM = { h };
})(typeof globalThis !== 'undefined' ? globalThis : this);
