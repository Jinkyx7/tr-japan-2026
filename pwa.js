import { config } from './site-config.js';

const installButton = document.querySelector('#install-app');
// The build enables offline caching; the editable dev server stays uncached.
const OFFLINE_ENABLED = false;
const installDialog = document.querySelector('#install-dialog');
const preview = config.localPreview && !config.supabaseUrl && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
if (preview) {
  installDialog.querySelector('.install-offline-note').textContent =
    'Open once online to save the local preview for offline use. Google Maps needs an internet connection.';
}
const instructions = document.querySelector('#install-instructions');
const standalone = window.matchMedia('(display-mode: standalone)');
const isStandalone = () => standalone.matches || navigator.standalone === true;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let installPrompt;

function syncInstallButton() {
  installButton.hidden = isStandalone();
}
syncInstallButton();
standalone.addEventListener('change', syncInstallButton);

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener('appinstalled', () => {
  installPrompt = undefined;
  installButton.hidden = true;
});

installButton.addEventListener('click', async () => {
  if (installPrompt) {
    const prompt = installPrompt;
    installPrompt = undefined;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === 'accepted') installButton.hidden = true;
    return;
  }

  instructions.textContent = isIOS
    ? 'Open this site in Safari, tap Share, then Add to Home Screen. Leave “Open as Web App” enabled if shown, then tap Add.'
    : /Android/.test(navigator.userAgent)
      ? 'Open this site in Chrome. Tap the browser menu, then Install app or Add to Home screen.'
      : 'Use your browser’s install button in the address bar or its Install app menu. In Safari on Mac, open the File menu and choose Add to Dock.';
  installDialog.showModal();
});

if (OFFLINE_ENABLED && 'serviceWorker' in navigator) {
  // Existing open tabs refresh once when a complete new version takes control.
  // The first installation does not interrupt the page the user is reading.
  const wasControlled = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (wasControlled && !refreshing) {
      refreshing = true;
      window.location.reload();
    }
  });

  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
      // Activation confirms all files were saved successfully by cache.addAll.
      await navigator.serviceWorker.ready;
      if (preview) document.querySelector('#offline-ready').hidden = false;
      // Recheck on each visit instead of waiting for a browser's periodic check.
      await registration.update();
    } catch (error) {
      // Installation/offline support is optional; the normal website still works.
      console.warn('App offline setup is unavailable:', error.message);
    }
  });
}
