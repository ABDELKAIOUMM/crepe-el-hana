/* ══════════════════════════════════════════════════════════
   لوحة تحكم كريب الهنا — المنطق
   ══════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var PASS = 'hana2026';           // كلمة سر الدخول
  var LS_KEY = 'crepeElHana_data_v1';
  var SCALE_KEY = 'crepeElHana_scale_v1';
  var IMGS_KEY = 'crepeElHana_images_v1';
  /* ═══ لائحة الصور المحذوفة (tombstones) ═══
     لو حذفنا صورة من الـCMS، لازم تفضل محذوفة بعد إعادة التحميل.
     والسبب: الـmanifest المنشور (data._images) لسه فيها، فلو بن rebuilding
     القائمة منه هترجع الصور المحذوفة تاني — وده بالظبط تناوب «الصور بترجع».
     فبنسجل المسارات المحذوفة هنا وبنستثنيها من كل دمج ونشر. */
  var DEL_KEY = 'crepeElHana_deleted_images_v1';
  var deletedPaths = {};

  var data = null;       // بيانات الموقع
  var images = [];       // الصور المتاحة (مسار + اسم)
  var scale = {};        // معاملات تكبير النصوص
  var dirty = false;
  var curMenu = 0;
  var curCat = 'pizza';
  var selImg = null;
  var curConfirm = null;

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  /* ═══════════ 1) الحفظ والتحميل ═══════════ */
  function loadAll() {
    data = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    scale = JSON.parse(localStorage.getItem(SCALE_KEY) || 'null') || {};
    images = JSON.parse(localStorage.getItem(IMGS_KEY) || 'null') || [];
    try {
      deletedPaths = JSON.parse(localStorage.getItem(DEL_KEY) || 'null') || {};
      if (!deletedPaths || typeof deletedPaths !== 'object') deletedPaths = {};
    } catch (e) { deletedPaths = {}; }
  }

  /* تسجيل/إلغاء مسار محذوف */
  function markDeleted(path, on) {
    if (on) deletedPaths[path] = Date.now();
    else delete deletedPaths[path];
    try { localStorage.setItem(DEL_KEY, JSON.stringify(deletedPaths)); } catch (e) { /* تجاهل */ }
  }

  /* ═══ رجوع صورة محذوفة (undelete) ═══
     ⚠️ لو المستخدم ربط صورة بمنتج، أي «تومبستون» (أثر حذف قديم)
     لنفس المسار لازم يتمسح — وإلا:
       - saveData() هيمسح الربط (stripDeleted)
       - publish.js هيمسح الملف من السيرفر
     وده كان سبب إن صورة المنتج بتختفي مع كل نشر. */
  function undeletePath(path) {
    if (!path) return false;
    var had = false;
    if (deletedPaths[path]) { delete deletedPaths[path]; had = true; }
    /* نحذف كمان التوامس اللي بتشير لنفس الصورة (baseImgPath) */
    try {
      var b = baseImgPath(path);
      Object.keys(deletedPaths).forEach(function (k) {
        if (baseImgPath(k) === b) { delete deletedPaths[k]; had = true; }
      });
    } catch (e) { /* تجاهل */ }
    if (had) {
      try { localStorage.setItem(DEL_KEY, JSON.stringify(deletedPaths)); } catch (e) { /* تجاهل */ }
    }
    return had;
  }

  /* ═══════════ مزامنة catalog من menu ═══════════
     الـCMS بيعدّل data.menu، والـcatalog نفس الأصناف بصيغة تانية.
     لو ما زامنّاهم، الملف المنشور يبقى فيه تضارب (menu محدّث وcatalog قديم).
     فقبل الحفظ/النشر بنم��ّن الـcatalog من الـmenu. */
  function syncCatalogFromMenu() {
    if (!data || !data.menu || !data.menu.length) return;
    var cat = data.catalog || {};
    if (!Object.keys(cat).length) { cat = {}; }
    data.menu.forEach(function (sec) {
      var key = sec.key;
      if (!cat[key]) {
        cat[key] = { title: sec.title || key, crumb: sec.title || key, eyebrow: '', intro: sec.desc || '', items: [] };
      }
      cat[key].title = sec.title || cat[key].title;
      cat[key].crumb = cat[key].crumb || sec.title || key;
      if (sec.desc) cat[key].intro = sec.desc;

      var byId = {}, byName = {};
      (cat[key].items || []).forEach(function (ci, i) { if (ci.id) byId[ci.id] = i; byName[ci.name] = i; });

      (sec.items || []).forEach(function (it) {
        var idx = (it.id && byId[it.id] !== undefined) ? byId[it.id]
                : (byName[it.name] !== undefined ? byName[it.name] : -1);
        var price = null;
        if (it.sizes && it.sizes.length) price = it.sizes[0].price;
        else if (it.price !== undefined && it.price !== null) price = it.price;
        else if (it.small !== undefined && it.small !== null) price = it.small;
        else if (it.medium !== undefined && it.medium !== null) price = it.medium;
        else if (it.large !== undefined && it.large !== null) price = it.large;

        if (idx === -1) {
          var ni = {
            id: it.id || (key + '-' + it.name),
            name: it.name,
            price: price == null ? 0 : price,
            img: it.img || (cat[key].items[idx] && cat[key].items[idx].img) || '',
            tag: 'مميز',
            desc: it.desc || '',
            menuKey: key
          };
          cat[key].items.push(ni);
          byId[ni.id] = cat[key].items.length - 1;
          byName[ni.name] = cat[key].items.length - 1;
          return;
        }
        var ci = cat[key].items[idx];
        if (it.name) ci.name = it.name;
        if (it.desc !== undefined && it.desc !== null) ci.desc = it.desc;
        /* الصورة: لو الـmenu عنده صورة ⇒ تنطبق.
           ⚠️ لو الـmenu فاضي (img='') مش بنمسح صورة الـcatalog.
           كان ده بيمسح صور أصناف كاملة لو الـmenu اتنشر ناقص. */
        if (it.img !== undefined && it.img !== null && it.img !== '') {
          ci.img = it.img;
        }
        if (price !== null && price !== undefined) ci.price = price;
        ci.menuKey = key;
      });
    });
    data.catalog = cat;
  }

  /* ═══ هل المسار مربوط في data.json المنشور؟ ═══
     ⇒ الصورة «مستعملة» رسمياً (المستخدم نشرها) ⇒ أثر الحذف القديم
       ما يقدرش يمسحها. */
  function publishedHas(path) {
    if (!path || !publishedBase) return false;
    try {
      var found = false;
      var scan = function (obj) {
        if (found || !obj || typeof obj !== 'object') return;
        if (Array.isArray(obj)) { obj.forEach(scan); return; }
        Object.keys(obj).forEach(function (k) {
          if (found) return;
          if ((k === 'img' || k === 'path') && obj[k] === path) { found = true; return; }
          scan(obj[k]);
        });
      };
      scan(publishedBase.menu); scan(publishedBase.catalog); scan(publishedBase.content);
      return found;
    } catch (e) { return false; }
  }

  /* بصمة المحتوى — بتتغير لما أي صورة/اسم/سعر يتغير */
  function fingerprint(d) {
    try {
      var s = JSON.stringify({
        m: (d.menu || []).map(function (sec) {
          return [sec.key, (sec.items || []).map(function (it) {
            return [it.id || it.name, it.name, it.img, it.price, it.sizes];
          })];
        }),
        c: d.content && d.content.sections ? d.content.sections.map(function (x) {
          return [x.key, x.title, x.img];
        }) : []
      });
      var h = 5381;
      for (var i = 0; i < s.length; i++) { h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; }
      return h + ':' + s.length;
    } catch (e) { return 'err'; }
  }

  function saveData(silent) {
    /* ═══ تنظيف شامل للعلامة __noImg ═══
       ⚠️ العلامة دي كانت بتتخزّن في localStorage ⇒ مرة واحدة تتمسح
       صورة بالغلط، تفضل ممسوحة للأبد (ومش بترجع حتى لو data.json اتصلّح).
       بنشيلها من كل مكان: menu + catalog. */
    try {
      /* ═══ الحذف النهائي: نفضّي كل مرجع لصورة محذوفة ═══
         ده آخر خط دفاع — بيضمن إن الصورة المحذوفة ما ترجعش
         في أي حفظ بعدي (ولا في الـmanifest ولا في الـdata).

         ⚠️ استثناء مهم: مسار **مربوط في data.json المنشور فعلاً**
         ما ينمسحش بإثر قديم — لأن ده معناه المستخدم عايز الصورة
         موجودة (هو اللي نشرها). الحذف الصريح في الجلسة الحالية
         بيتمرّر من غير استثناء (isDel بيتحقق من deletedPaths). */
      var isDel = function (p) {
        if (!p) return false;
        var b = baseImgPath(p);
        var tomb = !!deletedPaths[p] || !!deletedPaths[b]
          || Object.keys(deletedPaths).some(function (k) { return baseImgPath(k) === b; });
        if (!tomb) return false;
        /* ⚠️ الصورة مربوطة في data.json المنشور ⇒ هي «مستعملة» رسمياً
           ⇒ أثر الحذف القديم ما يمسحهاش.
           (ده كان سبب إن صورة المنتج تختفي مع كل نشر.) */
        if (publishedHas(p) || publishedHas(b)) return false;
        return true;
      };
      var stripDeleted = function (obj) {
        (obj || []).forEach(function (it) {
          if (it.__noImg) delete it.__noImg;
          if (it.img && isDel(it.img)) it.img = '';
        });
      };
      (data.menu || []).forEach(function (sec) { stripDeleted(sec.items); });
      Object.keys(data.catalog || {}).forEach(function (k) {
        stripDeleted((data.catalog[k] || {}).items);
      });
      /* صور الأقسام + الخلفية */
      stripDeleted(data.content && data.content.sections);
      if (data.content && data.content.hero && data.content.hero.img && isDel(data.content.hero.img)) {
        data.content.hero.img = '';
      }
      /* ═══ البنية الجديدة: مفيش manifest ولا لائحة محذوفات ═══
         كل صور الموقع في مجلد images/ ومسارها واحد في البيانات.
         الحذف بيشيل الصورة من المراجع ومن الملفات على GitHub — فمفيش
         حاجة لتخزين قائمة صور محذوفة. */
      delete data._images;
      delete data._deletedImages;
    } catch (e) { /* تجاهل */ }
    /* نزامن catalog مع menu الأول (عشان الملف المنشور متسق) */
    try { syncCatalogFromMenu(); } catch (e) { /* تجاهل */ }
    /* ═══ رقم المراجعة (rev) ═══
       الموقع بيقارن الـrev المنشور بالمحفوظ في localStorage ⇒ لو مختلف،
       النسخة المحلية قديمة و site's عنده purge ويحمّل الأحدث.
       ده يمنع ظهور صور/أسعار قديمة للزائر.

       مهم: بنحسب البصمة من المحتوى نفسه، وبنزيد الـrev بس لو
       المحتوى اتغيّر فعلاً (مش في كل حفظ). */
    try {
      var fp = fingerprint(data);
      if (data.__fp !== fp) {
        data.__fp = fp;
        data.rev = (parseInt(data.rev, 10) || 0) + 1;
      }
    } catch (e) { /* تجاهل */ }
    /* ═══ مفيش manifest مخزّن — بيتولّد من مجلد images/ ═══ */
    /* بنحفظ الصور المرفوعة في IndexedDB (مساحة مفتوحة)،
       وlocalStorage بياخد البيانات بس — من غير dataUrls.
       ده بيخلي الحفظ مضمون مهما عدد الصور. */
    try {
      var imgsMeta = images.map(function (im) {
        var c = {}; for (var k in im) if (Object.prototype.hasOwnProperty.call(im, k)) c[k] = im[k];
        delete c.dataUrl;         /* الصورة في IndexedDB */
        return c;
      });
      localStorage.setItem(LS_KEY, JSON.stringify(data));
      localStorage.setItem(SCALE_KEY, JSON.stringify(scale));
      localStorage.setItem(IMGS_KEY, JSON.stringify(imgsMeta));
      localStorage.setItem(DEL_KEY, JSON.stringify(deletedPaths));
    } catch (e) {
      /* 공간 ضيق فعلاً ⇒ نحذف أقدم الصور غير المستخدمة ونعيد المحاولة */
      if (!freeUpSpace()) {
        setSaveState('dirty');
        if (!silent) toast('❌ مفيش مساحة كافية للحفظ — امسح صور قديمة أو صدّر الملف', 'err');
        return false;
      }
      try {
        var imgsMeta2 = images.map(function (im) {
          var c = {}; for (var k in im) if (Object.prototype.hasOwnProperty.call(im, k)) c[k] = im[k];
          delete c.dataUrl;
          return c;
        });
        localStorage.setItem(LS_KEY, JSON.stringify(data));
        localStorage.setItem(SCALE_KEY, JSON.stringify(scale));
        localStorage.setItem(IMGS_KEY, JSON.stringify(imgsMeta2));
        localStorage.setItem(DEL_KEY, JSON.stringify(deletedPaths));
      } catch (e2) {
        setSaveState('dirty');
        if (!silent) toast('❌ الحفظ فشل: ' + (e2 && e2.name ? e2.name : 'خطأ'), 'err');
        return false;
      }
    }
    dirty = false;
    setSaveState('saved');
    if (!silent) toast('✅ اتحفظ كل التعديلات', 'ok');
    return true;
  }

  /* بنشيل أقدم الصور المرفوعة اللي مش مستخدمة في أي صنف
     (من localStorage ومن IndexedDB) لحدى ما يبقى فيه مكان. */
  function freeUpSpace() {
    try {
      var used = {};
      (data.menu || []).forEach(function (s) {
        (s.items || []).forEach(function (it) { if (it.img) used[it.img] = 1; });
      });
      if (data.content && data.content.sections) {
        data.content.sections.forEach(function (s) { if (s.img) used[s.img] = 1; });
      }
      var withData = images.filter(function (im) { return im.dataUrl || im.path; });
      withData.sort(function (a, b) { return (a.__t || 0) - (b.__t || 0); });
      for (var i = 0; i < withData.length; i++) {
        var im = withData[i];
        if (used[im.path]) continue;          /* مستخدمة في صنف — ما نمسحهاش */
        images = images.filter(function (x) { return x.path !== im.path; });
        cacheDel(im.path);
        idbDel(im.path);
        try {
          localStorage.setItem(IMGS_KEY, JSON.stringify(images.map(function (x) {
            var c = {}; for (var k in x) if (Object.prototype.hasOwnProperty.call(x, k)) c[k] = x[k];
            delete c.dataUrl; return c;
          })));
          localStorage.setItem(LS_KEY, JSON.stringify(data));
          return true;
        } catch (e) { /* لسه مش كفاية */ }
      }
      return false;
    } catch (e) { return false; }
  }

  function setSaveState(s) {
    var el = $('#saveState');
    el.className = 'save-state ' + s;
    el.textContent = s === 'dirty' ? '● فيه تعديلات' : (s === 'saved' ? '● محفوظ' : '● محفوظ');
  }

  /* ═══ حفظ تلقائي مؤجّل ═══
     ⚠️ المشكلة القديمة: markDirty() كان بيغير الفلاج بس.
     فلو المستخدم رفع صورة وبعدين عمل refresh (أو فتح اللوحة تاني)
     ⇒ التعديل ضاع وlocalStorage فضل فاضي ⇒ الصورة مرتبطةش بالمصنف.
     الحل: كل تعديل بيتحفظ تلقائياً بعد لحظة (debounce).
     الحفظات المتقاربة بتتجمّع في حفظ واحد. */
  var autoSaveTimer = null;
  function markDirty() {
    dirty = true;
    setSaveState('dirty');
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(function () {
      autoSaveTimer = null;
      try { saveData(true); } catch (e) { /* تجاهل */ }
    }, 700);
  }
  /* حفظ فوري (بلا انتظار) — بنستخدمو بعد كل عملية رفع/حذف صورة */
  function flushSave() {
    if (autoSaveTimer) { clearTimeout(autoSaveTimer); autoSaveTimer = null; }
    try { saveData(true); } catch (e) { /* تجاهل */ }
  }

  /* ═══════════ 2) تحميل من data.json (أول مرة) ═══════════ */
  var publishedBase = null;   /* نسخة data.json المنشورة — مصدر الحقيقة */

  function fetchDefaults() {
    return fetch('data.json?v=' + Date.now())
      .then(function (r) { return r.json(); })
      .then(function (d) {
        publishedBase = d;
        data = d;
        scanImages();
        saveData(true);
      });
  }

  /* ═══ مصدر واحد للحقيقة ═══
     كل الصور في مجلد images/ — والـmanifest بيتولّد من المسارات
     المعرّفة في البيانات + الصور المرفوعة من اللوحة.
     مفيش _images مخزّن في data.json. */
  function collectImageRefs(o, refs) {
    if (!o || typeof o !== 'object') return refs;
    if (Array.isArray(o)) { o.forEach(function (x) { collectImageRefs(x, refs); }); return refs; }
    Object.keys(o).forEach(function (k) {
      if ((k === 'img' || k === 'path') && typeof o[k] === 'string' && o[k]) refs[o[k]] = 1;
      else collectImageRefs(o[k], refs);
    });
    return refs;
  }

  function scanImages() {
    /* نجمع كل مسارات الصور المعرّفة في البيانات */
    var refs = collectImageRefs({
      menu: data && data.menu, catalog: data && data.catalog, content: data && data.content
    }, {});
    var list = Object.keys(refs).map(function (p) {
      return { path: p, name: p.split('/').pop(), dim: '', w: 0, h: 0 };
    });
    /* ═══ نستثني الصور المحذوفة (tombstones) ═══
       من غير كده هترجع تاني من الـmanifest بعد كل reload. */
    if (Object.keys(deletedPaths).length) {
      list = list.filter(function (im) { return !im || !im.path || !deletedPaths[im.path]; });
    }
    try {
      var savedImgs = JSON.parse(localStorage.getItem(IMGS_KEY) || 'null') || [];
      savedImgs = savedImgs.filter(function (si) { return si && (!si.path || !deletedPaths[si.path]); });
      savedImgs.forEach(function (si) {
        var found = false;
        for (var i = 0; i < list.length; i++) {
          if (list[i].path === si.path) {
            /* نحافظ على الـdataUrl الموجود في localStorage */
            if (si.dataUrl && !list[i].dataUrl) list[i].dataUrl = si.dataUrl;
            list[i] = si;
            found = true; break;
          }
        }
        if (!found) list.push(si);
      });
    } catch (e) { /* تجاهل */ }
    images = list;
    /* ═══ صور المستخدم المرفوعة من IndexedDB ═══
       ⚠️ لازم نجيبها كمان: لو مرجع الصورة اتمسح من البيانات
       (أو الحفظ فشلت)، الصورة كانت بتفضل موجودة في IndexedDB
       بس بتت孤儿 ⇒ ومش بترفع مع النشر.
       بنجيبها دايماً ⇒ نشر.next بيبعتها والمصنف يقدر يستخدمها. */
    try {
      if (window.CH && CH.loadUploadedImages) {
        CH.loadUploadedImages(function (upList) {
          (upList || []).forEach(function (u) {
            if (!u || !u.path) return;
            if (deletedPaths[u.path]) return;
            /* ═══ ⚠️ مسار غير آمن (يبدأ بـ _ أو .) ⇒ منرجعوش للـmanifest ═══
               Jekyll بيستثنيه ⇒ 404 على الموقع.
               الملف الحقيقي هيتنقل للمسار الآمن في الترحيل. */
            if (CH.auditPath && !CH.auditPath(u.path).ok) return;
            var found = false;
            for (var i = 0; i < images.length; i++) {
              if (images[i].path === u.path) {
                if (!images[i].dataUrl) images[i].dataUrl = u.dataUrl;
                found = true; break;
              }
            }
            if (!found) {
              images.push({
                path: u.path, name: u.path.split('/').pop(),
                dataUrl: u.dataUrl, dim: '', w: 0, h: 0
              });
            }
          });
          renderImages();
        });
      }
    } catch (e) { /* تجاهل */ }
    repairDeadImagePaths();
    migrateImagesToIdb();
  }

  /* ── ترحيل الصور القديمة (dataUrl في localStorage) ⇒ IndexedDB ──
     ده بيحرّر مساحة localStorage وبيخلّي الحفظ مضمون بعدها. */
  function migrateImagesToIdb() {
    if (idbFailed) return;
    var pending = images.filter(function (im) { return im.dataUrl && im.path && im.path.indexOf('images/upload/') === 0; });
    if (!pending.length) return;
    pending.forEach(function (im) {
      idbPut(im.path, im.dataUrl).then(function () {
        cacheSet(im.path, im.dataUrl);
        delete im.dataUrl;                 /* نشيلها من الذاكرة بعد النقل */

        saveData(true);                   /* نحفظ النسخة الخفيفة */
      }).catch(function () { /* IndexedDB مش متاح — نخليها زي ما هي */ });
    });
  }

  /* ═══════════ 2ب) إصلاح مسارات الصور الميتة ═══════════
     لو أي صورة مربوطة بمسار مش موجود على السيرفر (404)
     — زي الصور القديمة اللي اتشالت — بنصلّحها تلقائي
     ونختار بديل صحيح من نفس القسم. */
  var DEAD_PATTERNS = (window.CH && window.CH.DEAD_RE)
    ? window.CH.DEAD_RE
    : /sq-professional-overhead|professional-overhead-pizza-isolated/i;

  /* مسار رفع المستخدم (images/upload/...) — دايماً صالح،
     لأن الصورة بتتخزن كـdataUrl في مصفوفة images مش على السيرفر. */
  function isUserUploadPath(path) {
    if (!path) return false;
    if (/^data:image\//.test(path)) return true;
    /* ⚠️ مسار الرفع من اللوحة: images/upload/...
       كان ناقص! ⇒ مسار صورة PNG مرفوعة كان بيتعامل معاه كأنه
       "صورة ميتة" ⇒دور الإصلاح كان بيمسحه من المصنف.
       ده كان السبب إن صورة المنتج المرفوعة مش بتظهر في الموقع. */
    if (/^images\/upload\//.test(path)) return true;
    if (/^assets\/upload\//.test(path)) return true;
    if (window.CH && window.CH.cacheGet && window.CH.cacheGet(path)) return true;
    return images.some(function (im) { return im.path === path; });
  }

  /* ═══ مفيش صورة بديلة ثابتة ═══
     لو القسم مالوش صورة ⇒ يفضل فاضي. مفيش صور ثابتة في الكود،
     لأن أي مسار ثابت = 404 لما الصورة مش موجودة. */
  function sectionFallbackImg(key) {
    return '';
  }

  /* ═══ صورة أمان من الثوابت المولّدة (site.js defaults) ═══
     site.js فيه __menu_default و __catalog_default دول مولّدين من data.json
     وقت البناء ⇒ هما مرجع صور سليم حتى لو data.json اتنشر ناقص. */
  function safeImgFor(item, catKey, idx) {
    try {
      /* ⚠️ صورة محذوفة ⇒ ما نرجّعهاش أبداً */
      var isDel = function (p) {
        if (!p) return false;
        if (deletedPaths[p]) return true;
        var b = baseImgPath(p);
        if (deletedPaths[b]) return true;
        Object.keys(deletedPaths).forEach(function (k) {
          if (baseImgPath(k) === b) return true;
        });
        return false;
      };
      var m = (typeof __menu_default !== 'undefined') ? __menu_default : null;
      var hit = null;
      (m || []).forEach(function (sec) {
        if (sec.key !== catKey) return;
        (sec.items || []).forEach(function (it) {
          if (!hit && it.img && !isDel(it.img) && ((item && item.id && it.id === item.id) || (item && item.name && it.name === item.name))) hit = it.img;
        });
      });
      if (!hit && idx !== undefined && idx !== null) {
        var sec2 = (m || []).filter(function (x) { return x.key === catKey; })[0];
        if (sec2 && sec2.items && sec2.items[idx] && sec2.items[idx].img) hit = sec2.items[idx].img;
      }
      if (!hit) {
        var c = (typeof __catalog_default !== 'undefined') ? __catalog_default : null;
        var csec = c && c[catKey];
        if (csec && csec.items) {
          var ci = (item && item.id) ? csec.items.filter(function (x) { return x.id === item.id; })[0]
                  : (item && item.name) ? csec.items.filter(function (x) { return x.name === item.name; })[0] : null;
          if (ci && ci.img && !isDel(ci.img)) hit = ci.img;
          else if (idx !== undefined && csec.items[idx] && csec.items[idx].img && !isDel(csec.items[idx].img)) hit = csec.items[idx].img;
        }
      }
      return hit || null;
    } catch (e) { return null; }
  }

  function itemFallbackImg(catKey, idx) {
    /* 1) data.json المنشور — المصدر الأصح على الإطلاق
          (بس لو المسار ده مش صورة مرفوعة — لأن المرفوعة لازم تفضل زي ما هي) */
    var pb = publishedBase && publishedBase.menu
      ? publishedBase.menu.filter(function (s) { return s.key === catKey; })[0] : null;
    if (pb && pb.items && pb.items[idx] && pb.items[idx].img
        && !isUserUploadPath(pb.items[idx].img)) {
      return pb.items[idx].img;
    }
    /* 2) catalog */
    var c = data && data.catalog ? data.catalog[catKey] : null;
    if (c && c.items && c.items[idx] && c.items[idx].img
        && !DEAD_PATTERNS.test(c.items[idx].img)
        && !isUserUploadPath(c.items[idx].img)) {
      return c.items[idx].img;
    }
    /* 3) menu — بس لو المسار مش ميت ومش مرفوع */
    var m = data && data.menu ? data.menu.filter(function (s) { return s.key === catKey; })[0] : null;
    if (m && m.items && m.items[idx] && m.items[idx].img
        && !DEAD_PATTERNS.test(m.items[idx].img)
        && !isUserUploadPath(m.items[idx].img)) {
      return m.items[idx].img;
    }
    /* 4) ═══ صورة خاصة بالصنف من الـmanifest ═══
       ⚠️ قبل كنا بنرجّع صورة القسم (section-*.webp) — وهي صورة أفقية
       16:9 للقسم كله، مش صورة المنتج! ⇒ كارت المنتج كان بيعرض
       صورة القسم (أو ريموت بالنص) — نفس المشكلة اللي بتشوفها.
       دلوقتي: بندوّر على صورة الصنف المسمّاة باسمه داخل images/. */
    var wanted = null;
    var itemName = null;
    var mm = data && data.menu ? data.menu.filter(function (x) { return x.key === catKey; })[0] : null;
    if (mm && mm.items && mm.items[idx]) itemName = mm.items[idx].name;

    /* تطبيع الأسماء: المسار فيه شرطات، والاسم فيه مسافات.
       مثال: سوري-برجر-بيض.webp  ⇄  سوري برجر بيض */
    function norm(x) {
      return String(x || '').replace(/\.(webp|png|jpe?g)$/i, '')
        .replace(/-\d+$/, '')       /* شيل رقم الحجم 400/600/800 */
        .replace(/^(real-)?/, '')
        .replace(/[\s_\u0640]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
    }
    /* نعمل فهرس: اسم مُطبّع → مسار الصورة (النسخة الأصلية مش الحجم) */
    var idxByName = {};
    images.forEach(function (im) {
      if (!im || !im.path) return;
      var pth = im.path;
      if (!/\.webp$/i.test(pth)) return;
      if (/-\d{2,4}\.webp$/i.test(pth)) return;   /* -400/-600/-800 */
      if (pth.indexOf('section-') >= 0) return;      /* صورة القسم مش صورة المنتج */
      var k = norm(pth.replace(/^images\//, ''));
      if (k && !idxByName[k]) idxByName[k] = pth;
    });

    if (itemName) {
      wanted = idxByName[norm(itemName)] || null;
      /* لو مش موجود بالاسم ⇒ أي صورة من نفس القسم */
      if (!wanted) {
        var secNorm = norm((mm && (mm.title || mm.key)) || catKey);
        var cand = [];
        for (var kk in idxByName) {
          if (kk.indexOf(secNorm) === 0) cand.push(idxByName[kk]);
        }
        if (cand.length) wanted = cand[idx % cand.length];
      }
    }
    if (wanted) return wanted;

    /* 5) مفيش صورة ⇒ نرجّع فاضي (مفيش صورة بديلة ثابتة) */
    return '';
  }

  function repairDeadImagePaths() {
    if (!data) return;
    var fixed = 0;

    /* 1) صور الأقسام */
    var secs = (data.content && data.content.sections) || [];
    /* الصورة المنشورة الصح لكل قسم (من data.json) */
    var publishedSec = {};
    if (publishedBase && publishedBase.content && publishedBase.content.sections) {
      publishedBase.content.sections.forEach(function (bs) { publishedSec[bs.key] = bs.img; });
    }
    secs.forEach(function (s) {
      var isUserUpload = isUserUploadPath(s.img);
      var published = publishedSec[s.key];
      /* القيمة المحفوظة من نسخة أقدم → نرجّعها للمنشور */
      if (published && !isUserUpload && s.img !== published) {
        s.img = published; fixed++;
        return;
      }
      var bad = !s.img || DEAD_PATTERNS.test(s.img);
      if (!bad && isUserUpload) return;          /* صورة مرفوعة ⇒ سيبها زي ما هي */
      if (!bad && images.length) {
        /* لو المسار موجود بس مش في الـmanifest ومش dataUrl → مش موجود على السيرفر */
        var known = images.some(function (im) { return im.path === s.img; })
          || /^images\//.test(s.img);
        if (!known && !/^data:image\//.test(s.img)) bad = true;
      }
      if (bad) { s.img = published || ''; fixed++; }
    });

    /* 2) catalog الأول — عشان الـmenu ياخد منه المسار الصح */
    if (data.catalog) {
      Object.keys(data.catalog).forEach(function (ck) {
        (data.catalog[ck].items || []).forEach(function (ci, i) {
          /* صورة مرفوعة ⇒ ما نلمسهاش أبداً */
          if (isUserUploadPath(ci.img)) return;
          var cbad = !ci.img || DEAD_PATTERNS.test(ci.img);
          if (!cbad && images.length) {
            var cknown = images.some(function (im) { return im.path === ci.img; });
            if (!cknown && !/^data:image\//.test(ci.img)) cbad = true;
          }
          if (cbad) { ci.img = itemFallbackImg(ck, i); fixed++; }
        });
      });
    }

    /* 3) صور الأصناف */
    (data.menu || []).forEach(function (sec) {
      (sec.items || []).forEach(function (it, i) {
        if (isUserUploadPath(it.img)) return;   /* صورة مرفوعة ⇒ ما نلمسهاش */
        var bad = !it.img || DEAD_PATTERNS.test(it.img);
        /* ═══ ⚠️ لو المستخدم حذف الصورة عمداً ⇒ ما نرجّعهاش ═══
           الحذف النهائي لازم يفضل حاصل — ما نرجّعش الصورة من
           الثوابت المولّدة ولا من الـmanifest. */
        if (it.img && deletedPaths[it.img]) {
          it.img = ''; fixed++; bad = true;
        }
        /* لو الصنف بلا صورة (Operators مش محذوفينها) ⇒ نجيبها من الثوابت
           المولّدة (data.json وقت البناء) أو من الـmanifest المنشور. */
        if (!it.img && !deletedPaths[baseImgPath(it.id || it.name)]) {
          var alt = safeImgFor(it, sec.key, i);
          if (alt) { it.img = alt; it.__noImg = 0; delete it.__noImg; fixed++; bad = false; }
        }
        if (!bad && images.length) {
          var known = images.some(function (im) { return im.path === it.img; })
            || /^images\//.test(it.img);
          if (!known && !/^data:image\//.test(it.img)) bad = true;
        }
        if (bad) { it.img = itemFallbackImg(sec.key, i); fixed++; }
      });
    });

    /* 4) راجعين تاني: نضمن إن كل المسارات بقت سليمة فعلاً
       (المصدر الصح = data.json المنشور) */
    var baseItems = {};
    (data.menu || []).forEach(function (s) {
      (s.items || []).forEach(function (it) { baseItems[it.id] = it.img; });
    });
    (data.menu || []).forEach(function (sec) {
      (sec.items || []).forEach(function (it) {
        if (isUserUploadPath(it.img)) return;
        if (baseItems[it.id] && (!it.img || DEAD_PATTERNS.test(it.img))) it.img = baseItems[it.id];
      });
    });

    if (fixed) {
      console.warn('[CMS] تم إصلاح ' + fixed + ' مسار صورة قديم');
      markDirty();
    }
    return fixed;
  }

  /* ═══════════ 3) الدخول ═══════════ */
  function initLogin() {
    $('#loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var v = $('#pass').value;
      if (v === PASS) {
        $('#loginErr').hidden = true;
        $('#login').hidden = true;
        $('#app').hidden = false;
        boot();
      } else {
        $('#loginErr').hidden = false;
        $('#pass').value = '';
        $('#pass').focus();
      }
    });
  }

  /* ═══ تشغيل الترحيل + تقرير للمستخدم ═══ */
  function runPathMigration() {
    return Promise.resolve()
      .then(function () { return migrateUnsafePaths(); })
      .then(function (r) {
        if (r && r.changed) {
          var okN = (r.moved || []).filter(function (m) { return m.ok; }).length;
          toast('🔧 اتصلّحت ' + r.changed + ' مسار صورة' +
                (okN ? ' ونُقلت ' + okN + ' ملف' : '') + ' — انشر لتثبيتها', 'ok');
          markDirty();
        }
        return r;
      }).catch(function (e) {
        /* الترحيل رفد — ما هنوقفش اللوحة بسببه */
        console.warn('path migration failed', e);
        return { changed: 0, moved: [] };
      });
  }

  function boot() {
    loadAll();
    startImgWatcher();
    /* دايماً بنجيب الأحدث من data.json وبندمج فوقه المحفوظ.
       Reason: لو اعتمدنا على المحفوظ بس، الحقول الجديدة (extras/صور جديدة)
       هتفضل ناقصة والمستخدم مش هيشوفها. */
    fetch('data.json?v=' + Date.now())
      .then(function (r) { return r.json(); })
      .then(function (d) {
        publishedBase = d;
        data = mergeDefaults(d);
        /* ═══ ترحيل المسارات غير الآمنة (قبل أي حاجة تانية) ═══
           لو فيه صورة بمسار يبدأ بـ _ ⇒ بنصلّحها وننقل الملف.
           ده بيمنع 404 على الموقع بسبب أسماء ملفات خطأ. */
        return runPathMigration();
      })
      .then(function () {
        scanImages();
        /* ═══ ترحيل تاني بعد scanImages ═══
           scanImages بيبني الـmanifest من IndexedDB — فبينقل
           المسارات غير الآمنة لو موجودة في المتصفح.
           لازم نشغّل الترحيل تاني عشان ينضّف الـmanifest. */
        return runPathMigration();
      })
      .then(function () {
        saveData(true);
        applyScale();
        renderAll();
        setSaveState('saved');
      })
      .catch(function (e) {
        // فشل الشبكة → نكمّل بالمحفوظ
        if (!data) { toast('❌ فشل تحميل البيانات: ' + e.message, 'err'); return; }
        runPathMigration().then(function () {
          scanImages();
          return runPathMigration();   /* تاني: ينضّف الـmanifest */
        }).then(function () {
          applyScale();
          renderAll();
          setSaveState('saved');
        });
      });
  }

  /* ═══════════════════════════════════════════════════════════════
     ترحيل مسارات الصور غير الآمنة
     ─────────────────────────────────────────────────────────────
     المشكلة: أي صورة اترفعت بمسار يبدأ بـ `_` أو `.`
     (زي _Pngtree_....png) ⇒ Jekyll بيستثنيها ⇒ 404 على الموقع،
     مع إن الـdata.json شايفها كأنها موجودة.

     ⇒ الدالة دي بتشيّر كل المسارات غير الآمنة لمسار آمن
       **وتنقل ملف الصورة نفسه** من IndexedDB للمسار الجديد
       (عشان الصورة ما تضيعش).

     بتشتغل على: menu items, catalog items, sections, hero, extras.
     ═══════════════════════════════════════════════════════════════ */
  function migrateUnsafePaths() {
    if (!CH || !CH.auditPath || !CH.normalizePath) return Promise.resolve({ changed: 0, moved: [] });
    /* ═══ نطبّع الـpublishedBase نفسه (النسخة المنشورة) ═══
       لو سابناه زي ما هو ⇒ mergeDefaults ممكن يرجّع المسار القديم
       للبيانات المحلية ⇒ المسار الخطر يرجع تاني. */
    if (publishedBase) {
      try {
        var pbPaths = [];
        var pbWalk = function (o) {
          if (!o || typeof o !== 'object') return;
          Object.keys(o).forEach(function (k) {
            if ((k === 'img' || k === 'path') && typeof o[k] === 'string') pbPaths.push([o, k]);
            else if (o[k] && typeof o[k] === 'object') pbWalk(o[k]);
          });
        };
        pbWalk(publishedBase.menu); pbWalk(publishedBase.catalog); pbWalk(publishedBase.content);
        pbPaths.forEach(function (pair) {
          var np = CH.normalizePath(pair[0][pair[1]]);
          if (np !== pair[0][pair[1]]) pair[0][pair[1]] = np;
        });
      } catch (e) { /* تجاهل */ }
    }
    var changed = 0, moved = [];
    var map = {};   /* المسار القديم → الجديد */

    /* نجمع كل مسارات الصور في البيانات */
    function fix(p) {
      if (!p || typeof p !== 'string') return p;
      if (p.indexOf('data:image') === 0) return p;
      if (p.indexOf('images/upload/') !== 0) return p;
      var a = CH.auditPath(p);
      if (a.ok) return p;
      var np = CH.normalizePath(p);
      if (np && np !== p) { map[p] = np; return np; }
      return p;
    }

    /* نطبّق على كل الصور في البيانات */
    (data.menu || []).forEach(function (sec) {
      (sec.items || []).forEach(function (it) {
        var before = it.img;
        var after = fix(before);
        if (after !== before) { it.img = after; changed++; }
      });
    });
    if (data.catalog && typeof data.catalog === 'object') {
      Object.keys(data.catalog).forEach(function (k) {
        ((data.catalog[k] || {}).items || []).forEach(function (it) {
          var before = it.img;
          var after = fix(before);
          if (after !== before) { it.img = after; changed++; }
        });
      });
    }
    if (data.content && data.content.sections) {
      data.content.sections.forEach(function (sx) {
        var before = sx.img;
        var after = fix(before);
        if (after !== before) { sx.img = after; changed++; }
      });
    }
    if (data.content && data.content.hero) {
      var hb = data.content.hero.img;
      var ha = fix(hb);
      if (ha !== hb) { data.content.hero.img = ha; changed++; }
    }
    if (data.extras && typeof data.extras === 'object') {
      try {
        var ex = JSON.stringify(data.extras);
        var ex2 = ex.replace(/images\/upload\/[^"]+/g, function (m) {
          var mm = m.replace(/"/g, '');
          var f = fix(mm);
          if (f !== mm) { map[mm] = f; changed++; }
          return f;
        });
        if (ex2 !== ex) data.extras = JSON.parse(ex2);
      } catch (e) { /* تجاهل */ }
    }

    /* ═══ ═══ حالة خاصة مهمة ═══
       أحياناً الـdata.json **المنشور** لسه فيه المسار القديم
       (لأن المستخدم مانشرش بعد آخر تعديل).
       والمتصفح فيه الملف بالمسار القديم ⇒ ما ينفعش نتجاهل المسار.

       ⇒ بنفحص كمان المسارات المنشورة، وبنبني خريطة ترحيل لها.
       (وده بيحصل فعلاً: الـrev 38 المنشور كان فيه _Pngtree) */
    if (publishedBase) {
      var pbScan = function (o) {
        if (!o || typeof o !== 'object') return;
        Object.keys(o).forEach(function (k) {
          if ((k === 'img' || k === 'path') && typeof o[k] === 'string') {
            var np = fix(o[k]);
            if (np !== o[k]) {
              map[o[k]] = np;
              /* نلمس البيانات المحلية كمان */
              var stillBad = false;
              (data.menu || []).forEach(function (sec) {
                (sec.items || []).forEach(function (it) {
                  if (it.img === o[k]) { it.img = np; changed++; }
                });
              });
              if ((data.content && data.content.sections || []).length) {
                (data.content.sections || []).forEach(function (sx) {
                  if (sx.img === o[k]) { sx.img = np; changed++; }
                });
              }
            }
          } else if (o[k] && typeof o[k] === 'object') { pbScan(o[k]); }
        });
      };
      pbScan(publishedBase.menu);
      pbScan(publishedBase.catalog);
      pbScan(publishedBase.content);
    }

    /* ═══════════════════════════════════════════════════════════════
       حالة مهمة: الصورة موجودة في IndexedDB بالمسار **القديم**،
       بينما البيانات (منشورة أو محلية) تشير للمسار **الجديد**.
       ⇒ لازم ننقل الملف من المفتاح القديم للجديد، وإلا الصورة
         هتفضل مفقودة (404) لأن الـpayload هيكمّل من IndexedDB.

       ده يتطلّب قراءة مفاتيح IndexedDB (async) ⇒ بنعملها قبل
       ما نبدأ النقل.
       ═══════════════════════════════════════════════════════════════ */
    var wantPaths = {};
    (data.menu || []).forEach(function (sec) {
      (sec.items || []).forEach(function (it) { if (it.img) wantPaths[it.img] = 1; });
    });
    if (data.content && data.content.sections) {
      data.content.sections.forEach(function (sx) { if (sx.img) wantPaths[sx.img] = 1; });
    }
    if (data.content && data.content.hero && data.content.hero.img) {
      wantPaths[data.content.hero.img] = 1;
    }
    Object.keys(map).forEach(function (o) { delete wantPaths[o]; });

    var discover = (CH.idbKeys ? CH.idbKeys() : Promise.resolve([]))
      .catch(function () { return []; })
      .then(function (keys) {
        (keys || []).forEach(function (k) {
          if (map[k]) return;                      /* اتعاملنا معاه */
          if (wantPaths[k]) return;                /* موجود صح */
          /* نفس الصورة بالمسار الآمن؟ */
          var safeK = CH.normalizePath(k);
          if (safeK && wantPaths[safeK] && safeK !== k) {
            map[k] = safeK;
          }
        });
        return map;
      });

    return discover.then(function () {
    if (!changed && !Object.keys(map).length) {
      return { changed: 0, moved: moved };
    }

    /* ═══ نقل ملفات الصور نفسها من الـIndexedDB للمسارات الجديدة ═══
       ملاحظة مهمة: بننسخ الملف الأول وبعدين بنمسح القديم.
       ولو المسار الجديد موجود أصلاً ⇒ نمسح القديم على طول
       (عشان ما يبقاش في نفس الصورة بمفتاحين). */
    var jobs = Object.keys(map).map(function (oldPath) {
      var newPath = map[oldPath];
      return CH.idbGet(oldPath).then(function (du) {
        if (!du) {
          /* الملف مش موجود بالمسار القديم ⇒ نبحث في الكاش */
          var c = CH.cacheGet ? CH.cacheGet(oldPath) : null;
          if (!c) { moved.push({ from: oldPath, to: newPath, ok: false }); return null; }
          du = c;
        }
        return CH.idbPut(newPath, du).then(function () {
          if (CH.cacheSet) CH.cacheSet(newPath, du);
          return CH.idbDel(oldPath).then(function () {
            if (CH.cacheDel) CH.cacheDel(oldPath);
            moved.push({ from: oldPath, to: newPath, ok: true });
            return null;
          }).catch(function () {
            moved.push({ from: oldPath, to: newPath, ok: true });
            return null;
          });
        }).catch(function () {
          moved.push({ from: oldPath, to: newPath, ok: false });
          return null;
        });
      }).catch(function () {
        moved.push({ from: oldPath, to: newPath, ok: false });
        return null;
      });
    });

    return Promise.all(jobs).then(function () {
      /* ═══ تنظيف الـmanifest: نشيل كل المسارات القديمة ونضيف الجديدة ═══
         (المسار القديم لسه في الـmanifest = هيتنشر تاني!) */
      try {
        images = images.map(function (im) {
          if (im && im.path && map[im.path]) {
            return { path: map[im.path], name: im.name, dim: im.dim, w: im.w, h: im.h,
                     dataUrl: im.dataUrl, __t: Date.now() };
          }
          return im;
        });
        /* نشيل أي نسخة قديمة متبقية */
        images = images.filter(function (im) { return !im || !im.path || !map[im.path]; });
      } catch (e) { /* تجاهل */ }
      return { changed: changed, moved: moved };
    });
    });
  }

  /* ═══ دمج الأحدث (data.json) مع المحفوظ (تعديلات المستخدم) ═══ */
  function mergeDefaults(base) {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { saved = null; }
    if (!saved) return base;

    /* ═══ رقم المراجعة (rev) لازم يكون تصاعدي ═══
       الـrev بينتشر في data.json، والزائر بيقارنه بالنسخة المحفوظة عنده.
       فلو الـrev نزل (من 3 لـ 2 مثلاً) ⇒ الزائر هيمسح نسخته ويحمّل-published
       ⇒ تعديلات المستخدم المحلية بتضيع! فبناخد الأكبر. */
    try {
      var baseRev = parseInt(base.rev, 10) || 0;
      var savedRev = parseInt(saved.rev, 10) || 0;
      if (savedRev > baseRev) base.rev = savedRev;
    } catch (e) { /* تجاهل */ }

    var out = JSON.parse(JSON.stringify(base));

    // القائمة: item-wise merge (تعديلات المستخدم ليها الأولوية)
    if (saved.menu && saved.menu.length && out.menu) {
      out.menu.forEach(function (bm) {
        var sm = null;
        saved.menu.forEach(function (x) { if (x.key === bm.key) sm = x; });
        if (!sm) return;
        bm.items.forEach(function (bi) {
          var si = null;
          (sm.items || []).forEach(function (x) {
            if ((x.id && x.id === bi.id) || x.name === bi.name) si = x;
          });
          if (!si) return;
          /* ⚠️ لازم نحفظ مسار الصورة من الـbase قبل ما ننسخ فوقه
             (لأن الحفظ بيمسح si.img='' ⇒ bi.img بيبقى '' وخسنا المرجع). */
          var baseImgBefore = bi.img;
          for (var k in si) {
            if (Object.prototype.hasOwnProperty.call(si, k)) bi[k] = si[k];
          }
          /* ═══ ⚠️ الحذف النهائي له الأولوية العليا ═══
             لو الصورة في لائحة المحذوفات ⇒ نفضّي المرجع نهائياً،
             حتى لو الـbase (المنشور) أو الـsaved (localStorage) لسه فيها.
             من غير ده: المستخدم بيمسح الصورة ⇒ بترجع تاني!

             ⚠️ استثناء: لو الصورة **مربوطة في المنشور** ⇒ دي مستعملة
             رسمياً ⇒ أثر الحذف القديم ما يمسحهاش.
             (ده كان سبب إن صورة المنتج بتختفي مع كل نشر.) */
          var siDel = si.img && deletedPaths[si.img] && !publishedHas(si.img);
          var biDel = baseImgBefore && deletedPaths[baseImgBefore] && !publishedHas(baseImgBefore);
          if (siDel || biDel) {
            bi.img = '';
          } else if (si.img === '' || si.img === null) {
            /* حذف الصورة (img فارغ) → تفضل بدون صورة
               ⚠️ بس لو الـbase فيه صورة ومنشورة ⇒ نخليها
                  (إلا لو المستخدم مسحها في الجلسة الحالية). */
            if (baseImgBefore && publishedHas(baseImgBefore)) {
              bi.img = baseImgBefore;
            } else {
              bi.img = '';
            }
          }
          /* العلامة __noImg مش بتتخزّن (كانت بتتمسح صورة للأبد) */
          delete bi.__noImg;
          if (!bi.id) bi.id = si.id;
        });
        // أصناف زادها المستخدم
        (sm.items || []).forEach(function (si) {
          var exists = bm.items.some(function (x) {
            return (si.id && x.id === si.id) || x.name === si.name;
          });
          if (!exists) bm.items.push(JSON.parse(JSON.stringify(si)));
        });
      });
    }

    // محتوى/مطعم/كتالوج: لو المحفوظ فيه شغل، يفضّل
    if (saved.content && Object.keys(saved.content).length) {
      /* ═══ مهم: بندمج content subsection-by-subsection مش بنستبدله كله ═══
         الاستبدال الكامل كان بيمسح content.sections لو كانت فايضة/ناقصة
         في المتصفح ⇒ تبويب «الأقسام» بيطلع فاضي.
         هنا: كل قسم فرعي لو موجود في المحفوظ يبقى له الأولوية،
         وكل قسم ناقص (زي sections الفايغة) بيتعمر من base. */
      var sc = saved.content;
      var bc = base.content || {};
      var merged = {};
      /* أولاً: كل مفاتيح base */
      Object.keys(bc).forEach(function (k) { merged[k] = bc[k]; });
      /* ثانياً: المحفوظ يبقى له الأولوية (لكن sections بتتعامل معاها صح) */
      Object.keys(sc).forEach(function (k) {
        if (k === 'sections') return;                 /* بنتعامل معاه تحت */
        merged[k] = sc[k];
      });
      /* sections: لو المحفوظ فيه أقسام صالحة ⇒ ليها الأولوية،
         غير كده ⇒ من base. وبعدين بنكمّل الناقص من الـmenu. */
      var savedSecs = Array.isArray(sc.sections) ? sc.sections.filter(function (s) { return s && s.key; }) : [];
      var baseSecs = Array.isArray(bc.sections) ? bc.sections.filter(function (s) { return s && s.key; }) : [];
      merged.sections = savedSecs.length ? savedSecs : baseSecs;
      out.content = merged;
    }
    if (saved.restaurant && Object.keys(saved.restaurant).length) out.restaurant = saved.restaurant;
    if (saved.catalog && saved.catalog.length) out.catalog = saved.catalog;

    // الحقول الجديدة: لو المحفوظ قديم وفاضي → من base
    if (!saved.extras || !Object.keys(saved.extras).length) out.extras = base.extras;
    if (!saved.sizeKeys || !Object.keys(saved.sizeKeys).length) out.sizeKeys = base.sizeKeys;
    /* الصور: مش بنخزّن manifest في data.json — مصدر الحقيقة مجلد images/.
       الصور المرفوعة من اللوحة بتتخزّن في IndexedDB + localStorage. */
    delete out._images;

    // لو المحفوظ فيه extras ناقصة (قسم مش موجود) → نكمّل من base
    if (out.extras && base.extras) {
      for (var k2 in base.extras) {
        if (!out.extras[k2]) out.extras[k2] = base.extras[k2];
      }
    }
    return out;
  }

  /* ═══════════ 4) التصيير العام ═══════════ */
  function renderAll() {
    renderTabs();
    renderSections();
    renderMenu();
    renderExtras();
    renderImages();
    renderContent();
    renderInfo();
    renderScale();
    $('#verInfo').textContent = 'الإصدار ' + (data.version || 1) + ' — ' +
      (data.menu.length) + ' قسم / ' +
      (data.menu.reduce(function (a, m) { return a + m.items.length; }, 0)) + ' صنف';
    hydrateImgs(document);
  }

  /* ═══════════ 5) التبويبات ═══════════ */
  function renderTabs() {
    // كل تبويب يرسم نفسه لما تفتحه — عشان التعديلات تظهر فوراً
    var onOpen = {
      sections: renderSections,
      items: renderMenu,
      extras: renderExtras,
      images: renderImages,
      content: renderContent,
      info: renderInfo
    };
    $$('#tabs .tb-tab').forEach(function (b) {
      b.onclick = function () {
        $$('#tabs .tb-tab').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        $$('.panel').forEach(function (p) { p.hidden = p.dataset.panel !== b.dataset.tab; });
        var fn = onOpen[b.dataset.tab];
        if (fn) { try { fn(); } catch (e) { console.error('render ' + b.dataset.tab, e); } }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      };
    });
  }

  /* ═══════════ 6) الأقسام ═══════════ */
  /* ═══ ضمان وجود أقسام صالحة ═══
     data.content.sections هي اللي بتترسم في تبويب «الأقسام».
     لو كانت ناقصة/فايضة (localStorage قديم أو تالف)، بنعيد بناءها
     من data.menu — وده المصدر الحقيقي للأقسام في كل الإصدارات. */
  function ensureSections(cs) {
    try {
      if (!data) return cs || [];
      if (!data.content) data.content = {};
      var menu = data.menu || [];
      if (!Array.isArray(cs)) cs = [];
      /* لو الأرقام مرتبة من 1 لن — نصلّحها */
      var valid = cs.filter(function (s) { return s && s.key && s.title; });
      /* لو ناقص مقارنة بالـmenu ⇒ نكمّل من الـmenu */
      if (menu.length) {
        var have = {};
        valid.forEach(function (s) { have[s.key] = 1; });
        menu.forEach(function (m, i) {
          if (m && m.key && !have[m.key]) {
            valid.push({
              key: m.key,
              num: String(i + 1).padStart(2, '0'),
              title: m.title || m.key,
              desc: m.desc || '',
              img: m.img || ''
            });
          }
        });
        /* نرتّب حسب ترتيب الـmenu */
        var order = {};
        menu.forEach(function (m, i) { if (m && m.key) order[m.key] = i; });
        valid.sort(function (a, b) { return (order[a.key] || 99) - (order[b.key] || 99); });
        valid.forEach(function (s, i) { s.num = String(i + 1).padStart(2, '0'); });
      }
      data.content.sections = valid;
      return valid;
    } catch (e) { return cs || []; }
  }

  function renderSections() {
    var grid = $('#sectionsGrid');
    var cs = data.content.sections;
    /* ═══ إصلاح: لو content.sections فايضة أو ناقصة،
           نبنيها من data.menu (المصدر الحقيقي للأقسام) ═══
           ده بيحل حالة "الأقسام مش بتظهر" في المتصفح. */
    cs = ensureSections(cs);
    grid.innerHTML = cs.map(function (s, i) {
      return '' +
        '<div class="sec-card" data-i="' + i + '">' +
          '<div class="sec-num">' + esc(s.num) + '</div>' +
          '<img class="sec-img" data-imgpath="' + esc(s.img || '') + '" alt="" loading="lazy" onerror="adminImgError(this)">' +
          '<div class="sec-thumb-row">' +
            '<img data-imgpath="' + esc(s.img || '') + '" alt="" onerror="adminImgError(this)">' +
            '<input class="inp sm" data-f="img" value="' + esc(s.img) + '">' +
            '<button class="btn ghost sm" data-pick="' + i + '" title="اختار صورة من معرض الصور">🖼️</button>' +
            '<button class="btn ghost sm sec-imgup" data-secimgup="' + i + '" title="ارفع صورة من جهازك">📤</button>' +
            '<button class="btn danger ghost sm sec-imgclear" data-secimgclear="' + i + '" title="شيل صورة القسم">🗑️</button>' +
          '</div>' +
          '<div class="ce-2">' +
            '<label class="fld"><span>رقم القسم</span><input class="inp sm" data-f="num" value="' + esc(s.num) + '"></label>' +
            '<label class="fld"><span>العنوان</span><input class="inp sm" data-f="title" value="' + esc(s.title) + '"></label>' +
          '</div>' +
          '<label class="fld"><span>الوصف</span><input class="inp sm" data-f="desc" value="' + esc(s.desc) + '"></label>' +
          '<label class="fld"><span>المفتاح (URL)</span><input class="inp sm" data-f="key" value="' + esc(s.key) + '"></label>' +
          '<div class="row-inline">' +
            '<button class="btn danger ghost sm" data-del="' + i + '">− حذف القسم</button>' +
          '</div>' +
        '</div>';
    }).join('');

    hydrateImgs(grid);
    grid.querySelectorAll('.sec-card').forEach(function (card) {
      var i = +card.dataset.i;
      card.querySelectorAll('[data-f]').forEach(function (inp) {
        inp.oninput = function () {
          data.content.sections[i][inp.dataset.f] = inp.value;
          if (inp.dataset.f === 'img') {
            var r = imgSrc(inp.value);
            card.querySelector('.sec-img').src = r;
            card.querySelector('.sec-thumb-row img').src = r;
          }
          markDirty();
        };
      });
      var del = card.querySelector('[data-del]');
      if (del) del.onclick = function () {
        confirmBox('حذف القسم', 'متأكد إنك عايز تحذف «' + data.content.sections[i].title + '»؟')(
          function () {
            data.content.sections.splice(i, 1);
            markDirty(); renderSections();
          });
      };
      var pick = card.querySelector('[data-pick]');
      if (pick) pick.onclick = function () {
        openPicker(function (path) {
          data.content.sections[i].img = path;
          markDirty(); renderSections();
        });
      };
      /* ═══ رفع صورة القسم من الجهاز 📤 ═══
         (كان ناقص — المستخدم يقدر يختار من المعرض بس مش يرفع) */
      var up = card.querySelector('[data-secimgup]');
      if (up) up.onclick = function () {
        pickImageFile(function (rec) {
          images.push(rec);
          data.content.sections[i].img = rec.path;
          markDirty();
          flushSave();   /* حفظ فوري */
          toast('✅ اتحدّثت صورة القسم «' + (data.content.sections[i].title || '') + '»', 'ok');
          renderSections();
        });
      };
      /* ═══ شيل صورة القسم ═══ */
      var clr = card.querySelector('[data-secimgclear]');
      if (clr) clr.onclick = function () {
        data.content.sections[i].img = '';
        markDirty();
        toast('🗑️ شِلنا صورة القسم', 'ok');
        renderSections();
      };
    });
  }

  $('#addSection').onclick = function () {
    data.content.sections.push({
      key: 'new' + (data.content.sections.length + 1),
      num: String(data.content.sections.length + 1).padStart(2, '0'),
      title: 'قسم جديد', desc: 'وصف القسم', img: ''
    });
    markDirty(); renderSections();
  };
  $('#delSection').onclick = function () {
    if (data.content.sections.length <= 1) return toast('❌ لازم يفضل قسم واحد على الأقل', 'err');
    confirmBox('حذف آخر قسم', 'متأكد؟')(
      function () {
        data.content.sections.pop(); markDirty(); renderSections();
      });
  };

  /* المفتاح الحقيقي لعمود الحجم */
  function colKeyOf(m, label) {
    var sk = (data.sizeKeys && data.sizeKeys[m.key]) || {};
    return sk[label] || label;
  }


  /* ═══════════ منتقي صورة للمنتج ═══════════ */
  /* بنبني dropdown اختيار من الصور المتاحة */
  function imgOptions(cur) {
    var opts = ['<option value="">— بدون صورة —</option>'];
    images.forEach(function (im) {
      var sel = (im.path === cur) ? ' selected' : '';
      var dims = im.dim ? im.dim : (im.w && im.h ? (im.w + '×' + im.h) : '');
      opts.push('<option value="' + esc(im.path) + '"' + sel + '>' +
        esc(im.name || im.path) + (dims ? ' (' + dims + ')' : '') + '</option>');
    });
    return opts.join('');
  }

  /* ═══ منتقي الصور (grid بصور حقيقية) ═══
     بديل الـselect: شبكة صور فيها thumbnail لكل صورة + اسم + مقاس.
     الضغط على صورة بيختارها (من غير إعادة بناء الجدول). */
  function imgPicker(cur, attr) {
    var id = 'imgpk' + Math.random().toString(36).slice(2, 8);
    return '<div class="img-picker" id="' + id + '" ' + attr + ' data-current="' + esc(cur || '') + '">' +
      '<div class="ip-current" data-role="current"></div>' +
      '<button type="button" class="ip-open" data-role="open">🖼️ اختار صورة…</button>' +
      '<div class="ip-modal" data-role="modal" hidden>' +
        '<div class="ip-head"><b>اختار الصورة</b>' +
          '<button type="button" class="ip-close" data-role="close">✕</button></div>' +
        '<div class="ip-grid" data-role="grid"></div>' +
      '</div>' +
    '</div>';
  }

  /* بناء محتوى شبكة الصور للمنتقي */
  function renderPickerGrid(pk, cur) {
    var grid = pk.querySelector('[data-role="grid"]');
    if (!grid) return;

    var list = images.map(function (im) {
      var w = im.w || 0, h = im.h || 0;
      var square = w && h && Math.abs(w - h) < 40;
      var landscape = w && h && w > h * 1.3;
      var used = countItemsUsing(im.path);
      return { im: im, square: square, landscape: landscape, used: used };
    });
    list.sort(function (a, b) {
      if (a.square !== b.square) return a.square ? -1 : 1;
      return (a.im.name || '').localeCompare(b.im.name || '');
    });

    var html = '<button type="button" class="ip-cell ip-none' +
      (!cur ? ' sel' : '') + '" data-pick="">' +
      '<span class="ip-th none"><b class="ip-none-mark">Ø</b></span><span class="ip-name">بدون صورة</span></button>';

    list.forEach(function (o) {
      var im = o.im;
      var dims = im.dim ? im.dim : (im.w && im.h ? (im.w + '×' + im.h) : '—');
      var badge = o.square ? '🟩' : (o.landscape ? '🟨' : '⬜');
      html += '<button type="button" class="ip-cell' + (im.path === cur ? ' sel' : '') +
        '" data-pick="' + esc(im.path) + '" title="' + esc(im.path) + '">' +
        '<span class="ip-th"><img data-imgpath="' + esc(im.path) + '" alt="" loading="lazy" onerror="adminImgError(this)"></span>' +
        '<span class="ip-name">' + esc(im.name || im.path) + '</span>' +
        '<span class="ip-meta">' + esc(dims) + ' ' + badge +
          (o.used > 1 ? ' · <b class="ip-use' + (o.used >= 5 ? ' hot' : '') + '">📌 ' + o.used + ' صنف</b>' : '') + '</span>' +
        '</button>';
    });
    grid.innerHTML = html;
    hydrateImgs(grid);

    /* الأبعاد للمصادر اللي مش معروفة ⇒ نحسبها من الصورة نفسها */
    grid.querySelectorAll('.ip-cell .ip-th img').forEach(function (img) {
      var cell = img.closest('.ip-cell');
      var meta = cell.querySelector('.ip-meta');
      if (!meta) return;
      var upd = function () {
        if (!img.naturalWidth) return;
        var t = meta.textContent.replace(/\s*[⬜🟨🟩].*$/, '');
        if (t === '—' || !t) meta.textContent = img.naturalWidth + '×' + img.naturalHeight + ' ' + meta.textContent.replace(/^\S+\s*/, '');
      };
      if (img.complete && img.naturalWidth) upd();
      else img.addEventListener('load', upd, { once: true });
    });

    grid.querySelectorAll('[data-pick]').forEach(function (b) {
      b.onclick = function () {
        var v = b.dataset.pick;
        pk.dataset.current = v;
        pk.querySelector('[data-role="current"]').innerHTML = currentPreview(v);
        grid.querySelectorAll('.ip-cell').forEach(function (x) { x.classList.remove('sel'); });
        b.classList.add('sel');
        /* نقفل المنتقي الحالي + أي تاني مفتوح */
        closePickerModal(pk, pk._modal || pk.querySelector('[data-role="modal"]'));
        closeAllPickersExcept(null);
        pk.dispatchEvent(new CustomEvent('imgpick', { bubbles: true, detail: { value: v } }));
      };
    });
  }

  /* ═══ مصدر عرض الصورة ═══
     الصور المرفوعة بتتخزن كـ dataUrl في مصفوفة images،
     ومسارها (images/upload/...) مش موجود على السيرفر ⇒ صورة مكسورة.
     فبنرجع dataUrl لو متاح، وإلا المسار العادي. */
  function imgSrc(path) {
    if (!path) return '';
    if (path.indexOf('data:image') === 0) return path;
    var im = null;
    for (var i = 0; i < images.length; i++) { if (images[i].path === path) { im = images[i]; break; } }
    if (im && im.dataUrl) return im.dataUrl;
    /* الصورة في IndexedDB ⇒ بنجيبها من هناك (best effort) */
    if (cacheGet(path)) return cacheGet(path);
    if (path.indexOf('images/upload/') === 0) {
      ensureDataUrl(path);
      return '';   /* لسه مش جاهزة — الـhydrate هيملاها */
    }
    return path;
  }

  /* ═══ معالج فشل تحميل صورة في اللوحة ═══
     ⚠️ لازم نفرّق بين حالتين:
       1) الـsrc لسه فاضي (placeholder) ⇒ ده مش فشل حقيقي.
          (وإلا هيحصل: <img src=""> بيعيد توجيه للمتصفح على الصفحة
           نفسها ⇒ error فوري ⇒ الصورة بتتشال قبل ما تتحدد)
       2) الـsrc اتحدد وفشل فعلاً ⇒ نعلّمها كـbroken.
     ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */
  window.adminImgError = function (el) {
    try {
      if (!el) return;
      var cur = el.getAttribute('src') || '';
      /* ━━━ لسه فاضي ⇒ مش فشل حقيقي، نستنى ━━━ */
      if (!cur) { el.removeAttribute('data-broken'); return; }
      /* ━━━ الـsrc هو الصفحة نفسها (bug قديم) ⇒ نعيد المحاولة ━━━ */
      var p = el.getAttribute('data-imgpath') || '';
      if (!p) return;
      if (el.dataset.brokenTried === '1') {
        /* جربنا مرة خلاص ⇒ فعلاً مكسورة */
        var th = el.closest('.ip-th');
        if (th) th.classList.add('broken');
        return;
      }
      el.dataset.brokenTried = '1';
      /* محاولة تانية بالمسار المطلق (مش نسبي) */
      if (el.src && el.src.indexOf(location.href) === 0) {
        el.src = p;
        return;
      }
      var th2 = el.closest('.ip-th');
      if (th2) th2.classList.add('broken');
    } catch (e) { /* تجاهل */ }
  };

  /* بنملي الـsrc (بيجيب من IndexedDB لو محتاجة) */
  function setImgSrc(el, path) {
    if (!el) return;
    /* ⚠️ مسار فاضي ⇒ ما نعملش أي src (وإلا المتصفح بيعيد توجيه
       على الصفحة نفسها ⇒ error ⇒ ما ينفعش نعمل placeholder بـ"") */
    if (!path) { el.removeAttribute('src'); el.removeAttribute('data-broken'); return; }
    /* data URL جاهزة */
    if (path.indexOf('data:image') === 0) { el.src = path; return; }
    var im = null;
    for (var i = 0; i < images.length; i++) { if (images[i].path === path) { im = images[i]; break; } }
    if (im && im.dataUrl) { el.src = im.dataUrl; return; }
    if (cacheGet(path)) { el.src = cacheGet(path); return; }
    /* مسار عادي على السيرفر ⇒ نحطه على طول (الصورة موجودة فعلاً) */
    if (path.indexOf('images/upload/') !== 0) { el.src = path; return; }
    /* صورة مرفوعة ⇒ جيبها من IndexedDB */
    ensureDataUrl(path).then(function (du) {
      el.src = du || path;
    }).catch(function () { el.src = path; });
  }

  /* معاينة الصورة الحالية */
  function currentPreview(cur) {
    if (!cur) return '<span class="ip-th none"><b class="ip-none-mark">Ø</b></span><span class="ip-name">بدون صورة</span>';
    var im = null;
    for (var i = 0; i < images.length; i++) { if (images[i].path === cur) { im = images[i]; break; } }
    var nm = im ? (im.name || im.path) : cur;
    var dims = im && im.dim ? im.dim : '';
    /* ⚠️ ما نكتبش src="" هنا أبداً!
       <img src=""> بيترجّع للمتصفح على إنه الصفحة نفسها ⇒ error فوري
       ⇒ كان الـonerror بيشيل الصورة قبل ما الـsrc الحقيقي يتحدد.
       بنستخدم data-imgpath بس، والـsrc بيتحدد بعدين بـsetImgSrc. */
    var html = '<span class="ip-th"><img data-imgpath="' + esc(cur) + '" alt="" onerror="adminImgError(this)"></span>' +
      '<span class="ip-name">' + esc(nm) + (dims ? ' <small>' + esc(dims) + '</small>' : '') +
      (!dims ? '<span class="ip-dims-auto" hidden></span>' : '') + '</span>';
    return html;
  }

  /* بنملي كل الصور اللي عندها data-imgpath من IndexedDB/الذاكرة */
  function hydrateImgs(scope) {
    (scope || document).querySelectorAll('img[data-imgpath]').forEach(function (im) {
      var p = im.dataset.imgpath;
      if (!p) return;
      /* لو الـsrc مضبوط خلاص ⇒ مش بنعمل حاجة */
      var cur = im.getAttribute('src') || '';
      if (cur && cur !== p && cur.indexOf('data:image') !== 0) return;
      if (cur && cur === p) return;
      setImgSrc(im, p);
    });
  }

  /* شبكة أمان: لو أي صورة فضت فاضية ⇒ بنملاها تاني */
  function startImgWatcher() {
    setInterval(function () {
      document.querySelectorAll('img[data-imgpath]').forEach(function (im) {
        var p = im.dataset.imgpath;
        if (!p) return;
        var cur = im.getAttribute('src') || '';
        if (!cur) setImgSrc(im, p);
      });
    }, 1500);
  }

  /* يحسب أبعاد الصورة ويملاها تحت الاسم (بعد ما الصورة تتحمّل) */
  function fillDims(scope) {
    (scope || document).querySelectorAll('.it-img-box .ip-current').forEach(function (cur) {
      var img = cur.querySelector('.ip-th img');
      var nm = cur.querySelector('.ip-name');
      if (!img || !nm) return;
      var slot = cur.querySelector('.ip-dims-auto');
      if (!slot) {
        /* لو الأبعاد متكتبة بالفعل في small ⇒ متكررش */
        var sm = nm.querySelector('small');
        if (sm && sm.textContent.trim()) return;
        slot = document.createElement('span');
        slot.className = 'ip-dims-auto';
        slot.hidden = true;
        nm.appendChild(slot);
      }
      var done = function () {
        if (img.naturalWidth) {
          slot.hidden = false;
          slot.textContent = img.naturalWidth + '×' + img.naturalHeight;
        }
      };
      if (img.complete && img.naturalWidth) done();
      else img.addEventListener('load', done, { once: true });
    });
  }

  /* كام صنف بيستخدم الصورة دي */
  /* ═══ كام صورة مستخدمة هذه المسار ═══
     ⚠️ لازم نحسب/use كلPlaces:
     - أصناف القائمة (menu[].items[].img)
     - صور الأقسام (content.sections[].img)  ← كانت ناقصة!
     كانت ناقصة ⇒ صور الأقسام (section-*.webp) بتظهر «غير مستخدمة»
     ⇒ وزرار «تنظيف غير المستخدم» كان هيمسحها من السيرفر
        ويفصل صورة كل قسم عن موقعه! */
  /* المسار «الأصلي» للصورة: بنشيل رقم الحجم (-400/-600/-800/-1200)
     عشان نساوي بين الصورة الأصلية ونسخها الأحجام. */
  function baseImgPath(path) {
    if (!path) return '';
    return String(path).replace(/-(\d{2,4})\.webp$/i, '.webp');
  }

  function countItemsUsing(path) {
    var n = 0;
    var base = baseImgPath(path);
    (data.menu || []).forEach(function (m) {
      (m.items || []).forEach(function (it) {
        if (it.img === path || baseImgPath(it.img) === base) n++;
      });
    });
    (data.content && data.content.sections || []).forEach(function (sec) {
      if (sec.img === path || baseImgPath(sec.img) === base) n++;
    });
    /* خلفية الرئيسية (hero) — كانت مثبّتة في CSS ومحدش كان يعرفها */
    var hero = data.content && data.content.hero;
    if (hero && hero.img && (hero.img === path || baseImgPath(hero.img) === base)) n++;
    return n;
  }

  /* عدد الأقسام اللي بتستخدم الصورة دي */
  function countSectionsUsing(path) {
    var n = 0;
    (data.content && data.content.sections || []).forEach(function (sec) {
      if (sec.img === path) n++;
    });
    return n;
  }

  /* حقل اختيار صورة (نستعمل الـpicker الجديد) */
  function imgField(cur, attr) {
    return imgPicker(cur, attr);
  }

  /* زر رفع صورة مباشرة للمنتج */
  function imgUploadBtn(attr) {
    return '<button type="button" class="btn ghost sm img-up" ' + attr + '>📤 رفع</button>';
  }

  /* لما نرفع صورة للمنتج: نضيفها للقائمة ونختارها */
  function pickUploadedFor(target, dataUrl, name) {
    var path = CH.buildUploadPath(name);
    images.push({ path: path, name: name, dataUrl: dataUrl, __t: Date.now() });
    idbPut(path, dataUrl).then(function () { cacheSet(path, dataUrl); }).catch(function () {});
    target.value = path;
    markDirty();
    toast('✅ اتحدّثت صورة المنتج', 'ok');
  }


  /* ═══ ربط أحداث منتقي الصور ═══ */
  function bindPicker(pk) {
    /* ن bind دايماً (مش مرة واحدة بس): الـDOM بيتبنى من جديد مع كل render،
       ولو الـmodal اتنقل للـbody لازم نرجّعه لمكانه ونحدّث المرجع. */
    var modal = pk.querySelector('[data-role="modal"]');
    pk._modal = modal;
    var grid  = pk.querySelector('[data-role="grid"]');
    var open  = pk.querySelector('[data-role="open"]');
    var close = pk.querySelector('[data-role="close"]');
    var cur   = pk.querySelector('[data-role="current"]');

    // المعاينة الحالية
    if (cur) cur.innerHTML = currentPreview(pk.dataset.current || '');

    if (open) open.onclick = function (ev) {
      ev.stopPropagation();
      /* نقفل أي منتقي تاني مفتوح — عشان ما يتقفلش في نص الشاشة */
      closeAllPickersExcept(pk);
      renderPickerGrid(pk, pk.dataset.current || '');
      openPickerModal(pk, modal);
    };
    if (close) close.onclick = function (ev) {
      ev.stopPropagation();
      closePickerModal(pk, modal);
    };
    if (modal) {
      modal.onclick = function (ev) { ev.stopPropagation(); };
    }
  }

  /* نقفل كل المنتقيات المفتوحة غير المحدد */
  function closeAllPickersExcept(keep) {
    var openModals = Array.prototype.slice.call(document.querySelectorAll('.ip-modal.is-floating'));
    openModals.forEach(function (m) {
      if (keep && m === keep._modal) return;
      var pkEl = m.closest ? m.closest('.img-picker') : null;
      m.hidden = true;
      m.classList.remove('is-floating');
      if (pkEl) pkEl.classList.remove('open');
      if (m._home && m.parentNode !== m._home) m._home.appendChild(m);
      if (m._backdrop) { m._backdrop.remove(); m._backdrop = null; }
      if (m._esc) { document.removeEventListener('keydown', m._esc); m._esc = null; }
    });
  }

  /* ═══ اسم ملف آمن لل(images) ═══
     ⚠️ التنفيذ الحقيقي بقى في ch-core.js (CH.safeFileName)
     عشان يكون فيه **مصدر واحد** للسلوك — أي نسخة تانية
     هنا كانت ممكن تتأخر عن القاعدة وتسبب filenames خطأ. */
  function safeUploadName(name) {
    return CH.safeFileName(name);
  }

  /* ═══ ضغط الصورة قبل التخزين ═══
     localStorage محدود بـ ~5 ميجا، والصورة الأصلية كـbase64 ممكن توصل 900 ك.،
     فبنصغّرها WebP وبنخزّنها في **IndexedDB** (مساحة أكبر بكتير وبلا حدود تقريبية).
     في localStorage بنخزّن البيانات بس (من غير الصور). */
  var MAX_EDGE = 1200;      /* أقصى طول ضلع */
  var JPEG_Q = 0.82;        /* جودة JPEG/WebP */

  /* ── IndexedDB للصور المرفوعة — من المكتبة المشتركة ch-core.js ── */
  var CH = window.CH || {};
  var idbFailed = false;
  function openIdb(){ return CH.openDb ? CH.openDb() : Promise.reject(new Error('no CH')); }
  function idbPut(p,d){ return CH.idbPut ? CH.idbPut(p,d) : Promise.reject(new Error('no CH')); }
  function idbGet(p){ return CH.idbGet ? CH.idbGet(p) : Promise.resolve(null); }
  function idbDel(p){ return CH.idbDel ? CH.idbDel(p) : Promise.resolve(false); }
  /* الكاش — في ch-core.js */
  function cacheGet(p){ return CH.cacheGet ? CH.cacheGet(p) : null; }
  function cacheSet(p,v){ if (CH.cacheSet) CH.cacheSet(p,v); }
  function cacheDel(p){ if (CH.cacheDel) CH.cacheDel(p); }

  /* بنضمن إن كل صورة في الـimages ليها dataUrl متاحة:
     لو مش موجودة في الـimages (يعني متخزنة في IDB) بنجيبها ونرجعها. */
  function ensureDataUrl(path) {
    if (!path) return Promise.resolve(null);
    var hit = cacheGet(path);
    if (hit) return Promise.resolve(hit);
    return idbGet(path).then(function (du) {
      if (!du) return null;
      cacheSet(path, du);
      for (var i = 0; i < images.length; i++) {
        if (images[i].path === path) { images[i].dataUrl = du; break; }
      }
      return du;
    });
  }

  function compressToDataUrl(srcDataUrl, cb) {
    var img = new Image();
    img.onload = function () {
      var w = img.naturalWidth || img.width;
      var h = img.naturalHeight || img.height;
      if (!w || !h) { cb({ dataUrl: srcDataUrl, w: w, h: h }); return; }

      var scale = Math.min(1, MAX_EDGE / Math.max(w, h));
      var tw = Math.max(1, Math.round(w * scale));
      var th = Math.max(1, Math.round(h * scale));

      var cv = document.createElement('canvas');
      cv.width = tw; cv.height = th;
      var cx = cv.getContext('2d');
      cx.imageSmoothingQuality = 'high';
      /* ⚠️ لازم نرسم الصورة الأول وبعدين نفحص الشفافية.
         لو فحصنا الـcanvas وهو فاضي (قبل الرسم) كانت الـalpha دايماً 0
         ⇒ كنا بنحط خلفية بيضاء فوق الصورة وبنضيّع الشفافية بتاعت PNG. */
      cx.drawImage(img, 0, 0, tw, th);
      var transparent = false;
      try {
        var d = cx.getImageData(0, 0, 1, 1).data;
        transparent = (d[3] < 250);
      } catch (e) { /* canvas مش متاح */ }
      /* لو الصورة فيها شفافية فعلاً: نخليها على شفاف (مفيش خلفية بيضاء).
         لو معتمة: ما نعملش حاجة — الخلفية بتظهر من لون الموقع. */

      var out = null;
      var outMime = '';
      if (transparent) {
        /* ⚠️ صورة شفافة ⇒ لازم نحفظها PNG.
           WebP بيحافظ على الـalpha، بس JPG بيضيّعها تمامًا (بيبقى أبيض).
           ولو الـWebP مفضلش نرجع للأصل (PNG) زي ما هو. */
        try {
          var png = cv.toDataURL('image/png');
          if (png && png.indexOf('data:image/png') === 0 && png.length > 64) { out = png; outMime = 'png'; }
        } catch (e) { /* تجاهل */ }
        if (!out) { cb({ dataUrl: srcDataUrl, w: w, h: h }); return; }
      } else {
        try {
          var webp = cv.toDataURL('image/webp', JPEG_Q);
          if (webp && webp.indexOf('data:image/webp') === 0 && webp.length > 64) { out = webp; outMime = 'webp'; }
        } catch (e) { /* WebP مش مدعوم */ }
        if (!out) {
          try {
            var jpg = cv.toDataURL('image/jpeg', JPEG_Q);
            if (jpg && jjpg0(jpg)) { out = jpg; outMime = 'jpg'; }
          } catch (e) { /* تجاهل */ }
        }
      }
      if (!out || out.length >= srcDataUrl.length) {
        /* الضغط ما نفعش ⇒ نخزّن الأصل */
        cb({ dataUrl: srcDataUrl, w: w, h: h });
      } else {
        cb({ dataUrl: out, w: tw, h: th, mime: outMime, transparent: transparent });
      }
    };
    img.onerror = function () { cb({ dataUrl: srcDataUrl, w: 0, h: 0 }); };
    img.src = srcDataUrl;
  }
  function jjpg0(s){ return s.indexOf('data:image/jpeg') === 0 && s.length > 64; }

  /* ═══ اختيار ملف صورة + قراءته كـ dataUrl مع أبعادها ═══ */
  function pickImageFile(cb) {
    var inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.onchange = function () {
      var f = inp.files[0];
      if (!f) return;
      if (f.size > 12 * 1024 * 1024) {
        toast('❌ الصورة كبيرة أوي (الحد 12 ميجا)', 'err');
        return;
      }
      var rd = new FileReader();
      rd.onload = function (e) {
        var raw = e.target.result;
        /* ⚠️ المسار بيتولّد من المصدر الواحد (CH.buildUploadPath)
           — أي كتابة يدوية هنا كانتسببت filenames زي
           _Pngtree_... اللي Jekyll بيستثنيها ⇒ 404 على الموقع. */
        var path = CH.buildUploadPath(f.name);
        compressToDataUrl(raw, function (res) {
          var dataUrl = res.dataUrl;
          var w = res.w, h = res.h;
          /* بنخزّن الصورة في IndexedDB (مش في localStorage) */
          idbPut(path, dataUrl).then(function () {
            cacheSet(path, dataUrl);
            cb({
              path: path, name: f.name, dataUrl: dataUrl,
              dim: w && h ? (w + '×' + h) : '',
              w: w, h: h
            });
          }).catch(function () {
            /* IndexedDB مش متاح ⇒ fallback للطريقة القديمة */
            cb({
              path: path, name: f.name, dataUrl: dataUrl,
              dim: w && h ? (w + '×' + h) : '',
              w: w, h: h
            });
          });
        });
      };
      rd.readAsDataURL(f);
    };
    inp.click();
  }


  /* ═══ فتح نافذة المنتقي ═══
     بننقل النافذة لـ document.body عشان ما تتقصش بـ overflow الجدول،
     وبنحسب مكانها: تحت الزر لو فيه مساحة، فوقه لو مفيش. */
  function openPickerModal(pk, modal) {
    if (!modal) return;

    var back = document.createElement('div');
    back.className = 'ip-backdrop';
    back.addEventListener('click', function () { closePickerModal(pk, modal); });
    document.body.appendChild(back);
    modal._backdrop = back;
    // نوقف الـclick عشان الضغطة على الزر ما تقفلش النافذة فوراً
    back.addEventListener('mousedown', function (e) { e.preventDefault(); e.stopPropagation(); });

    if (!modal._home) modal._home = modal.parentNode;
    document.body.appendChild(modal);
    modal.classList.add('is-floating');
    modal.hidden = false;

    var r = pk.getBoundingClientRect();
    var mw = Math.min(620, window.innerWidth - 32);
    var mh = Math.min(window.innerHeight - 48, 620);
    var left = Math.max(16, Math.min(window.innerWidth - mw - 16, r.left + r.width / 2 - mw / 2));
    var top = r.top + r.height + 10;
    if (top + mh > window.innerHeight - 16) {
      var above = r.top - mh - 10;
      top = above > 16 ? above : Math.max(16, window.innerHeight - mh - 16);
    }
    modal.style.left = left + 'px';
    modal.style.top = top + 'px';
    modal.style.width = mw + 'px';
    modal.style.maxHeight = mh + 'px';
    modal.style.transform = 'none';

    pk.classList.add('open');

    modal._esc = function (e) {
      if (e.key === 'Escape') closePickerModal(pk, modal);
    };
    document.addEventListener('keydown', modal._esc);
  }

  function closePickerModal(pk, modal) {
    if (!modal && pk) modal = pk.querySelector('[data-role="modal"]');
    if (!modal) return;
    modal.hidden = true;
    modal.classList.remove('is-floating');
    if (pk) pk.classList.remove('open');
    if (modal._home && modal.parentNode !== modal._home) modal._home.appendChild(modal);
    if (modal._backdrop) { modal._backdrop.remove(); modal._backdrop = null; }
    if (modal._esc) { document.removeEventListener('keydown', modal._esc); modal._esc = null; }
  }


  /* ═══ تخطيط جدول الأصناف: نحسب عدد الأعمدة ونحدّدها ═══
     الأعمدة: [اسم][سعر×N][صورة][حذف]
     (من غير كده الأعمدة بيزحلقوا فوق بعض وبيركبوا) */
  function applyRowColumns(rows, nPrices) {
    var cols = 'minmax(120px,2fr) '
             + 'repeat(' + nPrices + ',minmax(58px,1fr)) '
             + 'minmax(150px,1.6fr) '
             + '38px';
    rows.forEach(function (r) { r.style.setProperty('--it-cols', cols); });
  }


  /* ═══════════ أحجام كل صنف على حدة ═══════════
     it.sizes = [{name:'صغير', price:80}, ...]
     لو مش موجودة → الصنف بياخد أحجام القسم (وراثة) أو سعر واحد. */
  function itemSizes(it) {
    if (!it) return [];
    if (Array.isArray(it.sizes)) return it.sizes;
    return [];
  }
  function hasOwnSizes(it) {
    return !!(it && Array.isArray(it.sizes));
  }
  /* النمط الحالي للصنف: 'multi' (أحجام) أو 'single' (سعر واحد) */
  function itemSizeMode(it) {
    return hasOwnSizes(it) ? 'multi' : 'single';
  }
  /* الأحجام الفعلية المعروضة (خاصة أو وراثية) */
  function effectiveSizes(m, it) {
    if (hasOwnSizes(it)) {
      return itemSizes(it).map(function (sz) {
        return { name: sz.name, price: +sz.price || 0 };
      });
    }
    /* الصنف اتحوّل لسعر واحد صراحةً → ما يرثش أحجام القسم */
    if (it && it.__noSizes) return [];
    if (m && m.sizes && m.sizes.length) {
      var sk = (data.sizeKeys && data.sizeKeys[m.key]) || {};
      var out = [];
      m.sizes.forEach(function (label) {
        var k = sk[label] || label;
        if (it[k] != null) out.push({ name: label, price: +it[k] });
      });
      return out;
    }
    return [];
  }
  /* تحويل الصنف بين «سعر واحد» و«أحجام» */
  function setItemSizeMode(m, it, mode) {
    if (mode === 'multi') {
      delete it.__noSizes;
      if (hasOwnSizes(it) && it.sizes.length) return;
      // ننشئ أحجام من القسم لو فيه، وإلا نبدأ بحجمين
      var src = effectiveSizes(m, it);
      if (src.length) {
        it.sizes = src.map(function (sz) { return { name: sz.name, price: sz.price }; });
      } else {
        var base = +it.price || 0;
        it.sizes = [
          { name: 'صغير', price: base },
          { name: 'كبير', price: Math.round(base * 1.3) }
        ];
      }
      delete it.price;
    } else {
      // سعر واحد: نخلي smallest size هو السعر
      var ss = itemSizes(it);
      if (ss.length) {
        var mn = Math.min.apply(null, ss.map(function (sz) { return +sz.price || 0; }));
        it.price = mn;
      }
      delete it.sizes;
      it.__noSizes = 1;
    }
    markDirty();
  }

  /* ═══════════ 7) الأصناف والأسعار — كروت منظّمة ═══════════ */
  function renderMenu() {
    var tabs = $('#menuTabs');
    tabs.innerHTML = data.menu.map(function (m, i) {
      return '<button class="subtab' + (i === curMenu ? ' active' : '') + '" data-i="' + i + '">' +
        esc(m.emoji || '') + ' ' + esc(m.title) + ' (' + m.items.length + ')</button>';
    }).join('');
    tabs.querySelectorAll('.subtab').forEach(function (b) {
      b.onclick = function () { curMenu = +b.dataset.i; renderMenu(); };
    });

    var m = data.menu[curMenu];
    $('#menuTitle').textContent = 'قسم: ' + m.title;
    $('#menuDesc').value = m.desc || '';
    $('#menuEmoji').value = m.emoji || '';

    var hasSizes = !!(m.sizes && m.sizes.length);
    var sk = (data.sizeKeys && data.sizeKeys[m.key]) || {};

    /* ── شرح مختصر فوق الكروت ── */
    $('#sizeRow').innerHTML = hasSizes
      ? '<div class="size-note">ℹ️ أحجام القسم: <b>' + esc(m.sizes.join(' / ')) + '</b> — ' +
        'تقدر تغيّرها <b>لكل صنف</b> من الكارت نفسه.</div>'
      : '<div class="size-note">ℹ️ القسم ده بسعر واحد — تقدر تضيف <b>أحجام لصنف واحد</b> من الكارت.</div>';

    /* ── كارت واحد لكل صنف ── */
    var cards = m.items.map(function (it, i) {
      var own = hasOwnSizes(it);
      var ss = effectiveSizes(m, it);
      var mode = own ? 'multi' : (ss.length ? 'multi' : 'single');

      /* الصورة: المعاينة الكبيرة هي الصورة الحالية (مفيش ثامبنيل مكرر) */

      /* الاسم */
      var nameField =
        '<input class="inp it-name" data-c="name" data-i="' + i + '" value="' + esc(it.name) + '" placeholder="اسم الصنف">';

      /* الأسعار */
      var priceBlock;
      if (mode === 'multi') {
        var rows = ss.map(function (sz, si) {
          return '<div class="it-sz-row">' +
            '<input class="inp it-sz-name" data-szname="' + i + '" data-si="' + si + '" value="' + esc(sz.name) + '" placeholder="الحجم">' +
            '<input class="inp num it-sz-price" type="number" min="0" step="1" data-szprice="' + i + '" data-si="' + si + '" value="' + (sz.price || 0) + '">' +
            '<span class="it-sz-unit">ج.م</span>' +
            '<button type="button" class="it-sz-del" data-szdel="' + i + '" data-si="' + si + '" title="احذف الحجم">✕</button>' +
            '</div>';
        }).join('');
        priceBlock =
          '<div class="it-sizes-box" data-sizes-box="' + i + '">' +
            '<div class="it-box-head"><span>🧾 الأحجام</span>' +
              '<button type="button" class="it-sz-add" data-szadd="' + i + '">+ حجم</button>' +
            '</div>' +
            rows +
            (ss.length ? '' : '<div class="it-empty-sm">مفيش أحجام — اضغط «+ حجم»</div>') +
          '</div>';
      } else {
        priceBlock =
          '<div class="it-single-box">' +
            '<label class="it-price-lbl">السعر</label>' +
            '<input class="inp num it-price" type="number" min="0" step="1" data-price="' + i + '" value="' + (it.price != null ? it.price : 0) + '">' +
            '<span class="it-sz-unit">ج.م</span>' +
          '</div>';
      }

      /* الوصف */
      var descField =
        '<textarea class="inp it-desc" data-c="desc" data-i="' + i + '" rows="2" placeholder="وصف الصنف">' + esc(it.desc || '') + '</textarea>';

      /* الصورة */
      var imgBlock =
        '<div class="it-img-box">' +
          '<div class="it-img-top">' +
            '<div class="it-img-acts">' +
              imgUploadBtn('data-imgup-i="' + i + '"') +
              '<button type="button" class="it-img-clear" data-imgclear="' + i + '" title="شيل الصورة">🗑️ شيل الصورة</button>' +
            '</div>' +
          '</div>' +
          '<div class="it-img-pick">' + imgField(it.img || '', 'data-img-i="' + i + '"') + '</div>' +
        '</div>';

      /* التبديل بين سعر واحد / أحجام */
      var toggle =
        '<div class="it-mode" data-mode="' + i + '">' +
          '<button type="button" class="it-mode-btn' + (mode === 'multi' ? ' on' : '') + '" data-mode-btn="' + i + '" data-to="multi">أحجام</button>' +
          '<button type="button" class="it-mode-btn' + (mode === 'single' ? ' on' : '') + '" data-mode-btn="' + i + '" data-to="single">سعر واحد</button>' +
        '</div>';

      return '<article class="it-card" data-card="' + i + '">' +
        '<header class="it-card-head">' +
          '<span class="it-card-num">' + (i + 1) + '</span>' +
          nameField +
          '<button type="button" class="it-del" data-del="' + i + '" title="حذف الصنف">🗑️</button>' +
        '</header>' +
        '<div class="it-card-body">' +
          imgBlock +
          '<div class="it-card-info">' +
            toggle +
            priceBlock +
            descField +
          '</div>' +
        '</div>' +
      '</article>';
    }).join('');

    /* ── شرح المقاس المناسب ── */
    var isPizza = (m.key === 'pizza');
    var sizeHint = isPizza
      ? '<div class="size-hint"><b>🖼️ المقاس المناسب للبيتزا:</b> صورة <b>مربعة</b> (الأبعاد متساوية) — ' +
        'علامة 🟩 في القائمة. الكارت بيعرض الصورة كاملة من غير قص. ' +
        '<br><span class="sh-dim">المقاس المثالي: <b>800×800</b> أو على الأقل <b>400×400</b> بكسل. ' +
        'لو رفعت صورة أكبر يبقى الموقع بيصغّرها أوتوماتيك.</span></div>'
      : '<div class="size-hint"><b>🖼️ المقاس المناسب:</b> صورة <b>مربعة</b> 800×800 أو 400×400 بكسل ' +
        'علامة 🟩 — أو أي مقاس بيشتغل، الموقع بيظبطها تلقائي. ' +
        '<span class="sh-dim">الأفضل 800×800 للصفحة الرئيسية و 400×400 للهاتف.</span></div>';

    /* الشرح بره شبكة الكروت (ياخد عرض كامل) — وبنشيل أي نسخة قديمة */
    var gridHtml = cards || '<div class="it-empty">مفيش أصناف — اضغط «+ صنف جديد»</div>';
    $('#itemsTable').innerHTML = gridHtml;
    var oldHint = $('#itemsTable').parentNode.querySelector('.size-hint');
    if (oldHint) oldHint.remove();
    var hintBox = document.createElement('div');
    hintBox.className = 'size-hint';
    hintBox.innerHTML = sizeHint.replace(/^<div class="size-hint">|<\/div>$/g, '');
    $('#itemsTable').parentNode.insertBefore(hintBox, $('#itemsTable'));

    var T = $('#itemsTable');

    /* ── الحقول النصية والأسعار ── */
    T.querySelectorAll('[data-c]').forEach(function (inp) {
      inp.oninput = function () {
        var i = +inp.dataset.i;
        m.items[i][inp.dataset.c] = inp.value;
        markDirty();
      };
    });
    T.querySelectorAll('[data-price]').forEach(function (inp) {
      inp.oninput = function () {
        var i = +inp.dataset.price;
        m.items[i].price = inp.value === '' ? 0 : +inp.value;
        markDirty();
      };
    });
    /* أسماء وأسعار الأحجام — لو الصنف وراثي، أول تعديل بيحوّله لأحجام خاصة */
    function ensureOwnSizes(i) {
      if (!hasOwnSizes(m.items[i])) {
        var src = effectiveSizes(m, m.items[i]);
        m.items[i].sizes = src.length
          ? src.map(function (sz) { return { name: sz.name, price: sz.price }; })
          : [{ name: 'صغير', price: +m.items[i].price || 0 }];
        delete m.items[i].price;
      }
      return m.items[i].sizes;
    }
    T.querySelectorAll('[data-szname]').forEach(function (inp) {
      inp.oninput = function () {
        var i = +inp.dataset.szname, si = +inp.dataset.si;
        var arr = ensureOwnSizes(i);
        if (!arr[si]) arr[si] = { name: '', price: 0 };
        arr[si].name = inp.value;
        markDirty();
      };
    });
    T.querySelectorAll('[data-szprice]').forEach(function (inp) {
      inp.oninput = function () {
        var i = +inp.dataset.szprice, si = +inp.dataset.si;
        var arr = ensureOwnSizes(i);
        if (!arr[si]) arr[si] = { name: '', price: 0 };
        arr[si].price = inp.value === '' ? 0 : +inp.value;
        markDirty();
      };
    });

    /* ── إضافة / حذف حجم لصنف واحد ── */
    T.querySelectorAll('[data-szadd]').forEach(function (b) {
      b.onclick = function () {
        var i = +b.dataset.szadd;
        /* لو الصنف لسه بيورث أحجام القسم → نعمله نسخة كاملة (عشان ما نضيّعش أي حجم) */
        if (!hasOwnSizes(m.items[i])) {
          var src = effectiveSizes(m, m.items[i]);
          if (src.length) {
            m.items[i].sizes = src.map(function (sz) { return { name: sz.name, price: sz.price }; });
          } else {
            m.items[i].sizes = [];
          }
          delete m.items[i].price;
        }
        var last = m.items[i].sizes[m.items[i].sizes.length - 1];
        var base = last ? (+last.price || 0) : (+m.items[i].price || 0);
        m.items[i].sizes.push({ name: 'حجم ' + (m.items[i].sizes.length + 1), price: base });
        markDirty();
        renderMenu();
        toast('✅ اتضاف حجم جديد', 'ok');
      };
    });
    T.querySelectorAll('[data-szdel]').forEach(function (b) {
      b.onclick = function () {
        var i = +b.dataset.szdel, si = +b.dataset.si;
        /* نتحقق من وجود الحجم في القائمة الفعلية (خاصة أو وراثية) */
        var cur = effectiveSizes(m, m.items[i]);
        if (!cur[si]) return;
        var nm = cur[si].name || ('حجم ' + (si + 1));
        confirmBox('حذف حجم', 'متأكد إنك عايز تحذف «' + nm + '» من «' + m.items[i].name + '»؟')(
          function () {
            /* نطبّق الحذف على الحجم المحدد فعلاً */
            var sk = (data.sizeKeys && data.sizeKeys[m.key]) || {};
            var arr = hasOwnSizes(m.items[i])
              ? m.items[i].sizes
              : (m.items[i].sizes = cur.map(function (sz) { return { name: sz.name, price: sz.price }; }));
            arr.splice(si, 1);
            if (!arr.length) {
              /* آخر حجم اتمسح → نرجّع الصنف سعر واحد */
              m.items[i].price = 0;
              delete m.items[i].sizes;
            }
            markDirty();
            renderMenu();
            toast('✅ اتحذف الحجم «' + nm + '»', 'ok');
          });
      };
    });

    /* ── التبديل: سعر واحد ⇄ أحجام ── */
    T.querySelectorAll('[data-mode-btn]').forEach(function (b) {
      b.onclick = function () {
        var i = +b.dataset.modeBtn;
        var to = b.dataset.to;
        if (to === 'multi') {
          delete m.items[i].__noSizes;   /* رجع يقدر ياخد أحجام */
          if (!hasOwnSizes(m.items[i])) {
            var src = effectiveSizes(m, m.items[i]);
            if (src.length) {
              m.items[i].sizes = src.map(function (sz) { return { name: sz.name, price: sz.price }; });
            } else {
              var base = +m.items[i].price || 0;
              m.items[i].sizes = [{ name: 'صغير', price: base }, { name: 'كبير', price: Math.round(base * 1.3) }];
            }
            delete m.items[i].price;
          }
        } else {
          /* سعر واحد: بناخد أقل سعر من الأحجام الفعلية (خاصة أو وراثية)
             وبنكتبه صراحةً + بنمنع الوراثة (حاجزة __noSizes) */
          var ss = effectiveSizes(m, m.items[i]);
          var pr = ss.length
            ? Math.min.apply(null, ss.map(function (sz) { return +sz.price || 0; }))
            : (+m.items[i].price || 0);
          m.items[i].price = pr;
          delete m.items[i].sizes;
          m.items[i].__noSizes = 1;      /* يمنع الوراثة من القسم */
        }
        markDirty();
        renderMenu();
        toast(to === 'multi' ? '✅ اتحوّل لأحجام — عدّل الأسعار' : '✅ بقى سعر واحد', 'ok');
      };
    });

    /* ── منتقي صورة الصنف ── */
    T.querySelectorAll('[data-img-i]').forEach(function (pk) {
      var i = +pk.dataset.imgI;
      bindPicker(pk);
      hydrateImgs(pk);
      pk.addEventListener('imgpick', function (ev) {
        var v = ev.detail.value;
        /* ⚠️ لو المستخدم ربط صورة ⇒ نشيل أي أثر حذف قديم لنفس المسار
           (وإلا الحفظ/النشر هيمسحوا الربط والملف). */
        if (v) undeletePath(v);
        m.items[i].img = v || '';
        markDirty();
        flushSave();
        toast(v ? '✅ اتغيّرت الصورة' : '✅ اتشالت الصورة', 'ok');
        /* المعاينة الكبيرة بتتحدّث تلقائياً (currentPreview) */
        fillDims(pk.closest('.it-img-box'));
      });
    });
    /* رفع صورة */
    T.querySelectorAll('[data-imgup-i]').forEach(function (b) {
      b.onclick = function () {
        var i = +b.dataset.imgupI;
        pickImageFile(function (rec) {
          images.push(rec);
          if (rec.path) undeletePath(rec.path);
          m.items[i].img = rec.path;
          markDirty();
          /* ⚠️ حفظ فوري — الرفع عملية مهمة:
             لو ما حفظناش، أي refresh بين الرفع والنشر بيمسح الربط. */
          flushSave();
          toast('✅ اتحدّثت صورة المنتج', 'ok');
          renderMenu();
        });
      };
    });
    /* شيل الصورة */
    T.querySelectorAll('[data-imgclear]').forEach(function (b) {
      b.onclick = function () {
        var i = +b.dataset.imgclear;
        m.items[i].img = '';
        markDirty();
        toast('✅ اتشالت الصورة', 'ok');
        renderMenu();
      };
    });

    /* ── الحذف ── */
    T.querySelectorAll('[data-del]').forEach(function (b) {
      b.onclick = function () {
        var i = +b.dataset.del;
        confirmBox('حذف الصنف', 'متأكد إنك عايز تحذف «' + m.items[i].name + '»؟')(
          function () { m.items.splice(i, 1); markDirty(); renderMenu(); });
      };
    });

    $('#addSize').hidden = !hasSizes;
    $('#delSize').hidden = !hasSizes;

    /* حساب أبعاد صور المعاينة بعد ما تتحمّل */
    fillDims($('#itemsTable'));
  }

  $('#menuDesc').oninput = function () { data.menu[curMenu].desc = this.value; markDirty(); };
  $('#menuEmoji').oninput = function () { data.menu[curMenu].emoji = this.value; markDirty(); };

  $('#addItem').onclick = function () {
    var m = data.menu[curMenu];
    var it = { name: 'صنف جديد' };
    if (m.sizes) m.sizes.forEach(function (s) { it[colKeyOf(m, s)] = 0; });
    else it.price = 0;
    m.items.push(it);
    markDirty(); renderMenu();
  };

  $('#addSize').onclick = function () {
    var m = data.menu[curMenu];
    var n = 'حجم ' + (m.sizes.length + 1);
    m.sizes.push(n);
    m.items.forEach(function (it) { it[n] = 0; });
    markDirty(); renderMenu();
  };

  $('#delSize').onclick = function () {
    var m = data.menu[curMenu];
    if (m.sizes.length <= 1) return toast('❌ لازم يفضل حجم واحد على الأقل', 'err');
    var last = m.sizes.pop();
    confirmBox('حذف الحجم', 'متأكد إنك عايز تحذف «' + last + '»؟ الأسعار بتاعته هتتشال.')(
      function () {
        var lk = colKeyOf(m, last);
        m.items.forEach(function (it) { delete it[lk]; });
        markDirty(); renderMenu();
      });
  };

  /* ═══════════ 8) الإضافات — extras ═══════════ */
  function renderExtras() {
    var cats = Object.keys(data.extras || {});
    if (!cats.length) { $('#extrasEditor').innerHTML = '<div class="it-empty">مفيش إضافات</div>'; return; }

    var tabs = cats.map(function (k) {
      var m = data.menu.find(function (x) { return x.key === k; });
      return '<button class="subtab' + (k === curCat ? ' active' : '') + '" data-k="' + esc(k) + '">' +
        esc(m ? m.title : k) + '</button>';
    }).join('');

    var list = (data.extras[curCat] || []).map(function (e, i) {
      return '<div class="cat-item ex-item">' +
        '<div class="ci-main"><b>' + esc(e.name) + '</b></div>' +
        '<div class="cat-prices"><span class="chip">💰 <input class="inp sm" data-ep="price" data-i="' + i + '" type="number" min="0" value="' + e.price + '"> ج.م</span></div>' +
        '<input class="inp sm" data-ep="name" data-i="' + i + '" value="' + esc(e.name) + '">' +
        '<button class="it-del" data-exdel="' + i + '">✕</button>' +
      '</div>';
    }).join('');

    $('#extrasEditor').innerHTML =
      '<div class="cat-tabs" id="exTabs">' + tabs + '</div>' +
      '<div class="cat-editor"><h4 style="font-size:15px;color:var(--orange);margin-bottom:10px">إضافات قسم: ' +
        esc((data.menu.find(function (x) { return x.key === curCat; }) || {}).title || curCat) +
      '</h4>' +
      '<div class="cat-list">' + (list || '<div class="it-empty">مفيش إضافات</div>') + '</div>' +
      '<div class="panel-foot"><button class="btn ghost" id="addExtra">+ إضافة جديدة</button></div>' +
      '</div>';

    $('#exTabs').querySelectorAll('.subtab').forEach(function (b) {
      b.onclick = function () { curCat = b.dataset.k; renderExtras(); };
    });

    $('#extrasEditor').querySelectorAll('[data-ep]').forEach(function (inp) {
      inp.oninput = function () {
        var i = +inp.dataset.i, p = inp.dataset.ep;
        data.extras[curCat][i][p] = (p === 'price') ? +inp.value : inp.value;
        markDirty();
      };
    });
    $('#extrasEditor').querySelectorAll('[data-exdel]').forEach(function (b) {
      b.onclick = function () {
        var i = +b.dataset.exdel;
        confirmBox('حذف الإضافة', 'حذف «' + data.extras[curCat][i].name + '»؟')(
          function () { data.extras[curCat].splice(i, 1); markDirty(); renderExtras(); });
      };
    });
    $('#addExtra').onclick = function () {
      data.extras[curCat].push({ name: 'إضافة جديدة', price: 0 });
      markDirty(); renderExtras();
    };
  }

  /* ═══════════ 9) الصور ═══════════ */
  /* ═══════════ حذف الصور ═══════════
     - حذف صورة واحدة (زر × على الكارت)
     - حذف متعدد (وضع التحديد)
     - تنظيف كل الصور غير المستخدمة في أي صنف
     ※ لازم نتحقق: الصورة المستخدمة في صنف ⇒ ما ينفعش نحذفها
       غير لما نرجّعها لصورة تانية أو نشيلها من الصنف. */

  var imgSelected = {};          /* المسارات المحددة للحذف */
  var imgSelMode = false;        /* وضع التحديد المتعدد */
  var deletingPaths = {};        /* المسارات اللي بنحذفها دلوقتي (مش نختارها كبديل) */

  /* الصور اللي مش مستخدمة في أي صنف */
  function unusedImages() {
    return images.filter(function (im) {
      return countItemsUsing(im.path) === 0;
    });
  }

  /* كل الأصناف اللي بتستخدم صورة معيّنة */
  function itemsUsingPath(path) {
    var out = [];
    var base = baseImgPath(path);
    (data.menu || []).forEach(function (sec) {
      (sec.items || []).forEach(function (it) {
        if (it.img === path || baseImgPath(it.img) === base) out.push({ sec: sec.title || sec.key, key: sec.key, item: it });
      });
    });
    (data.content && data.content.sections || []).forEach(function (s) {
      /* isSec: عشان نعرف دي صورة قسم (مش صورة صنف) ونعرضها صح */
      if (s.img === path || baseImgPath(s.img) === base) out.push({ sec: 'قسم ' + (s.title || s.key), item: s, isSec: true, secTitle: s.title || s.key });
    });
    /* خلفية الرئيسية */
    var hero = data.content && data.content.hero;
    if (hero && hero.img && (hero.img === path || baseImgPath(hero.img) === base)) {
      out.push({ sec: 'خلفية الرئيسية', item: hero, isHero: true, secTitle: 'خلفية الرئيسية' });
    }
    return out;
  }

  /* وصفPlaces: «مستخدمة في ٣ أصناف» / «مستخدمة في قسم البيتزا» */
  function usedWhere(used) {
    var items = 0, secs = [], hero = 0;
    (used || []).forEach(function (u) {
      if (u.isHero) hero++;
      else if (u.isSec) secs.push(u.secTitle || u.sec);
      else items++;
    });
    var parts = [];
    if (items) parts.push('مستخدمة في <b>' + items + '</b> ' + (items === 1 ? 'صنف' : 'أصناف'));
    if (secs.length) parts.push('مستخدمة كـ<b>صورة قسم</b> (' + secs.join('، ') + ')');
    if (hero) parts.push('مستخدمة كـ<b>خلفية الرئيسية</b>');
    return parts.join(' و');
  }

  /* وصف الاستخدام: «مستخدمة في ٣ أصناف» أو «مستخدمة في قسم البيتزا» */
  function usedLabel(path) {
    var u = whereUsed(path);
    if (!u.items && !u.secs && !u.hero) return 'غير مستخدمة';
    var parts = [];
    if (u.items) parts.push(u.items + (u.items === 1 ? ' صنف' : ' أصناف'));
    if (u.secs) parts.push('قسم ' + u.secNames.join('، '));
    if (u.hero) parts.push('خلفية الرئيسية');
    return 'مستخدمة في ' + parts.join(' + ');
  }

  /* ═══ كل الأماكن اللي صورة معيّنة بتظهر فيها في الموقع ═══
     (بيتحكّم فيها كله من تبويب «الصور») */
  function whereUsed(path) {
    var base = baseImgPath(path);
    var isSame = function (p) { return p === path || baseImgPath(p) === base; };
    var out = { items: 0, secs: 0, secNames: [], hero: false, itemNames: [] };
    (data.menu || []).forEach(function (m) {
      (m.items || []).forEach(function (it) {
        if (isSame(it.img)) { out.items++; if (out.itemNames.length < 6) out.itemNames.push(it.name || ''); }
      });
    });
    (data.content && data.content.sections || []).forEach(function (sec) {
      if (isSame(sec.img)) { out.secs++; out.secNames.push(sec.title || sec.key); }
    });
    var hero = data.content && data.content.hero;
    if (hero && isSame(hero.img)) out.hero = true;
    return out;
  }

  /* ═══ شارات «فين الصورة دي ظاهرة» على الكارت ═══
     عشان تبويب «الصور» يبقى تحكّم كامل في كل صور الموقع. */
  function whereChips(path) {
    var u = whereUsed(path);
    var chips = [];
    if (u.hero) chips.push('<span class="img-chip chip-hero" title="خلفية الصفحة الرئيسية">🖼️ خلفية الرئيسية</span>');
    if (u.secs) chips.push('<span class="img-chip chip-sec" title="بطاقات الأقسام">📁 ' + u.secNames.join('، ') + '</span>');
    if (u.items) chips.push('<span class="img-chip chip-item" title="' + esc(u.itemNames.slice(0, 3).join('، ')) + '">🍽️ ' + u.items + ' صنف</span>');
    if ((path || '').indexOf('images/upload/') === 0) chips.push('<span class="img-chip chip-up" title="مرفوعة من الجهاز">📤 مرفوعة</span>');
    if (!chips.length) return '';
    return '<span class="img-chips">' + chips.join('') + '</span>';
  }

  /* حجم الصورة بالكيلوبايت (من dataUrl أو من الـmanifest) */
  function imageKb(im) {
    if (!im) return 0;
    if (im.kb) return im.kb;
    if (im.dataUrl) return Math.round(im.dataUrl.length * 0.75 / 1024);
    /* من الـmanifest: بنجمّع أحجام النسخ (400/800/1200) */
    var total = 0;
    return total;
  }

  function fmtKb(kb) {
    if (!kb) return '—';
    if (kb >= 1024) return (kb / 1024).toFixed(1) + ' ميجا';
    /* ⚠️ التقريب مهم — من غيره بتظهر أرقام زي 248.49999999999997 */
    return Math.round(kb) + ' ك.ب';
  }

  function updateImgStats() {
    var el = $('#imgStats');
    if (!el) return;
    var total = images.length;
    var un = unusedImages().length;
    var selN = Object.keys(imgSelected).filter(function (p) { return imgSelected[p]; }).length;
    var selKb = 0;
    Object.keys(imgSelected).forEach(function (p) {
      if (!imgSelected[p]) return;
      images.forEach(function (im) { if (im.path === p) selKb += imageKb(im); });
    });
    el.innerHTML = '📁 <b>' + total + '</b> صورة · 🗑️ <b>' + un + '</b> غير مستخدمة' +
      (selN ? ' · ✅ <b>' + selN + '</b> محددة (' + fmtKb(selKb) + ')' : '');
    var delBtn = $('#imgDelSel');
    if (delBtn) {
      delBtn.disabled = selN === 0;
      var c = $('#imgDelCount');
      if (c) c.textContent = selN;
    }
  }

  /* أول صورة متاحة كبديل — في نفس القسم لو أمكن */
  function firstAvailableFallback(usedList) {
    var secKey = '';
    for (var i = 0; i < usedList.length; i++) {
      if (usedList[i].key) { secKey = usedList[i].key; break; }
    }
    var secObj = null;
    (data.menu || []).forEach(function (m) { if (m.key === secKey) secObj = m; });
    /* 1) صورة من نفس القسم موجودة في مجلد images/ */
    var secPrefix = 'images/' + (secObj ? (secObj.title || secKey) : '');
    var cand = images.filter(function (im) {
      return im.path && im.path.indexOf('images/upload/') !== 0
        && !deletingPaths[im.path]
        && im.path.indexOf(secPrefix) === 0;
    });
    if (cand.length) return cand[0].path;
    /* 2) أي صورة تانية في مجلد images/ */
    var anyPub = images.filter(function (im) {
      return im.path && im.path.indexOf('images/upload/') !== 0 && !deletingPaths[im.path];
    });
    if (anyPub.length) return anyPub[0].path;
    return '';
  }

  /* بديل لخلفية الرئيسية: صورة خلفية تانية موجودة */
  function firstAvailableHeroImg(exclude) {
    var cand = images.filter(function (im) {
      return im.path && im.path.indexOf('hero-') >= 0 && im.path !== exclude
        && !deletingPaths[im.path] && !/-\d{2,4}\.webp$/i.test(im.path);
    });
    return cand.length ? cand[0].path : '';
  }

  /* بديل لصورة القسم: صورة قسم تانية موجودة (مش صورة صنف) */
  function firstAvailableSectionImg(exclude) {
    var secs = (data.content && data.content.sections) || [];
    for (var i = 0; i < secs.length; i++) {
      var p = secs[i].img;
      if (p && p !== exclude && !deletingPaths[p]) return p;
    }
    /* مفيش ⇒ أي صورة section- في القائمة */
    var cand = images.filter(function (im) {
      return im.path && im.path.indexOf('section-') >= 0 && im.path !== exclude && !deletingPaths[im.path];
    });
    return cand.length ? cand[0].path : '';
  }

  /* حذف فعلي لمجموعة مسارات */
  function deleteImagePaths(paths, opts) {
    opts = opts || {};
    var removed = 0, freedKb = 0;
    var pathsToDel = paths.slice();

    /* ═══ نمدّد المجموعة لتشمل نسخ الأحجام (-400/-800) لنفس الصورة ═══
       الصورة في data.json ⇒ الصورة الأصلية.
       الـ-400/-800 ملفات مشتقّة (بتتولّد من srcset) ⇒ لازم تتحذف معاها،
       وإلا هتفضل موجودة في السيرفر من غير أي مرجع (공간 ضايعة). */
    var family = {};
    pathsToDel.forEach(function (p) {
      family[baseImgPath(p)] = 1;
      var stem = String(p).replace(/\.webp$/i, '');
      [400, 600, 800, 1200].forEach(function (w) { family[stem + '-' + w + '.webp'] = 1; });
    });
    images.forEach(function (im) {
      if (im && im.path && family[baseImgPath(im.path)] && pathsToDel.indexOf(im.path) === -1) {
        pathsToDel.push(im.path);
      }
    });
    pathsToDel.forEach(function (p) {
      images.forEach(function (im) { if (im.path === p) freedKb += imageKb(im); });
    });
    images = images.filter(function (x) { return pathsToDel.indexOf(x.path) === -1; });
    pathsToDel.forEach(function (p) {
      cacheDel(p);
      idbDel(p);
      delete imgSelected[p];
      /* ═══ تسجيل المحذوف عشان ما يرجعش بعد reload ═══ */
      markDeleted(p, true);
      removed++;
    });
    if (selImg && pathsToDel.indexOf(selImg) !== -1) selImg = null;
    markDirty();
    renderImages();
    /* ═══ بنحفظ فوراً ═══
       الحذف عملية مُدمِّرة — لو ما حُفظش، أي إعادة تحميل هترجّع الصور المحذوفة
       (وده بالظبط تناوب «الصور بترجع» اللي اتصلّح قبل كده). */
    try { saveData(true); } catch (e) { /* تجاهل */ }
    if (!opts.silent) {
      toast('🗑️ اتحذفت ' + removed + ' صورة — وفّرنا ' + fmtKb(freedKb), 'ok');
    }
    return { removed: removed, freedKb: freedKb };
  }

  /* ═══ فلتر معرض الصور: كل صور الموقع + المكان ═══
     ('all' = كل حاجة | 'item' | 'sec' | 'hero' | 'upload' | 'unused') */
  var imgFilterVal = '';

  function imageMatchesFilter(im) {
    if (!imgFilterVal) return true;
    var u = whereUsed(im.path);
    if (imgFilterVal === 'item') return u.items > 0;
    if (imgFilterVal === 'sec') return u.secs > 0;
    if (imgFilterVal === 'hero') return u.hero;
    if (imgFilterVal === 'upload') return (im.path || '').indexOf('images/upload/') === 0;
    if (imgFilterVal === 'unused') return !u.items && !u.secs && !u.hero;
    return true;
  }

  /* ═══════════════════════════════════════════════════════════════
     فحص صحة الصور — بانر فوق معرض الصور
     ─────────────────────────────────────────────────────────────
     بيقول للمستخدم فوراً: في صور بمسار خطير، أو صور مرتبطة
     بالأصناف بس مش موجودة عنده (⇒ هتطلع 404 بعد النشر).
     ده بيمنع用户在 ما يعرفش إن في مشكلة.
     ═══════════════════════════════════════════════════════════════ */
  function renderImageHealth() {
    var host = $('#imgHealth');
    if (!host) return;
    var issues = [];
    /* 1) مسارات غير آمنة في الـmanifest */
    images.forEach(function (im) {
      if (!im || !im.path) return;
      if (CH.auditPath && !CH.auditPath(im.path).ok) {
        issues.push({ kind: 'unsafe', path: im.path, msg: 'اسم ملف غير آمن (Jekyll هيتجاهله ⇒ 404)' });
      }
    });
    /* 2) مسارات غير آمنة في البيانات */
    var refs = [];
    (data.menu || []).forEach(function (sec) {
      (sec.items || []).forEach(function (it) { if (it.img) refs.push(it.img); });
    });
    if (data.catalog && typeof data.catalog === 'object') {
      Object.keys(data.catalog).forEach(function (k) {
        ((data.catalog[k] || {}).items || []).forEach(function (it) { if (it.img) refs.push(it.img); });
      });
    }
    if (data.content && data.content.sections) {
      data.content.sections.forEach(function (sx) { if (sx.img) refs.push(sx.img); });
    }
    refs.forEach(function (p) {
      if (CH.auditPath && !CH.auditPath(p).ok) {
        issues.push({ kind: 'unsafe-data', path: p, msg: 'مرتبط بصنف بمسار غير آمن' });
      }
    });

    /* 3) صور مرتبطة بالمتصفح بس مش موجودة في الـmanifest */
    var manifestPaths = {};
    images.forEach(function (im) { if (im && im.path) manifestPaths[im.path] = 1; });

    if (!issues.length) { host.hidden = true; host.innerHTML = ''; return; }
    host.hidden = false;
    var seen = {};
    var uniq = issues.filter(function (i) {
      if (seen[i.path]) return false;
      seen[i.path] = 1; return true;
    });
    host.innerHTML = '<b>⚠️ ' + uniq.length + ' مشكلة في الصور</b>' +
      uniq.slice(0, 5).map(function (i) {
        return '<div>• <code>' + esc(i.path) + '</code> — ' + esc(i.msg) + '</div>';
      }).join('') +
      (uniq.length > 5 ? '<div>… و' + (uniq.length - 5) + ' تاني</div>' : '') +
      '<div class="img-health-hint">ارفع الصور من جديد من لوحة التحكم (الاسم هيتصلّح تلقائياً)، وبعدين انشر.</div>';
  }

  function renderImages() {
    var g = $('#imgsGallery');
    if (!images.length) {
      g.innerHTML = '<div class="it-empty">مفيش صور — ارفع صورة عشان تبدأ</div>';
      updateImgStats();
      renderImageHealth();
      return;
    }
    /* الفهرس لازم يفضل مستقيم مع الفلتر (عشان data-i يظبط) */
    var shown = [];
    images.forEach(function (im, i) { if (imageMatchesFilter(im)) shown.push({ im: im, i: i }); });
    if (!shown.length) {
      g.innerHTML = '<div class="it-empty">مفيش صور بالفلتر ده</div>';
      updateImgStats();
      return;
    }
    g.innerHTML = shown.map(function (o) {
      var im = o.im, i = o.i;
      var used = countItemsUsing(im.path);
      var sel = !!imgSelected[im.path];
      var kb = imageKb(im);
      return '<div class="img-card' + (selImg === im.path ? ' sel' : '') + (sel ? ' marked' : '') + '" data-i="' + i + '" data-p="' + esc(im.path) + '">' +
        '<img data-imgpath="' + esc(im.path) + '" alt="" loading="lazy" onerror="adminImgError(this)">' +
        (im.dim ? '<span class="img-dim">' + esc(im.dim) + '</span>' : '') +
        (kb ? '<span class="img-kb">' + fmtKb(kb) + '</span>' : '') +
        '<button type="button" class="img-del" data-delimg="' + esc(im.path) + '" title="حذف الصورة">✕</button>' +
        '<div class="img-meta"><b>' + esc(im.name) + '</b>' +
        '<small class="path">' + esc(im.path) + '</small>' +
        (used ? ('<small class="img-used">' + usedLabel(im.path) + '</small>')
              : '<small class="img-unused">غير مستخدمة</small>') +
        whereChips(im.path) +
        '</div>' +
      '</div>';
    }).join('');
    hydrateImgs(g);
    g.querySelectorAll('.img-card').forEach(function (c) {
      c.onclick = function (e) {
        /* لو ضغط على زر الحذف — نمسحه */
        if (e.target.closest('[data-delimg]')) return;
        var im = images[+c.dataset.i];
        /* في وضع التحديد المتعدد ⇒ نبدّل التحديد بدل ما نفتح الـlightbox */
        if (imgSelMode) {
          var p = im.path;
          imgSelected[p] = !imgSelected[p];
          renderImages();
          return;
        }
        selImg = im.path;
        renderImages();
        setImgSrc($('#lbImg'), im.path);
        $('#lbCap').textContent = im.name + ' — ' + im.path + (im.dim ? ' — ' + im.dim : '');
        $('#lightbox').hidden = false;
      };
    });
    /* أزرار الحذف على كل كارت */
    g.querySelectorAll('[data-delimg]').forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        deleteOneImage(b.getAttribute('data-delimg'));
      };
    });
    updateImgStats();
  }

  /* ═══ نافذة: الصورة مستخدمة — نعرض الاختيارات ═══ */
  function showUsedImageDialog(name, path, used, list) {
    /* نختار صورة بديلة: أول صورة في نفس القسم متاحة ومش هي دي */
    /* ═══ نختار صورة بديلة ═══
       لازم تكون: مختلفة عن المحذوفة، موجودة في نفس القسم، ومش مستخدمة في صنف تاني
       (عشان متحوّلش صورة لازم تكونUnique لصنف تاني) */
    var fallback = '';
    var secKey = '';
    for (var i = 0; i < used.length; i++) {
      if (used[i].key) { secKey = used[i].key; break; }
    }
    /* ═══ لو الصورة دي صورة قسم ⇒ البديل لازم يكون صورة قسم تانية ═══
       (مش صورة صنف!) — وإلا صورة البيتزا هتتبدّل بصورة طبق بasta. */
    var isSectionOnly = used.length > 0 && used.every(function (u) { return u.isSec; });
    if (isSectionOnly) {
      var secFb = firstAvailableSectionImg(path);
      if (secFb) { fallback = secFb; secKey = ''; }
    }
    var secObj = null;
    if (!isSectionOnly) (data.menu || []).forEach(function (m) { if (m.key === secKey) secObj = m; });
    /* 1) من نفس القسم: أول صورة منشورة (مش مرفوعة) — دي الأفضل */
    if (secObj) {
      for (var j = 0; j < (secObj.items || []).length; j++) {
        var ip = secObj.items[j].img;
        if (!ip || ip === path) continue;
        if (ip.indexOf('images/upload/') === 0) continue;   /* مرفوعة ⇒ مش بديل مناسب */
        fallback = ip; break;
      }
    }
    /* 2) من قائمة الصور المنشورة (manifest) — فيها صور Commons الأصلية */
    if (!fallback && isSectionOnly) {
      var secCand = images.filter(function (im) {
        return im.path && im.path.indexOf('section-') >= 0 && im.path !== path && !deletingPaths[im.path];
      });
      if (secCand.length) fallback = secCand[0].path;
    }
    if (!fallback && !isSectionOnly) {
      /* صور القسم نفسه: images/<قسم>-*.webp */
      var secPrefix = 'images/' + (secObj ? (secObj.title || secKey) : '');
      var cand = images.filter(function (im) {
        return im.path && im.path.indexOf('images/upload/') !== 0
          && im.path !== path
          && im.path.indexOf(secPrefix) === 0;
      });
      if (cand.length) fallback = cand[0].path;
    }
    /* 3) أي صورة منشورة (غير مرفوعة) من الـmanifest */
    if (!fallback) {
      var anyPub = images.filter(function (im) {
        return im.path && im.path.indexOf('images/upload/') !== 0 && im.path !== path;
      });
      if (anyPub.length) fallback = anyPub[0].path;
    }
    /* 4) من النسخة المنشورة (data.json) */
    if (!fallback && publishedBase && publishedBase.menu) {
      for (var m = 0; m < publishedBase.menu.length; m++) {
        var pm = publishedBase.menu[m];
        if (!pm.items) continue;
        for (var n = 0; n < pm.items.length; n++) {
          var pp = pm.items[n].img;
          if (pp && pp !== path && pp.indexOf('images/upload/') !== 0) { fallback = pp; break; }
        }
        if (fallback) break;
      }
    }

    var dlg = document.createElement('div');
    dlg.className = 'modal';
    dlg.innerHTML = '<div class="modal-card" style="width:min(520px,100%)">' +
      '<h3>⚠️ الصورة مستخدمة</h3>' +
      '<p style="color:var(--muted);line-height:1.9;margin:0 0 14px">' +
        '«<b>' + esc(name) + '</b>» ' + usedWhere(used) + ':<br>' +
        '<span style="display:block;max-height:120px;overflow:auto;font-size:13px">' + esc(list) + '</span>' +
      '</p>' +
      '<div style="display:flex;flex-direction:column;gap:8px">' +
        '<button class="btn primary" data-act="replace" style="justify-content:flex-start">' +
          '🔄 استبدلها بصورة بديلة' +
          (fallback ? ' <small>(' + esc(fallback.split('/').pop()) + ')</small>' : '') +
        '</button>' +
        '<button class="btn danger ghost" data-act="strip" style="justify-content:flex-start">' +
          '🗑️ احذفها والأماكن دي تفضل من غير صورة' +
        '</button>' +
        '<button class="btn ghost" data-act="cancel" style="justify-content:flex-start">✖️ إلغاء</button>' +
      '</div>' +
      '</div>';
    document.body.appendChild(dlg);

    function close() { if (dlg.parentNode) dlg.remove(); delete deletingPaths[path]; }
    dlg.onclick = function (e) { if (e.target === dlg) close(); };
    dlg.querySelector('[data-act="cancel"]').onclick = close;
    dlg.querySelector('[data-act="strip"]').onclick = function () {
      used.forEach(function (u) {
        if (u.item && u.item.img === path) u.item.img = '';
      });
      close();
      deleteImagePaths([path]);
      toast('🗑️ اتحذفت الصورة — ' + usedWhere(used) + ' بقى من غير صورة', 'ok');
    };
    dlg.querySelector('[data-act="replace"]').onclick = function () {
      var repl = fallback;
      if (!repl) { close(); toast('❌ مفيش صورة بديلة متاحة', 'err'); return; }
      used.forEach(function (u) {
        if (u.item && u.item.img === path) u.item.img = repl;
      });
      close();
      deleteImagePaths([path]);
      toast('🔄 اتحذفت الصورة — ' + usedWhere(used) + ' بقى بصورة بديلة', 'ok');
    };
  }

  /* حذف صورة واحدة — مع التحقق من الاستخدام */
  function deleteOneImage(path) {
    var used = itemsUsingPath(path);
    var im = null;
    for (var i = 0; i < images.length; i++) if (images[i].path === path) im = images[i];
    var name = im ? (im.name || path) : path;

    if (used.length) {
      /* الصورة مستخدمة ⇒ نسأل: نحذفها من الصنف كمان ولا نلغي؟ */
      deletingPaths[path] = 1;
      var list = used.slice(0, 6).map(function (u) {
        /* صورة قسم ⇒ «صورة قسم البيتزا» */
        if (u.isSec) return '• 📁 صورة قسم «' + (u.secTitle || u.sec) + '»';
        return '• ' + u.sec + ' — ' + (u.item.name || '');
      }).join('\n');
      if (used.length > 6) list += '\n… و' + (used.length - 6) + ' تاني';

      /* ═══ نعرض dialog فيه 3 اختيارات ═══
         1) نستبدل الصورة في الأصناف بصورة بديلة (الأنسب)
         2) نحذفها والأصناف تفضل من غير صورة
         3) نلغي */
      showUsedImageDialog(name, path, used, list);
      return;
    }
    confirmBox('حذف الصورة', 'حذف «' + name + '»؟\n' + (im && imageKb(im) ? ' (' + fmtKb(imageKb(im)) + ')' : ''))(
      function () { deleteImagePaths([path]); });
  }

  /* حذف المحدد */
  function deleteSelectedImages() {
    var paths = Object.keys(imgSelected).filter(function (p) { return imgSelected[p]; });
    if (!paths.length) return toast('❌ مفيش صور محددة', 'err');

    /* نجمع كل الأصناف والأقسام المتأثرة */
    var affected = {};
    var affSecs = {};
    paths.forEach(function (p) {
      itemsUsingPath(p).forEach(function (u) {
        if (u.isSec) affSecs[u.secTitle || u.sec] = 1;
        else affected[u.item.id || u.item.name] = u;
      });
    });
    var affN = Object.keys(affected).length;
    var affSecN = Object.keys(affSecs).length;

    confirmBox(
      'حذف ' + paths.length + ' صورة',
      'هتحذف ' + paths.length + ' صورة.' +
      (affN ? '\n\n⚠️ ' + affN + ' صنف بيستخدمهم — هيفضل من غير صورة.' : '') +
      (affSecN ? '\n⚠️ ' + affSecN + ' قسم بيستخدم صورة — هيبقى من غير صورة.' : '') +
      '\n\nمتأكد؟'
    )(function () {
      /* ═══ لو فيه أصناف بتستخدم الصور المحذوفة،
             بنستبدلها بأول صورة متاحة في نفس القسم (أحسن من إنها تفضل فاضية) ═══ */
      var replaced = 0, stripped = 0, secReplaced = 0, secStripped = 0;
      paths.forEach(function (p) { deletingPaths[p] = 1; });
      paths.forEach(function (p) {
        var fallback = firstAvailableFallback(itemsUsingPath(p));
        itemsUsingPath(p).forEach(function (u) {
          if (u.item && u.item.img === p) {
            /* خلفية الرئيسية ⇒ البديل لازم يكون صورة خلفية تانية */
            if (u.isHero) {
              var heroFb = firstAvailableHeroImg(p);
              if (heroFb) { u.item.img = heroFb; secReplaced++; }
              else { u.item.img = ''; secStripped++; }
              return;
            }
            /* صورة قسم ⇒ البديل لازم يكون صورة قسم تانية مش صورة صنف */
            if (u.isSec) {
              var secFb = firstAvailableSectionImg(p);
              if (secFb) { u.item.img = secFb; secReplaced++; }
              else { u.item.img = ''; secStripped++; }
              return;
            }
            if (fallback) { u.item.img = fallback; replaced++; }
            else { u.item.img = ''; stripped++; }
          }
        });
      });
      paths.forEach(function (p) { delete deletingPaths[p]; });
      var r = deleteImagePaths(paths);
      var msg = '🗑️ اتحذفت ' + r.removed + ' صورة';
      if (replaced) msg += ' — ' + replaced + ' صنف اتبدّل صورته';
      if (stripped) msg += '، ' + stripped + ' صنف بقى من غير صورة';
      if (secReplaced) msg += '، ' + secReplaced + ' قسم اتبدّل صورته';
      if (secStripped) msg += '، ' + secStripped + ' قسم بقى من غير صورة';
      if (affN || affSecN) toast(msg + ' — وفّرنا ' + fmtKb(r.freedKb), 'ok');
    });
  }

  /* تنظيف كل الصور غير المستخدمة */
  function cleanUnusedImages() {
    var un = unusedImages();
    if (!un.length) return toast('✅ مفيش صور غير مستخدمة — كله شغّال ✅', 'ok');
    var kb = 0;
    un.forEach(function (im) { kb += imageKb(im); });
    confirmBox(
      'تنظيف الصور غير المستخدمة',
      'فيه ' + un.length + ' صورة مش مستخدمة في أي صنف.\n' +
      'المساحة المتحررة ≈ ' + fmtKb(kb) + '\n\nتحذفهم؟'
    )(function () {
      var r = deleteImagePaths(un.map(function (im) { return im.path; }));
      toast('🧹 اتنضفت ' + r.removed + ' صورة — وفّرنا ' + fmtKb(r.freedKb), 'ok');
    });
  }

  /* ── أزرار اللوحة ── */
  $('#delImg').onclick = function () {
    if (!selImg) return toast('❌ اختار صورة الأول', 'err');
    deleteOneImage(selImg);
  };

  var _selModeEl = $('#imgSelMode');
  if (_selModeEl) _selModeEl.onchange = function () {
    imgSelMode = this.checked;
    if (!imgSelMode) { imgSelected = {}; }
    renderImages();
    toast(imgSelMode ? '☑️ وضع التحديد المتعدد — اضغط على الصور اللي عايز تحذفها' : 'ℹ️ رجعنا لوضع عادي', 'ok');
  };

  var _selAll = $('#imgSelAll');
  if (_selAll) _selAll.onclick = function () {
    images.forEach(function (im) { imgSelected[im.path] = true; });
    renderImages();
  };

  var _selNone = $('#imgSelNone');
  if (_selNone) _selNone.onclick = function () {
    imgSelected = {};
    renderImages();
  };

  /* ═══ فلتر «أين تُستخدم» — عشان تبويب «الصور» يتحكّم في كل صور الموقع ═══ */
  var _imgFilter = $('#imgFilter');
  if (_imgFilter) _imgFilter.onchange = function () {
    imgFilterVal = this.value || '';
    imgSelected = {};
    renderImages();
    updateImgStats();
    var labels = {
      '': '📍 كل صور الموقع', item: '🍽️ صور الأصناف', sec: '📁 صور الأقسام',
      hero: '🖼️ خلفية الرئيسية', upload: '📤 المرفوعة من الجهاز', unused: '🗑️ غير المستخدمة'
    };
    toast((labels[imgFilterVal] || 'الصور') + ' — ' + shownCount(), 'ok');
  };

  function shownCount() {
    var n = 0;
    images.forEach(function (im) { if (imageMatchesFilter(im)) n++; });
    return n + ' صورة';
  }

  var _selUnused = $('#imgSelUnused');
  if (_selUnused) _selUnused.onclick = function () {
    imgSelected = {};
    unusedImages().forEach(function (im) { imgSelected[im.path] = true; });
    imgSelMode = true;
    if (_selModeEl) _selModeEl.checked = true;
    renderImages();
    var n = Object.keys(imgSelected).length;
    toast(n ? '🎯 اتحدد ' + n + ' صورة غير مستخدمة — اضغط «حذف المحدد»' : '✅ كل الصور مستخدمة', 'ok');
  };

  var _delSel = $('#imgDelSel');
  if (_delSel) _delSel.onclick = deleteSelectedImages;

  var _cleanUnused = $('#imgCleanUnused');
  if (_cleanUnused) _cleanUnused.onclick = cleanUnusedImages;

  $('#lbClose').onclick = function () { $('#lightbox').hidden = true; };
  $('#lightbox').onclick = function (e) { if (e.target.id === 'lightbox') $('#lightbox').hidden = true; };

  // رفع صورة
  var zone = $('#uploadZone');
  zone.onclick = function () { $('#fileInput').click(); };
  zone.ondragover = function (e) { e.preventDefault(); zone.classList.add('drag'); };
  zone.ondragleave = function () { zone.classList.remove('drag'); };
  zone.ondrop = function (e) {
    e.preventDefault(); zone.classList.remove('drag');
    if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  };
  $('#fileInput').onchange = function () { if (this.files[0]) handleFile(this.files[0]); };

  function handleFile(file) {
    if (!/^image\//.test(file.type)) return toast('❌ الملف ده مش صورة', 'err');
    var reader = new FileReader();
    reader.onload = function (e) {
      var raw = e.target.result;
      compressToDataUrl(raw, function (res) {
        var w = res.w, h = res.h;
        var ratio = (w && h) ? (w / h).toFixed(2) : '—';
        var ideal = ratio > 1.2 && ratio < 1.5 ? '✅ النسبة قريبة من 4:3'
          : (w && w < 400 ? '⚠️ العرض صغير — يفضل 400 بكسل على الأقل'
          : (w && w > 1600 ? '⚠️ العرض كبير — يفضل أقل من 1200 بكسل'
          : '✅ حجم مناسب'));
        var path = CH.buildUploadPath(file.name);
        var finish = function () {
          images.push({ path: path, name: file.name, dim: w && h ? (w + '×' + h) : '', w: w, h: h, dataUrl: res.dataUrl, __t: Date.now() });
          selImg = path;
          markDirty();
          $('#upPreview').hidden = false;
          $('#upPreview').innerHTML =
            '<div class="up-preview-box">' +
              '<img src="' + esc(res.dataUrl) + '" alt="">' +
              '<div><b>' + esc(file.name) + '</b><br>' +
              '<small style="color:var(--muted)">المقاس: <b style="color:var(--orange)">' + (w && h ? (w + '×' + h) : '—') + '</b> بكسل · النسبة ' + ratio + '</small><br>' +
              '<small style="color:' + (ideal.startsWith('✅') ? 'var(--green)' : 'var(--orange)') + '">' + ideal + '</small></div>' +
            '</div>';
          renderImages();
          toast('✅ اتضافت الصورة: ' + file.name + ' (' + Math.round(res.dataUrl.length / 1024) + ' ك.)', 'ok');
        };
        /* بنخزّنها في IndexedDB أول حاجة */
        idbPut(path, res.dataUrl).then(function () {
          cacheSet(path, res.dataUrl);
          finish();
        }).catch(function () { finish(); });
      });
    };
    reader.readAsDataURL(file);
  }

  // منتقي الصور
  function openPicker(cb) {
    /* نقفل أي نافذة صورة تانية مفتوحة — عشان ما يبقاش فيه أكتر من واحدة */
    closeAllPickersExcept(null);
    Array.prototype.slice.call(document.querySelectorAll('.modal.img-picker-modal')).forEach(function (m) {
      m.remove();
    });

    var wrap = document.createElement('div');
    wrap.className = 'modal img-picker-modal';
    wrap.innerHTML = '<div class="modal-card" style="width:min(760px,100%)">' +
      '<h3>اختار صورة</h3>' +
      '<div class="imgs-gallery" style="max-height:60vh;overflow:auto">' +
      images.map(function (im) {
        var dims = im.dim ? im.dim : (im.w && im.h ? (im.w + '×' + im.h) : '');
        var badge = (im.w && im.h && Math.abs(im.w - im.h) < 40) ? '🟩' : '⬜';
        var used = countItemsUsing(im.path);
        return '<div class="img-card" data-p="' + esc(im.path) + '">' +
          '<img data-imgpath="' + esc(im.path) + '" alt="" loading="lazy" onerror="adminImgError(this)">' +
          '<div class="img-meta"><b>' + esc(im.name) + '</b>' +
            (dims ? ' <small>' + esc(dims) + '</small>' : '') + ' ' + badge +
            (used ? ' · <b class="ip-use">📌 ' + used + ' صنف</b>' : '') +
          '</div></div>';
      }).join('') + '</div>' +
      '<div class="modal-actions" style="margin-top:16px"><button class="btn ghost" data-cancel>إلغاء</button></div>' +
      '</div>';
    document.body.appendChild(wrap);

    function close() { if (wrap.parentNode) wrap.remove(); }
    wrap.querySelectorAll('[data-p]').forEach(function (c) {
      c.onclick = function () {
        var p = c.dataset.p;
        close();
        cb(p);
      };
    });
    wrap.querySelector('[data-cancel]').onclick = close;
    wrap.onclick = function (e) { if (e.target === wrap) close(); };

    /* نملا الصور (من IndexedDB لو مرفوعة) */
    hydrateImgs(wrap);
    fillDims(wrap);
  }

  /* ═══════════ 10) النصوص ═══════════ */
  var TEXT_MAP = [
    { grp: 'الهوية', fields: [
      { path: 'content.brand.name', l: 'اسم المطعم' },
      { path: 'content.brand.name2', l: 'اسم المطعم (الجزء الملوّن)' },
      { path: 'content.brand.english', l: 'الاسم بالإنجليزي' },
      { path: 'content.brand.logoEmoji', l: 'إيموجي اللوجو' },
      { path: 'content.brand.tagline', l: 'الشعار النصي' }
    ]},
    { grp: 'الصفحة الرئيسية', fields: [
      { path: 'content.hero.eyebrow', l: 'العنوان الصغير فوق' },
      { path: 'content.hero.title1', l: 'العنوان — السطر 1' },
      { path: 'content.hero.title2', l: 'العنوان — السطر 2' },
      { path: 'content.hero.desc', l: 'الوصف', ta: 1 },
      { path: 'content.hero.cta', l: 'زر «شوف القائمة»' },
      { path: 'content.hero.cta2', l: 'زر «قائمة الأكل» في الترويسة' }
    ]},
    { grp: 'أقسام الرئيسية', fields: [
      { path: 'content.home.sectionsTitle', l: 'عنوان قسم «أقسامنا»' },
      { path: 'content.home.sectionsSub', l: 'وصف قسم «أقسامنا»' }
    ]},
    { grp: 'صفحة القائمة', fields: [
      { path: 'content.menu.eyebrow', l: 'العنوان الصغير' },
      { path: 'content.menu.title', l: 'العنوان' },
      { path: 'content.menu.titleHl', l: 'العنوان الملوّن' },
      { path: 'content.menu.crumb', l: 'مسار التنقل' },
      { path: 'content.menu.desc', l: 'الوصف', ta: 1 }
    ]},
    { grp: 'صفحة المنتج', fields: [
      { path: 'content.product.builderTitle', l: 'عنوان صندوق الطلب' },
      { path: 'content.product.hint', l: 'التلميح' },
      { path: 'content.product.sizeLabel', l: 'عنوان الأحجام' },
      { path: 'content.product.sizeRequired', l: 'كلمة «مطلوب»' },
      { path: 'content.product.extrasLabel', l: 'عنوان الإضافات' },
      { path: 'content.product.extrasRequired', l: 'كلمة «اختياري»' },
      { path: 'content.product.notesLabel', l: 'عنوان الملاحظات' },
      { path: 'content.product.notesPlaceholder', l: 'نص حقل الملاحظات' },
      { path: 'content.product.qtyLabel', l: 'عنوان الكمية' },
      { path: 'content.product.sumItem', l: 'سطر الملخص: سعر الأكلة' },
      { path: 'content.product.sumExtras', l: 'سطر الملخص: الإضافات' },
      { path: 'content.product.sumTotal', l: 'سطر الملخص: الإجمالي' },
      { path: 'content.product.footer', l: 'نص الفوتر' }
    ]},
    { grp: 'خطوات الطلب', fields: [
      { path: 'content.home.steps.0', l: 'الخطوة 1' },
      { path: 'content.home.steps.1', l: 'الخطوة 2' },
      { path: 'content.home.steps.2', l: 'الخطوة 3' },
      { path: 'content.home.steps.3', l: 'الخطوة 4' }
    ]}
  ];

  function getPath(o, path) {
    return path.split('.').reduce(function (a, k) { return a == null ? a : a[k]; }, o);
  }
  function setPath(o, path, v) {
    var ks = path.split('.'), last = ks.pop();
    var t = ks.reduce(function (a, k) { return a[k] = a[k] || {}; }, o);
    t[last] = v;
  }

  function renderContent() {
    /* ═══ 🖼️ صورة خلفية الرئيسية (Hero) ═══
       كانت مثبّتة في style.css ⇒ مستحيل تغييرها.
       دلوقتي: بتتحكّم فيها من هنا (اختيار من المعرض أو رفع من الجهاز). */
    var heroBox = '';
    try {
      var h = (data.content && data.content.hero) || {};
      /* مفيش صورة خلفية ⇒ يفضل فاضي (مفيش مسار ثابت = مفيش 404) */
      var hImg = h.img || '';
      if (!h.img) h.img = '';
      var hSrc = hImg ? imgSrc(hImg) : '';
      heroBox =
        '<div class="ce-group"><h4>🖼️ صورة خلفية الرئيسية (Hero)</h4>' +
          '<div class="hero-img-box">' +
            '<div class="hero-img-prev" id="heroImgPrev"' +
              (hSrc ? ' style="background-image:url(\'' + hSrc.replace(/'/g, "\\'") + '\')"' : '') + '>' +
              (hSrc ? '' : '<span>مفيش صورة</span>') +
            '</div>' +
            '<div class="hero-img-acts">' +
              '<input class="inp sm" id="heroImgPath" value="' + esc(hImg) + '" placeholder="images/اسم-الصورة.webp">' +
              '<button class="btn ghost sm" id="heroImgPick" title="اختار صورة من معرض الصور">🖼️ اختر</button>' +
              '<button class="btn ghost sm" id="heroImgUp" title="ارفع صورة من جهازك">📤 ارفع</button>' +
              '<button class="btn danger ghost sm" id="heroImgClear" title="شيل صورة الخلفية">🗑️</button>' +
            '</div>' +
            '<small style="color:var(--muted);display:block;margin-top:8px;line-height:1.8">' +
              'دي الصورة الكبيرة اللي في أول الصفحة الرئيسية (خلف عنوان «عايز تاكل إيه»). ' +
              'تقدر ترفع صورة 1600×900 أو أكبر — بنقصّها أوتوماتيك.</small>' +
          '</div>' +
        '</div>';
    } catch (e) { heroBox = ''; }

    $('#contentEditor').innerHTML = heroBox + TEXT_MAP.map(function (g) {
      return '<div class="ce-group"><h4>📝 ' + esc(g.grp) + '</h4>' +
        g.fields.map(function (f) {
          var v = getPath(data, f.path);
          return '<label class="fld"><span>' + esc(f.l) + '</span>' +
            (f.ta
              ? '<textarea class="inp" data-p="' + esc(f.path) + '">' + esc(v) + '</textarea>'
              : '<input class="inp" data-p="' + esc(f.path) + '" value="' + esc(v) + '">') +
            '</label>';
        }).join('') + '</div>';
    }).join('');
    $('#contentEditor').querySelectorAll('[data-p]').forEach(function (el) {
      el.oninput = function () { setPath(data, el.dataset.p, el.value); markDirty(); };
    });

    /* ═══ أحداث صورة الخلفية ═══ */
    var hPathIn = $('#heroImgPath');
    var hPrev = $('#heroImgPrev');
    function setHeroImg(path) {
      data.content.hero = data.content.hero || {};
      data.content.hero.img = path;
      if (hPathIn) hPathIn.value = path;
      if (hPrev) {
        if (path) {
          hPrev.style.backgroundImage = 'url(\'' + imgSrc(path).replace(/'/g, "\\'") + '\')';
          hPrev.innerHTML = '';
        } else {
          hPrev.style.backgroundImage = '';
          hPrev.innerHTML = '<span>مفيش صورة</span>';
        }
      }
      markDirty();
    }
    if (hPathIn) hPathIn.oninput = function () { setHeroImg(this.value); };
    var hPick = $('#heroImgPick');
    if (hPick) hPick.onclick = function () {
      openPicker(function (path) { setHeroImg(path); toast('✅ اتحدّثت خلفية الرئيسية', 'ok'); });
    };
    var hUp = $('#heroImgUp');
    if (hUp) hUp.onclick = function () {
      pickImageFile(function (rec) {
        images.push(rec);
        setHeroImg(rec.path);
        flushSave();   /* حفظ فوري */
        toast('✅ اتحدّثت خلفية الرئيسية', 'ok');
      });
    };
    var hClr = $('#heroImgClear');
    if (hClr) hClr.onclick = function () {
      setHeroImg('');
      toast('🗑️ شِلنا خلفية الرئيسية', 'ok');
    };
  }

  /* ═══════════ 11) بيانات المطعم ═══════════ */
  function renderInfo() {
    var r = data.restaurant;
    $('#infoEditor').innerHTML =
      '<div class="ce-group"><h4>📞 بيانات المطعم</h4>' +
        '<div class="ce-2">' +
          '<label class="fld"><span>اسم المطعم</span><input class="inp" data-p="name" value="' + esc(r.name) + '"></label>' +
          '<label class="fld"><span>الاسم بالإنجليزي</span><input class="inp" data-p="english" value="' + esc(r.english) + '"></label>' +
        '</div>' +
        '<label class="fld"><span>رقم واتساب (<code>201004388613</code>)</span><input class="inp" data-p="whatsapp" value="' + esc(r.whatsapp) + '"></label>' +
        '<label class="fld"><span>العنوان</span><input class="inp" data-p="address" value="' + esc(r.address) + '"></label>' +
        '<label class="fld"><span>صفحة الفيسبوك</span><input class="inp" data-p="facebook" value="' + esc(r.facebook) + '"></label>' +
        '<label class="fld"><span>أرقام الحجز (افصل بينهم بفاصلة)</span><input class="inp" id="phones" value="' + esc(r.phones.join(', ')) + '"></label>' +
      '</div>';
    $('#infoEditor').querySelectorAll('[data-p]').forEach(function (el) {
      el.oninput = function () { data.restaurant[el.dataset.p] = el.value; markDirty(); };
    });
    $('#phones').oninput = function () {
      data.restaurant.phones = this.value.split(/[,،]/).map(function (s) { return s.trim(); }).filter(Boolean);
      markDirty();
    };
  }

  /* ═══════════ 12) تكبير وتصغير النصوص ═══════════ */
  var SCALE_TARGETS = [
    { k: 'base', l: 'حجم الخط الأساسي', d: 'كل النصوص العادية', min: 80, max: 130 },
    { k: 'hero', l: 'عنوان البطل (Hero)', d: 'الكلام الكبير فوق «عايز تاكل إيه»', min: 70, max: 150 },
    { k: 'sectionTitle', l: 'عناوين الأقسام', d: 'زي «اختار القسم اللي يعجبك»', min: 70, max: 150 },
    { k: 'menuTitle', l: 'عناوين البطاقات', d: 'أسماء الأصناف في القايمة', min: 75, max: 140 },
    { k: 'price', l: 'الأسعار', d: 'أرقام الأسعار في القايمة', min: 75, max: 150 },
    { k: 'btn', l: 'الأزرار', d: 'حجم نص الأزرار', min: 75, max: 140 },
    { k: 'desc', l: 'الأوصاف', d: 'النصوص التوضيحية', min: 80, max: 130 }
  ];

  function renderScale() {
    $('#scaleBox').innerHTML =
      SCALE_TARGETS.map(function (t) {
        var v = scale[t.k] || 100;
        return '<div class="scale-row">' +
          '<label>' + esc(t.l) + '<small>' + esc(t.d) + '</small></label>' +
          '<input type="range" data-s="' + t.k + '" min="' + t.min + '" max="' + t.max + '" value="' + v + '">' +
          '<div class="scale-val" data-v="' + t.k + '">' + v + '%</div>' +
        '</div>';
      }).join('') +
      '<div class="scale-preview">' +
        '<div style="font-size:' + (scale.base || 100) / 100 + 'em">النص الأساسي — وده بيكبر ويصغر</div>' +
        '<div style="font-size:' + (scale.hero || 100) / 100 + 'em;font-weight:900;color:var(--red);margin-top:9px">عنوان كبير</div>' +
        '<div style="font-size:' + (scale.price || 100) / 100 + 'em;color:var(--orange);font-weight:800;margin-top:9px">120 ج.م</div>' +
      '</div>' +
      '<div class="panel-foot"><button class="btn ghost" id="scaleReset">↺ رجّع الافتراضي</button></div>';

    $('#scaleBox').querySelectorAll('[data-s]').forEach(function (r) {
      r.oninput = function () {
        scale[r.dataset.s] = +r.value;
        $('#scaleBox').querySelector('[data-v="' + r.dataset.s + '"]').textContent = r.value + '%';
        applyScale();
        markDirty();
      };
    });
    $('#scaleReset').onclick = function () {
      scale = {};
      applyScale(); markDirty(); renderScale();
    };
  }

  function applyScale() {
    var s = scale || {};
    var set = function (sel, prop, key, def) {
      var v = s[key] || def;
      $$(sel).forEach(function (el) { el.style[prop] = (v / 100) + 'em'; });
    };
    document.documentElement.style.setProperty('--sc-base', (s.base || 100) / 100);
    document.documentElement.style.setProperty('--sc-hero', (s.hero || 100) / 100);
    document.documentElement.style.setProperty('--sc-sectionTitle', (s.sectionTitle || 100) / 100);
    document.documentElement.style.setProperty('--sc-menuTitle', (s.menuTitle || 100) / 100);
    document.documentElement.style.setProperty('--sc-price', (s.price || 100) / 100);
    document.documentElement.style.setProperty('--sc-btn', (s.btn || 100) / 100);
    document.documentElement.style.setProperty('--sc-desc', (s.desc || 100) / 100);
  }

  /* ═══════════ 13) استيراد / تصدير ═══════════ */
  $('#btnExport').onclick = function () {
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'crepe-el-hana-data.json';
    a.click();
    toast('⬇ اتصدّر الملف', 'ok');
  };

  $('#btnImport').onclick = function () {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'application/json';
    inp.onchange = function () {
      var f = inp.files[0]; if (!f) return;
      var r = new FileReader();
      r.onload = function (e) {
        try {
          data = JSON.parse(e.target.result);
          markDirty(); renderAll(); saveData();
          toast('✅ اتستورد الملف', 'ok');
        } catch (err) { toast('❌ ملف غير صالح', 'err'); }
      };
      r.readAsText(f);
    };
    inp.click();
  };

  $('#btnSave').onclick = function () { saveData(); };

  /* ═══════════ 14) النشر على الموقع ═══════════
     «حفظ» = في المتصفح بس. «نشر» = يرفع لـ GitHub Pages (الزوار). */
  function initPublish() {
    var P = window.CH_PUBLISH;
    var btn = $('#btnPublish');
    if (!btn) return;
    if (!P) { btn.disabled = true; btn.title = 'ملف publish.js مش موجود'; return; }

    var modal = $('#pubModal');
    var logBox = $('#pubLog');

    function openPub() {
      $('#pubRepo').value = P.getRepo();
      $('#pubBranch').value = P.getBranch();
      $('#pubToken').value = P.getToken();
      logBox.innerHTML = '';
      modal.hidden = false;
      $('#pubGo').disabled = false;
      $('#pubGo').textContent = '🚀 انشر دلوقتي';
      /* شريط التقدّم مخفي لحد ما النشر يبدأ */
      var pr = $('#pubProgress');
      if (pr) { pr.hidden = true; pr.classList.remove('done'); }
      /* ⚡ نرجّع الحقول (لو كانت متطوية من نشر قبل) */
      var pc = document.querySelector('.pub-card');
      if (pc) pc.classList.remove('publishing');
    }
    function closePub() { modal.hidden = true; }

    btn.onclick = function () {
      /* لازم نحفظ الأول عشان نرسل آخر حالة */
      saveData(true);
      openPub();
    };
    modal.querySelector('[data-cancel]').onclick = closePub;
    modal.onclick = function (e) { if (e.target === modal) closePub(); };

    $('#pubGo').onclick = function () {
      var repo = ($('#pubRepo').value || '').trim();
      var branch = ($('#pubBranch').value || '').trim() || 'gh-pages';
      var token = ($('#pubToken').value || '').trim();
      if (!repo) return toast('❌ حط اسم المستودع', 'err');
      if (!token) return toast('❌ حط توكن GitHub', 'err');

      P.setRepo(repo); P.setBranch(branch); P.setToken(token);

      var go = $('#pubGo');
      go.disabled = true;
      go.textContent = '⏳ بننشر…';
      logBox.innerHTML = '';

      /* ═══ شريط التقدّم «الخطوة X من Y» ═══
         ⚠️ المشكلة: السجل بيطلع فيه سطور كتير (كل ملف = سطر)
         ⇒ على شاشة قصيرة المستخدم كان بيشوف بس آخر 5 سطور
         ومبعرفش هو وصل لفين. دلوقتي العدّاد فوق دايماً واضح. */
      var prog = $('#pubProgress');
      var progTxt = prog ? prog.querySelector('.pub-progress-txt') : null;
      var progBar = prog ? prog.querySelector('.pub-bar i') : null;
      var totalSteps = 0, doneSteps = 0;
      function setProgress(done, total, label) {
        totalSteps = total || totalSteps;
        doneSteps = done;
        if (!prog) return;
        prog.hidden = false;
        if (progBar) {
          var pct = totalSteps ? Math.round((doneSteps / totalSteps) * 100) : 0;
          progBar.style.width = Math.min(100, pct) + '%';
        }
        if (progTxt) {
          progTxt.textContent = label || (totalSteps
            ? '📤 الخطوة ' + doneSteps + ' من ' + totalSteps
            : '⏳ بننشر…');
        }
      }
      function setDone(label) {
        if (!prog) return;
        prog.classList.add('done');
        if (progBar) progBar.style.width = '100%';
        if (progTxt) progTxt.textContent = label || '✅ اتنشر!';
      }
      if (prog) { prog.hidden = false; prog.classList.remove('done'); setProgress(0, 0, '⏳ بنجهّز الملفات…'); }
      /* ⚡ بنطوي الحقول (المستودع/الفرع/التوكن/التعليمات) أثناء النشر
         ⇒ السجل ياخد المساحة كلها ⇒ كل الخطوات (1..7) تبان مرة واحدة. */
      try {
        var card = document.querySelector('.pub-card');
        if (card) card.classList.add('publishing');
        var target = prog || logBox;
        if (card && target && target.scrollIntoView) {
          target.scrollIntoView({ block: 'start', behavior: 'smooth' });
        }
      } catch (e) { /* تجاهل */ }

      function log(txt) {
        var d = document.createElement('div');
        d.className = 'pub-log-line';
        d.textContent = txt;
        logBox.appendChild(d);
        logBox.scrollTop = logBox.scrollHeight;
        /* ═══ تحديث شريط التقدّم من سطور السجل ═══
           publish.js بيكتب: "✅ path (3/7)" ⇒ نحدّث العدّاد. */
        try {
          var m = /\((\d+)\/(\d+)\)/.exec(txt);
          if (m) {
            setProgress(+m[1], +m[2], '📤 الخطوة ' + m[1] + ' من ' + m[2]);
          } else if (/تم نشر بنجاح|اتنشر على الموقع/.test(txt)) {
            setDone('✅ اتنشر على الموقع!');
          } else if (/بنجمع الملفات/.test(txt)) {
            setProgress(0, 0, '⏳ بنجهّز الملفات…');
          }
        } catch (e) { /* تجاهل */ }
      }

      P.publish({
        repo: repo, branch: branch, token: token,
        data: data,
        deleted: deletedPaths,      /* ═══ الصور المحذوفة — متنشرهاش ═══ */
        onLog: log
      }).then(function (res) {
        go.disabled = false;
        go.textContent = '🚀 انشر دلوقتي';
        log('✅ تم رفع ' + res.files + ' ملف');
        if (res.verified) log('✅ اتأكدنا إن ' + res.verified + ' صورة موجودة على السيرفر');
        log('⏳ GitHub Pages محتاج دقيقة–دقيقتين — الزوار هيشوفوا التعديل بعد كده');
        setDone('✅ اتنشر على الموقع!');
        toast('🚀 اتنشر على الموقع!', 'ok');
      }).catch(function (err) {
        go.disabled = false;
        go.textContent = '🚀 انشر دلوقتي';
        var code = err && err.code;
        var msg = (err && err.message) ? err.message : String(err);

        /* ═══ فشل فحص ما قبل النشر ═══
          发生了 = صورة مرتبطة مش موجودة ⇒ اتوقف النشر قبل ما
           نكتب بيانات تشير لصور مكسورة. */
        if (code === 'PREFLIGHT_FAILED') {
          log('🛑 اتوقف النشر — مش هننشر بيانات تشير لصور مش موجودة');
          (err.problems || []).forEach(function (pr, i) {
            log(' ❌ ' + (i + 1) + '. ' + pr.path);
            log('    السبب: ' + pr.reason);
            if (pr.where) log('    مستخدمة في: ' + pr.where);
            if (pr.fix) log('    الحل: ' + pr.fix);
          });
          if (prog) { prog.classList.add('failed'); }
          if (progTxt) progTxt.textContent = '🛑 اتوقف — ' + (err.problems || []).length + ' مشكلة';
          toast('🛑 اتوقف النشر: ' + (err.problems || []).length + ' مشكلة في الصور', 'err');
          return;
        }

        /* ═══ فشل رفع ملفات ═══ */
        if (code === 'UPLOAD_FAILED') {
          log('🛑 نُشر data.json بس فشل رفع ' + (err.failed || []).length + ' ملف');
          (err.failed || []).forEach(function (f) {
            log('   ❌ ' + f.path + ' — ' + f.error);
          });
          log('⚠️ الصور دي هتظهر مكسورة على الموقع — ارفعها تاني وجرّب النشر');
          if (prog) { prog.classList.add('failed'); }
          if (progTxt) progTxt.textContent = '🛑 فشل رفع ' + (err.failed || []).length + ' ملف';
          toast('🛑 فشل رفع ' + (err.failed || []).length + ' ملف — شوف السجل', 'err');
          return;
        }

        /* ═══ فشل التحقق بعد النشر ═══ */
        if (code === 'VERIFY_FAILED') {
          log('🛑 بعد النشر اتأكدنا إن ' + (err.missing || []).length + ' صورة ناقصة على السيرفر');
          (err.missing || []).forEach(function (m) {
            log('   ❌ ' + m.path + (m.where ? ' — ' + m.where : ''));
          });
          log('⚠️ Images دي في الـdata.json لكن مش على السيرفر — هتظهر مكسورة');
          if (prog) { prog.classList.add('failed'); }
          if (progTxt) progTxt.textContent = '🛑 ' + (err.missing || []).length + ' صورة ناقصة';
          toast('🛑 ' + (err.missing || []).length + ' صورة ناقصة بعد النشر', 'err');
          return;
        }

        log('❌ فشل: ' + msg);
        if (prog) { prog.classList.add('failed'); }
        if (progTxt) progTxt.textContent = '❌ فشل النشر';
        toast('❌ فشل النشر: ' + msg, 'err');
      });
    };
  }
  initPublish();
  $('#btnReset').onclick = function () {
    confirmBox('إعادة ضبط التعديلات',
      'هترجع كل التعديلات المحفوظة في المتصفح لحالة data.json الأصلية. كل الصور هترجع لحالتها المنشورة. متأكد؟')(
      function () {
        try {
          localStorage.removeItem(LS_KEY);
          localStorage.removeItem(SCALE_KEY);
          localStorage.removeItem(IMGS_KEY);
        } catch (e) { /* تجاهل */ }
        location.reload();
      });
  };
  $('#btnLogout').onclick = function () {
    if (dirty) {
      confirmBox('فيه تعديلات مش متحفوظة', 'تحب تحفظها الأول؟')(
        function () { saveData(true); location.reload(); },
        function () { location.reload(); });
    } else location.reload();
  };

  /* ═══════════ 14) تأكيد + توست ═══════════ */
  function confirmBox(title, msg) {
    $('#confirmTitle').textContent = title;
    $('#confirmMsg').textContent = msg;
    $('#confirm').hidden = false;
    return function (yes, no) {
      $('#confirmYes').onclick = function () { $('#confirm').hidden = true; if (yes) yes(); };
      $('#confirmNo').onclick = function () { $('#confirm').hidden = true; if (no) no(); };
    };
  }

  function toast(msg, kind) {
    var t = $('#toast');
    t.textContent = msg;
    t.className = 'toast ' + (kind || '');
    t.hidden = false;
    clearTimeout(t._tm);
    t._tm = setTimeout(function () { t.hidden = true; }, 2600);
  }

  /* ═══════════ 15) الاختصارات ═══════════ */
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); saveData(); }
  });
  window.addEventListener('beforeunload', function (e) {
    /* ⚠️ حفظ أخير قبل المغادرة — عشان أي تعديل (خصوصاً صورة مرفوعة)
       ما يضيعش لو المستخدم قفل الصفحة قبل ما الحفظ التلقائي يشتغل. */
    if (dirty) {
      try { flushSave(); } catch (err) { /* تجاهل */ }
      if (dirty) { e.preventDefault(); e.returnValue = ''; }
    }
  });

  initLogin();
})();
