/* ═══════════════════════════════════════════════════════
   config.js — Configuration Manager
   Stores/retrieves Firebase & GDrive config from localStorage
   ═══════════════════════════════════════════════════════ */

const ConfigManager = (() => {
  const STORAGE_KEY = 'drivevault_config';

  const defaultConfig = {
    firebase: {
      apiKey: "AIzaSyCOpLpyyjX3gks3qprB5ymMH4WCzYLoAjw",
      authDomain: "galeriapascual.firebaseapp.com",
      projectId: "galeriapascual",
    },
    gdrive: {
      clientId: '',
      apiKey: '',
      rootFolderId: '',
    },
  };

  function get() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function save(config) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  }

  function clear() {
    localStorage.removeItem(STORAGE_KEY);
  }

  function isConfigured() {
    const cfg = get();
    if (!cfg) return false;
    return !!(
      cfg.firebase.apiKey &&
      cfg.firebase.authDomain &&
      cfg.firebase.projectId &&
      cfg.gdrive.clientId &&
      cfg.gdrive.apiKey
    );
  }

  return { get, save, clear, isConfigured, defaultConfig };
})();
