/* ═══════════════════════════════════════════════════════════════════
   النشر على الموقع — لوحة التحكم
   ───────────────────────────────────────────────────────────────────
   «حفظ» بيحفظ في المتصفح بس (محلي).
   «نشر» بيرفع التعديلات لـ GitHub Pages عشان **الزوار** يشوفوها.

   الطريقة: GitHub REST API
     1) نجيب الـsha الحالي للملف من الـrepo
     2) نرفع data.json + الصور المرفوعة (assets/upload/*)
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
     - assets/upload/*: الصور المرفوعة (base64 من IndexedDB) */
  function collectPayload(CH, data, deleted) {
    var files = [];

    /* ═══ تنظيف البيانات قبل النشر ═══
       1) نشيّل التكرار من الـmanifest (نفس المسار بيتكرر بعد كل نشر)
       2) نوحّد مسارات الصور المرفوعة (أسماء ملفات آمنة)
       3) نستثني الصور المحذوفة من الـCMS (tombstones) */
    var d = JSON.parse(JSON.stringify(data || {}));
    var del = deleted || {};

    /* ═══ لائحة المحذوفات المنشورة (server-side) ═══
       لازم تكون في data.json المنشور — عشان كل الزوار (مش بس متصفح
       الأدمن) يعرفوا إن الصورة دي اتمسحت نهائياً وما يرجعوش يطلّعوها.
       من غيرها: الزائر الجديد هيشوف الصورة القديمة في الثوابت المولّدة
       أو في الكاش بتاعه. */
    var publishedDel = d._deletedImages && typeof d._deletedImages === 'object' ? d._deletedImages : {};
    Object.keys(del).forEach(function (p) {
      if (!p) return;
      publishedDel[p] = Date.now ? 1 : 1;
    });
    d._deletedImages = publishedDel;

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

    /* ═══ شبكة أمان: صنف بلا صورة ⇒ بندوّر له على صورة مناسبة ═══
       (من الـmanifest المنشور). الهدف: ما ينشرش صنف فاضي لما متاح صورة ليه.
       مهم: بنتجنّب صور الأقسام (section-*.webp) لأنها صورة القسم مش المنتج. */
    var manPaths = (d._images || []).map(function (im) { return im && im.path; }).filter(Boolean);
    var realByName = {};
    manPaths.forEach(function (p) {
      var stem = p.replace(/\.[a-z0-9]+$/i, '');
      if (/-[0-9]+$/.test(stem)) stem = stem.replace(/-[0-9]+$/, '');
      if (stem.indexOf('real-') === 0) realByName[stem] = p;
    });
    var bySection = {};
    manPaths.forEach(function (p) {
      var m = p.match(/^assets\/webp\/real-(.+?)-[^/]*\.webp$/);
      if (m) {
        var sec = m[1];
        if (!/-\d+$/.test(sec)) {
          (bySection[sec] = bySection[sec] || []).push(p);
        }
      }
    });
    (d.menu || []).forEach(function (sec) {
      var secTitle = sec.title || sec.key;
      var pool = bySection[secTitle] || [];
      (sec.items || []).forEach(function (it, i) {
        if (it.img) return;
        var stem = 'real-' + it.name;
        if (realByName[stem]) { it.img = realByName[stem]; return; }
        if (pool.length) it.img = pool[i % pool.length];
      });
    });

    if (d._images && d._images.length) {
      var byPath = {};
      d._images.forEach(function (im) {
        if (!im || !im.path) return;
        if (effDel[im.path]) return;               /* ═══ محذوفة فعلاً — متنشرهاش ═══ */
        if (!byPath[im.path]) byPath[im.path] = im;
      });
      d._images = Object.keys(byPath).map(function (k) { return byPath[k]; });

      /* ══════════════════════════════════════════════════════════
         🗜️ شيل الـdataUrl (base64) من الـmanifest المنشور!
         ──────────────────────────────────────────────────────────
         الصور المرفوعة موجودة كملفات حقيقية في assets/upload/ وبيتم
         تحميلها من السيرفر مباشرة. لكن الـdataUrl كان بيتنشر جوّه
         data.json ⇒ 3.5 ميجا base64 بتتحمّل مع كل زيارة!

         ده كان السبب الرئيسي في بطء الموقع (data.json = 2.7 ميجا).

         ملاحظة: بنخلي المسار والاسم والأبعاد — دي كل اللي محتاجه الموقع.
         الـdataUrl بيفضل في IndexedDB بتاع المتصفح (للشغل في اللوحة).
         ══════════════════════════════════════════════════════════ */
      d._images.forEach(function (im) {
        if (im && im.dataUrl) delete im.dataUrl;
      });
    }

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

    log('⏳ بنجمع الملفات…');
    return collectPayload(CH, data, deleted).then(function (files) {
      log('📦 ' + files.length + ' ملف جاهز للنشر');
      var msg = '🚀 نشر من لوحة التحكم: ' + new Date().toISOString().slice(0, 16).replace('T', ' ');


      /* ننشر ملف ورا ملف (GitHub API بيقبل ملف واحد لكل commit) */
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
                    log('⚠️ فشل رفع ' + f.path + ': ' + (e2 && e2.message ? e2.message : e2));
                  });
                }
                log('⚠️ فشل رفع ' + f.path + ': ' + m);
              });
          });
        });
      });
      /* ═══ حذف الصور المحذوفة من الـrepo فعلاً ═══
         (ده اللي بيفضّي مساحة GitHub — مجرد شيلها من الـmanifest مش كفاية) */
      /* ═══ الحذف النهائي: أي صورة اتمسحت من اللوحة ═══
         - من كل المجلدات (assets/upload/ و assets/webp/ و غيرها)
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
      /* نوسّع بالنسخ الأحجام لنفس الصورة */
      var fam = {};
      delPaths.forEach(function (p) { fam[baseOf(p)] = 1; });
      var manifestPaths = (data._images || []).map(function (im) { return im && im.path; }).filter(Boolean);
      manifestPaths.forEach(function (p) {
        if (fam[baseOf(p)] && delPaths.indexOf(p) === -1 && !usedHere[p]) delPaths.push(p);
      });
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

      return chain.then(function () {
        return delChain.then(function () {
          log('🎉 تم النشر بنجاح على ' + repo + ' (' + branch + ')');
          if (delDone) log('🧹 اتحذفت ' + delDone + ' صورة من السيرفر — فضيت مساحة');
          return { files: files.length, deleted: delDone };
        });
      });
    });
  }

  window.CH_PUBLISH = {
    publish: publish,
    getToken: getToken, setToken: setToken,
    getRepo: getRepo, setRepo: setRepo,
    getBranch: getBranch, setBranch: setBranch,
    collectPayload: collectPayload,
    DEFAULT_REPO: DEFAULT_REPO, DEFAULT_BRANCH: DEFAULT_BRANCH
  };
})();
