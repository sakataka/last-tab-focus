import {
  ACTIVATION_BEFORE_REMOVAL_WINDOW_MS,
  MAX_HISTORY_SIZE,
  addToWindowHistory,
  getWindowHistory,
  normalizeActivationByWindow,
  normalizePendingRestoreByWindow,
  normalizeTabMetadata,
  normalizeWindowHistory,
  moveTabInActivationByWindow,
  replaceTabInActivationByWindow,
  replaceTabInAllWindowHistories,
  replaceTabInTabIdList,
  replaceTabMetadata,
  removeTabFromActivationByWindow,
  removeTabFromAllWindowHistories,
  removeTabFromPendingRestore,
  removeTabMetadata,
  removeWindowActivation,
  removeWindowHistory,
  removeWindowTabMetadata,
  resolveCloseRestorePlan,
  resolvePendingRestoreActivation,
  setActivationRecord,
  setWindowHistory,
  upsertTabMetadata,
} from './history.mjs';

const STATE_STORAGE_KEY = 'sessionState';
// A pending restore is dropped when its activation arrives later than this,
// for example when Chrome never sends the expected automatic activation.
const RESTORE_CONFIRMATION_WINDOW_MS = 1500;
const MAX_HYDRATE_ATTEMPTS = 3;
// A click on a group header sends activation and collapse back to back.
// Use a shorter interval than for close, where a manual switch is less likely.
const COLLAPSE_WINDOW_MS = 30;

let windowHistory = {};
let tabMetadata = {};
let lastActivationByWindow = {};
let historyLoaded = false;
let historyLoadPromise = null;
let historyTaskQueue = Promise.resolve();
let pendingRestoreByWindow = {};
let hydrateAttempts = 0;
let unloaded = new Set();
let watchingLoads = false;
const transientUnloaded = new Map();
let groupsEnabled = false;

// Register synchronously on a cold start and also when the options page
// grants the permission while this worker is already running.
function listenForGroups() {
  if (!groupsEnabled && chrome.tabGroups) {
    chrome.tabGroups.onUpdated.addListener(onGroupUpdated);
    groupsEnabled = true;
  }
}

listenForGroups();
chrome.permissions.onAdded.addListener(({ permissions }) => {
  if (permissions?.includes('tabGroups')) listenForGroups();
});
chrome.permissions.onRemoved.addListener(({ permissions }) => {
  if (!permissions?.includes('tabGroups')) return;
  groupsEnabled = false;
  chrome.tabGroups?.onUpdated.removeListener(onGroupUpdated);
});

function onGroupUpdated({ id, windowId, collapsed }) {
  if (!groupsEnabled || !collapsed) return;
  const time = Date.now();
  void enqueueHistoryTask('group collapse', () => handleCollapse(id, windowId, time));
}

chrome.runtime.onStartup.addListener(() => {
  void enqueueHistoryTask('startup reset', async () => {
    await resetStateFromCurrentTabs('browser startup');
  });
});

chrome.runtime.onInstalled.addListener(() => {
  void enqueueHistoryTask('install reset', async () => {
    await resetStateFromCurrentTabs('extension install/update');
  });
});

chrome.tabs.onCreated.addListener((tab) => {
  void enqueueHistoryTask('tab creation', async () => {
    await handleTabCreated(tab);
  });
});

// On Chrome 159 a discard replaces the tab. Only watch for background
// reloads while we have sleeping tabs. Otherwise every page update (even a
// title change) could wake the worker. Hydration reconciles missed updates.
function watchLoads(enabled) {
  if (enabled === watchingLoads) return;
  if (enabled) chrome.tabs.onUpdated.addListener(onLoadChanged);
  else chrome.tabs.onUpdated.removeListener(onLoadChanged);
  watchingLoads = enabled;
}

function onLoadChanged(id, change, tab) {
  // Chrome can start loading an active neighbor before announcing activation.
  if (tab.active || (change.discarded === undefined && !change.status)) return;
  const asleep = isUnloaded(tab);
  void enqueueHistoryTask('tab load state', async () => {
    if (asleep === unloaded.has(id)) return;
    if (asleep) unloaded.add(id);
    else unloaded.delete(id);
    await persistState();
  });
}

