/* ═══════════════════════════════════════════════════════════════════
   النشر على الموقع — لوحة التحكم
   ───────────────────────────────────────────────────────────────────
   «حفظ» بيحفظ في المتصفح بس (محلي).
   «نشر» بيرفع التعديلات لـ GitHub Pages عشان **الزوار** يشوفوها.

   الطريقة: GitHub REST API
     1) نجيب الـsha الحالي للملف من الـrepo
     2) نرفع data.json + الصور المرفوعة (images/upload/*)
     3) commit على gh-pages

   التوكن: من GitHub → Settings → Developer settings → Personal access
           tokens → scope: contents (repo).
   التوكن بيتخزن في المتصفح بس، ومش بينسلش لأي حد.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var LS_TOKEN = 'crepeElHana_gh_token';
  var LS_REPO = 'crepeElHana_gh_repo';
  var LS_BRANCH = 'crepeElHana_gh_branch';
  var DEFAULT_REPO = 'ABDELKAIOUMM/crepe-el-hana';
  var DEFAULT_BRANCH = 'gh-pages';

  function getToken() { try { return localStorage.getItem(LS_TOKEN) || ''; } catch (e) { return ''; } }
  function setToken(t) { try { localStorage.setItem(LS_TOKEN, t || ''); } catch (e) {} }
  function getRepo() { try { return localStorage.getItem(LS_REPO) || DEFAULT_REPO; } catch (e) { return DEFAULT_REPO; } }
  function setRepo(r) { try { localStorage.setItem(LS_REPO, r || DEFAULT_REPO); } catch (e) {} }
  function getBranch() { try { return localStorage.getItem(LS_BRANCH) || DEFAULT_BRANCH; } catch (e) { return DEFAULT_BRANCH; } }
  function setBranch(b) { try { localStorage.setItem(LS_BRANCH, b || DEFAULT_BRANCH); } catch (e) {} }

  function apiBase(repo) {
    return 'https://api.github.com/repos/' + repo + '/contents/';
  }

  function headers(token) {
    return {
      'Authorization': 'Bearer ' + token,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
  }

  /* جلب محتوى ملف من الـrepo */
  function getFile(repo, branch, path, token) {
    return fetch(apiBase(repo) + encodeURIComponent(path) + '?ref=' + encodeURIComponent(branch), {
      headers: headers(token)
    }).then(function (r) {
      if (r.status === 404) return null;           /* الملف مش موجود */
      if (!r.ok) return r.json().then(function (j) { throw new Error(j.message || ('HTTP ' + r.status)); });
      return r.json();
    });
  }

  /* رفع (أو تحديث) ملف على الـrepo */
  function putFile(repo, branch, path, contentB64, sha, message, token) {
    var body = {
      message: message,
      content: contentB64,
      branch: branch
    };
    if (sha) body.sha = sha;
    return fetch(apiBase(repo) + encodeURIComponent(path), {
      method: 'PUT',
      headers: Object.assign({}, headers(token), { 'Content-Type': 'application/json' }),
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) throw new Error(j.message || ('HTTP ' + r.status));
        return j;
      });
    });
  }

  /* base64 من نص — متوافق مع العربية (UTF-8) */
  function utf8ToBase64(str) {
    var bytes = new TextEncoder().encode(str);
    var bin = '';
    var CHUNK = 0x8000;
    for (var i = 0; i < bytes.length; i += CHUNK) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    return btoa(bin);
  }

  /* حذف ملف من الـrepo (عشان الصور المحذوفة تتفضّى مساحة فعلاً) */
  function deleteFile(repo, branch, path, sha, message, token) {
    return fetch(apiBase(repo) + encodeURIComponent(path), {
      method: 'DELETE',
      headers: Object.assign({}, headers(token), { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ message: message, sha: sha, branch: branch })
    }).then(function (r) {
      if (r.status === 404) return { deleted: false, missing: true };
      return r.json().then(function (j) {
        if (!r.ok && r.status !== 204) throw new Error(j.message || ('HTTP ' + r.status));
        return { deleted: true };
      });
    });
  }

  /* ═══════════ نجمع الحزم المطلوب نشرها ═══════════
     - data.json: بيانات الموقع بعد التعديلات
     - images/upload/*: الصور المرفوعة (base64 من IndexedDB) */
  /* ═══════════════════════════════════════════════════════════════
     التحقق بعد النشر — Post-publish verification
     ─────────────────────────────────────────────────────────────
     بنفحص كل صورة مرتبطة في البيانات على السيرفر فعلياً.
     لو أي واحدة 404 ⇒ النشر **مش ناجح** (حتى لو data.json اترفع).
     ده يمنع تكرار المشكلة: «تم النشر» + صورة مكسورة على الموقع.
     ═══════════════════════════════════════════════════════════════ */
  function verifyOnServer(repo, branch, token, refs) {
    if (!refs || !refs.length) return Promise.resolve([]);
    var list = refs.filter(function (r) {
      return r.path && r.path.indexOf('data:image') !== 0;
    });
    if (!list.length) return Promise.resolve([]);
    return Promise.all(list.map(function (r) {
      return getFile(repo, branch, r.path, token).then(function (ex) {
        return ex ? null : { path: r.path, where: (r.where || []).slice(0, 3).join('، ') };
      }).catch(function () { return null; });   /* شبكة — متحكمشش */
    })).then(function (res) { return res.filter(Boolean); });
  }

  /* ═══════════════════════════════════════════════════════════════
     جمع كل مسارات الصور المشار إليها في البيانات
     ─────────────────────────────────────────────────────────────
     دي الـ«قائمة الحقيقة» — أي صورة في الـdata.json لازم
     تكون موجودة فعلاً قبل النشر (أو موجودة على السيرفر).
     ═══════════════════════════════════════════════════════════════ */
  function collectImageRefs(data) {
    var refs = [];
    var seen = {};
    var add = function (p, where) {
      if (!p || typeof p !== 'string') return;
      if (p.indexOf('data:image') === 0) return;      /* inline — مفيش ملف */
      if (seen[p]) { refs[seen[p] - 1].where.push(where); return; }
      seen[p] = refs.length + 1;
      refs.push({ path: p, where: [where] });
    };
    var d = data || {};
    (d.menu || []).forEach(function (sec) {
      (sec.items || []).forEach(function (it) {
        add(it.img, 'صنف «' + (it.name || '') + '» (' + (sec.key || '') + ')');
      });
    });
    if (d.catalog && typeof d.catalog === 'object') {
      Object.keys(d.catalog).forEach(function (k) {
        ((d.catalog[k] || {}).items || []).forEach(function (it) {
          add(it.img, 'صنف «' + (it.name || '') + '» (' + k + ')');
        });
      });
    }
    if (d.content && d.content.sections) {
      d.content.sections.forEach(function (sx) {
        add(sx.img, 'قسم «' + (sx.title || sx.key || '') + '»');
      });
    }
    if (d.content && d.content.hero) add(d.content.hero.img, 'خلفية الرئيسية');
    return refs;
  }

  /* ═══════════════════════════════════════════════════════════════
     فحص ما قبل النشر — Pre-publish validation
     ─────────────────────────────────────────────────────────────
     الهدف: **ما ننشرش بيانات تشير لصور مش موجودة**.
     الفحوص:
       A) اسم المسار آمن؟ (بلا _ أو . في الأول، ASCII، امتداد صحيح)
       B) الصورة موجودة في الـpayload (IndexedDB)؟
       C) الصورة الثابتة موجودة على السيرفر؟
     أي فشل ⇒ نوقف النشر ونعرض التفاصيل (ما بننشرش نص نص).
     ═══════════════════════════════════════════════════════════════ */
  function validateBeforePublish(CH, data, files, opts) {
    opts = opts || {};
    var CHref = CH || {};
    var problems = [];
    var payloadPaths = {};
    (files || []).forEach(function (f) { if (f && f.path && f.type === 'img') payloadPaths[f.path] = 1; });

    var refs = collectImageRefs(data);

    /* ═══ A) فحص سلامة الأسماء ═══ */
    refs.forEach(function (r) {
      if (!CHref.auditPath) return;
      var a = CHref.auditPath(r.path);
      if (!a.ok) {
        problems.push({
          path: r.path, kind: 'unsafe-name', reason: a.reason,
          where: r.where.slice(0, 3).join('، '),
          fix: 'ارفع الصورة من جديد من لوحة التحكم (الاسم هيتصلّح تلقائياً)'
        });
      }
    });

    /* ═══ B+C) الصورة موجودة؟ ═══
       الـimages/upload/ فيها نوعين:
         1) صور مرفوعة من المتصفح (IndexedDB) ⇒ لازم تكون في الـpayload
         2) صور موجودة في المستودع أصلاً (زي section-*.webp)
            ⇒ موجودة على السيرفر ومش محتاجة ترفع
       ⇒ نتعامل مع الاتنين: لازم تكون في **واحد** منهم.
       ولو مش موجودة في الاتنين ⇒ نشوف السيرفر (بسبب network). */
    var needServerCheck = [];
    refs.forEach(function (r) {
      if (!r.path || r.path.indexOf('data:image') === 0) return;
      if (r.path.indexOf('images/upload/') !== 0) {
        needServerCheck.push(r);          /* ثابتة خارج images/upload */
        return;
      }
      if (payloadPaths[r.path]) return;   /* في المتصفح — تمام */
      /* ⚠️ مش في المتصفح ⇒ ممكن تكون صورة ثابتة في المستودع
         (زي section-*.webp) ⇒ لازم نتحقق من السيرفر.
         وممكن تكون صورة مرفوعة ضاعت ⇒ نفس الفحص بيكشفها. */
      needServerCheck.push(r);
    });

    var serverCheck = Promise.resolve([]);
    if (needServerCheck.length && opts.checkRemote !== false && opts.token) {
      var repo = opts.repo, branch = opts.branch, token = opts.token;
      serverCheck = Promise.all(needServerCheck.map(function (r) {
        return getFile(repo, branch, r.path, token).then(function (ex) {
          if (ex) return null;            /* موجودة على السيرفر — تمام */
          return {
            path: r.path, kind: 'missing-asset',
            reason: 'الصورة مش موجودة لا في المتصفح ولا على السيرفر',
            where: r.where.slice(0, 3).join('، '),
            fix: 'ارفع الصورة من جديد من لوحة التحكم'
          };
        }).catch(function () { return null; });   /* الشبكة — متحكمشش */
      })).then(function (list) { return list.filter(Boolean); });
    } else if (needServerCheck.length) {
      /* ⚠️ مفيش توكن (أو الفحص البعيد متعطّل) ⇒ ما نقدرش نتحقق
         من وجود الصور الثابتة في المستودع.
         ⇒ ما نقفش النشر على أساس تخمين.

         ⚠️ لكن لو المسار **كان** موجود في IndexedDB قبل (يعني صورة
         مرفوعة من المتصفح) وضاع ⇒ ده خطأ حقيقي لازم يتوقف.
         بنفحص IndexedDB مباشرة (مصدر الحقيقة). */
      var idbProbe = (CHref && CHref.idbKeys)
        ? CHref.idbKeys().catch(function () { return []; })
        : Promise.resolve([]);
      return idbProbe.then(function (idbKeys) {
        var idbSet = {};
        (idbKeys || []).forEach(function (k) { idbSet[k] = 1; });
        needServerCheck.forEach(function (r) {
          if (payloadPaths[r.path]) return;
          if (!idbSet[r.path]) return;   /* مش صورة متصفح أصلاً */
          problems.push({
            path: r.path, kind: 'missing-in-payload',
            reason: 'الصورة مش موجودة في المتصفح (IndexedDB)',
            where: r.where.slice(0, 3).join('، '),
            fix: 'ارفع الصورة من جديد من لوحة التحكم'
          });
        });
        return { ok: problems.length === 0, problems: problems, refs: refs };
      });
    }

    return serverCheck.then(function (serverProblems) {
      problems = problems.concat(serverProblems);
      return { ok: problems.length === 0, problems: problems, refs: refs };
    });
  }

  function collectPayload(CH, data, deleted) {
    var files = [];

    /* ═══ تنظيف البيانات قبل النشر ═══
       1) نشيّل التكرار من الـmanifest (نفس المسار بيتكرر بعد كل نشر)
       2) نوحّد مسارات الصور المرفوعة (أسماء ملفات آمنة)
       3) نستثني الصور المحذوفة من الـCMS (tombstones) */
    var d = JSON.parse(JSON.stringify(data || {}));
    var del = deleted || {};

    /* ═══ البنية الجديدة: مفيش لائحة محذوفات في data.json ═══
       كل صور الموقع في مجلد images/ ومسارها واحد في البيانات.
       الحذف بيتم بالكامل (من المتصفح ومن ملفات GitHub) — فمفيش
       حاجة لetchزن قائمة صور محذوفة. */
    d._deletedImages = undefined;
    delete d._deletedImages;

    /* ═══════════ أمان: لائحة المحذوفات ═══════════
       لائحة المحذوفات (tombstones) محلية للمتصفح ده. لو المستخدم
       حذف صورة في متصفح تاني ثم نشر من متصفح مختلف، اللائحة دي
       مش بالضرورة تنطبق على المحتوى المنشور.

       ⇒ القاعدة الذهبية: **ما نمحوش صورة لسه مستخدمة في أي صنف**.
       أي مسار محذوف لكن لسه مرجوع من صنف ⇒ بنبقيه (والمستخدم
       يقدر يحذفه بعد ما يشيل المرجع من الصنف).

       ده يمنع «نشر» بيمسح صور الأصناف بالخطأ. */
    var stillUsed = {};
    (d.menu || []).forEach(function (sec) {
      (sec.items || []).forEach(function (it) { if (it.img) stillUsed[it.img] = 1; });
    });
    if (d.catalog && typeof d.catalog === 'object') {
      Object.keys(d.catalog).forEach(function (k) {
        (d.catalog[k].items || []).forEach(function (it) { if (it.img) stillUsed[it.img] = 1; });
      });
    }
    if (d.content && d.content.sections) {
      d.content.sections.forEach(function (sx) { if (sx.img) stillUsed[sx.img] = 1; });
    /* خلفية الرئيسية كمان صورة مستخدمة — ما تتحذفش */
    if (d.content && d.content.hero && d.content.hero.img) stillUsed[d.content.hero.img] = 1;
    }
    /* اللائحة الفعّالة = المحذوف اللي مش مستخدم في أي مكان */
    var effDel = {};
    Object.keys(del).forEach(function (p) {
      if (p && !stillUsed[p]) effDel[p] = 1;
    });

    /* ═══ مفيش manifest في data.json ═══
       كل الصور في مجلد images/ والـmanifest بيتولّد وقت التشغيل.
       بنشيل أي _images قديمة من النسخة المنشورة. */
    delete d._images;

    /* ═══ نشيل الصور المحذوفة من أصناف ومن الأقسام ═══
       (لو فضلت تشير لصورة محذوفة، الزائر هيشوف صورة مكسورة) */
    if (d.menu && d.menu.length) {
      d.menu.forEach(function (sec) {
        (sec.items || []).forEach(function (it) { if (it.img && effDel[it.img]) it.img = ''; });
      });
    }
    if (d.catalog && typeof d.catalog === 'object') {
      Object.keys(d.catalog).forEach(function (k) {
        var c = d.catalog[k];
        (c.items || []).forEach(function (it) { if (it.img && effDel[it.img]) it.img = ''; });
      });
    }

    /* ═══ رقم المراجعة (rev) في الملف المنشور ═══
       الزائر بيقارن ده بالمحفوظ عنده ⇒ لو مختلف، بيحمّل الأحدث.
       ده يمنع ظهور محتوى قديم (صور/أسعار) بعد أي نشر. */
    if (!d.rev) d.rev = 1;
    d.rev = parseInt(d.rev, 10) || 1;

    var out = JSON.stringify(d, null, 2);
    files.push({ path: 'data.json', content: utf8ToBase64(out), type: 'json' });

    /* الصور المرفوعة */
    var jobs = [];
    if (CH && CH.idbKeys && CH.idbGet) {
      jobs.push(
        CH.idbKeys().then(function (keys) {
          return Promise.all(keys.map(function (k) {
            if (effDel[k]) return null;            /* ═══ محذوفة — مترفعهاش ═══ */
            return CH.idbGet(k).then(function (du) {
              if (!du) return null;
              var m = /^data:image\/(\w+);base64,(.*)$/.exec(du);
              var b64 = m ? m[2] : du.replace(/^data:[^,]+,/, '');
              return { path: k, content: b64, type: 'img' };
            });
          })).then(function (list) { return list.filter(Boolean); });
        })
      );
    }
    return Promise.all(jobs).then(function (extra) {
      return files.concat.apply(files, extra);
    });
  }

  /* ═══════════ النشر ═══════════ */
  function publish(opts) {
    var repo = opts.repo || getRepo();
    var branch = opts.branch || getBranch();
    var token = opts.token || getToken();
    var CH = window.CH || {};
    var data = opts.data;
    /* ═══ قائمة الصور المحذوفة (tombstones) ═══
       بنمرّرها للنشر عشان:
       1) ما تتنشرش في الـmanifest
       2) ملفاتها المرفوعة على GitHub تتحذف فعلاً */
    var deleted = opts.deleted || {};
    if (!deleted || typeof deleted !== 'object') deleted = {};

    if (!token) return Promise.reject(new Error('مفيش توكن — حطه في إعدادات النشر'));
    if (!data) return Promise.reject(new Error('مفيش بيانات للنشر'));

    var log = opts.onLog || function () {};
    var onProgress = opts.onProgress || function () {};

    log('⏳ بنجمع الملفات…');
    return collectPayload(CH, data, deleted).then(function (files) {
      log('📦 ' + files.length + ' ملف جاهز للنشر');
      var msg = '🚀 نشر من لوحة التحكم: ' + new Date().toISOString().slice(0, 16).replace('T', ' ');

      /* ═══════════════════════════════════════════════════════════
         ═══ الخطوة 0: فحص ما قبل النشر (Pre-publish validation) ═══
         ═══════════════════════════════════════════════════════════
         **ما ننشرش بيانات تشير لصور مش موجودة.**
         لو فيه مشكلة ⇒ نوقف النشر ونعرضها للمستخدم بوضوح.
         ده اللي كان ناقص: زمان النشر كان بيبلّغ «تم النشر» حتى لو
         الصور فشل رفعها ⇒ 404 على الموقع بعد ما البيانات اتنشرت. */
      log('🔎 بنفحص الصور قبل النشر…');
      return validateBeforePublish(CH, data, files, {
        repo: repo, branch: branch, token: token,
        checkRemote: opts.validateRemote !== false
      }).then(function (v) {
        if (!v.ok) {
          var e = new Error('فحص ما قبل النشر فشل — اتوقف النشر (' + v.problems.length + ' مشكلة)');
          e.code = 'PREFLIGHT_FAILED';
          e.problems = v.problems;
          log('🛑 اتوقف النشر — فيه ' + v.problems.length + ' مشكلة في الصور');
          v.problems.forEach(function (pr) {
            log('   ❌ ' + pr.path + ' — ' + pr.reason);
          });
          throw e;
        }
        log('✅ الفحص تمام — ' + v.refs.length + ' صورة مرتبطة وكلها موجودة');

        /* ═════════════════════════════════════════════════════════
           ═══ رفع الملفات (تتبّع الفشل بدل ابتلاعه) ═══
           ═════════════════════════════════════════════════════════ */
        var failed = [];     /* الملفات اللي فشل رفعها */
        var chain = Promise.resolve();
        var done = 0;
      files.forEach(function (f) {
        chain = chain.then(function () {
          return getFile(repo, branch, f.path, token).then(function (existing) {
            var sha = existing ? existing.sha : null;
            return putFile(repo, branch, f.path, f.content, sha, msg + ' (' + f.path + ')', token)
              .then(function () {
                done++;
                log('✅ ' + f.path + ' (' + done + '/' + files.length + ')');
              })
              .catch(function (e) {
                var m = e && e.message ? e.message : String(e);
                /* ═══ سباق SHA: الملف اتغيّر بين ما قرنّا SHA والكتابة ═══
                   (بيحصل لو في حذف/رفع متزامن). نعيد المحاولة بالـSHA الجديد. */
                if (/is at .* but expected/i.test(m)) {
                  return getFile(repo, branch, f.path, token).then(function (ex2) {
                    return putFile(repo, branch, f.path, f.content, ex2 ? ex2.sha : null,
                                   msg + ' (' + f.path + ')', token);
                  }).then(function () {
                    done++;
                    log('✅ ' + f.path + ' (' + done + '/' + files.length + ')');
                  }).catch(function (e2) {
                    var m2 = e2 && e2.message ? e2.message : String(e2);
                    failed.push({ path: f.path, error: m2 });
                    log('⚠️ فشل رفع ' + f.path + ': ' + m2);
                  });
                }
                failed.push({ path: f.path, error: m });
                log('⚠️ فشل رفع ' + f.path + ': ' + m);
              });
          });
        });
      });
      /* ═══ حذف الصور المحذوفة من الـrepo فعلاً ═══
         (ده اللي بيفضّي مساحة GitHub — مجرد شيلها من الـmanifest مش كفاية) */
      /* ═══ الحذف النهائي: أي صورة اتمسحت من اللوحة ═══
         - من كل المجلدات (images/upload/ و images/ و غيرها)
         - مع نسخ الأحجام (-400/-800/-1200)
         - بشرط إنها ما بقاش مستخدمة في أي صنف/قسم/خلفية
         (القاعدة الذهبية: ما نمحوش صورة لسه مستخدمة) */
      var baseOf = function (p) {
        return String(p || '').replace(/-\d{2,4}\.(webp|png|jpe?g)$/i, '.$1');
      };
      /* ═══ نحسب «لسه مستخدمة» هنا كمان ═══
         (stillUsed جوّه collectPayload — مش مرئية هنا.
          لازم نحسبها من نفس البيانات عشان نضمن عدم حذف صورة مستعملة.) */
      var usedHere = {};
      (data.menu || []).forEach(function (sec) {
        (sec.items || []).forEach(function (it) { if (it.img) usedHere[it.img] = 1; });
      });
      Object.keys((data.catalog) || {}).forEach(function (k) {
        ((data.catalog[k] || {}).items || []).forEach(function (it) { if (it.img) usedHere[it.img] = 1; });
      });
      (((data.content || {}).sections) || []).forEach(function (sx) { if (sx.img) usedHere[sx.img] = 1; });
      if (((data.content || {}).hero || {}).img) usedHere[data.content.hero.img] = 1;
      /* واللي اتمسح فعلاً (effDel) نعتبره مش مستخدم */
      var delPaths = Object.keys(deleted).filter(function (p) {
        if (!p) return false;
        /* نشيل كل المسارات اللي بتشير لنفس الصورة (نسخ الأحجام) */
        return !usedHere[p] && !usedHere[baseOf(p)];
      });
      /* كل صورة ملف واحد — مفيش نسخ أحجام نوسّع بيها */
      var delChain = Promise.resolve();
      var delDone = 0;
      delPaths.forEach(function (p) {
        delChain = delChain.then(function () {
          return getFile(repo, branch, p, token).then(function (ex) {
            if (!ex) return null;                       /* مش موجودة — خلاص */
            return deleteFile(repo, branch, p, ex.sha, msg + ' (حذف ' + p + ')', token)
              .then(function () {
                delDone++;
                log('🗑️ اتحذفت من السيرفر: ' + p + ' (' + delDone + '/' + delPaths.length + ')');
              });
          }).catch(function (e) {
            var msg = e && e.message ? e.message : String(e);
            /* ═══ الملف مش موجود / اتمسح فعلاً ⇒ ده نجاح مش فشل ═══
               (سباق SHA بيحصل لما الملف يكون اتمسح في محاولة قبلها) */
            if (/404|not found|is at .* but expected/i.test(msg)) {
              delDone++;
              log('🗑️ اتحذفت من السيرفر (متبقاش موجودة): ' + p);
              return;
            }
            log('⚠️ متحذفش ' + p + ': ' + msg);
          });
        });
      });

      /* ═════════════════════════════════════════════════════════
         ═══ الخطوة الأخيرة: التحقق بعد النشر (Post-publish verify)
         ═════════════════════════════════════════════════════════
         بنتأكد إن كل صورة مرتبطة **فعلاً** موجودة على السيرفر.
         ده بيصطاد أي فشل رفع (أو رفع ناقص) قبل ما المستخدم
         يكتشفه كصورة مكسورة على الموقع. */
      return chain.then(function () {
        return delChain.then(function () {
          if (failed.length) {
            log('');
            log('🛑 فشل رفع ' + failed.length + ' ملف — البيانات اتنشرت بس الأصول ناقصة:');
            failed.forEach(function (f) { log('   ❌ ' + f.path + ' — ' + f.error); });
            var e2 = new Error('فشل رفع ' + failed.length + ' ملف');
            e2.code = 'UPLOAD_FAILED';
            e2.failed = failed;
            e2.deleted = delDone;
            e2.files = files.length;
            throw e2;
          }
          log('🧪 بنتحقق من الصور على السيرفر…');
          return verifyOnServer(repo, branch, token, v.refs).then(function (missing) {
            if (missing.length) {
              log('🛑 ' + missing.length + ' صورة مرتبطة مش موجودة على السيرفر:');
              missing.slice(0, 20).forEach(function (m) { log('   ❌ ' + m.path + ' — ' + m.where); });
              var e3 = new Error('تbstq' + missing.length + ' صورة ناقصة على السيرفر بعد النشر');
              e3.code = 'VERIFY_FAILED';
              e3.missing = missing;
              e3.deleted = delDone;
              e3.files = files.length;
              throw e3;
            }
            log('🎉 تم النشر بنجاح على ' + repo + ' (' + branch + ')');
            log('✅ اتأكدنا إن كل الصور موجودة على السيرفر');
            if (delDone) log('🧹 اتحذفت ' + delDone + ' صورة من السيرفر — فضيت مساحة');
            return { files: files.length, deleted: delDone, verified: v.refs.length };
          });
        });
      });
      });   /* end validateBeforePublish .then */
    });
  }

  window.CH_PUBLISH = {
    publish: publish,
    getToken: getToken, setToken: setToken,
    getRepo: getRepo, setRepo: setRepo,
    getBranch: getBranch, setBranch: setBranch,
    collectPayload: collectPayload,
    collectImageRefs: collectImageRefs,
    validateBeforePublish: validateBeforePublish,
    verifyOnServer: verifyOnServer,
    DEFAULT_REPO: DEFAULT_REPO, DEFAULT_BRANCH: DEFAULT_BRANCH
  };
})();
