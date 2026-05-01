/* ═══════════════════════════════════════════════════════
   app.js — DriveVault Application Controller
   Orchestrates Firebase Auth, Google Drive, and UI
   ═══════════════════════════════════════════════════════ */

(() => {
  'use strict';

  // ─── State ──────────────────────────────────
  let currentUser = null;
  let records = [];
  let selectedFiles = [];
  let currentView = 'records';
  let driveReady = false;

  // ─── DOM References ─────────────────────────
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  // Screens
  const loginScreen = $('#login-screen');
  const dashboardScreen = $('#dashboard-screen');

  // ─── Toast Notifications ────────────────────
  function toast(message, type = 'info') {
    const container = $('#toast-container');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.classList.add('removing');
      setTimeout(() => el.remove(), 300);
    }, 4000);
  }

  // ─── Modal ──────────────────────────────────
  function showModal(title, bodyHtml, buttons = []) {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = bodyHtml;
    const footer = $('#modal-footer');
    footer.innerHTML = '';
    buttons.forEach(({ label, cls, onClick }) => {
      const btn = document.createElement('button');
      btn.className = cls || 'btn-outline';
      btn.textContent = label;
      btn.onclick = () => { onClick(); closeModal(); };
      footer.appendChild(btn);
    });
    $('#modal-overlay').classList.add('active');
  }

  function closeModal() {
    $('#modal-overlay').classList.remove('active');
  }

  $('#modal-close').addEventListener('click', closeModal);
  $('#modal-overlay').addEventListener('click', (e) => {
    if (e.target === $('#modal-overlay')) closeModal();
  });

  // ─── Configuration ─────────────────────────
  function showConfigDialog() {
    const overlay = $('#config-overlay');
    overlay.classList.add('active');

    const cfg = ConfigManager.get() || ConfigManager.defaultConfig;
    $('#cfg-fb-apiKey').value = cfg.firebase?.apiKey || '';
    $('#cfg-fb-authDomain').value = cfg.firebase?.authDomain || '';
    $('#cfg-fb-projectId').value = cfg.firebase?.projectId || '';
    $('#cfg-gd-clientId').value = cfg.gdrive?.clientId || '';
    $('#cfg-gd-apiKey').value = cfg.gdrive?.apiKey || '';
    $('#cfg-gd-rootFolder').value = cfg.gdrive?.rootFolderId || '';
  }

  // Config tabs
  $$('.config-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      $$('.config-tab').forEach((t) => t.classList.remove('active'));
      $$('.config-panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      $(`#panel-${tab.dataset.tab}`).classList.add('active');
    });
  });

  // Save config
  $('#btn-save-config').addEventListener('click', () => {
    const config = {
      firebase: {
        apiKey: $('#cfg-fb-apiKey').value.trim(),
        authDomain: $('#cfg-fb-authDomain').value.trim(),
        projectId: $('#cfg-fb-projectId').value.trim(),
      },
      gdrive: {
        clientId: $('#cfg-gd-clientId').value.trim(),
        apiKey: $('#cfg-gd-apiKey').value.trim(),
        rootFolderId: $('#cfg-gd-rootFolder').value.trim(),
      },
    };

    if (!config.firebase.apiKey || !config.firebase.authDomain || !config.firebase.projectId) {
      toast('Completa todos los campos de Firebase', 'error');
      return;
    }
    if (!config.gdrive.clientId || !config.gdrive.apiKey) {
      toast('Completa Client ID y API Key de Google', 'error');
      return;
    }

    ConfigManager.save(config);
    $('#config-overlay').classList.remove('active');
    toast('Configuración guardada', 'success');
    initializeApp();
  });

  // ─── Firebase Auth ──────────────────────────
  function initFirebase(cfg) {
    if (!firebase.apps.length) {
      firebase.initializeApp({
        apiKey: cfg.firebase.apiKey,
        authDomain: cfg.firebase.authDomain,
        projectId: cfg.firebase.projectId,
      });
    }

    firebase.auth().onAuthStateChanged((user) => {
      if (user) {
        currentUser = user;
        onUserLoggedIn(user);
      } else {
        currentUser = null;
        showScreen('login');
      }
    });
  }

  // Login with email/password
  $('#btn-login').addEventListener('click', async () => {
    const email = $('#email').value.trim();
    const password = $('#password').value;
    const errorEl = $('#login-error');
    errorEl.textContent = '';

    if (!email || !password) {
      errorEl.textContent = 'Ingresa correo y contraseña';
      return;
    }

    try {
      $('#btn-login').disabled = true;
      $('#btn-login').textContent = 'Ingresando...';
      await firebase.auth().signInWithEmailAndPassword(email, password);
    } catch (err) {
      const messages = {
        'auth/user-not-found': 'Usuario no encontrado',
        'auth/wrong-password': 'Contraseña incorrecta',
        'auth/invalid-email': 'Correo inválido',
        'auth/too-many-requests': 'Demasiados intentos. Espera un momento.',
        'auth/invalid-credential': 'Credenciales inválidas',
      };
      errorEl.textContent = messages[err.code] || err.message;
    } finally {
      $('#btn-login').disabled = false;
      $('#btn-login').textContent = 'Iniciar Sesión';
    }
  });

  // Login with Google (Firebase)
  $('#btn-google-login').addEventListener('click', async () => {
    try {
      const provider = new firebase.auth.GoogleAuthProvider();
      provider.addScope('https://www.googleapis.com/auth/drive.file');
      await firebase.auth().signInWithPopup(provider);
    } catch (err) {
      $('#login-error').textContent = err.message;
    }
  });

  // Enter key on password
  $('#password').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('#btn-login').click();
  });

  // Logout
  $('#btn-logout').addEventListener('click', () => {
    showModal('Cerrar Sesión', '<p>¿Estás seguro de que deseas cerrar sesión?</p>', [
      { label: 'Cancelar', cls: 'btn-outline' , onClick: () => {} },
      { label: 'Cerrar Sesión', cls: 'btn-danger', onClick: () => firebase.auth().signOut() },
    ]);
  });

  // ─── On User Logged In ─────────────────────
  async function onUserLoggedIn(user) {
    // Update UI
    $('#user-email-display').textContent = user.email?.split('@')[0] || 'Admin';
    $('#user-avatar').textContent = (user.email?.[0] || 'A').toUpperCase();

    showScreen('dashboard');

    // Initialize Google Drive
    const cfg = ConfigManager.get();
    if (!cfg) return;

    try {
      await DriveService.initGapi(cfg.gdrive.apiKey);
      DriveService.initGis(cfg.gdrive.clientId, async (tokenResp, error) => {
        if (error) {
          toast('Error al autorizar Google Drive: ' + error, 'error');
          return;
        }
        driveReady = true;
        try {
          await DriveService.ensureRootFolder(cfg.gdrive.rootFolderId);
          toast('Google Drive conectado', 'success');
          loadRecords();
        } catch (e) {
          toast('Error al configurar carpeta raíz: ' + e.message, 'error');
        }
      });

      // Auto-request if we have a Google OAuth user
      if (user.providerData?.some((p) => p.providerId === 'google.com')) {
        // Use the Firebase token
        const credential = firebase.auth.GoogleAuthProvider.credential(
          await user.getIdToken()
        );
        // Request Drive access
        setTimeout(() => DriveService.requestAccess(), 500);
      } else {
        // For email/password users, prompt for Drive access
        DriveService.requestAccess();
      }
    } catch (e) {
      toast('Error inicializando Google APIs: ' + e.message, 'error');
    }
  }

  // ─── Screen & View Management ───────────────

  function showScreen(name) {
    $$('.screen').forEach((s) => s.classList.remove('active'));
    if (name === 'login') loginScreen.classList.add('active');
    else dashboardScreen.classList.add('active');
  }

  function switchView(name) {
    currentView = name;
    $$('.view').forEach((v) => v.classList.remove('active'));
    $(`#view-${name}`).classList.add('active');

    // Update nav
    $$('.nav-item').forEach((n) => n.classList.remove('active'));
    const navItem = $(`.nav-item[data-view="${name}"]`);
    if (navItem) navItem.classList.add('active');

    // Update header
    const titles = {
      records: ['Registros', 'Todos tus registros almacenados en Google Drive'],
      'new-record': ['Nuevo Registro', 'Crea un registro y súbelo a Google Drive'],
      search: ['Buscar', 'Encuentra registros por ID, nombre o fecha'],
      detail: ['Detalle', 'Información completa del registro'],
    };
    const [title, subtitle] = titles[name] || ['', ''];
    $('#view-title').textContent = title;
    $('#view-subtitle').textContent = subtitle;
  }

  // Make switchView globally accessible
  window.switchView = switchView;

  // Nav clicks
  $$('.nav-item').forEach((item) => {
    item.addEventListener('click', () => switchView(item.dataset.view));
  });

  $('#btn-new-from-header').addEventListener('click', () => switchView('new-record'));
  $('#btn-refresh').addEventListener('click', loadRecords);

  // ─── Records ────────────────────────────────

  async function loadRecords() {
    if (!driveReady) return;

    const grid = $('#records-grid');
    const emptyState = $('#empty-state');
    const loadingState = $('#loading-state');

    grid.innerHTML = '';
    emptyState.style.display = 'none';
    loadingState.style.display = 'block';

    try {
      records = await DriveService.listRecords();
      loadingState.style.display = 'none';

      if (records.length === 0) {
        emptyState.style.display = 'block';
        return;
      }

      records.forEach((record) => {
        grid.appendChild(createRecordCard(record));
      });
    } catch (e) {
      loadingState.style.display = 'none';
      toast('Error cargando registros: ' + e.message, 'error');
    }
  }

  function createRecordCard(record) {
    const card = document.createElement('div');
    card.className = 'record-card';
    card.onclick = () => showRecordDetail(record);

    const filesCount = record.files?.length || 0;
    const fileTypes = [...new Set((record.files || []).map((f) => {
      const ext = f.name?.split('.').pop()?.toUpperCase() || '?';
      return ext;
    }))].slice(0, 4);

    card.innerHTML = `
      <div class="record-card-id">${escHtml(record.id)}</div>
      <div class="record-card-name">${escHtml(record.name)}</div>
      <div class="record-card-meta">
        ${record.location ? `<span>📍 ${escHtml(record.location)}</span>` : ''}
        ${record.date ? `<span>📅 ${escHtml(record.date)}</span>` : ''}
        <span>📎 ${filesCount} archivo${filesCount !== 1 ? 's' : ''}</span>
      </div>
      <div class="record-card-files">
        ${fileTypes.map((t) => `<span class="file-badge">${t}</span>`).join('')}
      </div>
    `;
    return card;
  }

  // ─── Record Detail ──────────────────────────

  async function showRecordDetail(record) {
    switchView('detail');
    $('#view-title').textContent = record.name;
    $('#view-subtitle').textContent = `ID: ${record.id}`;

    const container = $('#record-detail-content');

    // Build custom fields HTML
    const customFieldsHtml = Object.entries(record.customFields || {})
      .map(
        ([key, val]) => `
      <div class="meta-card">
        <div class="label">${escHtml(key)}</div>
        <div class="value">${escHtml(val)}</div>
      </div>`
      )
      .join('');

    // Build files list
    const filesHtml = (record.files || [])
      .map((f) => {
        const url = DriveService.getFileUrl(f.id);
        const sizeStr = f.size ? formatSize(f.size) : '';
        return `
        <div class="detail-file-item">
          <div style="display:flex;align-items:center;gap:0.75rem;min-width:0">
            <span style="font-size:1.5rem">${getFileIcon(f.mimeType || f.name)}</span>
            <div style="min-width:0">
              <a href="${url}" target="_blank" rel="noopener">${escHtml(f.name)}</a>
              ${sizeStr ? `<div style="font-size:0.75rem;color:var(--text-muted)">${sizeStr}</div>` : ''}
            </div>
          </div>
          <a href="${url}" target="_blank" class="btn-outline btn-sm" style="flex-shrink:0">
            Abrir ↗
          </a>
        </div>`;
      })
      .join('');

    container.innerHTML = `
      <div class="detail-header">
        <div>
          <div class="detail-id">${escHtml(record.id)}</div>
          <div class="detail-name">${escHtml(record.name)}</div>
        </div>
        <div class="detail-actions">
          <button class="btn-outline btn-sm" id="btn-back-records">
            ← Volver
          </button>
          <button class="btn-danger btn-sm" id="btn-delete-record" style="font-size:0.8rem">
            Eliminar
          </button>
        </div>
      </div>

      <div class="detail-meta-grid">
        ${record.location ? `<div class="meta-card"><div class="label">Lugar</div><div class="value">${escHtml(record.location)}</div></div>` : ''}
        ${record.date ? `<div class="meta-card"><div class="label">Fecha</div><div class="value">${escHtml(record.date)}</div></div>` : ''}
        ${record.createdAt ? `<div class="meta-card"><div class="label">Creado</div><div class="value">${new Date(record.createdAt).toLocaleDateString('es')}</div></div>` : ''}
        ${customFieldsHtml}
      </div>

      ${record.description ? `<div class="form-section" style="margin-bottom:1.5rem"><h3>Descripción</h3><p style="color:var(--text-secondary);line-height:1.6">${escHtml(record.description)}</p></div>` : ''}

      <div class="detail-files-section">
        <h3>Archivos (${record.files?.length || 0})</h3>
        <div class="detail-file-list">
          ${filesHtml || '<p style="color:var(--text-muted)">Sin archivos adjuntos</p>'}
        </div>
      </div>
    `;

    // Back button
    container.querySelector('#btn-back-records').addEventListener('click', () => {
      switchView('records');
    });

    // Delete button
    container.querySelector('#btn-delete-record').addEventListener('click', () => {
      showModal(
        'Eliminar Registro',
        `<p>¿Estás seguro de eliminar el registro <strong>"${escHtml(record.id)}"</strong>? Se eliminará la carpeta y todos sus archivos de Google Drive. Esta acción no se puede deshacer.</p>`,
        [
          { label: 'Cancelar', cls: 'btn-outline', onClick: () => {} },
          {
            label: 'Eliminar',
            cls: 'btn-danger',
            onClick: async () => {
              try {
                await DriveService.deleteRecord(record._folderId);
                toast('Registro eliminado', 'success');
                switchView('records');
                loadRecords();
              } catch (e) {
                toast('Error eliminando: ' + e.message, 'error');
              }
            },
          },
        ]
      );
    });
  }

  // ─── New Record Form ────────────────────────

  // Custom fields
  let customFieldCounter = 0;

  $('#btn-add-field').addEventListener('click', () => {
    customFieldCounter++;
    const container = $('#custom-fields-container');
    const row = document.createElement('div');
    row.className = 'custom-field-row';
    row.dataset.fieldId = customFieldCounter;
    row.innerHTML = `
      <div class="input-group">
        <label>Nombre del campo</label>
        <input type="text" class="cf-key" placeholder="Ej: Código postal" />
      </div>
      <div class="input-group">
        <label>Valor</label>
        <input type="text" class="cf-value" placeholder="Ej: 12345" />
      </div>
      <button class="btn-remove" title="Eliminar campo">&times;</button>
    `;
    row.querySelector('.btn-remove').addEventListener('click', () => row.remove());
    container.appendChild(row);
  });

  // File upload
  const uploadZone = $('#upload-zone');
  const fileInput = $('#file-input');

  uploadZone.addEventListener('click', () => fileInput.click());
  uploadZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadZone.classList.add('dragover');
  });
  uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('dragover'));
  uploadZone.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadZone.classList.remove('dragover');
    handleFiles(e.dataTransfer.files);
  });
  fileInput.addEventListener('change', () => {
    handleFiles(fileInput.files);
    fileInput.value = '';
  });

  function handleFiles(fileList) {
    for (const file of fileList) {
      if (file.size > 100 * 1024 * 1024) {
        toast(`${file.name} excede 100MB`, 'error');
        continue;
      }
      selectedFiles.push(file);
    }
    renderFilePreview();
  }

  function renderFilePreview() {
    const list = $('#file-preview-list');
    list.innerHTML = '';
    selectedFiles.forEach((file, idx) => {
      const item = document.createElement('div');
      item.className = 'file-preview-item';
      item.innerHTML = `
        <div class="file-info">
          <span style="font-size:1.2rem">${getFileIcon(file.name)}</span>
          <span class="file-name">${escHtml(file.name)}</span>
        </div>
        <div style="display:flex;align-items:center;gap:0.75rem">
          <span class="file-size">${formatSize(file.size)}</span>
          <button class="btn-remove" data-idx="${idx}">&times;</button>
        </div>
      `;
      item.querySelector('.btn-remove').addEventListener('click', () => {
        selectedFiles.splice(idx, 1);
        renderFilePreview();
      });
      list.appendChild(item);
    });
  }

  // Save record
  $('#btn-save-record').addEventListener('click', async () => {
    const id = $('#record-id').value.trim();
    const name = $('#record-name').value.trim();

    if (!id) { toast('El ID del registro es obligatorio', 'error'); return; }
    if (!name) { toast('El nombre es obligatorio', 'error'); return; }
    if (!driveReady) {
      toast('Google Drive no está conectado. Autoriza primero.', 'error');
      DriveService.requestAccess();
      return;
    }

    // Collect custom fields
    const customFields = {};
    $$('.custom-field-row').forEach((row) => {
      const key = row.querySelector('.cf-key').value.trim();
      const val = row.querySelector('.cf-value').value.trim();
      if (key) customFields[key] = val;
    });

    const recordData = {
      id,
      name,
      location: $('#record-location').value.trim(),
      date: $('#record-date').value,
      description: $('#record-description').value.trim(),
      customFields,
    };

    const btn = $('#btn-save-record');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner" style="width:18px;height:18px;border-width:2px;margin:0"></span> Guardando...';

    try {
      await DriveService.createRecord(recordData, selectedFiles, (done, total) => {
        btn.innerHTML = `Subiendo ${done}/${total}...`;
      });
      toast('Registro guardado en Google Drive', 'success');
      clearForm();
      switchView('records');
      loadRecords();
    } catch (e) {
      toast('Error: ' + e.message, 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
        Guardar en Drive`;
    }
  });

  $('#btn-cancel-record').addEventListener('click', () => {
    clearForm();
    switchView('records');
  });

  function clearForm() {
    $('#record-id').value = '';
    $('#record-name').value = '';
    $('#record-location').value = '';
    $('#record-date').value = '';
    $('#record-description').value = '';
    $('#custom-fields-container').innerHTML = '';
    selectedFiles = [];
    renderFilePreview();
  }

  // ─── Search ─────────────────────────────────

  let searchDebounce = null;
  $('#search-input').addEventListener('input', (e) => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
      const query = e.target.value.trim().toLowerCase();
      const results = $('#search-results');
      const empty = $('#search-empty');

      if (!query) {
        results.innerHTML = '';
        empty.style.display = 'block';
        return;
      }

      const filtered = records.filter(
        (r) =>
          r.id?.toLowerCase().includes(query) ||
          r.name?.toLowerCase().includes(query) ||
          r.location?.toLowerCase().includes(query) ||
          r.date?.includes(query) ||
          r.description?.toLowerCase().includes(query)
      );

      results.innerHTML = '';
      empty.style.display = filtered.length === 0 ? 'block' : 'none';
      if (filtered.length === 0) {
        empty.innerHTML = '<p>No se encontraron registros</p>';
      }

      filtered.forEach((r) => results.appendChild(createRecordCard(r)));
    }, 250);
  });

  // ─── Utilities ──────────────────────────────

  function escHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  function formatSize(bytes) {
    if (!bytes) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    let size = bytes;
    while (size >= 1024 && i < units.length - 1) {
      size /= 1024;
      i++;
    }
    return `${size.toFixed(size < 10 ? 1 : 0)} ${units[i]}`;
  }

  function getFileIcon(nameOrMime) {
    const str = (nameOrMime || '').toLowerCase();
    if (str.match(/\.(jpg|jpeg|png|gif|webp|svg|bmp|ico)/i) || str.startsWith('image/')) return '🖼️';
    if (str.match(/\.(mp4|mov|avi|mkv|webm)/i) || str.startsWith('video/')) return '🎬';
    if (str.match(/\.(mp3|wav|ogg|flac|aac)/i) || str.startsWith('audio/')) return '🎵';
    if (str.match(/\.stl/i)) return '🧊';
    if (str.match(/\.(obj|fbx|gltf|glb|3ds)/i)) return '📐';
    if (str.match(/\.pdf/i) || str === 'application/pdf') return '📄';
    if (str.match(/\.(doc|docx)/i)) return '📝';
    if (str.match(/\.(xls|xlsx|csv)/i)) return '📊';
    if (str.match(/\.(zip|rar|7z|tar|gz)/i)) return '📦';
    return '📎';
  }

  // ─── Initialization ─────────────────────────

  function initializeApp() {
    if (!ConfigManager.isConfigured()) {
      showConfigDialog();
      return;
    }

    const cfg = ConfigManager.get();
    initFirebase(cfg);
  }

  // Start!
  initializeApp();
})();
