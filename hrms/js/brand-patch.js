(function () {
  const FROM = /\bhr\s*hive\b/gi;
  const TO = 'CMBank HRIS';

  function replaceText(value) {
    return typeof value === 'string' ? value.replace(FROM, TO) : value;
  }

  function patchNode(node) {
    if (!node) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const nextValue = replaceText(node.nodeValue);
      if (nextValue !== node.nodeValue) {
        node.nodeValue = nextValue;
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (["SCRIPT", "STYLE", "TEXTAREA", "INPUT"].includes(node.tagName)) return;

    if (node.childNodes && node.childNodes.length) {
      node.childNodes.forEach(patchNode);
    }

    if (node.title) {
      const nextTitle = replaceText(node.title);
      if (nextTitle !== node.title) node.title = nextTitle;
    }
    if (node.placeholder) {
      const nextPlaceholder = replaceText(node.placeholder);
      if (nextPlaceholder !== node.placeholder) node.placeholder = nextPlaceholder;
    }
    if (typeof node.value === 'string') {
      const nextValue = replaceText(node.value);
      if (nextValue !== node.value) node.value = nextValue;
    }
    if (node.getAttribute) {
      const aria = node.getAttribute('aria-label');
      if (aria) {
        const nextAria = replaceText(aria);
        if (nextAria !== aria) node.setAttribute('aria-label', nextAria);
      }
    }
  }

  function patchDocument() {
    document.title = replaceText(document.title);
    patchNode(document.body);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', patchDocument, { once: true });
  } else {
    patchDocument();
  }

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'characterData') patchNode(m.target);
      if (m.addedNodes && m.addedNodes.length) m.addedNodes.forEach(patchNode);
    }
  });

  const startObserver = () => {
    if (!document.body) return;
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  } else {
    startObserver();
  }
})();
