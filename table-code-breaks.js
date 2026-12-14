// Code tokens in table cells (error codes such as WORKSPACE_SLIPPAGE_LIMIT_EXCEEDED, paths, dotted
// field names) are long single words, so a narrow column broke them at any letter. This marks a soft
// break after each "_", "." and "/" inside a table cell's <code>, and custom.css lets the browser break
// only there, falling back to any letter only when one piece still does not fit.
(function () {
  var DONE = 'tfBreaks';
  function mark(code) {
    if (code.dataset[DONE] || code.children.length) return;
    var text = code.textContent;
    if (!/[_./]/.test(text) || text.length < 16) return;
    code.dataset[DONE] = '1';
    code.textContent = '';
    text.split(/(?<=[_./])/).forEach(function (piece, index) {
      if (index) code.appendChild(document.createElement('wbr'));
      code.appendChild(document.createTextNode(piece));
    });
  }
  function scan() {
    var codes = document.querySelectorAll('td code');
    for (var i = 0; i < codes.length; i++) mark(codes[i]);
  }
  var pending = false;
  new MutationObserver(function () {
    if (pending) return;
    pending = true;
    window.requestAnimationFrame(function () { pending = false; scan(); });
  }).observe(document.documentElement, { childList: true, subtree: true });
  scan();
})();