chrome.tabs.onActivated.addListener((activeInfo) => {
  const eventTime = Date.now();

  void enqueueHistoryTask('tab activation', async () => {
    await handleTabActivated(activeInfo, eventTime);
  });
});

chrome.tabs.onAttached.addListener((tabId, attachInfo) => {
  void enqueueHistoryTask('tab attach', async () => {
    await handleTabAttached(tabId, attachInfo);
  });
});

chrome.tabs.onDetached.addListener((tabId, detachInfo) => {
  void enqueueHistoryTask('tab detach', async () => {
    await handleTabDetached(tabId, detachInfo);
  });
});

chrome.tabs.onRemoved.addListener((tabId, removeInfo) => {
  const eventTime = Date.now();

  void enqueueHistoryTask('tab removal', async () => {
    await handleTabRemoved(tabId, removeInfo, eventTime);
  });
});

chrome.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
  void enqueueHistoryTask('tab replacement', async () => {
    await handleTabReplaced(addedTabId, removedTabId);
  });
});

chrome.windows.onRemoved.addListener((windowId) => {
  void enqueueHistoryTask('window removal', async () => {
    await handleWindowRemoved(windowId);
  });
});

void enqueueHistoryTask('initial hydration', async () => {
  await ensureHistoryLoaded();
});

function enqueueHistoryTask(label, task) {
  const runTask = async () => {
    try {
      await task();
    } catch (error) {
      logError(`Unhandled error during ${label}:`, error);
    }
  };

  // Passing runTask as both the fulfillment and rejection handler ensures the
  // queue keeps moving even when a previous task throws, while still handling
  // all tasks serially (no concurrent event handlers).
  historyTaskQueue = historyTaskQueue.then(runTask, runTask);
  return historyTaskQueue;
}

async function ensureHistoryLoaded() {
  // A failed hydration leaves historyLoaded = false. Retry here instead of
  // letting the caller run on empty state, which would persist that empty
  // state over the saved history. hydrateState() gives up and falls back to an
  // empty state after MAX_HYDRATE_ATTEMPTS, so this loop always ends.
  while (!historyLoaded) {
    if (!historyLoadPromise) {
      historyLoadPromise = hydrateState();
    }

    await historyLoadPromise;
  }
}

async function hydrateState() {
  try {
    const [{ [STATE_STORAGE_KEY]: storedState }, openTabs] = await Promise.all([
      chrome.storage.session.get(STATE_STORAGE_KEY),
      chrome.tabs.query({}),
    ]);

    const normalizedState = storedState && typeof storedState === 'object' ? storedState : {};

    let nextWindowHistory = normalizeWindowHistory(normalizedState.windowHistory, MAX_HISTORY_SIZE);
    if (Object.keys(nextWindowHistory).length === 0) {
      nextWindowHistory = buildHistoryFromTabs(openTabs);
    }

    // Keep persisted entries until their Chrome event is handled. On a cold
    // service-worker start, tabs.query() may already omit the tab whose
    // onRemoved event woke the worker. Pruning here would erase the evidence
    // needed to recognize that close and choose its restore target.
    windowHistory = nextWindowHistory;
    tabMetadata = normalizeTabMetadata(normalizedState.tabMetadata);
    lastActivationByWindow = normalizeActivationByWindow(
      normalizedState.lastActivationByWindow,
    );
    pendingRestoreByWindow = normalizePendingRestoreByWindow(
      normalizedState.pendingRestoreByWindow,
    );
    unloaded = new Set(openTabs.filter(isUnloaded).map(tab => tab.id));
    // The activation that woke us may already have started a reload.
    const saved = normalizedState.unloaded;
    if (Array.isArray(saved)) {
      for (const tab of openTabs) {
        if (tab.active && saved.includes(tab.id)) unloaded.add(tab.id);
      }
    }
    historyLoaded = true;
    hydrateAttempts = 0;

    await persistState();
  } catch (error) {
    hydrateAttempts += 1;
    logError('Failed to hydrate session state:', error, 'attempt:', hydrateAttempts);

    // Leave historyLoaded = false so the next ensureHistoryLoaded() call retries,
    // up to MAX_HYDRATE_ATTEMPTS. After the cap, fall back to an empty state so
    // event handlers can still make forward progress instead of blocking forever.
    if (hydrateAttempts >= MAX_HYDRATE_ATTEMPTS) {
      windowHistory = {};
      tabMetadata = {};
      lastActivationByWindow = {};
      pendingRestoreByWindow = {};
      historyLoaded = true;
    }
  } finally {
    historyLoadPromise = null;
  }
}

