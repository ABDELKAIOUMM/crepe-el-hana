/* ══════════════════════════════════════════════════════════
   محمّل البيانات — يقرأ التعديلات من localStorage (لوحة التحكم)
   ويطبّقها على الموقع. لو مفيش تعديلات، بيستخدم data.json الأصلي.
   ══════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* كل الثوابت من المكتبة المشتركة ch-core.js (مصدر واحد للجميع) */
  var CH = window.CH || {};
  var LS_KEY   = CH.LS_KEY   || 'crepeElHana_data_v1';
  var DEL_KEY  = CH.DEL_KEY  || 'crepeElHana_deleted_images_v1';
  var SCALE_KEY= CH.SCALE_KEY|| 'crepeElHana_scale_v1';

  /* ═══════════ بناء catalog من menu (مصدر واحد للحقيقة) ═══════════
     الـcatalog هو نفس الأصناف بصيغة تانية (title/crumb/intro/items price).
     بنبدأ من catalog المنشور (base) ونحدّث كل صنف بالبيانات من الـmenu المدمج،
     وبنضيف أقسام/أصناف جديدة لو المستخدم زادها. */
  /* ═══ خريطة صور السلامة من الثوابت المولّدة في site.js ═══
     (= data.json وقت البناء). لو>data.json المنشور ناقص/تالف،
     بنرجع الصورة الصح من هنا بدل ما الكارت يطلع فاضي. */
  /* ═══ الصور اللي المستخدم حذفها (tombstones) ═══
     ⚠️ لازم نقرأها هنا! من غير كده:
     - safeImg() بيرجّع الصورة المحذوفة من الثوابت المولّدة
     - ⇒ المستخدم بيمسح الصورة من اللوحة بس بتظهر تاني في الموقع!
     الـtombstone هو|source of truth: أي صورة محذوفة ما ترجعش. */
  var _SERVER_DEL = null;
  /* ═══ قائمة الصور المحذوفة (من المتصفح + من السيرفر) ═══
     الـserver-side (_deletedImages في data.json) هي الأهم:
     بتخلي كل الزوار — مش بس متصفح الأدمن — يشوفوا إن الصورة
     اتمسحت نهائياً. */
  function serverDeleted() {
    if (_SERVER_DEL) return _SERVER_DEL;
    var m = {};
    try {
      var base = window.__BASE_DATA || null;
      if (base && base._deletedImages && typeof base._deletedImages === 'object') {
        Object.keys(base._deletedImages).forEach(function (k) { m[k] = 1; });
      }
    } catch (e) {}
    _SERVER_DEL = m;
    return m;
  }

  function deletedImages() {
    var t = {};
    try {
      var l = JSON.parse(localStorage.getItem(DEL_KEY) || 'null');
      if (l && typeof l === 'object') Object.keys(l).forEach(function (k) { t[k] = 1; });
    } catch (e) {}
    /* ندمج مع قائمة السيرفر */
    var s = serverDeleted();
    Object.keys(s).forEach(function (k) { t[k] = 1; });
    return t;
  }
  function isDeletedImage(path) {
    if (!path) return false;
    var t = deletedImages();
    if (t[path]) return true;
    /* نسخ الأحجام: لو الصورة الأصلية محذوفة ⇒ نسخها كمان محذوفة */
    var base = String(path).replace(/-\d{2,4}\.(webp|png|jpe?g)$/i, '.$1');
    if (t[base]) return true;
    return false;
  }

  /* ═══════════════════════════════════════════════════════════════
     شبكة أمان: تطبيع مسارات الصور غير الآمنة
     ─────────────────────────────────────────────────────────────
     لو الـdata.json المنشور فيه مسار يبدأ بـ `_` أو `.`
     (زي _Pngtree_....png ⇒ Jekyll بيستثنيه ⇒ 404)
     ⇒ بنحوّله للمسار الآمن المقابل (img-Pngtree_....png).

     ده بيضمن إن الموقع **مش** بيطلب ملف مستحيل،
     حتى لو البيانات المنشورة فيها خطأ.
     ═══════════════════════════════════════════════════════════════ */
  function safeImgPath(p) {
    if (!p || typeof p !== 'string') return p;
    if (p.indexOf('data:image') === 0) return p;
    var DIR = 'images/upload/';
    if (p.indexOf(DIR) !== 0) return p;
    var base = p.slice(DIR.length);
    if (!base) return p;
    var first = base.charAt(0);
    if (first !== '_' && first !== '.') return p;   /* آمن — نلمسهوش */
    /* نظّف نفس قواعد ch-core.js */
    var dot = base.lastIndexOf('.');
    var stem = dot > 0 ? base.slice(0, dot) : base;
    var ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
    if (['png','jpg','jpeg','webp','gif','avif'].indexOf(ext) === -1) ext = '';
    var safe = stem.replace(/[^A-Za-z0-9._-]+/g, '-')
                   .replace(/-{2,}/g, '-')
                   .replace(/[-.]+$/g, '');
    var guard = 0;
    while ((safe.charAt(0) === '_' || safe.charAt(0) === '.') && guard < 20) {
      safe = 'img-' + safe.replace(/^[_.]+/, '');
      guard++;
    }
    safe = safe.replace(/^[_.]+/, '');
    if (!safe) safe = 'image';
    if (safe.length > 60) safe = safe.slice(0, 60).replace(/[-.]+$/, '');
    return DIR + safe + (ext ? '.' + ext : '');
  }

  /* نطبّق التطبيع على كل الصور في كائن بيانات */
  function normalizeImgPaths(obj) {
    if (!obj || typeof obj !== 'object') return 0;
    var n = 0;
    var fix = function (o) {
      if (!o || typeof o !== 'object') return;
      Object.keys(o).forEach(function (k) {
        if ((k === 'img' || k === 'path') && typeof o[k] === 'string') {
          var np = safeImgPath(o[k]);
          if (np !== o[k]) { o[k] = np; n++; }
        } else if (o[k] && typeof o[k] === 'object') {
          fix(o[k]);
        }
      });
    };
    fix(obj);
    return n;
  }

  /* ═══ الحفظ المحلي — دالة واحدة تمرّ بكل الحفظات ═══
     ⚠️ لازم أي كتابة لـlocalStorage تفضّي مراجع الصور المحذوفة.
     من غير ده: أي صفحة الموقع بتكتب النسخة المنشورة فوق localStorage
     وبترجّع الصورة المحذوفة (وده بالظبط اللي المستخدم شافه). */
  function saveLocal(obj) {
    try {
      if (!obj) return;
      var strip = function (arr) {
        (arr || []).forEach(function (it) {
          if (it && it.img && isDeletedImage(it.img)) it.img = '';
        });
      };
      (obj.menu || []).forEach(function (sec) { strip(sec.items); });
      Object.keys(obj.catalog || {}).forEach(function (k) {
        strip((obj.catalog[k] || {}).items);
      });
      strip(obj.content && obj.content.sections);
      if (obj.content && obj.content.hero && obj.content.hero.img
          && isDeletedImage(obj.content.hero.img)) {
        obj.content.hero.img = '';
      }
      localStorage.setItem(LS_KEY, JSON.stringify(obj));
    } catch (e) { /* تجاهل */ }
  }

  var _SAFE_IMG = null;
  function safeImg() {
    if (_SAFE_IMG) return _SAFE_IMG;
    var map = {};
    var del = deletedImages();
    try {
      /* ⚠️ site-data.js بيتحمّل قبل site.js ⇒ الثوابت ممكن تكون لسه
         مش موجودة. فبنحسبها lazily أول ما نحتاجها. */
      var m = (typeof __menu_default !== 'undefined') ? __menu_default : null;
      (m || []).forEach(function (sec) {
        (sec.items || []).forEach(function (it) {
          /* ⚠️ ما نرجّعش صورة محذوفة — حتى لو في الثوابت المولّدة */
          if (it && it.img && !del[it.img] && !isDeletedImage(it.img)) map[it.id || it.name] = it.img;
        });
      });
      var c = typeof __catalog_default !== 'undefined' ? __catalog_default : null;
      if (c) Object.keys(c).forEach(function (k) {
        (c[k].items || []).forEach(function (it) {
          if (it && it.img && !map[it.id || it.name] && !del[it.img] && !isDeletedImage(it.img)) map[it.id || it.name] = it.img;
        });
      });
    } catch (e) {}
    _SAFE_IMG = map;
    return map;
  }

  /* ═══ إصلاح أصناف الـmenu اللي بلا صورة ═══
     لو الـdata.json المنشور ناقص (نشر تالف / سباق) ⇒ الصنف بيبقى فاضي.
     بنجيب الصورة من الثوابت المولّدة (data.json وقت البناء).
     وبنشيل علامة __noImg عشان متتشرش وتلبس الصورة للأبد. */
  function repairMenuImages(menu) {
    if (!menu || !menu.length) return menu;
    var map = safeImg();
    var n = 0;
    menu.forEach(function (sec) {
      (sec.items || []).forEach(function (it) {
        if (it.__noImg) { delete it.__noImg; n++; }
        /* ═══ لو الصورة اتمسحت من السيرفر ⇒ نشيل المرجع نهائياً ═══
           (المستخدم حذفها عمداً ⇒ ما ترجعش من الثوابت ولا من الـmanifest) */
        if (it.img && isDeletedImage(it.img)) {
          it.img = ''; n++;
          return;
        }
        if (!it.img) {
          var alt = map[it.id] || map[it.name];
          if (alt) { it.img = alt; n++; }
        }
      });
    });
    if (n) console.warn('[Site] تم استرجاع ' + n + ' صورة صنف مفقودة');
    return menu;
  }

  function buildCatalogFromMenu(menu, baseCatalog, savedCatalog) {
    var out = {};
    /* 1) ننسخ الأساس (catalog المنشور) */
    var src = (baseCatalog && Object.keys(baseCatalog).length) ? baseCatalog : {};
    Object.keys(src).forEach(function (k) {
      out[k] = JSON.parse(JSON.stringify(src[k]));
      out[k].items = out[k].items || [];
    });
    /* 2) لو فيه catalog محفوظ (تعديلات قديمة) ندمجه كمان */
    if (savedCatalog && Object.keys(savedCatalog).length) {
      Object.keys(savedCatalog).forEach(function (k) {
        if (!out[k]) out[k] = JSON.parse(JSON.stringify(savedCatalog[k]));
        out[k].items = out[k].items || [];
      });
    }
    if (!menu || !menu.length) return out;

    /* 3) لكل قسم في الـmenu: حدّث الـcatalog المقابل */
    menu.forEach(function (sec) {
      var key = sec.key;
      if (!out[key]) {
        out[key] = {
          title: sec.title || key,
          crumb: sec.title || key,
          eyebrow: '',
          intro: sec.desc || '',
          items: []
        };
      }
      out[key].title = sec.title || out[key].title;
      out[key].crumb = out[key].crumb || sec.title || key;
      if (sec.desc) out[key].intro = sec.desc;

      /* خريطة: الصنف بالـid أو بالاسم */
      var byId = {}, byName = {};
      (out[key].items || []).forEach(function (ci, i) {
        if (ci.id) byId[ci.id] = i;
        byName[ci.name] = i;
      });

      (sec.items || []).forEach(function (it) {
        var idx = (it.id && byId[it.id] !== undefined) ? byId[it.id]
                : (byName[it.name] !== undefined ? byName[it.name] : -1);
        if (idx === -1) {
          /* صنف جديد ⇒ نضيفه للـcatalog */
          var ni = {
            id: it.id || (key + '-' + it.name),
            name: it.name,
            price: effectivePrice(it),
            img: it.img || safeImg()[it.id] || safeImg()[it.name] || '',
            tag: 'مميز',
            desc: it.desc || '',
            menuKey: key
          };
          out[key].items.push(ni);
          byId[ni.id] = out[key].items.length - 1;
          byName[ni.name] = out[key].items.length - 1;
          return;
        }
        var ci = out[key].items[idx];
        if (it.name) ci.name = it.name;
        if (it.desc !== undefined && it.desc !== null) ci.desc = it.desc;
        /* الصورة: لو المستخدم رفع صورة ⇒ لازم تنطبق.
           ⚠️ لكن لو الـmenu رجّع صورة فاضية (img='') مش بنمسح الصورة
              الموجودة في الـcatalog! كانت الصفحة بتفقد صور أصناف كاملة
              لو الـmenu اتنشر ناقص (نشر تالف / سباق مع data.json).
              الحماية: لو الـcatalog عنده صورة والـmenu فاضي ⇒ نخلي الـcatalog. */
        if (it.img !== undefined && it.img !== null && it.img !== '') {
          ci.img = it.img;
        } else if (!ci.img) {
          /* الاتنين فاضيين ⇒ نجيب الصورة من الثوابت المولّدة (لو موجودة) */
          ci.img = safeImg()[it.id] || safeImg()[it.name] || '';
        }
        /* السعر: من الأحجام أو السعر المفرد */
        var p = effectivePrice(it);
        if (p !== null && p !== undefined) ci.price = p;
        ci.menuKey = key;
      });
    });
    return out;
  }

  /* سعر الصنف: لو عنده أحجام ⇒ متوسط/أول سعر، لو مفرد ⇒ السعر */
  function effectivePrice(it) {
    if (!it) return null;
    if (it.sizes && it.sizes.length) {
      var first = it.sizes[0].price;
      return (first !== undefined && first !== null) ? first : null;
    }
    if (it.price !== undefined && it.price !== null) return it.price;
    if (it.small !== undefined && it.small !== null) return it.small;
    if (it.medium !== undefined && it.medium !== null) return it.medium;
    if (it.large !== undefined && it.large !== null) return it.large;
    return null;
  }

  /* ═══════════ إصلاح مسارات الصور القديمة/الميتة ═══════════
     لو المستخدم عنده تعديلات قديمة في المتصفح (localStorage) بتشير
     لصور اتشالت من السيرفر → بنصلّحها أوتوماتيك ونعرض الصورة الصح.
     بدون ده، أي صورة يتغيّر مسارها بتفضل مكسورة عنده. */
  var DEAD_RE = CH.DEAD_RE || /sq-professional-overhead|professional-overhead-pizza-isolated/i;

  /* ═══ مفيش صورة بديلة ثابتة ═══
     أي مسار ثابت = 404 لما الصورة مش موجودة.
     لو مفيش صورة ⇒ يفضل فاضي. */
  var SEC_FALLBACK = CH.SEC_FALLBACK || {};

  /* ══════════════════════════════════════════════════════════
     مُحلّل الأسماء القديمة → الجديدة
     ──────────────────────────────────────────────────────────
     لما بنحسّن الصور المرفوعة (PNG → WebP) بنغيّر الامتداد.
     المتصفحات القديمة لسه عندها المسار القديم في localStorage.
     ⇒ بنعمل خريطة: نفس اسم الملف + امتداد مختلف = نفس الصورة.
     */
  function buildRenameMap(base, userImages) {
    var map = {};
    var all = [];
    /* مفيش manifest (_images) في البنية الجديدة — كل الصور من
       مجلد images/ ومن الصور المرفوعة في المتصفح. */
    if (userImages) all = all.concat(userImages);
    var byStem = {};
    all.forEach(function (im) {
      if (!im || !im.path) return;
      var stem = im.path.replace(/\.[a-z0-9]+$/i, '').toLowerCase();
      (byStem[stem] = byStem[stem] || []).push(im.path);
    });
    Object.keys(byStem).forEach(function (stem) {
      var list = byStem[stem];
      if (list.length < 2) return;
      list.forEach(function (p) {
        list.forEach(function (q) {
          if (p !== q) map[p] = q;
        });
      });
    });
    return map;
  }

  function repairDeadPaths(menu, content, catalog, base, userImages) {
    var fixed = 0;

    /* خريطة إعادة التسمية (اسم قديم → جديد) */
    var renameMap = buildRenameMap(base, userImages);
    function resolveRenamed(path) {
      if (!path || !renameMap[path]) return path;
      return renameMap[path];
    }
    function applyRename(o) {
      if (!o || typeof o !== 'object') return 0;
      var n = 0;
      if (Array.isArray(o)) {
        o.forEach(function (x) { n += applyRename(x); });
        return n;
      }
      Object.keys(o).forEach(function (k) {
        if ((k === 'img' || k === 'path') && typeof o[k] === 'string') {
          var np = resolveRenamed(o[k]);
          if (np !== o[k]) { o[k] = np; n++; }
        } else {
          n += applyRename(o[k]);
        }
      });
      return n;
    }
    if (Object.keys(renameMap).length) {
      fixed += applyRename(menu);
      fixed += applyRename(content);
      fixed += applyRename(catalog);
    }

    /* ═══ قائمة الصور الموجودة فعلاً (من data.json المنشور) ═══
       أي مسار بره القائمة دي = ميت (404) → لازم يتصلح. */
    var validPaths = null;
    if (base) {
      /* المسارات الصالحة = كل المراجع الفعلية في البيانات */
      validPaths = {};
      (base.menu || []).forEach(function (m) {
        (m.items || []).forEach(function (it) { if (it && it.img) validPaths[it.img] = 1; });
      });
      Object.keys(base.catalog || {}).forEach(function (ck) {
        ((base.catalog[ck] || {}).items || []).forEach(function (it) { if (it && it.img) validPaths[it.img] = 1; });
      });
      ((base.content || {}).sections || []).forEach(function (sx) { if (sx && sx.img) validPaths[sx.img] = 1; });
      if ((base.content || {}).hero && base.content.hero.img) validPaths[base.content.hero.img] = 1;
    }
    /* ═══ المسارات الصالحة من الـmanifest المحفوظ كمان ═══
       لو المستخدم رفع صورة أو اختار صورة جديدة، المسار بتاعها لازم يبقى صالح.
       من غير ده، أي صورة جديدة بتتحسب «ميتة» وبتترجع للقديمة. */
    if (userImages && userImages.length) {
      if (!validPaths) validPaths = {};
      userImages.forEach(function (im) { if (im && im.path) validPaths[im.path] = 1; });
    }

    /* ═══ الصور اللي المستخدم رفعها بنفسه (عنده dataUrl ليها)
       → دي مش ماتة، ومينفعش نفرط فيها. */
    var userPaths = {};
    (userImages || []).forEach(function (im) {
      if (im && im.path && im.dataUrl) userPaths[im.path] = 1;
    });
    /* ═══ أي مسار images/upload/ صالح دايماً ═══
       (الصورة موجودة في IndexedDB عند الزائر، أو مرفوعة على السيرفر بعد النشر) */
    if (userImages && userImages.length) {
      userImages.forEach(function (im) {
        if (im && im.path && im.path.indexOf('images/upload/') === 0) userPaths[im.path] = 1;
      });
    }

    /* مسار ميت؟ (1) pattern معروف، (2) أو مش موجود في قائمة الصور المنشورة
       (3) ومش صورة رفعها المستخدم */
    function isDead(path) {
      if (!path) return true;
      if (/^data:image\//.test(path)) return false;
      /* الصور المرفوعة (images/upload/...) ⇒ دايماً صالحة
         (بتتخزن في IndexedDB عند العميل) */
      if (CH.isUploadPath ? CH.isUploadPath(path) : path.indexOf('images/upload/') === 0) return false;
      if (userPaths[path]) return false;
      if (DEAD_RE.test(path)) return true;
      if (validPaths) return !validPaths[path];
      return false;
    }

    /* صور الأقسام */
    if (content && content.sections) {
      /* ═══ لو المستخدم غيّر صورة القسم بنفسه (رفعها) → نسيبها.
             بس لو القيمة المحفوظة قديمة ومش زي المنشور (من نسخة سابقة)
             → نرجّعها للمنشور. */
      var baseSec = {};
      if (base && base.content && base.content.sections) {
        base.content.sections.forEach(function (bs) { baseSec[bs.key] = bs.img; });
      }
      content.sections.forEach(function (s) {
        var isUserUpload = /^data:image\//.test(s.img || '')
          || userPaths[s.img || '']
          || (CH.isUploadPath ? CH.isUploadPath(s.img || '') : (s.img || '').indexOf('images/upload/') === 0);
        var published = baseSec[s.key];
        if (published && !isUserUpload && s.img !== published && !isDead(s.img)) {
          /* قيمة محفوظة من نسخة أقدم — نرجّعها للمنشور */
          s.img = published; fixed++;
          return;
        }
        if (isDead(s.img)) {
          s.img = published || ''; fixed++;
        }
      });
    }
    /* ═══ صورة خلفية الرئيسية (content.hero.img) ═══
       لو المسار-dead ⇒ نرجّع للمنشور، ومفيش بديل ثابت (مفيش 404). */
    if (content && content.hero) {
      var hPub = (base && base.content && base.content.hero && base.content.hero.img) || '';
      if (!content.hero.img || isDead(content.hero.img)) {
        content.hero.img = hPub || '';
        fixed++;
      }
    }
    /* ═══ مساعد: نجيب قائمة قسم من الـmenu — الـmenu ممكن يكون:
           - مصفوفة أقسام: [{key:'pizza', items:[...]}, ...]
           - كائن بالأقسام: {pizza:{items:[...]}} */
    function menuSection(key) {
      if (!menu) return null;
      if (Array.isArray(menu)) {
        for (var q = 0; q < menu.length; q++) {
          if (menu[q] && menu[q].key === key) return menu[q];
        }
        return null;
      }
      return menu[key] || null;
    }
    function baseSection(key) {
      if (!base || !base.menu) return null;
      for (var q = 0; q < base.menu.length; q++) {
        if (base.menu[q] && base.menu[q].key === key) return base.menu[q];
      }
      return null;
    }

    /* catalog — بنصلّحه قبل الـmenu عشان الـmenu ياخد منه المسار الصح.
       ولو اتصلح بعد الـmenu، الـmenu هياخد منه المسار الميت تاني. */
    if (catalog) {
      Object.keys(catalog).forEach(function (ck) {
        var ms = menuSection(ck);
        var bs = baseSection(ck);
        (catalog[ck].items || []).forEach(function (ci, i) {
          if (isDead(ci.img)) {
            ci.img = (ms && ms.items && ms.items[i] && ms.items[i].img && !isDead(ms.items[i].img))
              ? ms.items[i].img
              : (bs && bs.items && bs.items[i] && bs.items[i].img)
              || '';
            fixed++;
          }
        });
      });
    }
    /* صور الأصناف */
    if (menu) {
      var menuList = Array.isArray(menu) ? menu : Object.keys(menu).map(function (k) {
        var sec = menu[k] || {};
        if (!sec.key) sec.key = k;
        return sec;
      });
      menuList.forEach(function (sec) {
        if (!sec) return;
        (sec.items || []).forEach(function (it, i) {
          if (isDead(it.img)) {
            var cs = catalog && catalog[sec.key];
            var bs = baseSection(sec.key);
            it.img = (cs && cs.items && cs.items[i] && cs.items[i].img && !isDead(cs.items[i].img))
              ? cs.items[i].img
              : (bs && bs.items && bs.items[i] && bs.items[i].img)
              || '';
            fixed++;
          }
        });
      });
    }
    return fixed;
  }

  /* ═══════════ تحميل الصور المرفوعة من IndexedDB ═══════════
     الصور المرفوعة من اللوحة بتتخزن في IndexedDB (مش في localStorage).
     الموقع لازم يجيبها من هناك ويضيفها للـmanifest كـdataUrl،
     وإلا مش هيعرف يعرضها (المسار fake على السيرفر ⇒ 404). */

  /* ══════════════════════════════════════════════════════════
     بناء قائمة الصور من مجلد images/ — مصدر واحد للحقيقة
     ──────────────────────────────────────────────────────────
     كان الـmanifest (_images) متخزّن جوّه data.json (271 سطر).
     دلوقتي بيتبني أوتوماتيك من محتويات مجلد images/.
     مفيش تكرار، مفيش نسخ بمقاسات، مفيش مصدرين.
     ══════════════════════════════════════════════════════════ */
  var IMAGES_DIR = 'images/';

  function buildManifestFromImages() {
    var man = [];
    try {
      /* نجمع كل المسارات المعرّفة في البيانات (item.img / section.img / hero.img) */
      var refs = {};
      function collect(o) {
        if (!o || typeof o !== 'object') return;
        if (Array.isArray(o)) { o.forEach(collect); return; }
        Object.keys(o).forEach(function (k) {
          if ((k === 'img' || k === 'path') && typeof o[k] === 'string' && o[k]) refs[o[k]] = 1;
          else collect(o[k]);
        });
      }
      collect(window.__MENU_OVERRIDE);
      collect(window.__CATALOG_OVERRIDE);
      collect(window.__CONTENT_OVERRIDE);

      /* الصور المرفوعة من اللوحة (dataUrl في IndexedDB) */
      Object.keys(refs).forEach(function (path) {
        man.push({ path: path, name: path.split('/').pop(), dim: '', w: 0, h: 0 });
      });
    } catch (e) { /* تجاهل */ }
    return man;
  }

  /* خريطة مسار → dataUrl من IndexedDB (للصور المرفوعة) */
  function manifestWithUploads(cb) {
    var man = buildManifestFromImages();
    window.__IMAGES_MANIFEST = man;
    if (!CH.loadUploadedImages) { cb && cb(man); return; }
    CH.loadUploadedImages(function (list) {
      if (list && list.length) {
        var byPath = {};
        man.forEach(function (im) { if (im && im.path) byPath[im.path] = im; });
        list.forEach(function (u) {
          if (byPath[u.path]) {
            byPath[u.path].dataUrl = u.dataUrl;
          } else {
            man.push({ path: u.path, name: u.path.split('/').pop(), dataUrl: u.dataUrl, dim: '', w: 0, h: 0 });
          }
        });
        window.__IMAGES_MANIFEST = man;
      }
      cb && cb(man);
    });
  }

  function injectUploadedImages(cb) {
    if (!CH.loadUploadedImages) { cb && cb(); return; }
    CH.loadUploadedImages(function (list) {
      if (!list || !list.length) { cb && cb(); return; }
      var man = window.__IMAGES_MANIFEST || [];
      var byPath = {};
      man.forEach(function (im) { if (im && im.path) byPath[im.path] = im; });
      list.forEach(function (u) {
        if (byPath[u.path]) {
          /* موجودة ⇒ نحدّث الـdataUrl بتاعها */
          byPath[u.path].dataUrl = u.dataUrl;
          if (!byPath[u.path].dim) byPath[u.path].dim = '';
        } else {
          man.push({ path: u.path, name: u.path.split('/').pop(), dataUrl: u.dataUrl });
        }
      });
      window.__IMAGES_MANIFEST = man;
      cb && cb(list.length);
    });
  }

  function applyScale(s) {
    s = s || {};
    var r = document.documentElement.style;
    r.setProperty('--sc-base', (s.base || 100) / 100);
    r.setProperty('--sc-hero', (s.hero || 100) / 100);
    r.setProperty('--sc-sectionTitle', (s.sectionTitle || 100) / 100);
    r.setProperty('--sc-menuTitle', (s.menuTitle || 100) / 100);
    r.setProperty('--sc-price', (s.price || 100) / 100);
    r.setProperty('--sc-btn', (s.btn || 100) / 100);
    r.setProperty('--sc-desc', (s.desc || 100) / 100);
  }

  function setText(sel, val) {
    if (!val) return;
    var els = document.querySelectorAll(sel);
    for (var i = 0; i < els.length; i++) {
      if (els[i].children.length === 0) els[i].textContent = val;
    }
  }

  function applyContent(c) {
    if (!c) return;
    var b = c.brand || {}, h = c.hero || {}, hm = c.home || {},
        mn = c.menu || {}, p = c.product || {};

    /* ── الهوية ── */
    document.title = document.title.split('—')[0].trim() + ' — ' + (b.name || '');
    var brand = document.querySelector('.brand');
    if (brand && b.name) {
      brand.innerHTML = '<span class="mark">' + esc(b.logoEmoji || '🍕') + '</span>' +
        esc(b.name.replace(b.name2 || '', '')) + '<b>' + esc(b.name2 || '') + '</b>';
    }
    /* ⚠️ الـeyebrow: لو فاضي من الـCMS ⇒ نخفيه بالكامل.
       (setText بترجع بدري لو القيمة فاضية ⇒ النص القديم بيفضل في الصفحة.) */
    try {
      var ebEls = document.querySelectorAll('.eyebrow');
      for (var ei = 0; ei < ebEls.length; ei++) {
        if (h.eyebrow) {
          ebEls[ei].textContent = h.eyebrow;
          ebEls[ei].hidden = false;
          ebEls[ei].style.display = '';
        } else {
          ebEls[ei].textContent = '';
          ebEls[ei].hidden = true;
          ebEls[ei].style.display = 'none';
        }
      }
    } catch (e) { /* تجاهل */ }

    /* ── البطل ── */
    var h1 = document.querySelector('.hero-copy h1');
    if (h1 && h.title1) {
      h1.innerHTML = esc(h.title1) + '<br><span>' + esc(h.title2 || '') + '</span>';
    }
    setText('.hero-copy p', h.desc);
    var heroBtn = document.querySelector('.hero-copy .button.primary');
    if (heroBtn) heroBtn.textContent = h.cta || heroBtn.textContent;
    var navBtn = document.querySelector('.nav .button.primary');
    if (navBtn) navBtn.textContent = h.cta2 || navBtn.textContent;

    /* ── 🖼️ صورة خلفية الهيرو (صورة الخلفية) ──
       كانت مثبّتة في style.css ⇒ مستحيل تغييرها من اللوحة.
       دلوقتي: بنقراها من content.hero.img ونحطّها في CSS variable. */
    if (h.img) {
      try {
        var heroUrl = (typeof imageSrc === 'function') ? imageSrc(h.img) : h.img;
        /* لو الصورة مرفوعة (dataUrl) ⇒ مش هنقدر نحطّها في CSS var
           (CSS var بـ dataUrl ممكن ما يشتغلش) ⇒ بنستخدم overlay بدلها */
        if (/^data:image\//.test(heroUrl)) {
          var heroEl = document.querySelector('.home-hero');
          if (heroEl && !heroEl.querySelector('.hero-img-overlay')) {
            var ov = document.createElement('div');
            ov.className = 'hero-img-overlay';
            ov.setAttribute('data-imgpath', h.img);
            ov.style.backgroundImage = 'url("' + heroUrl + '")';
            heroEl.appendChild(ov);
          }
        } else {
          var sheet = document.getElementById('heroImgVar');
          if (!sheet) {
            sheet = document.createElement('style');
            sheet.id = 'heroImgVar';
            document.head.appendChild(sheet);
          }
          /* نفضّل نسخ الأحجام لو موجودة (أخف وأسرع) */
          var man = window.__IMAGES_MANIFEST || [];
          var known = {};
          man.forEach(function (im) { if (im && im.path) known[im.path] = 1; });
          /* ═══ خلفية الهيرو: بنستخدم x (كثافة) زي ما كان في CSS ═══
             image-set بأوصاف x = 1x/2x/3x — ده اللي شغال في background-image.
             (أوصاف w محتاجة sizes وده مش مدعوم في background-image) */
          var variants = [];
          [400, 800, 1200].forEach(function (w) {
            var v = h.img.replace(/\.webp$/, '-' + w + '.webp');
            if (v !== h.img && known[v]) variants.push({ p: v, x: w / 800 });
          });
          var set = variants.length
            ? 'image-set(' + variants.map(function (v) {
                return 'url("' + v.p + '") ' + (Math.round(v.x * 100) / 100) + 'x';
              }).join(', ') + ', url("' + h.img + '") ' +
              (variants.length + 1) + 'x)'
            : 'url("' + heroUrl + '")';
          sheet.textContent = ':root{--hero-img:' + set + ' !important;--hero-img-m:' + set + ' !important}';
          sheet.textContent = ':root{--hero-img:' + val + ' !important;--hero-img-m:' + val + ' !important}';
        }
      } catch (e) { /* تجاهل */ }
    }

    /* ── أقسام الرئيسية ── */
    var st = document.querySelector('.section-title h2');
    if (st) st.textContent = hm.sectionsTitle || st.textContent;
    var sp = document.querySelector('.section-title p');
    if (sp) sp.textContent = hm.sectionsSub || sp.textContent;
    var steps = document.querySelectorAll('.game-steps .step span');
    for (var i = 0; i < steps.length && hm.steps && hm.steps[i]; i++) {
      steps[i].textContent = hm.steps[i];
    }

    /* ── بطاقات الأقسام (اسم + وصف + صورة) ── */
    var cards = document.querySelectorAll('.category-grid .category');
    var secs = c.sections || [];
    for (var j = 0; j < cards.length && j < secs.length; j++) {
      var s = secs[j], card = cards[j];
      var num = card.querySelector('.category-content > span');
      var ttl = card.querySelector('.category-content h2');
      var dsc = card.querySelector('.category-content p');
      if (num) num.textContent = s.num || num.textContent;
      if (ttl) ttl.textContent = s.title || ttl.textContent;
      if (dsc) dsc.textContent = s.desc || dsc.textContent;
      var im = card.querySelector('img');
      /* ═══ مفيش صورة ⇒ مفيش src ⇒ مفيش 404 ═══
         الصورة بتيجي من البيانات (صنف/قسم) — مصدر واحد.
         لو مفيش صورة ⇒ نشيل الـsrc خلاص (مش صورة بديلة). */
      if (im && !s.img) {
        im.removeAttribute('src');
        im.removeAttribute('srcset');
        im.removeAttribute('data-prev-img');
        im.style.visibility = 'hidden';
        var noImgHolder = im.parentElement;
        if (noImgHolder && !noImgHolder.querySelector('.cat-fallback')) {
          var noImgFb = document.createElement('span');
          noImgFb.className = 'cat-fallback';
          noImgFb.setAttribute('aria-hidden', 'true');
          noImgFb.textContent = '🍽️';
          noImgHolder.appendChild(noImgFb);
        }
      }
      if (im && s.img) {
        /* لو الصورة اترفعت من اللوحة → بتكون dataUrl في الـmanifest.
           لازم نمرّرها من imageSrc() عشان تظهر، وإلا الـpath بيطلع 404. */
        var src = (typeof imageSrc === 'function') ? imageSrc(s.img) : s.img;
        if (im.getAttribute('src') !== src) im.setAttribute('src', src);
        /* ═══ لو الصورة فشل تحميلها ⇒ نعرض البديل بدل أيقونة مكسورة ═══ */
        im.setAttribute('data-imgpath', s.img);
        if (typeof imgFallback === 'function') im.setAttribute('onerror', 'imgFallback(this)');
        /* ⚠️ ما نشيلش الـsrcset! ═══
           كان السطر القديم `im.removeAttribute('srcset')` ⇒ المتصفح
           بيحمّل النسخة الكاملة (1600px) + النسخة الصغيرة ⇒ تحميل مزدوج.
           دلوقتي: لو الصورة اتغيّر مسارها ⇒ نشيل الـsrcset (لأنها
           بتشير لملف تاني)، وإلا نخليها زي ما هي. */
        var oldSrc = im.getAttribute('data-prev-img') || '';
        if (oldSrc && oldSrc !== s.img) {
          /* الصورة اتغيّرت ⇒ الـsrcset القديم بقى غلط */
          im.removeAttribute('srcset');
        }
        im.setAttribute('data-prev-img', s.img);
        /* شبكة أمان: لو الصورة الجديدة مش موجودة → نرجع لأصل الـHTML،
           ولو هي كمان مش موجودة → نظهر إيموجي بدل مربع مكسور. */
        im.onerror = function () {
          var fbSrc = this.getAttribute('data-fallback-src');
          if (fbSrc && this.getAttribute('src') !== fbSrc) {
            this.setAttribute('src', fbSrc);
            return;
          }
          this.style.visibility = 'hidden';
          var holder = this.parentElement;
          if (holder && !holder.querySelector('.cat-fallback')) {
            var fb = document.createElement('span');
            fb.className = 'cat-fallback';
            fb.setAttribute('aria-hidden', 'true');
            fb.textContent = '🍽️';
            holder.appendChild(fb);
          }
        };
        im.style.visibility = '';
      }
      var href = card.getAttribute('href');
      if (href && s.key) card.setAttribute('href', 'category.html?cat=' + s.key);
    }

    /* ── صفحة القائمة ── */
    var mEy = document.querySelector('.page-head .eyebrow');
    if (mEy) mEy.textContent = mn.eyebrow || mEy.textContent;
    var mH1 = document.querySelector('.page-head h1');
    if (mH1 && mn.title) {
      mH1.innerHTML = esc(mn.title) + ' <span class="hl">' + esc(mn.titleHl || '') + '</span>';
    }
    var mP = document.querySelector('.page-head p');
    if (mP) mP.textContent = mn.desc || mP.textContent;
    var crumb = document.querySelector('.breadcrumb span');
    if (crumb) crumb.textContent = mn.crumb || crumb.textContent;

    /* ── صفحة المنتج ── */
    var bH2 = document.querySelector('.builder h2');
    if (bH2) bH2.textContent = p.builderTitle || bH2.textContent;
    var hint = document.querySelector('.builder .hint');
    if (hint) hint.textContent = p.hint || hint.textContent;
    var ot = document.querySelectorAll('.option-title');
    if (ot[0] && p.sizeLabel) ot[0].innerHTML = esc(p.sizeLabel) +
      ' <span class="required">' + esc(p.sizeRequired || 'مطلوب') + '</span>';
    if (ot[1] && p.extrasLabel) ot[1].innerHTML = esc(p.extrasLabel) +
      ' <span class="required">' + esc(p.extrasRequired || 'اختياري') + '</span>';
    var notesLbl = document.querySelectorAll('.option-title')[2];
    if (notesLbl && p.notesLabel) notesLbl.textContent = p.notesLabel;
    var notes = document.getElementById('notes');
    if (notes && p.notesPlaceholder) notes.placeholder = p.notesPlaceholder;
    var qtyLbl = document.querySelector('.qty-row > b');
    if (qtyLbl && p.qtyLabel) qtyLbl.textContent = p.qtyLabel;
    var sums = document.querySelectorAll('.summary .sum-line span');
    if (sums[0] && p.sumItem) sums[0].textContent = p.sumItem;
    if (sums[1] && p.sumExtras) sums[1].textContent = p.sumExtras;
    if (sums[2] && p.sumTotal) sums[2].textContent = p.sumTotal;
    var pFoot = document.querySelector('footer .wrap');
    if (pFoot && p.footer) pFoot.textContent = p.footer;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* نصدّر دالة إعادة التطبيق عشان site.js يناديها بعد رسم الصفحة */
  window.__reapplyContent = function(){ applyContent(window.__CONTENT_OVERRIDE); };

  /* ══════════════════════════════════════════════════════════
     بصمة المحتوى (content fingerprint)
     ──────────────────────────────────────────────────────────
     المشكلة: المتصفح بيحفظ نسخة من data.json في localStorage.
     لما اللوحة تنشر تعديل جديد، النسخة المحفوظة في متصفح الزائر
     بتفضل قديمة ⇒ الزائر بيشوف صور/أسعار قديمة لحد ما الـmerge
     يحدّثها (أو مايحدّثش خالص لو المسارات احذفت).

     الحل: data.json يحمل رقم مراجعة (rev). كل ما اللوحة تنشر،
     الـrev بيزيد. لو الـrev المنشور مختلف عن المحفوظ ⇒ النسخة
     المحلية قديمة ⇒ بنحدّثها أو بنمسحها.

     ده بيمنع ظهور محتوى قديم نهائياً — مهما كان الكاش.
     ══════════════════════════════════════════════════════════ */
  function contentRev(d){
    if(!d) return 0;
    if(d.rev) return parseInt(d.rev,10)||0;
    /* مفيش rev ⇒ نحسب بصمة من المحتوى نفسه */
    try{
      var s=JSON.stringify({m:d.menu,c:d.catalog,ct:d.content});
      var h=0;
      for(var i=0;i<s.length;i++){ h=((h<<5)-h+s.charCodeAt(i))|0; }
      return Math.abs(h);
    }catch(e){ return 0; }
  }
  window.__contentRev = contentRev;

  /* بنشيل النسخة المحلية القديمة من localStorage */
  function purgeStaleLocal(rev){
    try{
      var ls=JSON.parse(localStorage.getItem(LS_KEY)||'null');
      if(!ls) return false;
      var localRev = (ls.rev !== undefined && ls.rev !== null) ? parseInt(ls.rev,10)||0 : null;
      /* ⚠️ أمان: لو النسخة المحلية فيها تعديلات المستخدم (rev أعلى من المنشور)
         ⇒ ما نمسحهاش أبداً! التعديلات دي شغل المستخدم وهو لسه ما نشرهاش. */
      if(localRev !== null && localRev > rev) return false;
      /* لو مفيش rev في المحفوظ ⇒ نعتبره قديم (الملف المنشور فيه rev دايماً)
         وده بالظبط حالة المتصفحات القديمة اللي عندها بيانات قديمة. */
      if(localRev === null) localRev = -1;
      if(localRev === rev) return false;            /* متطابق — سيبه */
      /* مختلف ⇒ محفوظ قديم */
      localStorage.removeItem(LS_KEY);
      try{ localStorage.removeItem(SCALE_KEY); }catch(e){}
      return true;
    }catch(e){ return false; }
  }
  window.__purgeStaleLocal = purgeStaleLocal;

  /* ── نطبّق التعديلات ── */
  var saved = null;
  try { saved = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { saved = null; }

  if (saved) {
    try {
      var sc = JSON.parse(localStorage.getItem(SCALE_KEY) || 'null');
      applyScale(sc);
    } catch (e) {}

    /* ══ ندمج المحفوظ فوق الأحدث (data.json) ══
      原因: لو استبدلنا بالكامل، الحقول الجديدة (extras/sizeKeys/_images)
       هتضيع خالص والمستخدم مش هيشوف أي تعديل جديد. */
    fetch('data.json?v=' + Date.now())
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var base = d || {};
        /* ═══ شبكة أمان: تطبيع مسارات الصور غير الآمنة ═══
           لو الـdata.json المنشور فيه مسار يبدأ بـ _ أو .
           ⇒ نحوّله للمسار الآمن ⇒ المتصفح يطلب ملف موجود فعلاً
           بدل 404 + أيقونة صورة مكسورة. */
        try {
          var __fixN = normalizeImgPaths(base);
          if (__fixN) console.warn('[Site] اتصلّحت ' + __fixN + ' مسار صورة غير آمن');
        } catch (e) { /* تجاهل */ }
        /* ═══ نحفظ الـdata المنشورة كاملة ═══
           عشان نقدر نقرأ منها لائحة الصور المحذوفة (_deletedImages)
           ⇒ كل الزوار ي respect الحذف، مش بس متصفح الأدمن. */
        window.__BASE_DATA = base;
        _SERVER_DEL = null;   /* نreset الكاش — البيانات الجديدة قد تكون مختلفة */

        /* ═══ 0) بصمة المحتوى: لو النسخة المحفوظة قديمة ⇒ بنمسحها ═══
           (منع ظهور محتوى قديم للزائر — مهم جداً بعد حذف/تغيير الصور) */
        var pubRev=contentRev(base);
        var purged=false;
        if(purgeStaleLocal(pubRev)){
          purged=true;
          console.warn('[Site] النسخة المحفوظة كانت قديمة — اتمسحت وبنحمّل الأحدث');
          try{ localStorage.removeItem(IMGS_KEY); }catch(e){}
        }

        /* ═══ 0ب) لو اتمسحت ⇒ نحمّل المنشور نقي (من غير دمج) ═══
           ده يضمن إن الزائر يشوف آخر نشر بالظبط. */
        if(purged){
          window.__MENU_OVERRIDE = repairMenuImages(base.menu);
          window.__CONTENT_OVERRIDE = base.content;
          window.__RESTAURANT_OVERRIDE = base.restaurant;
          window.__CATALOG_OVERRIDE = buildCatalogFromMenu(base.menu, base.catalog, null);
          window.__SIZEKEYS_OVERRIDE = base.sizeKeys;
          window.__EXTRAS_OVERRIDE = base.extras;
          manifestWithUploads(function(){ window.__reapplyData && window.__reapplyData(); });
          /* ═══ نكتب النسخة المنشورة في localStorage بالـrev الجديد ═══
             عشان المرة الجاية المقارنة تعرف إننا محدّثين. */
          try{
            var __fresh=JSON.parse(JSON.stringify(base));
            __fresh.rev=pubRev;
            /* ═══ ⚠️ ما نمسحش تعديلات المستخدم اللي لسه مش منشورة ═══
               الـpurged معناها إن النسخة المحلية كانت قديمة.
               لكن لو المستخدم حذف صورة (tombstone) فالمرجع لازم يفضل
               فارغ — حتى لو data.json المنشور لسه فيها الصورة
               (لأن الحذف لسه ما اتنشرش). */
            var __del = deletedImages();
            var __stripDel = function (obj) {
              (obj || []).forEach(function (it) {
                if (!it || !it.img) return;
                var bb = String(it.img).replace(/-\d{2,4}\.(webp|png|jpe?g)$/i, '.$1');
                if (__del[it.img] || __del[bb]) it.img = '';
              });
            };
            (__fresh.menu || []).forEach(function (sec) { __stripDel(sec.items); });
            Object.keys(__fresh.catalog || {}).forEach(function (k) {
              __stripDel((__fresh.catalog[k] || {}).items);
            });
            __stripDel(__fresh.content && __fresh.content.sections);
            if (__fresh.content && __fresh.content.hero && __fresh.content.hero.img) {
              var hb = String(__fresh.content.hero.img).replace(/-\d{2,4}\.(webp|png|jpe?g)$/i, '.$1');
              if (__del[__fresh.content.hero.img] || __del[hb]) __fresh.content.hero.img = '';
            }
            saveLocal(__fresh);
          }catch(e){}
          injectUploadedImages(function () {
            applyContent(window.__CONTENT_OVERRIDE);
            if (typeof window.markDataReady === 'function') window.markDataReady('published');
            (function tryReapply(attempt) {
              if (typeof window.__reapplyData === 'function') { window.__reapplyData(); return; }
              if (attempt < 40) setTimeout(function () { tryReapply(attempt + 1); }, 50);
            })(0);
          });
          return;   /* خلاص — مش بنكمل الدمج */
        }

        /* 1) قائمة الأصناف: item-wise merge
              - اللي في المحفوظ (تعديل المستخدم) → يفضل
              - اللي ناقص في المحفوظ但在 base → يتضاف */
        var mergedMenu = base.menu ? JSON.parse(JSON.stringify(base.menu)) : [];
        if (saved.menu && saved.menu.length) {
          mergedMenu = mergedMenu.map(function (bm) {
            var sm = null;
            for (var i = 0; i < saved.menu.length; i++) {
              if (saved.menu[i].key === bm.key) { sm = saved.menu[i]; break; }
            }
            if (!sm) return bm;   // القسم ده مش موجود في المحفوظ → خده من base
            var out = JSON.parse(JSON.stringify(bm));
            // كل صنف: لو موجود في المحفوظ → نأخذ تعديلاته، ونضيف أي حقل ناقص من base
            out.items = bm.items.map(function (bi) {
              var si = null;
              for (var j = 0; j < (sm.items || []).length; j++) {
                if ((sm.items[j].id && sm.items[j].id === bi.id) || sm.items[j].name === bi.name) {
                  si = sm.items[j]; break;
                }
              }
              if (!si) return bi;   // صنف جديد في base → خده
              var merged = JSON.parse(JSON.stringify(bi));
              // تعديلات المستخدم (الصورة/الاسم/الأسعار) هي اللي ليها الأولوية
              for (var k in si) {
                if (Object.prototype.hasOwnProperty.call(si, k)) merged[k] = si[k];
              }
              /* ═══ ⚠️ الحذف النهائي له الأولوية العليا ═══
                 لو الصورة اتمسحت (tombstone) ⇒ نفضّي المرجع نهائياً،
                 حتى لو الـbase (المنشور) لسه فيها، وحتى لو الـsaved
                 (localStorage) لسه فيها.
                 من غير ده: المستخدم بيمسح الصورة ⇒ بتظهر تاني! */
              if (merged.img && isDeletedImage(merged.img)) {
                merged.img = '';
              }
              if (si.img && isDeletedImage(si.img)) {
                merged.img = '';
              }
              /* ═══ لو المستخدم حذف الصورة (img = '' فارغ) → نخلّيها بدون صورة ═══
                 ⚠️ مهم: بنشيل __noImg من النسخة المحفوظة.
                 السبب: __noImg كان بيتكتب في localStorage ⇒ ولّى «لاصق»:
                 مرة واحدة تتمسح صورة بالغلط، تفضل ممسوحة للأبد.
                 دلوقتي: العلامة بتتحسب وقت الدمج بس، وماحدش بيحفظها. */
              if (si.img === '' || si.img === null) {
                /* نتأكد إن الصورة المنشورة موجودة فعلاً قبل ما نحذفها.
                   (لو data.json لسه ما اتحدّث، ماتفقدش الصورة بالغلط) */
                var baseHasImg = !!(bi && bi.img);
                if (baseHasImg) {
                  merged.img = '';
                  merged.__noImg = 1;
                } else {
                  merged.img = '';
                }
              } else {
                delete merged.__noImg;
              }
              delete merged.__noImg;   /* العلامة مش بتتخزّن */
              // بس لو المحفوظ كان قديم ومش فيه حقول جديدة (زي id) نكملها من base
              if (!merged.id) merged.id = bi.id;
              return merged;
            });
            // أصناف موجودة في المحفوظ ومش في base (المستخدم زاد صنف) → نضيفها
            (sm.items || []).forEach(function (si) {
              var exists = out.items.some(function (x) {
                return (si.id && x.id === si.id) || x.name === si.name;
              });
              if (!exists) out.items.push(JSON.parse(JSON.stringify(si)));
            });
            return out;
          });
        }

        window.__MENU_OVERRIDE = repairMenuImages(mergedMenu.length ? mergedMenu : saved.menu);
        /* ═══ catalog مولّد من الـmenu المدمج ═══
           الـCMS بيعدّل data.menu، والـcatalog مصفوفة موازية لوحدها.
           لو اعتمدنا على catalog المحفوظ بس، أي تعديل على صورة/اسم صنف
           في اللوحة كان هيتجاهل في صفحة «قائمة الأكل».
           الحل: نبني الـcatalog من الـmenu المدمج (مصدر واحد). */
        window.__CATALOG_OVERRIDE = buildCatalogFromMenu(window.__MENU_OVERRIDE, base.catalog, saved.catalog);
        window.__CONTENT_OVERRIDE = (saved.content && Object.keys(saved.content).length)
          ? saved.content : base.content;
        window.__RESTAURANT_OVERRIDE = (saved.restaurant && Object.keys(saved.restaurant).length)
          ? saved.restaurant : base.restaurant;
        /* 2) الحقول الجديدة: لو مش في المحفوظ → من base (وده اللي كان ناقص) */
        window.__SIZEKEYS_OVERRIDE = (saved.sizeKeys && Object.keys(saved.sizeKeys).length)
          ? saved.sizeKeys : base.sizeKeys;
        window.__EXTRAS_OVERRIDE = (saved.extras && Object.keys(saved.extras).length)
          ? saved.extras : base.extras;
        manifestWithUploads(function(){ window.__reapplyData && window.__reapplyData(); });

        /* ═══ الصور المرفوعة من IndexedDB → نضيفها للـmanifest ═══ */
        injectUploadedImages(function () {
        /* ═══ إصلاح أي مسار صورة ميتة في تعديلات المستخدم المحفوظة ═══ */
        var __fixed = repairDeadPaths(
          window.__MENU_OVERRIDE,
          window.__CONTENT_OVERRIDE,
          window.__CATALOG_OVERRIDE,
          base,
          window.__IMAGES_MANIFEST
        );
        if (__fixed) {
          console.warn('[Site] تم إصلاح ' + __fixed + ' مسار صورة قديم في التعديلات المحفوظة');
          /* نحفظ التصحيح عشان يتثبت */
          try {
            var __s = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
            if (__s) {
              __s.menu = window.__MENU_OVERRIDE;
              __s.content = window.__CONTENT_OVERRIDE;
              __s.catalog = window.__CATALOG_OVERRIDE;
              saveLocal(__s);
            }
          } catch (e) { /* تجاهل */ }
        }

        applyContent(window.__CONTENT_OVERRIDE);
        /* ═══ نكتب الـrev المنشور في النسخة المحلية ═══
           عشان المرة الجاية المقارنة تعرف إن النسخة دي محدّثة. */
        try {
          var __ls=JSON.parse(localStorage.getItem(LS_KEY)||'null');
          if(__ls){
            /* ⚠️ ما ن loweringش الـrev لو كان أعلى (تعديلات غير منشورة) */
            var __lr = parseInt(__ls.rev,10)||0;
            __ls.rev = (__lr > pubRev) ? __lr : pubRev;
            saveLocal(__ls);
          }
        } catch(e){}
        /* ═══ البيانات جاهزة ⇒ نرسم بالبيانات صح (مش بالافتراضية القديمة) ═══ */
        if (typeof window.markDataReady === 'function') window.markDataReady('local+published');
        /* ═══ مهم: إعادة الرسم لازم تتم بعد ما site.js يجهّز دواله ═══
           أحياناً الـfetch بيخلص قبل ما site.js يتحمّل → بنحفظ الدالة
           ونتknظر لحد ما تكون جاهزة (poll خفيف) */
        (function tryReapply(attempt) {
          if (typeof window.__reapplyData === 'function') {
            window.__reapplyData();
            return;
          }
          if (attempt < 40) setTimeout(function () { tryReapply(attempt + 1); }, 50);
        })(0);
        });   /* end injectUploadedImages */
      })
      .catch(function () {
        /* فشل الـfetch → نرجع للمحفوظ زي ما كان */
        if (saved.menu) {
          window.__MENU_OVERRIDE = repairMenuImages(saved.menu);
          window.__CONTENT_OVERRIDE = saved.content;
          window.__RESTAURANT_OVERRIDE = saved.restaurant;
          window.__CATALOG_OVERRIDE = (saved.catalog && Object.keys(saved.catalog).length)
            ? saved.catalog : (base && base.catalog);
        }
        if (saved.sizeKeys) window.__SIZEKEYS_OVERRIDE = saved.sizeKeys;
        if (saved.extras) window.__EXTRAS_OVERRIDE = saved.extras;
        manifestWithUploads(function(){ window.__reapplyData && window.__reapplyData(); });
        repairDeadPaths(window.__MENU_OVERRIDE, window.__CONTENT_OVERRIDE, window.__CATALOG_OVERRIDE, null, window.__IMAGES_MANIFEST);
        applyContent(window.__CONTENT_OVERRIDE);
        if (typeof window.markDataReady === 'function') window.markDataReady('local');
        (function tryReapply(attempt) {
          if (typeof window.__reapplyData === 'function') {
            window.__reapplyData();
            return;
          }
          if (attempt < 40) setTimeout(function () { tryReapply(attempt + 1); }, 50);
        })(0);
      });
  } else {
    // مفيش تعديلات — نحمّل data.json الأصلي (عشان يدعم التعديلات المحفوظة على جهاز تاني)
    fetch('data.json?v=' + Date.now())
      .then(function (r) { return r.json(); })
      .then(function (d) {
        /* ═══ شبكة أمان: تطبيع مسارات الصور غير الآمنة ═══ */
        try { normalizeImgPaths(d); } catch (e) { /* تجاهل */ }
        window.__MENU_OVERRIDE = repairMenuImages(d.menu);
        window.__CONTENT_OVERRIDE = d.content;
        window.__RESTAURANT_OVERRIDE = d.restaurant;
        window.__CATALOG_OVERRIDE = buildCatalogFromMenu(window.__MENU_OVERRIDE, d.catalog, null);
        window.__SIZEKEYS_OVERRIDE = d.sizeKeys;
        window.__EXTRAS_OVERRIDE = d.extras;
        manifestWithUploads(function(){ window.__reapplyData && window.__reapplyData(); });
        /* ═══ الصور المرفوعة من IndexedDB (لو موجودة على الجهاز) ═══ */
        injectUploadedImages(function () {
          applyContent(d.content);
          if (typeof window.markDataReady === 'function') window.markDataReady('published');
          if (window.__reapplyData) window.__reapplyData();
        });
      })
      .catch(function () {
        /* فشل تحميل data.json ⇒ نستخدم الافتراضي المولّد منه (مطابق 100%)
           ونعلن جاهزية عشان نرسم بدل ما نفضل على skeleton */
        if (typeof window.markDataReady === 'function') window.markDataReady('fallback');
        if (window.__reapplyData) window.__reapplyData();
      });
  }
})();
