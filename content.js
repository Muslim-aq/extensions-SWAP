(() => {
  'use strict';
  if (window.top !== window) return;               // لا تعمل داخل الإطار المخفي
  if (window.__TASSWIYA__) return;
  window.__TASSWIYA__ = true;
  if (!/SerchTransOwner\.aspx/i.test(location.pathname)) return;

  /* ================= 1) إعدادات النظام ================= */
  const PAGE_URL = location.href.split('#')[0];
  const P  = 'ctl00$ContentPlaceHolder1$';
  const FV = P + 'FormView1$';

  const SYS = {
    docNo:     P + 'TextBox1',
    year:      P + 'TextBox10',
    searchBtn: P + 'Button1',
    docInForm: FV + 'NuDocumentTextBox',
    car:       FV + 'CarNumTextBox',
    driver:    FV + 'DriverNamTextBox',
    docType:   FV + 'TypeDocumentTextBox',
    date:      FV + 'DateDocumentTextBox'
  };

  // الخانات المنقولة (لا تشمل الاسم ولا رقم المستند)
  const FIELDS = [
    ...[2, 3, 4, 5, 6, 7, 8, 9].map((n, i) => ({ key: 'r' + (i + 1), name: FV + 'TextBox' + n, label: `السيل ${i + 1}-` })),
    { key: 'bal',  name: FV + 'BalanceTextBox', label: 'قراءة الميزان' },
    { key: 'tov',  name: FV + 'TOVnoTextBox',   label: 'TOV الحجم الكلي' },
    { key: 'gsv',  name: FV + 'NSVnoTextBox',   label: 'GSV الصافي' },
    { key: 'gsvt', name: FV + 'NSVTnoTextBox',  label: 'GSVT الكلي' },

    // تُستخدم معرّفات WebForms المؤكدة للمنفذ ونوع المنتوج والكثافة؛ والتسمية بديل لبقية الحقول.
    { key: 'portNo',          idAliases: ['OutletNU', 'OutletNo'], mirrorNames: [FV + 'TextBox13'], aliases: ['رقم المنفذ', 'رقم العداد', 'رقم العدة'], label: 'رقم المنفذ / العداد' },
    { key: 'productType',     name: FV + 'DropDownList3', idAliases: ['DropDownList3'], aliases: ['نوع المنتج', 'نوع المنتوج'], options: ['حكومي', 'الاهلي', 'التصدير'], label: 'نوع المنتوج' },
    { key: 'specificGravity', idAliases: ['AverageDensity'], aliases: ['معدل الكثافة الطبيعية', 'الكثافة الطبيعية'], label: 'معدل الكثافة الطبيعية' },
    { key: 'meterFactor',     aliases: ['ثابت العداد', 'ثابت المعداد', 'MF'], label: 'ثابت العداد (MF)' },
    { key: 'ctlm',            aliases: ['معامل تأثير الحرارة', 'CTLM'], label: 'معامل تأثير الحرارة (CTLM)' }
  ];

  const UPDATE_ID  = /UpdateButton|\$Update/i;
  const UPDATE_TXT = /تحديث|حفظ|update|save/i;
  const EDIT_ID    = /EditButton|\$Edit/i;
  const EDIT_TXT   = /تعديل|edit/i;
  const BAD        = /Cancel|Delete|Insert|New|لغاء|حذف|جديد|إضافة|اضافة/i;   // "لغاء" تغطي: إلغاء / الغاء / ألغاء
  const DANGER     = /Delete|حذف/i;                                              // حاجز نهائي: لا يُنقر أبداً

  const SIDE_AR = { A: 'أ', B: 'ب' };
  const LOG_KEY = 'tasswiya_audit_v2';
  const FRAME_NAME = 'tasswiya-frame';
  const TIMEOUT = 45000;

  /* ================= 2) أدوات مساعدة ================= */
  const toLatin = s => String(s ?? '')
    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
  const norm = v => {
    const s = toLatin(v).replace(/,/g, '').trim();
    if (s === '') return '';
    const n = Number(s);
    return isNaN(n) ? s : String(n);
  };
  const fieldEl = (doc, name) => doc.getElementsByName(name)[0] || null;
  const val = (doc, name) => { const el = fieldEl(doc, name); return el ? el.value : null; };

  const labelNorm = s => String(s ?? '')
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[^0-9a-z\u0600-\u06FF]/gi, '')
    .toLowerCase();

  function eligibleControl(el) {
    if (!el || !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return false;
    if (el.tagName !== 'INPUT') return true;
    return !/^(hidden|button|submit|reset|image|checkbox|radio|file)$/i.test(el.type || 'text');
  }

  function rowControls(row) {
    return [...row.querySelectorAll('input,select,textarea')]
      .filter(el => eligibleControl(el) && el.closest('tr') === row);
  }

  function controlForLabel(labelNode) {
    const row = labelNode.closest('tr');
    if (row) {
      const controls = rowControls(row);
      if (controls.length === 1) return controls[0];
      if (controls.length > 1) {
        const labelCell = labelNode.closest('td,th');
        const cells = [...row.cells];
        const labelIndex = labelCell ? cells.indexOf(labelCell) : -1;
        const ranked = controls.map((el, index) => {
          const cell = el.closest('td,th');
          const cellIndex = cell ? cells.indexOf(cell) : -1;
          const distance = labelIndex < 0 || cellIndex < 0 ? 1000 + index : Math.abs(cellIndex - labelIndex);
          return { el, distance, index };
        }).sort((a, b) => a.distance - b.distance || a.index - b.index);
        return ranked[0].el;
      }
    }

    // بعض القوالب لا تضع النص داخل جدول؛ اصعد لأقرب حاوية فيها خانة واحدة.
    for (let parent = labelNode.parentElement, depth = 0; parent && depth < 5; parent = parent.parentElement, depth++) {
      const controls = [...parent.querySelectorAll('input,select,textarea')].filter(eligibleControl);
      if (controls.length === 1) return controls[0];
    }
    return null;
  }

  function resolveField(doc, field) {
    if (field.name) {
      const named = fieldEl(doc, field.name);
      if (named) return named;
    }

    // صفحة النظام تعرض رقم المنفذ تحت معرّف OutletNULabel؛ عند التحرير نفضّل
    // أي خانة input/select/textarea يحمل ID أو name فيها OutletNU، ثم نرجع للتسمية.
    if (field.idAliases?.length) {
      const aliases = field.idAliases.map(labelNorm);
      const matches = [...doc.querySelectorAll('input[id],input[name],select[id],select[name],textarea[id],textarea[name]')]
        .filter(eligibleControl)
        .filter(el => {
          const identity = labelNorm(`${el.id || ''} ${el.name || ''}`);
          return aliases.some(alias => alias && identity.includes(alias));
        });
      if (matches.length === 1) return matches[0];
    }

    if (!field.aliases?.length) return null;

    const candidates = [];
    for (const node of doc.querySelectorAll('td,th,label,span,b,strong,div,a')) {
      const ownText = [...node.childNodes]
        .filter(child => child.nodeType === 3)
        .map(child => child.nodeValue || '')
        .join(' ')
        .trim();
      if (!ownText) continue;
      const text = labelNorm(ownText);
      field.aliases.forEach((alias, aliasIndex) => {
        const needle = labelNorm(alias);
        if (!needle || !text.includes(needle)) return;
        const control = controlForLabel(node);
        if (control) {
          const matchScore = text === needle ? 0 : text.startsWith(needle) ? 1 : 2;
          candidates.push({ control, score: matchScore * 100 + aliasIndex });
        }
      });
    }
    candidates.sort((a, b) => a.score - b.score);
    return candidates[0]?.control || null;
  }

  function resolveFieldControls(doc, field) {
    const controls = [];
    const primary = resolveField(doc, field);
    if (primary) controls.push(primary);
    for (const name of field.mirrorNames || []) {
      const mirror = fieldEl(doc, name);
      if (mirror && eligibleControl(mirror) && !controls.includes(mirror)) controls.push(mirror);
    }
    return controls;
  }

  function readFieldValue(el) {
    if (el.tagName === 'SELECT') {
      const selected = el.options[el.selectedIndex];
      return selected ? selected.textContent.trim() : el.value;
    }
    return el.value;
  }

  function writeFieldValue(el, value, field) {
    const wanted = String(value ?? '').trim();
    if (el.tagName === 'SELECT') {
      const option = [...el.options].find(opt =>
        labelNorm(opt.textContent) === labelNorm(wanted) ||
        norm(opt.textContent) === norm(wanted) || norm(opt.value) === norm(wanted));
      if (!option) {
        throw new Error(`الخانة «${field.label}» لا تحتوي الخيار «${wanted}»`);
      }
      el.value = option.value;
    } else {
      el.value = toLatin(wanted);
    }
    // نبّه أي معالجات تغيير في نموذج WebForms قبل تنفيذ postback.
    const EventCtor = el.ownerDocument?.defaultView?.Event || Event;
    el.dispatchEvent(new EventCtor('input', { bubbles: true }));
    el.dispatchEvent(new EventCtor('change', { bubbles: true }));
  }

  // رقم المستند الظاهر — يعمل في وضع المشاهدة (نص) ووضع التعديل (خانة)
  function docNoShown(doc) {
    const el = doc.querySelector('[id*="FormView1"][id*="NuDocument"]');
    if (!el) return null;
    const t = (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') ? el.value : el.textContent;
    return toLatin(t).replace(/[^\d]/g, '');
  }

  /* ================= 3) الإطار المخفي ================= */
  let frame = null, frameShown = false;

  function styleFrame() {
    if (!frame) return;
    frame.style.cssText = frameShown
      ? 'position:fixed;right:10px;top:10px;width:55vw;height:85vh;border:3px solid #e0a800;background:#fff;z-index:2147483646'
      : 'position:fixed;left:-12000px;top:0;width:1200px;height:900px;border:0;visibility:hidden';
  }
  function getFrame() {
    if (frame && frame.isConnected) return frame;
    frame = document.createElement('iframe');
    frame.name = FRAME_NAME;
    styleFrame();
    document.body.appendChild(frame);
    return frame;
  }
  function frameDoc() {
    try { return frame && frame.contentDocument; } catch { return null; }
  }

  // يمرر أمر النقر إلى MAIN world داخل الإطار كي تعمل دوال ASP.NET مثل __doPostBack.
  function invokeFrameCommand(doc, command) {
    const root = doc && doc.documentElement;
    if (!root || root.getAttribute('data-tasswiya-main-hook') !== 'ready') return false;
    try {
      root.setAttribute('data-tasswiya-command', JSON.stringify(command));
      const event = doc.createEvent('Event');
      event.initEvent('tasswiya-frame-command', false, false);
      doc.dispatchEvent(event);
      const handled = !root.hasAttribute('data-tasswiya-command');
      if (!handled) root.removeAttribute('data-tasswiya-command');
      return handled;
    } catch {
      try { root.removeAttribute('data-tasswiya-command'); } catch { /* تجاهل */ }
      return false;
    }
  }

  function waitLoad(trigger) {
    const f = getFrame();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        f.removeEventListener('load', onLoad);
        reject(new Error('النظام لم يستجب خلال 45 ثانية — قد تكون هناك رسالة تحقق في الصفحة. اضغط 👁 لرؤيتها'));
      }, TIMEOUT);
      function onLoad() {
        let doc = null;
        try { doc = f.contentDocument; } catch { doc = null; }
        if (doc && doc.location && doc.location.href === 'about:blank') return;
        clearTimeout(timer);
        f.removeEventListener('load', onLoad);
        if (!doc || !doc.documentElement) {
          return reject(new Error('تعذّر الوصول لصفحة النظام داخل الإطار (قد يمنع النظام التضمين X-Frame-Options)'));
        }
        setTimeout(() => resolve(doc), 80);
      }
      f.addEventListener('load', onLoad);
      try { trigger(f); }
      catch (e) { clearTimeout(timer); f.removeEventListener('load', onLoad); reject(e); }
    });
  }

  // ينتظر التحميل الكامل أو تغيّر وضع الصفحة (يدعم أيضاً تحديثات ASP.NET الجزئية/AJAX).
  function waitAction(doc, trigger, isDone) {
    const f = getFrame();
    return new Promise((resolve, reject) => {
      let settled = false, timer = null, poll = null, observer = null;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        if (poll) clearInterval(poll);
        if (observer) observer.disconnect();
        f.removeEventListener('load', inspect);
      };
      const finish = (result, error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) reject(error);
        else setTimeout(() => resolve(result), 80);
      };
      const inspect = () => {
        let current = null;
        try { current = frameDoc(); } catch { current = null; }
        if (!current || !current.documentElement) return;
        try { if (current.location.href === 'about:blank') return; } catch { return; }
        if (current !== doc && current.readyState === 'complete') return finish(current);
        if (typeof isDone === 'function') {
          try { if (isDone(current)) return finish(current); } catch { /* جرّب بعد التغيير التالي */ }
        }
      };

      f.addEventListener('load', inspect);
      const MutationObserverCtor = doc.defaultView?.MutationObserver || window.MutationObserver;
      if (MutationObserverCtor && doc.documentElement) {
        try {
          observer = new MutationObserverCtor(inspect);
          observer.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
        } catch { observer = null; }
      }
      poll = setInterval(inspect, 100);
      timer = setTimeout(() => finish(null, new Error('النظام لم يستجب خلال 45 ثانية — قد تكون هناك رسالة تحقق في الصفحة. اضغط 👁 لرؤيتها')), TIMEOUT);
      try { trigger(); setTimeout(inspect, 0); }
      catch (e) { finish(null, e); }
    });
  }

  function navigate(f, url) {
    if (!f.getAttribute('src')) f.src = url;
    else f.contentWindow.location.replace(url);
  }

  function serverError(doc) {
    const title = doc.title || '';
    const html = doc.documentElement.innerHTML;
    if (/Runtime Error|Server Error/i.test(title) || /Server Error in '/i.test(html)) {
      const h = doc.querySelector('h2 i') || doc.querySelector('h2');
      return ((h && h.textContent) || title).trim().slice(0, 300);
    }
    return null;
  }

  function checkPage(doc) {
    const err = serverError(doc);
    if (err) throw new Error('خطأ من الخادم: ' + err);
    if (!fieldEl(doc, SYS.docNo)) {
      throw new Error(`الصفحة التي ظهرت ليست صفحة البحث (${doc.location.pathname}) — ربما انتهت الجلسة، سجّل الدخول مجدداً`);
    }
    return doc;
  }

  function frameAlerts(doc) {
    try { return JSON.parse(doc.documentElement.getAttribute('data-tasswiya-alerts') || '[]'); }
    catch { return []; }
  }

  function pageMessages(doc) {
    const out = [];
    doc.querySelectorAll('span[id]').forEach(s => {
      if (/FormView1/i.test(s.id)) return;
      const t = s.textContent.trim();
      if (t && t.length < 300) out.push(t);
    });
    out.push(...frameAlerts(doc));
    return [...new Set(out)];
  }

  function isEditMode(doc) {
    // وجود خانات القياس وحده لا يكفي؛ بعض قوالب العرض تُبقيها ظاهرة وهي غير قابلة للتحرير.
    if (findAction(doc, UPDATE_ID, UPDATE_TXT)) return true;
    if (findAction(doc, EDIT_ID, EDIT_TXT)) return false;
    const primary = fieldEl(doc, FIELDS[0].name);
    return Boolean(primary && !primary.disabled && !primary.readOnly);
  }

  function pageMode(doc) {
    if (isEditMode(doc)) return 'تعديل';
    if (findAction(doc, EDIT_ID, EDIT_TXT)) return 'مشاهدة';
    return 'لا يوجد مستند';
  }

  function describe(doc) {
    const parts = [
      `وضع الصفحة=${pageMode(doc)}`,
      `رقم البحث=[${val(doc, SYS.docNo) ?? '—'}]`,
      `السنة=[${val(doc, SYS.year) ?? '—'}]`,
      `رقم المستند الظاهر=[${docNoShown(doc) ?? '—'}]`
    ];
    const m = pageMessages(doc);
    if (m.length) parts.push('رسالة النظام: ' + m.join(' | '));
    return parts.join(' ، ');
  }

  function parsePostBack(js) {
    if (!js) return null;
    let m = js.match(/__doPostBack\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]*)['"]/);
    if (m) return { target: m[1], arg: m[2] };
    m = js.match(/WebForm_PostBackOptions\(\s*["']([^"']+)["']\s*,\s*["']([^"']*)["']/);
    if (m) return { target: m[1], arg: m[2] };
    return null;
  }

  function findAction(doc, idRe, textRe) {
    const cands = [];
    for (const a of doc.querySelectorAll('a,[role="button"]')) {
      const pb = parsePostBack(a.getAttribute('href')) || parsePostBack(a.getAttribute('onclick'));
      const id = pb?.target || a.id || a.getAttribute('name') || '';
      const text = (a.textContent || a.getAttribute('aria-label') || a.title || '').trim();
      if (pb) {
        cands.push({ type: 'event', el: a, target: pb.target, arg: pb.arg, id, text });
      } else if (idRe.test(id) || textRe.test(text)) {
        // بعض نسخ الصفحة تنفذ الحدث من onclick دون __doPostBack ظاهر في الخاصية.
        cands.push({ type: 'click', el: a, id: id || a.getAttribute('href') || 'link', text });
      }
    }
    for (const b of doc.querySelectorAll('input[type=submit],input[type=image],input[type=button],button')) {
      const id = b.name || b.id || '';
      if (id === SYS.searchBtn || b.name === SYS.searchBtn) continue;
      const text = (b.value || b.textContent || b.alt || b.title || '').trim();
      if (!id && !text) continue;
      cands.push({ type: 'click', el: b, id, text });
    }
    const ok = cands.filter(c => !BAD.test(c.id) && !BAD.test(c.text));
    return ok.find(c => idRe.test(c.id)) || ok.find(c => textRe.test(c.text)) || null;
  }

  async function fire(doc, action, isDone) {
    if (DANGER.test(action.id) || DANGER.test(action.text)) {
      throw new Error(`أُوقفت العملية للحماية: محاولة نقر زر حذف (${action.id})`);
    }
    const res = await waitAction(doc, () => {
      // نفّذ postback داخل JavaScript الأصلي للصفحة؛ محتوى الإضافة يعمل في عالم معزول.
      if (action.type === 'event' && action.target && invokeFrameCommand(doc, {
        type: 'postback', target: action.target, arg: action.arg || ''
      })) return;
      if (action.type === 'click' && action.el?.id && invokeFrameCommand(doc, {
        type: 'click', id: action.el.id
      })) return;
      // احتياط عند غياب الجسر: نقر DOM المعتاد.
      if (action.el && typeof action.el.click === 'function') {
        action.el.click();
        return;
      }
      // احتياط أخير إذا كان رابط postback لا يوفّر click().
      if (action.type === 'event') {
        const form = action.el?.closest('form') || doc.forms[0];
        if (!form) throw new Error('لم يُعثر على نموذج الصفحة لتنفيذ postback');
        const setHidden = (n, v) => {
          let h = doc.getElementsByName(n)[0];
          if (!h) { h = doc.createElement('input'); h.type = 'hidden'; h.name = n; form.appendChild(h); }
          h.value = v;
        };
        setHidden('__EVENTTARGET', action.target);
        setHidden('__EVENTARGUMENT', action.arg || '');
        doc.defaultView.HTMLFormElement.prototype.submit.call(form);
        return;
      }
      throw new Error('عنصر الإجراء غير قابل للنقر');
    }, isDone);
    return checkPage(res);
  }

  /* ================= 4) العمليات على النظام ================= */
  // بحث: يقبل وضع المشاهدة (نصوص) أو وضع التعديل (خانات)
  async function searchDoc(no, year) {
    let doc = checkPage(await waitLoad(f => navigate(f, PAGE_URL)));
    const btn = fieldEl(doc, SYS.searchBtn);
    if (!btn) throw new Error('زر «بحث» غير موجود في الصفحة');
    fieldEl(doc, SYS.docNo).value = no;
    const y = fieldEl(doc, SYS.year);
    if (y) y.value = year;
    doc = checkPage(await waitLoad(() => btn.click()));

    const mode = pageMode(doc);
    if (mode === 'لا يوجد مستند') {
      throw new Error(`المستند ${no}/${year} لم يظهر بعد البحث — ${describe(doc)}`);
    }
    const shown = docNoShown(doc);
    if (shown && norm(shown) !== norm(no)) {
      throw new Error(`النظام أعاد مستنداً مختلفاً (${shown}) بدل ${no}`);
    }
    return doc;
  }

  // فتح وضع التعديل بالنقر الفعلي على رابط «تعديل»؛ لا نعتمد على وجود الخانات فقط.
  async function ensureEditMode(doc) {
    if (isEditMode(doc)) return doc;
    const edit = findAction(doc, EDIT_ID, EDIT_TXT);
    if (!edit) throw new Error('لا يوجد رابط أو زر «تعديل» في صفحة المستند — ' + describe(doc));
    const bridge = doc.documentElement?.getAttribute('data-tasswiya-main-hook') === 'ready' ? 'جسر الصفحة جاهز' : 'جسر الصفحة غير جاهز';
    log(`📖 وضع المشاهدة ← فتح «${edit.text || 'تعديل'}» (${edit.target || edit.id || 'رابط'}) — ${bridge}…`);
    const d2 = await fire(doc, edit, isEditMode);
    if (!isEditMode(d2)) {
      throw new Error('تم النقر على «تعديل» لكن الصفحة بقيت في وضع المشاهدة — ' + describe(d2));
    }
    return d2;
  }

  async function readDoc(no, year) {
    const doc = await ensureEditMode(await searchDoc(no, year));
    const got = val(doc, SYS.docInForm);
    if (got !== null && norm(got) !== norm(no)) {
      throw new Error(`بعد فتح التعديل ظهر مستند مختلف (${got}) بدل ${no}`);
    }
    const values = {};
    for (const f of FIELDS) {
      const controls = resolveFieldControls(doc, f);
      if (!controls.length) throw new Error('الخانة غير موجودة في الصفحة: ' + f.label);
      values[f.key] = readFieldValue(controls[0]);
      if (f.mirrorNames?.length && controls.length > 1) {
        const mirrorValues = controls.map(readFieldValue);
        if (mirrorValues.some(v => norm(v) !== norm(values[f.key]))) {
          log(`⚠️ حقلا ${f.label} غير متطابقين في صفحة النظام: ${mirrorValues.join(' / ')}`, 'warn');
        }
      }
    }
    return {
      doc, values,
      meta: { car: val(doc, SYS.car) || '', driver: val(doc, SYS.driver) || '',
              type: val(doc, SYS.docType) || '', date: val(doc, SYS.date) || '' }
    };
  }

  async function updateDoc(no, year, values) {
    const { doc } = await readDoc(no, year);
    const action = findAction(doc, UPDATE_ID, UPDATE_TXT);
    if (!action) throw new Error('لم يُعثر على زر «تحديث» في صفحة المستند');
    for (const f of FIELDS) {
      if (!(f.key in values)) continue;
      const controls = resolveFieldControls(doc, f);
      if (!controls.length) throw new Error(`الخانة غير موجودة في الصفحة: ${f.label}`);
      for (const el of controls) {
        if (el.disabled) throw new Error(`الخانة «${f.label}» (${el.id || el.name}) مقفلة في النظام ولا يمكن تعديلها`);
        writeFieldValue(el, values[f.key], f);
      }
    }
    const res = await fire(doc, action);
    const msgs = pageMessages(res);

    const check = await readDoc(no, year);   // تحقق: إعادة قراءة من النظام
    const badSet = new Set(FIELDS.filter(f => f.key in values && norm(check.values[f.key]) !== norm(values[f.key])));
    for (const f of FIELDS.filter(f => f.key in values && f.mirrorNames?.length)) {
      const controls = resolveFieldControls(check.doc, f);
      if (controls.some(el => norm(readFieldValue(el)) !== norm(values[f.key]))) badSet.add(f);
    }
    const bad = [...badSet];
    if (bad.length) {
      const details = bad.map(f => {
        const controls = resolveFieldControls(check.doc, f);
        const actual = controls.map(el => `${el.id || el.name}=[${readFieldValue(el)}]`).join(' / ')
          || `[${check.values[f.key] ?? ''}]`;
        return `${f.label}: أُرسل [${values[f.key] ?? ''}]، وأعاد النظام ${actual}`;
      }).join(' | ');
      throw new Error(`النظام لم يحفظ القيم التالية: ${details}` +
        (msgs.length ? ' — رسالة النظام: ' + msgs.join(' | ') : '') +
        ' — افحص المستند في النظام يدوياً؛ قد تكون خانات أخرى حُفظت بالفعل');
    }
    return { values: check.values, msgs };
  }

  /* ================= 5) سجل التدقيق ================= */
  function audit(rec) {
    try {
      const a = JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
      a.push({ t: new Date().toLocaleString('en-GB'), ...rec });
      localStorage.setItem(LOG_KEY, JSON.stringify(a.slice(-1000)));
    } catch { /* تجاهل */ }
  }

  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement('a');
    link.href = url; link.download = name;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  function exportLog() {
    const a = JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
    if (!a.length) return log('السجل فارغ', 'warn');
    const rows = [['الوقت', 'العملية', 'المستند', 'السنة', 'الخانة', 'قبل', 'بعد', 'النتيجة']];
    for (const r of a) {
      const changed = FIELDS.filter(f => norm(r.before?.[f.key]) !== norm(r.after?.[f.key]));
      if (!changed.length) rows.push([r.t, r.action, r.no, r.year, '', '', '', r.result]);
      for (const f of changed) rows.push([r.t, r.action, r.no, r.year, f.label, r.before?.[f.key] ?? '', r.after?.[f.key] ?? '', r.result]);
    }
    const csv = '\uFEFF' + rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    download(`tasswiya-log-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
    log('📤 تم تصدير السجل', 'ok');
  }

  /* ================= 6) الواجهة ================= */
  const CSS = `
    *{box-sizing:border-box;font-family:Tahoma,Arial,sans-serif;font-size:13px}
    #fab{position:fixed;left:18px;bottom:18px;width:52px;height:52px;border-radius:50%;border:none;
         background:#1f4e79;color:#fff;font-size:24px;cursor:pointer;box-shadow:0 3px 10px rgba(0,0,0,.35);z-index:2147483647}
    #panel{position:fixed;left:18px;bottom:80px;width:min(920px,96vw);max-height:86vh;overflow:auto;background:#f7f9fc;
           border:1px solid #9fb3c8;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.35);direction:rtl;color:#1b2733;z-index:2147483647}
    #panel[hidden]{display:none}
    .hdr{display:flex;align-items:center;gap:10px;padding:8px 12px;background:#1f4e79;color:#fff;border-radius:10px 10px 0 0;position:sticky;top:0;z-index:1}
    .hdr b{font-size:15px;white-space:nowrap}
    #status{flex:1;font-size:12px;opacity:.9;color:#cfe6ff;text-align:center;
            overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .credit{flex:0 0 auto;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.4);
            border-radius:5px;padding:2px 10px;font-size:12px;font-weight:bold;
            color:#ffe9a8;white-space:nowrap}
    .hdr button{background:none;border:none;color:#fff;font-size:16px;cursor:pointer}
    .grid{display:grid;grid-template-columns:1fr 190px 1fr;gap:10px;padding:10px}
    .card{background:#fff;border:1px solid #c9d6e3;border-radius:8px;padding:8px}
    .ct{font-weight:bold;margin-bottom:6px;display:flex;justify-content:space-between}
    .badge{color:#1a7f37}
    .row{display:flex;gap:4px;margin-bottom:6px} .row input{flex:1;min-width:0} .row .yr{flex:0 0 64px}
    input,select{padding:4px 6px;border:1px solid #b7c4d1;border-radius:4px;background:#fff;color:#000}
    input:disabled,select:disabled{background:#eef2f6;color:#777}
    .info{font-size:12px;color:#555;margin-bottom:6px;min-height:16px}
    table{width:100%;border-collapse:collapse} td{padding:2px 3px;border-bottom:1px solid #eef2f6}
    td:first-child{white-space:nowrap;width:42%}
    td input,td select{width:100%;text-align:center}
    td input{direction:ltr} td select{direction:rtl}
    td input.chg,td select.chg{background:#fff4c2;border-color:#e0a800}
    button{cursor:pointer;border:1px solid #9fb3c8;background:#e8eef5;border-radius:5px;padding:6px 8px;color:#1b2733}
    button:hover:not(:disabled){background:#d6e2ef} button:disabled{opacity:.5;cursor:not-allowed}
    .mid{display:flex;flex-direction:column;gap:6px;justify-content:center}
    .mid .main{background:#1f4e79;color:#fff;font-weight:bold;padding:12px 6px}
    .mid hr{width:100%;border:none;border-top:1px solid #c9d6e3}
    .card>button{width:100%;margin-top:6px}
    .opts{padding:0 12px 6px}
    #log{margin:0 10px 10px;background:#0f1720;color:#d8e1ea;border-radius:6px;padding:6px 8px;height:150px;overflow:auto;font-size:12px;user-select:text}
    #log .ok{color:#7ee787} #log .err{color:#ff7b72} #log .warn{color:#f2cc60}
    @media (max-width:760px){.grid{grid-template-columns:1fr}}
  `;

  const fieldControlHTML = (side, field) => {
    const attrs = `data-side="${side}" data-key="${field.key}" disabled`;
    if (field.options?.length) {
      return `<select ${attrs}><option value="">—</option>${field.options.map(value => `<option value="${value}">${value}</option>`).join('')}</select>`;
    }
    return `<input ${attrs}>`;
  };

  const cardHTML = side => `
    <div class="card">
      <div class="ct">المستند (${SIDE_AR[side]}) <span class="badge" id="badge${side}"></span></div>
      <div class="row">
        <input id="no${side}" placeholder="رقم المستند" inputmode="numeric">
        <input id="yr${side}" class="yr" placeholder="السنة" inputmode="numeric">
        <button data-act="read" data-side="${side}">📥 قراءة</button>
      </div>
      <div class="info" id="info${side}">—</div>
      <table>${FIELDS.map(f => `<tr><td>${f.label}</td><td>${fieldControlHTML(side, f)}</td></tr>`).join('')}</table>
      <button data-act="save" data-side="${side}">💾 حفظ (${SIDE_AR[side]}) في النظام</button>
    </div>`;

  const host = document.createElement('div');
  host.style.cssText = 'all:initial';
  (document.body || document.documentElement).appendChild(host);
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>${CSS}</style>
    <button id="fab" title="تبديل الاستماره (Alt+T)">⚖️</button>
    <div id="panel" hidden>
      <div class="hdr">
        <b>⚖️ تبديل الاستماره v3.8</b>
        <span id="status"></span>
        <span class="credit">إعداد م. مسلم عقيل</span>
        <button id="close" title="إغلاق">✕</button>
      </div>
      <div class="grid">
        ${cardHTML('A')}
        <div class="mid">
          <button class="main" data-act="swap">⇄ تبديل القراءات</button>
          <button data-act="undo">↩️ تراجع (في اللوحة)</button>
          <button data-act="saveBoth">💾 تحديث المستندين</button>
          <button data-act="restore">♻️ استرجاع الأصل في النظام</button>
          <hr>
          <button data-act="diag">🔍 تشخيص (بلا كتابة)</button>
          <button data-act="frame">👁 إظهار الصفحة الخلفية</button>
          <button data-act="html">💾 حفظ الصفحة الخلفية</button>
          <button data-act="export">📤 تصدير السجل</button>
          <button data-act="reload">🔄 تحديث الصفحة</button>
        </div>
        ${cardHTML('B')}
      </div>
      <div class="opts"><label><input type="checkbox" id="auto"> تنفيذ التحديث في النظام بعد التبديل مباشرة (مع نافذة تأكيد)</label></div>
      <div id="log"></div>
    </div>`;

  const $ = s => root.querySelector(s);
  const $$ = s => [...root.querySelectorAll(s)];
  const cell = (side, key) => root.querySelector(`[data-side="${side}"][data-key="${key}"]`);

  const blank = () => ({ loaded: false, no: '', year: '', original: null, system: null });
  const S = { A: blank(), B: blank() };
  let undoState = null, busy = false;

  function log(msg, type = '') {
    const d = document.createElement('div');
    d.className = type;
    d.textContent = `[${new Date().toLocaleTimeString('en-GB')}] ${msg}`;
    $('#log').appendChild(d);
    $('#log').scrollTop = $('#log').scrollHeight;
  }
  const status = t => { $('#status').textContent = t; };
  const setBusy = on => $$('button[data-act]').forEach(b => { if (b.dataset.act !== 'frame') b.disabled = on; });

  async function run(title, fn) {
    if (busy) return;
    busy = true; setBusy(true); status(title + '…');
    try { await fn(); }
    catch (err) { log('❌ ' + title + ': ' + err.message, 'err'); console.error('[تبديل الاستماره]', err); }
    finally { busy = false; setBusy(false); status(''); }
  }

  function getInputs(side) {
    const o = {};
    for (const f of FIELDS) o[f.key] = toLatin(cell(side, f.key).value).trim();
    return o;
  }
  function markChanges(side) {
    const sys = S[side].system || {};
    for (const f of FIELDS) {
      const inp = cell(side, f.key);
      inp.classList.toggle('chg', S[side].loaded && norm(inp.value) !== norm(sys[f.key]));
    }
  }
  function setInputs(side, values) {
    for (const f of FIELDS) {
      const inp = cell(side, f.key);
      const wanted = String(values[f.key] ?? '').trim();
      if (inp.tagName === 'SELECT') {
        let option = [...inp.options].find(opt =>
          labelNorm(opt.textContent) === labelNorm(wanted) ||
          norm(opt.value) === norm(wanted) || norm(opt.textContent) === norm(wanted));
        // Keep unfamiliar server options visible instead of coercing a list value to a number.
        if (!option && wanted) {
          option = document.createElement('option');
          option.value = wanted;
          option.textContent = wanted;
          inp.appendChild(option);
        }
        inp.value = option ? option.value : '';
      } else {
        inp.value = wanted;
      }
      inp.disabled = false;
    }
    markChanges(side);
  }
  function diffLines(side, vals) {
    const sys = S[side].system || {};
    return FIELDS.filter(f => norm(vals[f.key]) !== norm(sys[f.key]))
      .map(f => `  • ${f.label}:  قبل [${sys[f.key] || 'فارغ'}]  ←  بعد [${vals[f.key] || 'فارغ'}]`);
  }
  function saveSession() {
    sessionStorage.setItem('tasswiya_docs', JSON.stringify({
      noA: $('#noA').value, yrA: $('#yrA').value, noB: $('#noB').value, yrB: $('#yrB').value
    }));
  }

  /* ================= 7) أزرار اللوحة ================= */
  function onRead(side) {
    const no = toLatin($('#no' + side).value).trim();
    const year = toLatin($('#yr' + side).value).trim();
    if (!/^\d+$/.test(no) || !/^\d{4}$/.test(year)) return log(`أدخل رقم مستند وسنة صحيحين في البطاقة (${SIDE_AR[side]})`, 'err');
    return run(`قراءة ${no}/${year}`, async () => {
      const r = await readDoc(no, year);
      const same = S[side].loaded && S[side].no === no && S[side].year === year;
      S[side] = { loaded: true, no, year, original: same ? S[side].original : { ...r.values }, system: { ...r.values } };
      setInputs(side, r.values);
      $('#info' + side).textContent = `${r.meta.type} | ${r.meta.date} | 🚚 ${r.meta.car} | ${r.meta.driver}`;
      $('#badge' + side).textContent = '';
      saveSession();
      log(`✔ قُرئ المستند ${no}/${year} في البطاقة (${SIDE_AR[side]})`, 'ok');
    });
  }

  function onSwap() {
    if (!S.A.loaded || !S.B.loaded) return log('اقرأ المستندين أولاً', 'err');
    if (S.A.no === S.B.no && S.A.year === S.B.year) return log('المستندان متطابقان — اختر مستندين مختلفين', 'err');
    const a = getInputs('A'), b = getInputs('B');
    undoState = { A: a, B: b };
    setInputs('A', b);
    setInputs('B', a);
    log(`⇄ تم التبديل في اللوحة فقط (لم يُحفظ في النظام بعد) — المنفذ: (أ) [${b.portNo || 'فارغ'}]، (ب) [${a.portNo || 'فارغ'}]؛ الكثافة: (أ) [${b.specificGravity || 'فارغ'}]، (ب) [${a.specificGravity || 'فارغ'}]؛ نوع المنتوج: (أ) [${b.productType || 'فارغ'}]، (ب) [${a.productType || 'فارغ'}]`, 'warn');
    if ($('#auto').checked) onSaveBoth();
  }

  function onUndo() {
    if (!undoState) return log('لا يوجد تبديل للتراجع عنه', 'warn');
    setInputs('A', undoState.A);
    setInputs('B', undoState.B);
    undoState = null;
    log('↩️ أُعيدت قيم اللوحة لما قبل التبديل (النظام لم يتغير بهذا الزر)');
  }

  async function saveSide(side, vals, action) {
    const s = S[side], before = { ...s.system };
    log(`⏳ تحديث المستند ${s.no}/${s.year}…`);
    try {
      const r = await updateDoc(s.no, s.year, vals);
      s.system = { ...r.values };
      setInputs(side, r.values);
      $('#badge' + side).textContent = '✔ حُفظ';
      audit({ action, no: s.no, year: s.year, before, after: r.values, result: 'نجح' });
      log(`✔ حُفظ المستند ${s.no}/${s.year} وتم التحقق من القيم داخل النظام`, 'ok');
      if (r.msgs.length) log('رسالة النظام: ' + r.msgs.join(' | '));
    } catch (e) {
      audit({ action, no: s.no, year: s.year, before, after: vals, result: 'فشل: ' + e.message });
      $('#badge' + side).textContent = '✖ لم يُحفظ';
      throw e;
    }
  }

  function onSave(side) {
    if (!S[side].loaded) return log(`اقرأ المستند (${SIDE_AR[side]}) أولاً`, 'err');
    const vals = getInputs(side);
    const d = diffLines(side, vals);
    if (!d.length) return log(`لا تغييرات على المستند (${SIDE_AR[side]})`, 'warn');
    if (!confirm(`تحديث المستند ${S[side].no}/${S[side].year} في النظام:\n\n${d.join('\n')}\n\nمتابعة؟`)) return;
    return run(`حفظ (${SIDE_AR[side]})`, () => saveSide(side, vals, 'تحديث'));
  }

  function onSaveBoth() {
    if (!S.A.loaded || !S.B.loaded) return log('اقرأ المستندين أولاً', 'err');
    const va = getInputs('A'), vb = getInputs('B');
    const da = diffLines('A', va), db = diffLines('B', vb);
    if (!da.length && !db.length) return log('لا تغييرات للحفظ', 'warn');
    const txt = [
      db.length ? `المستند (ب) ${S.B.no}/${S.B.year}:\n${db.join('\n')}` : '',
      da.length ? `المستند (أ) ${S.A.no}/${S.A.year}:\n${da.join('\n')}` : ''
    ].filter(Boolean).join('\n\n');
    if (!confirm(`سيتم تحديث النظام بالقيم التالية:\n\n${txt}\n\nمتابعة؟`)) return;
    return run('تحديث المستندين', async () => {
      if (db.length) await saveSide('B', vb, 'تبديل');
      try {
        if (da.length) await saveSide('A', va, 'تبديل');
      } catch (e) {
        if (db.length) log('⚠️ حُفظ (ب) ولم يُحفظ (أ) — أعد المحاولة أو استخدم «♻️ استرجاع الأصل»', 'warn');
        throw e;
      }
    });
  }

  function onRestore() {
    const sides = ['A', 'B'].filter(s => S[s].loaded &&
      FIELDS.some(f => norm(S[s].original[f.key]) !== norm(S[s].system[f.key])));
    if (!sides.length) return log('القيم في النظام مطابقة للأصل — لا شيء للاسترجاع', 'warn');
    const txt = sides.map(s => `(${SIDE_AR[s]}) ${S[s].no}/${S[s].year}:\n` + diffLines(s, S[s].original).join('\n')).join('\n\n');
    if (!confirm(`استرجاع القيم الأصلية (كما قُرئت أول مرة) في النظام:\n\n${txt}\n\nمتابعة؟`)) return;
    return run('استرجاع الأصل', async () => {
      for (const s of sides) await saveSide(s, { ...S[s].original }, 'استرجاع');
    });
  }

  function onDiag() {
    const no = toLatin($('#noA').value).trim(), year = toLatin($('#yrA').value).trim();
    if (!no || !year) return log('اكتب رقم مستند وسنة في البطاقة (أ) للتشخيص', 'err');
    return run('تشخيص', async () => {
      log(`1) البحث عن ${no}/${year}…`);
      const found = await searchDoc(no, year);
      log(`✔ نتيجة البحث: ${describe(found)}`, 'ok');
      log('2) فتح وضع التعديل…');
      const doc = await ensureEditMode(found);
      log(`✔ وضع التعديل مفتوح — رقم المستند في الخانة: ${val(doc, SYS.docInForm)}`, 'ok');
      const missing = FIELDS.filter(f => !resolveField(doc, f)).map(f => f.label);
      const locked = FIELDS.filter(f => resolveField(doc, f)?.disabled).map(f => f.label);
      log(`3) الخانات: ${FIELDS.length - missing.length}/${FIELDS.length}` + (missing.length ? ' — مفقود: ' + missing.join('، ') : ' ✔'),
          missing.length ? 'err' : 'ok');
      if (locked.length) log('⚠️ خانات مقفلة في النظام: ' + locked.join('، '), 'warn');
      for (const key of ['portNo', 'specificGravity', 'productType']) {
        const field = FIELDS.find(f => f.key === key);
        const controls = field ? resolveFieldControls(doc, field) : [];
        if (!controls.length) {
          log(`4) ${field?.label || key}: لم يُعثر على خانة تحريره ❌`, 'err');
          continue;
        }
        const detail = controls.map(control => {
          const locator = control.id || control.name || control.tagName;
          const type = control.tagName === 'INPUT' ? control.type : control.tagName;
          const options = control.tagName === 'SELECT'
            ? `; الخيارات=${[...control.options].map(opt => `${opt.value}:${opt.textContent.trim()}`).join(' / ')}`
            : '';
          return `[${readFieldValue(control)}] ${locator} (${type}; readonly=${Boolean(control.readOnly)}; disabled=${Boolean(control.disabled)}${options})`;
        }).join(' || ');
        log(`4) ${field.label}: ${detail}`, 'ok');
      }
      const act = findAction(doc, UPDATE_ID, UPDATE_TXT);
      log(act ? `5) زر التحديث: ${act.id} [${act.text}] ✔` : '5) زر التحديث غير موجود ❌', act ? 'ok' : 'err');
      log('انتهى التشخيص — لم يُكتب أي شيء في النظام (لم يُضغط «تحديث»)', 'ok');
    });
  }

  function onToggleFrame() {
    getFrame();
    frameShown = !frameShown;
    styleFrame();
    $$('button[data-act="frame"]').forEach(b => { b.textContent = frameShown ? '🙈 إخفاء الصفحة الخلفية' : '👁 إظهار الصفحة الخلفية'; });
  }

  function onSaveHtml() {
    const d = frameDoc();
    if (!d || !d.documentElement || d.location.href === 'about:blank') return log('الصفحة الخلفية فارغة — نفّذ «قراءة» أو «تشخيص» أولاً', 'warn');
    download(`tasswiya-page-${Date.now()}.html`, '<!doctype html>\n' + d.documentElement.outerHTML, 'text/html;charset=utf-8');
    log('💾 حُفظت الصفحة الخلفية كملف HTML', 'ok');
  }

  function onReload() {
    sessionStorage.setItem('tasswiya_open', '1');
    location.href = PAGE_URL;
  }

  function toggle(force) {
    const p = $('#panel');
    const show = force ?? p.hidden;
    p.hidden = !show;
    sessionStorage.setItem('tasswiya_open', show ? '1' : '');
    if (show) $('#noA').focus();
  }

  /* ================= 8) الأحداث ================= */
  root.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.id === 'fab') return toggle();
    if (b.id === 'close') return toggle(false);
    const side = b.dataset.side;
    const map = {
      read: () => onRead(side), save: () => onSave(side), swap: onSwap, undo: onUndo,
      saveBoth: onSaveBoth, restore: onRestore, diag: onDiag, frame: onToggleFrame,
      html: onSaveHtml, export: exportLog, reload: onReload
    };
    map[b.dataset.act]?.();
  });

  root.addEventListener('input', e => {
    const side = e.target.dataset && e.target.dataset.side;
    if (side && e.target.dataset.key) markChanges(side);
    if (/^(no|yr)[AB]$/.test(e.target.id)) saveSession();
  });

  root.addEventListener('keydown', e => {
    if (e.key === 'Enter' && /^(no|yr)[AB]$/.test(e.target.id)) onRead(e.target.id.slice(-1));
    e.stopPropagation();
  });

  window.addEventListener('keydown', e => {
    if (e.altKey && !e.ctrlKey && !e.shiftKey && e.code === 'KeyT') { e.preventDefault(); toggle(); }
  }, true);

  chrome.runtime.onMessage.addListener(m => { if (m && m.type === 'tasswiya-toggle') toggle(); });

  /* ================= 9) البدء ================= */
  const year = String(new Date().getFullYear());
  const saved = JSON.parse(sessionStorage.getItem('tasswiya_docs') || '{}');
  $('#noA').value = saved.noA || '';
  $('#yrA').value = saved.yrA || year;
  $('#noB').value = saved.noB || '';
  $('#yrB').value = saved.yrB || year;
  if (sessionStorage.getItem('tasswiya_open') === '1') toggle(true);
  log('جاهز — تبديل الاستماره v3.8 (يفتح «تعديل» تلقائياً) — إعداد م. مسلم عقيل', 'ok');
})();