async function resetStateFromCurrentTabs(reason) {
  const openTabs = await chrome.tabs.query({});

  windowHistory = buildHistoryFromTabs(openTabs);
  unloaded = new Set(openTabs.filter(isUnloaded).map(tab => tab.id));
  transientUnloaded.clear();
  tabMetadata = buildTabMetadataFromTabs(openTabs);
  lastActivationByWindow = buildActivationStateFromTabs(openTabs, windowHistory);
  pendingRestoreByWindow = {};
  historyLoaded = true;
  historyLoadPromise = null;
  hydrateAttempts = 0;

  await persistState();
}

async function persistState() {
  watchLoads(unloaded.size > 0);
  await chrome.storage.session.set({
    [STATE_STORAGE_KEY]: {
      windowHistory,
      tabMetadata,
      lastActivationByWindow,
      pendingRestoreByWindow,
      ...(unloaded.size && { unloaded: [...unloaded] }),
    },
  });
}

function buildHistoryFromTabs(tabs) {
  let nextHistory = {};

  for (const tab of tabs) {
    if (!tab.active || !isValidTabId(tab.id) || !isValidWindowId(tab.windowId)) {
      continue;
    }

    nextHistory = addToWindowHistory(nextHistory, tab.windowId, tab.id, MAX_HISTORY_SIZE);
  }

  return nextHistory;
}

function buildTabMetadataFromTabs(tabs) {
  let nextTabMetadata = {};

  for (const tab of tabs) {
    nextTabMetadata = upsertTabMetadata(nextTabMetadata, tab);
  }

  return nextTabMetadata;
}

function buildActivationStateFromTabs(tabs, currentWindowHistory) {
  const nextActivationByWindow = {};

  for (const tab of tabs) {
    if (!tab.active || !isValidTabId(tab.id) || !isValidWindowId(tab.windowId)) {
      continue;
    }

    nextActivationByWindow[String(tab.windowId)] = {
      tabId: tab.id,
      eventTime: 0,
      previousHistory: getWindowHistory(currentWindowHistory, tab.windowId),
    };
  }

  return nextActivationByWindow;
}

async function handleTabCreated(tab) {
  await ensureHistoryLoaded();

  if (isUnloaded(tab)) {
    const current = await safeGetTab(tab.id);
    if (current && isUnloaded(current)) unloaded.add(tab.id);
  }
  tabMetadata = upsertTabMetadata(tabMetadata, tab);
  await persistState();
}

