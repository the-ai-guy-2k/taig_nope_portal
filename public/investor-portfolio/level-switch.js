/* Investor Portfolio — reading level switch (Original / Gina).
   The choice is saved in localStorage, so it carries across every
   portfolio page on this site.
   No-JS fallback: Original shows, Gina blocks stay hidden. */
(function () {
  var KEY = 'taig-ip-level';
  var LEVELS = ['original', 'gina'];

  function readLevel() {
    try {
      var v = window.localStorage.getItem(KEY);
      if (LEVELS.indexOf(v) !== -1) return v;
    } catch (e) { /* storage unavailable — fall through to default */ }
    return 'original';
  }

  function applyLevel(level) {
    var blocks = document.querySelectorAll('[data-level]');
    for (var i = 0; i < blocks.length; i++) {
      blocks[i].hidden = blocks[i].getAttribute('data-level') !== level;
    }
    var btns = document.querySelectorAll('[data-set-level]');
    for (var j = 0; j < btns.length; j++) {
      var on = btns[j].getAttribute('data-set-level') === level;
      btns[j].setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) { btns[j].classList.add('active'); }
      else { btns[j].classList.remove('active'); }
    }
    try { window.localStorage.setItem(KEY, level); } catch (e) { /* ignore */ }
  }

  function init() {
    var btns = document.querySelectorAll('[data-set-level]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function (ev) {
        applyLevel(ev.currentTarget.getAttribute('data-set-level'));
      });
    }
    applyLevel(readLevel());
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
