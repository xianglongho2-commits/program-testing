(function (global) {
  'use strict';

  const DB_NAME = 'fsae_tire_manager_v1';
  const DB_VERSION = 1;
  let dbInstance = null;

  function openDB() {
    if (dbInstance) return Promise.resolve(dbInstance);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('tires')) {
          const s = db.createObjectStore('tires', { keyPath: 'id' });
          s.createIndex('code', 'code', { unique: true });
          s.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('logs')) {
          const s = db.createObjectStore('logs', { keyPath: 'id' });
          s.createIndex('tireId', 'tireId', { unique: false });
          s.createIndex('date', 'date', { unique: false });
        }
        if (!db.objectStoreNames.contains('photos')) {
          const s = db.createObjectStore('photos', { keyPath: 'id' });
          s.createIndex('tireId', 'tireId', { unique: false });
          s.createIndex('logId', 'logId', { unique: false });
        }
      };
      req.onsuccess = (e) => {
        dbInstance = e.target.result;
        resolve(dbInstance);
      };
      req.onerror = (e) => {
        reject(e.target.error || new Error('无法打开本地数据库 IndexedDB'));
      };
    });
  }

  function reqToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function withStore(storeNames, mode, fn) {
    return openDB().then((db) => {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeNames, mode);
        let result;
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error || new Error('数据库事务失败'));
        tx.onabort = () => reject(tx.error || new Error('数据库事务中止'));
        Promise.resolve(fn(tx)).then(
          (val) => { result = val; },
          (err) => {
            try { tx.abort(); } catch (_) {}
            reject(err);
          }
        );
      });
    });
  }

  function getAllTires() {
    return withStore(['tires'], 'readonly', (tx) =>
      reqToPromise(tx.objectStore('tires').getAll())
    );
  }

  function getTireById(id) {
    return withStore(['tires'], 'readonly', (tx) =>
      reqToPromise(tx.objectStore('tires').get(id))
    );
  }

  function getTireByCode(code) {
    const clean = String(code || '').trim();
    return withStore(['tires'], 'readonly', (tx) =>
      reqToPromise(tx.objectStore('tires').index('code').get(clean))
    );
  }

  function saveTire(tire) {
    return withStore(['tires'], 'readwrite', (tx) =>
      reqToPromise(tx.objectStore('tires').put(tire))
    ).then(() => tire);
  }

  function deleteTireCascade(tireId) {
    return withStore(['tires', 'logs', 'photos'], 'readwrite', async (tx) => {
      tx.objectStore('tires').delete(tireId);
      const logs = await reqToPromise(tx.objectStore('logs').index('tireId').getAll(tireId));
      logs.forEach((l) => tx.objectStore('logs').delete(l.id));
      const photos = await reqToPromise(tx.objectStore('photos').index('tireId').getAll(tireId));
      photos.forEach((p) => tx.objectStore('photos').delete(p.id));
    });
  }

  function getLogsByTire(tireId) {
    return withStore(['logs'], 'readonly', (tx) =>
      reqToPromise(tx.objectStore('logs').index('tireId').getAll(tireId))
    ).then((list) => list.sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))));
  }

  function getAllLogs() {
    return withStore(['logs'], 'readonly', (tx) =>
      reqToPromise(tx.objectStore('logs').getAll())
    );
  }

  function saveLog(log) {
    return withStore(['logs'], 'readwrite', (tx) =>
      reqToPromise(tx.objectStore('logs').put(log))
    ).then(() => log);
  }

  function deleteLogCascade(logId) {
    return withStore(['logs', 'photos'], 'readwrite', async (tx) => {
      tx.objectStore('logs').delete(logId);
      const photos = await reqToPromise(tx.objectStore('photos').index('logId').getAll(logId));
      photos.forEach((p) => tx.objectStore('photos').delete(p.id));
    });
  }

  function getPhotosByTire(tireId) {
    return withStore(['photos'], 'readonly', (tx) =>
      reqToPromise(tx.objectStore('photos').index('tireId').getAll(tireId))
    ).then((list) => list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))));
  }

  function getAllPhotos() {
    return withStore(['photos'], 'readonly', (tx) =>
      reqToPromise(tx.objectStore('photos').getAll())
    );
  }

  function savePhotos(photoList) {
    if (!photoList || !photoList.length) return Promise.resolve([]);
    return withStore(['photos'], 'readwrite', (tx) => {
      const store = tx.objectStore('photos');
      photoList.forEach((p) => store.put(p));
    }).then(() => photoList);
  }

  function deletePhoto(photoId) {
    return withStore(['photos'], 'readwrite', (tx) =>
      reqToPromise(tx.objectStore('photos').delete(photoId))
    );
  }

  async function exportAllData() {
    const [tires, logs, photos] = await Promise.all([
      getAllTires(),
      getAllLogs(),
      getAllPhotos()
    ]);
    return {
      schema: 'fsae-tire-manager-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      tires,
      logs,
      photos
    };
  }

  function importAllData(payload, mode) {
    if (!payload || !Array.isArray(payload.tires)) {
      return Promise.reject(new Error('备份文件格式不正确'));
    }
    const tires = payload.tires || [];
    const logs = payload.logs || [];
    const photos = payload.photos || [];

    return withStore(['tires', 'logs', 'photos'], 'readwrite', async (tx) => {
      const tireStore = tx.objectStore('tires');
      const logStore = tx.objectStore('logs');
      const photoStore = tx.objectStore('photos');

      if (mode === 'overwrite') {
        tireStore.clear();
        logStore.clear();
        photoStore.clear();
        tires.forEach((t) => tireStore.put(t));
        logs.forEach((l) => logStore.put(l));
        photos.forEach((p) => photoStore.put(p));
        return { tires: tires.length, logs: logs.length, photos: photos.length };
      }

      // Merge mode: handle potential duplicate unique 'code' index safely
      const existing = await reqToPromise(tireStore.getAll());
      const codeToId = {};
      existing.forEach((e) => { codeToId[e.code] = e.id; });

      const idRemap = {};
      tires.forEach((t) => {
        const existingId = codeToId[t.code];
        if (existingId && existingId !== t.id) {
          idRemap[t.id] = existingId;
          tireStore.put(Object.assign({}, t, { id: existingId }));
        } else {
          tireStore.put(t);
        }
      });

      logs.forEach((l) => {
        const mappedTireId = idRemap[l.tireId] || l.tireId;
        logStore.put(Object.assign({}, l, { tireId: mappedTireId }));
      });

      photos.forEach((p) => {
        const mappedTireId = idRemap[p.tireId] || p.tireId;
        photoStore.put(Object.assign({}, p, { tireId: mappedTireId }));
      });

      return { tires: tires.length, logs: logs.length, photos: photos.length };
    });
  }

  global.TireDB = {
    openDB,
    getAllTires,
    getTireById,
    getTireByCode,
    saveTire,
    deleteTireCascade,
    getLogsByTire,
    getAllLogs,
    saveLog,
    deleteLogCascade,
    getPhotosByTire,
    getAllPhotos,
    savePhotos,
    deletePhoto,
    exportAllData,
    importAllData
  };
})(window);