async function handleTabActivated(activeInfo, eventTime) {
  await ensureHistoryLoaded();

  if (transientUnloaded.size) transientUnloaded.delete(activeInfo.windowId);
  if (unloaded.size && unloaded.delete(activeInfo.tabId)) {
    transientUnloaded.set(activeInfo.windowId, activeInfo.tabId);
  }
  const tab = await safeGetTab(activeInfo.tabId);
  if (!tab) {
    // The tab closed right after Chrome activated it, as in
    // chrome.tabs.remove([active, neighbor]). Leave a pending restore waiting:
    // Chrome activates yet another tab after this one closes.
    windowHistory = removeTabFromAllWindowHistories(windowHistory, activeInfo.tabId);
    tabMetadata = removeTabMetadata(tabMetadata, activeInfo.tabId);
    lastActivationByWindow = removeTabFromActivationByWindow(
      lastActivationByWindow,
      activeInfo.tabId,
    );
    await persistState();
    return;
  }

  tabMetadata = upsertTabMetadata(tabMetadata, tab);

  const pendingRestore = pendingRestoreByWindow[String(activeInfo.windowId)];
  const pendingResolution = resolvePendingRestoreActivation({
    windowHistory,
    lastActivationByWindow,
    windowId: activeInfo.windowId,
    activatedTabId: activeInfo.tabId,
    eventTime,
    pendingRestore: pendingRestore
      ? {
          ...pendingRestore,
          restoreWindowMs: RESTORE_CONFIRMATION_WINDOW_MS,
        }
      : null,
  });

  if (pendingResolution.action === 'transient') {
    windowHistory = pendingResolution.windowHistory;
    lastActivationByWindow = pendingResolution.lastActivationByWindow;
    pendingRestoreByWindow[String(activeInfo.windowId)] = {
      ...pendingRestore,
      awaitingChromeActivation: false,
    };
    await persistState();
    await activatePendingRestore(activeInfo.windowId, eventTime, activeInfo.tabId);
    return;
  }

  if (pendingResolution.action === 'expired' || pendingResolution.action === 'override') {
    delete pendingRestoreByWindow[String(activeInfo.windowId)];
  } else if (pendingResolution.action === 'confirmed') {
    delete pendingRestoreByWindow[String(activeInfo.windowId)];
  }

  if (pendingResolution.action !== 'normal') {
    windowHistory = pendingResolution.windowHistory;
    lastActivationByWindow = pendingResolution.lastActivationByWindow;
  }

  const previousHistory = pendingResolution.previousHistory;

  windowHistory = addToWindowHistory(
    windowHistory,
    activeInfo.windowId,
    activeInfo.tabId,
    MAX_HISTORY_SIZE,
  );
  lastActivationByWindow = setActivationRecord(lastActivationByWindow, activeInfo.windowId, {
    tabId: activeInfo.tabId,
    eventTime,
    previousHistory,
  });

  await persistState();
}

async function handleTabDetached(tabId, detachInfo) {
  await ensureHistoryLoaded();

  if (!isValidTabId(tabId) || !isValidWindowId(detachInfo.oldWindowId)) {
    return;
  }

  windowHistory = removeTabFromAllWindowHistories(windowHistory, tabId);
  lastActivationByWindow = removeTabFromActivationByWindow(lastActivationByWindow, tabId);
  delete pendingRestoreByWindow[String(detachInfo.oldWindowId)];

  // Keep tabMetadata's windowId pinned to oldWindowId until onAttached fires.
  // If handleTabRemoved races in between detach and attach, opener-based
  // restore fallback needs to resolve against the window the tab actually left.
  const normalizedTabMetadata = normalizeTabMetadata(tabMetadata);
  const existingMetadata = normalizedTabMetadata[String(tabId)];
  if (existingMetadata) {
    tabMetadata = {
      ...normalizedTabMetadata,
      [String(tabId)]: {
        ...existingMetadata,
        windowId: detachInfo.oldWindowId,
      },
    };
  }

  await persistState();
}

async function handleTabAttached(tabId, attachInfo) {
  await ensureHistoryLoaded();

  const tab = await safeGetTab(tabId);
  if (!tab) {
    removeInvalidTabs([tabId]);
    await persistState();
    return;
  }

  tabMetadata = upsertTabMetadata(tabMetadata, tab);
  lastActivationByWindow = moveTabInActivationByWindow(
    lastActivationByWindow,
    tabId,
    attachInfo.newWindowId,
  );
  delete pendingRestoreByWindow[String(attachInfo.newWindowId)];

  await persistState();
}

