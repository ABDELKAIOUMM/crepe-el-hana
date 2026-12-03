/* ═══════════════════════════════════════════════════════════════════
   مكتبة مشتركة — لوحة التحكم + الموقع
   ───────────────────────────────────────────────────────────────────
   • تحميل الصور المرفوعة من IndexedDB (تخزين دائم بلا حدود)
   • قواعد الصور الميتة (مصدر واحد للجميع)
   • أدوات مساعدة

   لازم تتحمّل **قبل** admin.js و site-data.js.
   ═══════════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var LS_KEY   = 'crepeElHana_data_v1';
  var SCALE_KEY= 'crepeElHana_scale_v1';
  var IMGS_KEY = 'crepeElHana_images_v1';
  var IDB_NAME = 'crepeElHanaImg';
  var IDB_STORE= 'imgs';

  /* ═══ قواعد الصور الميتة — مصدر واحد ═══
     أي مسار هنا بيعني إن الصورة اتشالت من السيرفر.
     ملاحظة مهمة: مسارات images/upload/ مش ميتة أبداً —
     الصور المرفوعة بتتخزن في IndexedDB عند العميل. */
  var DEAD_RE = /sq-professional-overhead|professional-overhead-pizza-isolated/i;

  /* مفيش صورة بديلة ثابتة — أي مسار ثابت = 404 */
  var SEC_FALLBACK = {};

  function isUploadPath(p) {
    return !!p && (p.indexOf('images/upload/') === 0 || p.indexOf('data:image') === 0);
  }

  function isDeadPath(p) {
    if (!p) return true;
    if (p.indexOf('data:image') === 0) return false;
    if (isUploadPath(p)) return false;   /* دايماً صالح */
    return DEAD_RE.test(p);
  }

  /* ═══════════════════════════════════════════════════════════════
     سياسة أسماء وملفات الصور — مصدر واحد للجميع
     ─────────────────────────────────────────────────────────────
     ليه دي مهمة؟
     أي ملف صور بنرفعه بيتنشر على GitHub Pages وبيت referenced
     من data.json. لو الاسم مش «آمن» ⇒ الصورة بتظهر 404 وهي
     موجودة فعلاً في الـdata.json ⇒壊掉的 روابط.

     القواعد (مُطبَّقة على **كل** مسارات images/upload/):
       1) ASCII فقط — الأسماء العربية والرموز بتتلف
       2) الامتداد لازم يكون صورة معروفة
       3) **ممنوع** البادئة `_` أو `.` — دي بتخلي Jekyll
          يتجاهل الملف (والـ`.nojekyll` ممكن يتشال بالخطأ
          بعدين ⇒ 404 فجأة)
       4) ممنوع المسافات والأقواس المربعة و `..`
       5) طول محدود

     الدالة الوحيدة اللي تبني المسار هي buildUploadPath() —
     أي مكان تاني يبني مسار صورة لازم يستخدمها.
     ═══════════════════════════════════════════════════════════════ */
  var UPLOAD_DIR = 'images/upload/';
  var IMG_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'];

  /* اسم ملف واحد آمن — بدون مسار */
  function safeFileName(name) {
    var n = String(name == null ? '' : name);
    /* شيل المسار لو حد مدّ文件名 كامل */
    n = n.replace(/\\/g, '/');
    var parts = n.split('/');
    n = parts[parts.length - 1] || '';

    var dot = n.lastIndexOf('.');
    var stem = dot > 0 ? n.slice(0, dot) : n;
    var ext = dot > 0 ? n.slice(dot + 1).toLowerCase() : '';

    /* الامتداد لازم يكون صورة معروفة — غير كده نرميه */
    if (IMG_EXT.indexOf(ext) === -1) ext = '';

    /* ASCII + رموز آمنة فقط */
    var safe = stem.replace(/[^A-Za-z0-9._-]+/g, '-')
                   .replace(/-{2,}/g, '-')
                   .replace(/[-.]+$/g, '');   /* نشيل النقطة/الداش في الآخر بس */

    /* ⚠️ القاعدة الذهبية: ممنوع _ أو . في أول اسم
       (Jekyll بيتجاهلهم ⇒ 404 على الموقع).
       لازم نعمل ده **قبل** ما نشيل النقطة الأولى. */
    var guard = 0;
    while ((safe.charAt(0) === '_' || safe.charAt(0) === '.') && guard < 20) {
      safe = 'img-' + safe.replace(/^[_.]+/, '');
      guard++;
    }
    /* ونظّف أي _ أو . متبقّي في الأول (حالة نادرة) */
    safe = safe.replace(/^[_.]+/, '');
    if (!safe) safe = 'image';

    /* طول محدود — من غير ما نكسر الامتداد */
    if (safe.length > 60) safe = safe.slice(0, 60).replace(/[-.]+$/, '');

    return safe + (ext ? '.' + ext : '');
  }

  /* ═══ المسار الكامل داخل images/upload/ — المصدر الوحيد ═══ */
  function buildUploadPath(fileName) {
    return UPLOAD_DIR + safeFileName(fileName);
  }

  /* ═══ فحوص المسار — للحماية من أي مصدر تاني ═══ */

  /* هل المسار «آمن للتشر»؟ بيرجع {ok, reason} */
  function auditPath(p) {
    if (!p || typeof p !== 'string') return { ok: false, reason: 'مسار فارغ' };
    if (p.indexOf('data:image') === 0) return { ok: true, inline: true };
    if (p.indexOf(UPLOAD_DIR) !== 0) {
      /* مسار مش مرفوع — لازم يكون موجود فعلاً في المستودع */
      return { ok: true, external: true };
    }
    var base = p.slice(UPLOAD_DIR.length);
    if (!base) return { ok: false, reason: 'اسم ملف فارغ' };
    if (base.indexOf('/') !== -1) return { ok: false, reason: 'مسار متداخل غير مسموح' };
    if (base.indexOf('..') !== -1) return { ok: false, reason: 'يحتوي .. (خطر)' };
    if (base.charAt(0) === '_' || base.charAt(0) === '.') {
      return { ok: false, reason: 'الاسم يبدأ بـ _ أو . — Jekyll هيتجاهله (404)' };
    }
    if (!/^[A-Za-z0-9._-]+$/.test(base)) {
      return { ok: false, reason: 'الاسم فيه حروف غير آمنة' };
    }
    var dot = base.lastIndexOf('.');
    var ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
    if (IMG_EXT.indexOf(ext) === -1) return { ok: false, reason: 'امتداد غير مدعوم: ' + (ext || '—') };
    if (dot <= 0) return { ok: false, reason: 'الاسم مفيهوش امتداد' };
    return { ok: true };
  }

  /* تطبيع المسار القديم/الخبيث → المسار الآمن المقابل
     (بنستخدمه للترحيل). لو المسار آمن ⇒ نفسه. */
  function normalizePath(p) {
    if (!p || typeof p !== 'string') return p;
    if (p.indexOf('data:image') === 0) return p;
    if (p.indexOf(UPLOAD_DIR) !== 0) return p;
    var base = p.slice(UPLOAD_DIR.length);
    return buildUploadPath(base);
  }

  /* ═══════════ IndexedDB ═══════════ */
  var _db = null, _dbFailed = false, _cache = {};

  function openDb() {
    return new Promise(function (res, rej) {
      if (_db) return res(_db);
      if (_dbFailed) return rej(new Error('idb unavailable'));
      var idb = global.indexedDB;
      if (!idb) { _dbFailed = true; return rej(new Error('no indexedDB')); }
      try {
        var rq = idb.open(IDB_NAME, 1);
        rq.onupgradeneeded = function (e) {
          var db = e.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        rq.onsuccess = function (e) { _db = e.target.result; res(_db); };
        rq.onerror = function (e) { _dbFailed = true; rej(e.target.error || new Error('idb error')); };
      } catch (e) { _dbFailed = true; rej(e); }
    });
  }

  function idbPut(path, dataUrl) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(dataUrl, path);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function (e) { rej(e.target.error || new Error('idb write')); };
      });
    });
  }

  function idbGet(path) {
    return openDb().then(function (db) {
      return new Promise(function (res) {
        try {
          var tx = db.transaction(IDB_STORE, 'readonly');
          var rq = tx.objectStore(IDB_STORE).get(path);
          rq.onsuccess = function () { res(rq.result || null); };
          rq.onerror = function () { res(null); };
        } catch (e) { res(null); }
      });
    }).catch(function () { return null; });
  }

  function idbDel(path) {
    return openDb().then(function (db) {
      return new Promise(function (res) {
        try {
          var tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).delete(path);
          tx.oncomplete = function () { res(true); };
          tx.onerror = function () { res(false); };
        } catch (e) { res(false); }
      });
    }).catch(function () { return false; });
  }

  function idbKeys() {
    return openDb().then(function (db) {
      return new Promise(function (res) {
        try {
          var tx = db.transaction(IDB_STORE, 'readonly');
          var rq = tx.objectStore(IDB_STORE).getAllKeys();
          rq.onsuccess = function () { res(rq.result || []); };
          rq.onerror = function () { res([]); };
        } catch (e) { res([]); }
      });
    }).catch(function () { return []; });
  }

  function cacheGet(path) { return _cache[path] || null; }
  function cacheSet(path, du) { if (path && du) _cache[path] = du; }
  function cacheDel(path) { delete _cache[path]; }

  /* ═══════════ تحميل الصور من IndexedDB ═══════════
     بنجيب كل الصور المرفوعة ونحطها في الـmanifest كـdataUrl،
     فالموقع يقدر يعرضها. */
  function loadUploadedImages(cb) {
    idbKeys().then(function (keys) {
      if (!keys.length) { cb && cb([]); return; }
      Promise.all(keys.map(function (k) {
        return idbGet(k).then(function (du) {
          if (du) { _cache[k] = du; return { path: k, dataUrl: du }; }
          return null;
        });
      })).then(function (list) {
        list = list.filter(Boolean);
        cb && cb(list);
      });
    }).catch(function () { cb && cb([]); });
  }

  /* ═══════════ قراءة metadata الصور من localStorage ═══════════ */
  function readImagesMeta() {
    try {
      return JSON.parse(localStorage.getItem(IMGS_KEY) || 'null') || [];
    } catch (e) { return []; }
  }

  function readSavedData() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { return null; }
  }

  global.CH = {
    LS_KEY: LS_KEY, SCALE_KEY: SCALE_KEY, IMGS_KEY: IMGS_KEY,
    IDB_NAME: IDB_NAME, IDB_STORE: IDB_STORE,
    DEAD_RE: DEAD_RE, SEC_FALLBACK: SEC_FALLBACK,
    isUploadPath: isUploadPath, isDeadPath: isDeadPath,
    UPLOAD_DIR: UPLOAD_DIR, IMG_EXT: IMG_EXT,
    safeFileName: safeFileName, buildUploadPath: buildUploadPath,
    auditPath: auditPath, normalizePath: normalizePath,
    openDb: openDb, idbPut: idbPut, idbGet: idbGet, idbDel: idbDel, idbKeys: idbKeys,
    cacheGet: cacheGet, cacheSet: cacheSet, cacheDel: cacheDel,
    loadUploadedImages: loadUploadedImages,
    readImagesMeta: readImagesMeta, readSavedData: readSavedData
  };
})(typeof window !== 'undefined' ? window : this);
