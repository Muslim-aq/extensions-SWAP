chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'tasswiya-toggle' });
  } catch {
    // الصفحة ليست صفحة النظام، أو لم تُحدَّث (F5) بعد تثبيت الإضافة
  }
});