async function handleTabRemoved(tabId, removeInfo, eventTime) {
  await ensureHistoryLoaded();

  unloaded.delete(tabId);
  const windowKey = String(removeInfo.windowId);
  const lastActivatedTabId = lastActivationByWindow[windowKey]?.tabId;
  const restorePlan = resolveCloseRestorePlan({
    windowHistory,
    windowId: removeInfo.windowId,
    removedTabId: tabId,
    lastActivationByWindow,
    tabMetadata,
    removalTime: eventTime,
    transientActivationWindowMs: ACTIVATION_BEFORE_REMOVAL_WINDOW_MS,
  });

  windowHistory = restorePlan.windowHistory;
  tabMetadata = removeTabMetadata(tabMetadata, tabId);
  lastActivationByWindow = removeTabFromActivationByWindow(lastActivationByWindow, tabId);

  const pendingRestore = pendingRestoreByWindow[windowKey];
  if (restorePlan.removedWasMostRecent || removeInfo.isWindowClosing) {
    delete pendingRestoreByWindow[windowKey];
  } else if (pendingRestore) {
    // chrome.tabs.remove([active, neighbor]) removes the neighbor Chrome just
    // activated before the restore runs. Closing such a background tab must
    // not cancel the restore for the tab the user actually closed. If the
    // closed tab was the restore target, move to the next candidate; with no
    // candidate left, Chrome's own selection stands.
    const nextPendingRestore = removeTabFromPendingRestore(pendingRestore, tabId);
    if (nextPendingRestore) {
      pendingRestoreByWindow[windowKey] = nextPendingRestore;
    } else {
      delete pendingRestoreByWindow[windowKey];
    }
  }

  await persistState();

  if (!restorePlan.removedWasMostRecent || removeInfo.isWindowClosing) {
    return;
  }

  const nextTab = await resolveRestoreTargetTab(
    removeInfo.windowId,
    restorePlan.restoreTargetTabId,
    restorePlan.openerFallbackTabId,
  );
  if (!nextTab) {
    return;
  }

  pendingRestoreByWindow[String(removeInfo.windowId)] = {
    targetTabId: nextTab.id,
    openerFallbackTabId: restorePlan.openerFallbackTabId,
    removalTime: eventTime,
    historyAfterClose: getWindowHistory(windowHistory, removeInfo.windowId),
    // When Chrome's activation arrived before onRemoved it was already consumed
    // by resolveCloseRestorePlan, so do not wait for (and swallow) another one.
    awaitingChromeActivation: !restorePlan.usedTransientActivation,
  };

  // Persist the pending restore before any async Chrome API calls so that a
  // service worker restart between here and the confirmation step can still
  // recover the pending state.
  await persistState();

  // Current Chrome versions report removal before the automatic neighboring-tab
  // activation. Wait for that activation so it can be ignored instead of being
  // inserted into history. Older activation-before-removal ordering is handled
  // by resolveCloseRestorePlan and can restore immediately.
  if (restorePlan.usedTransientActivation) {
    await activatePendingRestore(removeInfo.windowId, eventTime, lastActivatedTabId);
  }
}

// chromeSelectedTabId is the tab Chrome activated on its own after the close.
// If another tab is active by the time the restore runs, the user has already
// chosen it, and its queued onActivated event records that choice.
async function activatePendingRestore(windowId, eventTime, chromeSelectedTabId) {
  const pendingRestore = pendingRestoreByWindow[String(windowId)];
  if (!pendingRestore) {
    return;
  }

  const nextTab = await resolveRestoreTargetTab(
    windowId,
    pendingRestore.targetTabId,
    pendingRestore.openerFallbackTabId,
  );
  const activeTab = await safeGetActiveTabInWindow(windowId);
  if (!nextTab) {
    delete pendingRestoreByWindow[String(windowId)];
    // Nothing to restore: keep Chrome's selection as the current tab.
    if (activeTab?.id === chromeSelectedTabId) {
      recordActivation(windowId, activeTab.id, eventTime);
    }
    await persistState();
    return;
  }

  if (activeTab?.id === nextTab.id) {
    delete pendingRestoreByWindow[String(windowId)];
    recordActivation(windowId, nextTab.id, eventTime);
    await persistState();
    return;
  }

  if (activeTab && isValidTabId(chromeSelectedTabId) && activeTab.id !== chromeSelectedTabId) {
    delete pendingRestoreByWindow[String(windowId)];
    await persistState();
    return;
  }

  pendingRestoreByWindow[String(windowId)] = {
    ...pendingRestore,
    targetTabId: nextTab.id,
    awaitingChromeActivation: false,
  };

  await persistState();
  const updatedTab = await safeUpdateTab(nextTab.id, { active: true });
  if (!updatedTab) {
    delete pendingRestoreByWindow[String(windowId)];
    if (activeTab?.id === chromeSelectedTabId) recordActivation(windowId, activeTab.id, eventTime);
    await persistState();
  } else if (transientUnloaded.has(windowId) && updatedTab.active && updatedTab.windowId === windowId &&
             transientUnloaded.get(windowId) === chromeSelectedTabId) {
    await unloadNeighbor(windowId, chromeSelectedTabId);
  }
  // The onActivated event confirms the update and finalizes history. Keeping
  // the pending record persisted also survives a worker stop between calls.
}

