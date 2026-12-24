const toggle = document.querySelector('input');
const error = document.querySelector('[role=alert]');
const permission = { permissions: ['tabGroups'] };
const message = chrome.i18n.getMessage;
document.documentElement.lang = message('@@ui_locale').replace('_', '-');
document.documentElement.dir = message('@@bidi_dir');
document.querySelector('#label').textContent = message('groupLabel');
document.querySelector('#details').textContent = message('groupDetails');

async function refresh() {
  try {
    toggle.checked = await chrome.permissions.contains(permission);
    toggle.disabled = false;
  } catch {
    error.textContent = message('groupError');
  }
}

toggle.addEventListener('change', async () => {
  toggle.disabled = true;
  error.textContent = '';
  try {
    if (toggle.checked) await chrome.permissions.request(permission);
    else await chrome.permissions.remove(permission);
  } catch {
    error.textContent = message('groupError');
  }
  await refresh();
  toggle.focus();
});

chrome.permissions.onAdded.addListener(refresh);
chrome.permissions.onRemoved.addListener(refresh);
void refresh();
