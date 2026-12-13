(() => {
  if (window === window.top || window.name !== 'tasswiya-frame') return;
  const COMMAND_EVENT = 'tasswiya-frame-command';
  const COMMAND_ATTR = 'data-tasswiya-command';
  const READY_ATTR = 'data-tasswiya-main-hook';

  const push = (t) => {
    try {
      const d = document.documentElement;
      const a = JSON.parse(d.getAttribute('data-tasswiya-alerts') || '[]');
      a.push(String(t ?? ''));
      d.setAttribute('data-tasswiya-alerts', JSON.stringify(a));
    } catch (e) { /* تجاهل */ }
  };

  function markReady() {
    try { document.documentElement?.setAttribute(READY_ATTR, 'ready'); } catch { /* تجاهل */ }
  }
  markReady();
  if (!document.documentElement) document.addEventListener('DOMContentLoaded', markReady, { once: true });

  document.addEventListener(COMMAND_EVENT, () => {
    const root = document.documentElement;
    if (!root) return;
    const raw = root.getAttribute(COMMAND_ATTR);
    if (!raw) return;
    root.removeAttribute(COMMAND_ATTR);

    let command;
    try { command = JSON.parse(raw); } catch { return; }

    if (command?.type === 'postback') {
      const target = String(command.target || '');
      const arg = String(command.arg || '');
      if (!/(Edit|Update|Save|تعديل|تحديث|حفظ)/i.test(target) || /(Delete|Cancel|Insert|حذف|إلغاء)/i.test(target)) {
        push('أُوقف إجراء postback غير مسموح به من الإضافة');
        return;
      }
      if (typeof window.__doPostBack === 'function') {
        window.__doPostBack(target, arg);
        return;
      }
      const form = document.forms[0];
      if (!form) { push('تعذّر العثور على نموذج الصفحة لتنفيذ postback'); return; }
      const setHidden = (name, value) => {
        let input = document.getElementsByName(name)[0];
        if (!input) {
          input = document.createElement('input');
          input.type = 'hidden';
          input.name = name;
          form.appendChild(input);
        }
        input.value = value;
      };
      setHidden('__EVENTTARGET', target);
      setHidden('__EVENTARGUMENT', arg);
      window.HTMLFormElement.prototype.submit.call(form);
      return;
    }

    if (command?.type === 'click') {
      const id = String(command.id || '');
      if (!id) return;
      const element = document.getElementById(id);
      if (!element || /(Delete|Cancel|حذف|إلغاء)/i.test(`${id} ${element.textContent || ''}`)) return;
      element.click();
    }
  }, true);

  window.alert = (m) => push(m);
  window.confirm = (m) => { push(m); return true; };
  window.prompt = () => null;
})();