function isUnloaded(tab) {
  return tab.discarded || tab.status === 'unloaded';
}

async function unloadNeighbor(windowId, tabId) {
  transientUnloaded.delete(windowId);
  const tab = await safeGetTab(tabId);
  if (!tab || tab.windowId !== windowId || tab.active || tab.highlighted ||
      tab.autoDiscardable === false || isUnloaded(tab)) return;
  try {
    const result = await chrome.tabs.discard(tabId);
    // A user may have returned to this tab between get and discard.
    if (result?.active && result.discarded) await chrome.tabs.reload(result.id);
    else if (result?.discarded) unloaded.add(result.id);
  } catch {
    // A closed or no longer discardable neighbor must not affect focus.
  }
}

async function handleCollapse(groupId, windowId, time) {
  await ensureHistoryLoaded();
  if (!groupsEnabled || pendingRestoreByWindow[windowId]) return;
  const last = lastActivationByWindow[windowId];
  if (!last || time < last.eventTime || time - last.eventTime > COLLAPSE_WINDOW_MS) return;
  const members = await chrome.tabs.query({ windowId, groupId });
  const inside = new Set(members.map(tab => tab.id));
  if (!inside.has(last.previousHistory[0]) || inside.has(last.tabId)) return;
  if (!groupsEnabled || !(await isCollapsed(groupId))) return;
  const outside = last.previousHistory.filter(id => !inside.has(id));
  if (!outside.length) return;
  const active = await safeGetActiveTabInWindow(windowId);
  if (active?.id !== last.tabId || !groupsEnabled) return;

  // Rewind before resolving the target. If another group is also collapsed,
  // the fallback search must not see Chrome's temporary selection first.
  windowHistory = setWindowHistory(windowHistory, windowId, outside, MAX_HISTORY_SIZE);
  pendingRestoreByWindow[windowId] = {
    targetTabId: outside[0],
    openerFallbackTabId: null,
    removalTime: time,
    historyAfterClose: outside,
    awaitingChromeActivation: false,
  };
  await activatePendingRestore(windowId, time, last.tabId);
}

async function isCollapsed(groupId) {
  if (!groupsEnabled) return false;
  try {
    return (await chrome.tabGroups.get(groupId)).collapsed;
  } catch {
    return false;
  }
}

function recordActivation(windowId, tabId, eventTime) {
  const previousHistory = getWindowHistory(windowHistory, windowId);
  windowHistory = addToWindowHistory(windowHistory, windowId, tabId, MAX_HISTORY_SIZE);
  lastActivationByWindow = setActivationRecord(lastActivationByWindow, windowId, {
    tabId,
    eventTime,
    previousHistory,
  });
}

async function handleTabReplaced(addedTabId, removedTabId) {
  await ensureHistoryLoaded();

  unloaded.delete(removedTabId);
  if (!isValidTabId(removedTabId) || !isValidTabId(addedTabId)) {
    return;
  }

  const addedTab = await safeGetTab(addedTabId);
  if (!addedTab) {
    removeInvalidTabs([removedTabId]);
    await persistState();
    return;
  }

  if (isUnloaded(addedTab)) unloaded.add(addedTabId);
  windowHistory = replaceTabInAllWindowHistories(windowHistory, removedTabId, addedTabId);
  tabMetadata = replaceTabMetadata(tabMetadata, removedTabId, addedTabId, addedTab);
  lastActivationByWindow = replaceTabInActivationByWindow(
    lastActivationByWindow,
    removedTabId,
    addedTabId,
  );
  replacePendingRestoreTabId(removedTabId, addedTabId);

  await persistState();
}

async function handleWindowRemoved(windowId) {
  await ensureHistoryLoaded();

  transientUnloaded.delete(windowId);
  windowHistory = removeWindowHistory(windowHistory, windowId);
  tabMetadata = removeWindowTabMetadata(tabMetadata, windowId);
  lastActivationByWindow = removeWindowActivation(lastActivationByWindow, windowId);
  delete pendingRestoreByWindow[String(windowId)];

  await persistState();
}

