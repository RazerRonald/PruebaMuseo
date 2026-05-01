/* ═══════════════════════════════════════════════════════
   drive-service.js — Google Drive API Service
   Handles all Drive operations: folders, metadata files,
   file uploads, listing, searching, and deletion.
   
   Architecture:
   - Each "record" = a folder in Drive named by its ID
   - Inside each folder:
     • _metadata.json  → structured data (name, location, date, custom fields)
     • Uploaded files   → images, videos, STL, PDFs, etc.
   ═══════════════════════════════════════════════════════ */

const DriveService = (() => {
  const SCOPES = 'https://www.googleapis.com/auth/drive.file';
  const DISCOVERY_DOC = 'https://www.googleapis.com/discovery/v1/apis/drive/v3/rest';
  const ROOT_FOLDER_NAME = 'DriveVault_Data';

  let tokenClient = null;
  let gapiInited = false;
  let gisInited = false;
  let rootFolderId = null;
  let accessToken = null;

  // ─── Initialization ─────────────────────────

  async function initGapi(apiKey) {
    await new Promise((resolve, reject) => {
      gapi.load('client', { callback: resolve, onerror: reject });
    });
    await gapi.client.init({
      apiKey: apiKey,
      discoveryDocs: [DISCOVERY_DOC],
    });
    gapiInited = true;
  }

  function initGis(clientId, callback) {
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      callback: (tokenResponse) => {
        if (tokenResponse.error) {
          callback(null, tokenResponse.error);
          return;
        }
        accessToken = tokenResponse.access_token;
        callback(tokenResponse);
      },
    });
    gisInited = true;
  }

  function requestAccess() {
    if (!gisInited) throw new Error('GIS not initialized');
    if (accessToken) {
      tokenClient.requestAccessToken({ prompt: '' });
    } else {
      tokenClient.requestAccessToken({ prompt: 'consent' });
    }
  }

  function isReady() {
    return gapiInited && gisInited && !!accessToken;
  }

  // ─── Helpers ────────────────────────────────

  async function findFolder(name, parentId) {
    const q = `name='${name}' and mimeType='application/vnd.google-apps.folder' and trashed=false` +
              (parentId ? ` and '${parentId}' in parents` : '');
    const resp = await gapi.client.drive.files.list({
      q,
      fields: 'files(id, name)',
      spaces: 'drive',
    });
    return resp.result.files?.[0] || null;
  }

  async function createFolder(name, parentId) {
    const metadata = {
      name,
      mimeType: 'application/vnd.google-apps.folder',
    };
    if (parentId) metadata.parents = [parentId];

    const resp = await gapi.client.drive.files.create({
      resource: metadata,
      fields: 'id, name',
    });
    return resp.result;
  }

  async function ensureRootFolder(configRootId) {
    if (configRootId) {
      rootFolderId = configRootId;
      return;
    }
    const existing = await findFolder(ROOT_FOLDER_NAME, null);
    if (existing) {
      rootFolderId = existing.id;
    } else {
      const created = await createFolder(ROOT_FOLDER_NAME, null);
      rootFolderId = created.id;
    }
  }

  // ─── CRUD Operations ───────────────────────

  /**
   * Create a new record:
   * 1. Create folder with record ID inside root
   * 2. Upload _metadata.json with structured data
   * 3. Upload all attached files
   */
  async function createRecord(recordData, files, onProgress) {
    if (!rootFolderId) throw new Error('Root folder not set');

    // Check if folder already exists
    const existing = await findFolder(recordData.id, rootFolderId);
    if (existing) {
      throw new Error(`Ya existe un registro con ID "${recordData.id}"`);
    }

    // 1. Create record folder
    const folder = await createFolder(recordData.id, rootFolderId);
    const folderId = folder.id;

    // 2. Upload metadata
    const metadata = {
      id: recordData.id,
      name: recordData.name,
      location: recordData.location || '',
      date: recordData.date || '',
      description: recordData.description || '',
      customFields: recordData.customFields || {},
      createdAt: new Date().toISOString(),
      files: [],
    };

    // 3. Upload attached files
    const totalFiles = files.length + 1; // +1 for metadata
    let completed = 0;

    for (const file of files) {
      const uploaded = await uploadFile(file, folderId);
      metadata.files.push({
        id: uploaded.id,
        name: file.name,
        mimeType: file.type,
        size: file.size,
      });
      completed++;
      if (onProgress) onProgress(completed, totalFiles);
    }

    // Upload metadata JSON
    await uploadJsonFile('_metadata.json', metadata, folderId);
    completed++;
    if (onProgress) onProgress(completed, totalFiles);

    return { folderId, metadata };
  }

  /**
   * Upload a file to a Drive folder using multipart upload
   */
  async function uploadFile(file, folderId) {
    const metadata = {
      name: file.name,
      parents: [folderId],
    };

    const form = new FormData();
    form.append(
      'metadata',
      new Blob([JSON.stringify(metadata)], { type: 'application/json' })
    );
    form.append('file', file);

    const resp = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form,
      }
    );

    if (!resp.ok) {
      const err = await resp.json();
      throw new Error(err.error?.message || 'Error uploading file');
    }
    return resp.json();
  }

  /**
   * Upload a JSON file (metadata)
   */
  async function uploadJsonFile(name, data, folderId) {
    const metadata = {
      name,
      parents: [folderId],
      mimeType: 'application/json',
    };

    const form = new FormData();
    form.append(
      'metadata',
      new Blob([JSON.stringify(metadata)], { type: 'application/json' })
    );
    form.append(
      'file',
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    );

    const resp = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form,
      }
    );

    if (!resp.ok) throw new Error('Error uploading metadata');
    return resp.json();
  }

  /**
   * Update metadata JSON (overwrite existing)
   */
  async function updateMetadata(folderId, metadata) {
    // Find existing _metadata.json
    const q = `name='_metadata.json' and '${folderId}' in parents and trashed=false`;
    const listResp = await gapi.client.drive.files.list({
      q,
      fields: 'files(id)',
    });

    const metaFile = listResp.result.files?.[0];
    if (!metaFile) throw new Error('Metadata file not found');

    // Update content
    const resp = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${metaFile.id}?uploadType=media`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(metadata, null, 2),
      }
    );

    if (!resp.ok) throw new Error('Error updating metadata');
    return resp.json();
  }

  /**
   * List all record folders
   */
  async function listRecords() {
    if (!rootFolderId) throw new Error('Root folder not set');

    const resp = await gapi.client.drive.files.list({
      q: `'${rootFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
      fields: 'files(id, name, createdTime)',
      orderBy: 'createdTime desc',
      pageSize: 100,
    });

    const folders = resp.result.files || [];
    const records = [];

    for (const folder of folders) {
      try {
        const meta = await getMetadata(folder.id);
        if (meta) {
          meta._folderId = folder.id;
          records.push(meta);
        }
      } catch (e) {
        // Skip folders without valid metadata
        console.warn(`Skipping folder ${folder.name}:`, e);
      }
    }

    return records;
  }

  /**
   * Get metadata for a record folder
   */
  async function getMetadata(folderId) {
    const q = `name='_metadata.json' and '${folderId}' in parents and trashed=false`;
    const listResp = await gapi.client.drive.files.list({
      q,
      fields: 'files(id)',
    });

    const metaFile = listResp.result.files?.[0];
    if (!metaFile) return null;

    const resp = await fetch(
      `https://www.googleapis.com/drive/v3/files/${metaFile.id}?alt=media`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    if (!resp.ok) return null;
    return resp.json();
  }

  /**
   * Get files in a record folder (excluding _metadata.json)
   */
  async function getRecordFiles(folderId) {
    const resp = await gapi.client.drive.files.list({
      q: `'${folderId}' in parents and name!='_metadata.json' and trashed=false`,
      fields: 'files(id, name, mimeType, size, webViewLink, webContentLink, thumbnailLink)',
    });
    return resp.result.files || [];
  }

  /**
   * Delete a record (folder and all contents)
   */
  async function deleteRecord(folderId) {
    await gapi.client.drive.files.delete({ fileId: folderId });
  }

  /**
   * Delete a single file
   */
  async function deleteFile(fileId) {
    await gapi.client.drive.files.delete({ fileId });
  }

  /**
   * Add files to existing record
   */
  async function addFilesToRecord(folderId, files, existingMetadata, onProgress) {
    const newFilesMeta = [];
    let completed = 0;

    for (const file of files) {
      const uploaded = await uploadFile(file, folderId);
      newFilesMeta.push({
        id: uploaded.id,
        name: file.name,
        mimeType: file.type,
        size: file.size,
      });
      completed++;
      if (onProgress) onProgress(completed, files.length);
    }

    // Update metadata
    existingMetadata.files = [...(existingMetadata.files || []), ...newFilesMeta];
    await updateMetadata(folderId, existingMetadata);

    return newFilesMeta;
  }

  /**
   * Get a download/view URL for a file
   */
  function getFileUrl(fileId) {
    return `https://drive.google.com/file/d/${fileId}/view`;
  }

  // ─── Public API ─────────────────────────────

  return {
    initGapi,
    initGis,
    requestAccess,
    isReady,
    ensureRootFolder,
    createRecord,
    listRecords,
    getMetadata,
    getRecordFiles,
    deleteRecord,
    deleteFile,
    addFilesToRecord,
    updateMetadata,
    getFileUrl,
    get rootFolderId() { return rootFolderId; },
    get accessToken() { return accessToken; },
  };
})();
