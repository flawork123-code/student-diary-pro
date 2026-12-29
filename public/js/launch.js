/* Startup watchdog: the splash screen must never depend on the main app bundle. */
(() => {
  const dismissLaunchScreen = () => {
    const screen = document.getElementById('launchScreen');
    if (!screen) return;
    screen.classList.add('is-hidden');
    window.setTimeout(() => screen.remove(), 500);
  };
  if (document.readyState === 'complete') window.setTimeout(dismissLaunchScreen, 900);
  else window.addEventListener('load', () => window.setTimeout(dismissLaunchScreen, 350), { once: true });
  window.setTimeout(dismissLaunchScreen, 1800);
  window.addEventListener('pageshow', dismissLaunchScreen, { once: true });
})();