async function resolveRestoreTargetTab(windowId, restoreTargetTabId, openerFallbackTabId) {
  const invalidTabIds = [];

  // Keep the common case to one lookup, without copying the whole history.
  if (isValidTabId(restoreTargetTabId)) {
    const preferred = await safeGetTab(restoreTargetTabId);
    if (!preferred || preferred.windowId !== windowId) {
      invalidTabIds.push(restoreTargetTabId);
    } else if (!groupsEnabled || preferred.groupId < 0 || !(await isCollapsed(preferred.groupId))) {
      return preferred;
    }
  }
  const candidates = new Set([
    ...getWindowHistory(windowHistory, windowId),
    openerFallbackTabId,
  ]);
  let foundTab = null;
  for (const tabId of candidates) {
    if (tabId === restoreTargetTabId || !isValidTabId(tabId)) continue;
    const tab = await safeGetTab(tabId);
    if (!tab || tab.windowId !== windowId) {
      invalidTabIds.push(tabId);
      continue;
    }
    // Also covers groups collapsed before the user enabled the option,
    // and the opener fallback when there is no matching history.
    if (groupsEnabled && tab.groupId >= 0 && await isCollapsed(tab.groupId)) continue;
    foundTab = tab;
    break;
  }

  if (invalidTabIds.length > 0) {
    removeInvalidTabs(invalidTabIds);
    await persistState();
  }

  return foundTab;
}

function removeInvalidTabs(tabIds) {
  for (const tabId of tabIds) {
    windowHistory = removeTabFromAllWindowHistories(windowHistory, tabId);
    tabMetadata = removeTabMetadata(tabMetadata, tabId);
    lastActivationByWindow = removeTabFromActivationByWindow(lastActivationByWindow, tabId);
  }
}

function replacePendingRestoreTabId(removedTabId, addedTabId) {
  for (const [windowKey, pendingRestore] of Object.entries(pendingRestoreByWindow)) {
    if (!pendingRestore || typeof pendingRestore !== 'object' || Array.isArray(pendingRestore)) {
      delete pendingRestoreByWindow[windowKey];
      continue;
    }

    pendingRestoreByWindow[windowKey] = {
      ...pendingRestore,
      targetTabId: pendingRestore.targetTabId === removedTabId
        ? addedTabId
        : pendingRestore.targetTabId,
      openerFallbackTabId: pendingRestore.openerFallbackTabId === removedTabId
        ? addedTabId
        : pendingRestore.openerFallbackTabId,
      historyAfterClose: replaceTabInTabIdList(
        pendingRestore.historyAfterClose,
        removedTabId,
        addedTabId,
        MAX_HISTORY_SIZE,
      ),
    };
  }
}

async function safeGetTab(tabId) {
  try {
    if (!isValidTabId(tabId)) {
      return null;
    }

    return await chrome.tabs.get(tabId);
  } catch (error) {
    if (!String(error?.message || '').includes('No tab with id')) {
      logError('Error getting tab:', error, 'tabId:', tabId);
    }

    return null;
  }
}

async function safeGetActiveTabInWindow(windowId) {
  try {
    if (!isValidWindowId(windowId)) {
      return null;
    }

    const [activeTab] = await chrome.tabs.query({ active: true, windowId });
    return activeTab || null;
  } catch (error) {
    logError('Error getting active tab in window:', error, 'windowId:', windowId);
    return null;
  }
}

async function safeUpdateTab(tabId, updateProperties) {
  try {
    if (!isValidTabId(tabId)) {
      return null;
    }

    return await chrome.tabs.update(tabId, updateProperties);
  } catch (error) {
    if (!String(error?.message || '').includes('No tab with id')) {
      logError('Error updating tab:', error, 'tabId:', tabId);
    }

    return null;
  }
}

function isValidTabId(tabId) {
  return Number.isInteger(tabId) && tabId >= 0;
}

function isValidWindowId(windowId) {
  return Number.isInteger(windowId) && windowId >= 0;
}

function logError(message, error, ...args) {
  const timestamp = new Date().toISOString();
  console.error(`[${timestamp}] [ERROR] ${message}`, error, ...args);
}

if (typeof self !== 'undefined') {
  self.addEventListener('unhandledrejection', (event) => {
    logError('Unhandled promise rejection:', event.reason);
    event.preventDefault();
  });
}
