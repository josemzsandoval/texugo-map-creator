// Apply the saved theme (src/theme.ts) before the app loads, so dark mode doesn't flash white.
(function () {
  try {
    var saved = localStorage.getItem('texugo-map-creator.theme');
    var dark =
      saved === 'dark' ||
      (saved !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) document.documentElement.classList.add('dark');
  } catch (e) {
    /* storage blocked: stay light */
  }
})();
