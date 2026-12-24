# Changelog

## 1.2.0

- Return a previously unloaded neighbor to its unloaded state when Chrome briefly activates it during a successful focus restore. Chrome can still start a page request each time.
- Optionally return to the last tab used outside a group when collapsing it. Skip collapsed groups during close restores while this option is on.
- Add extension options in all 31 languages. Group support starts off and uses the optional `tabGroups` permission. The only required permission remains `storage`.

## 1.1.14

- Add 25 languages to the extension name, short description, store description and website: Romanian, German, French, Spanish (Spain and Latin America), Portuguese (Brazil and Portugal), Polish, Turkish, Korean, Dutch, Ukrainian, Czech, Hungarian, Swedish, Danish, Norwegian, Finnish, Greek, Bulgarian, Vietnamese, Indonesian, Thai, Arabic and Hindi (31 languages in total)
- Review the existing Chinese, Russian and Italian texts and add website pages for them
- Keep every translated text in `i18n/<locale>.json` and generate `_locales`, the store descriptions and the website from it, with an automated check
- Link each store description to the website page in the same language
- No extension behavior, permission, storage, or network changes

## 1.1.13

- Remove the placeholder author field from the manifest
- Clarify in the privacy policy and store descriptions that only the `storage` permission is used and no URLs, titles, or page content are read
- Keep restoring the previously active tab when several tabs, including the active tab and its neighbor, are closed together (for example by `chrome.tabs.remove([...])`)
- Retry loading the saved session history before handling a tab event, so a failed read on a waking service worker no longer overwrites that history with an empty one
- Restore the previously active tab even when Chrome's automatic switch to a neighboring tab arrives late on a busy browser: the first tab switch after the active tab closes is now treated as Chrome's, instead of only a switch within 25ms
- Widen the window for Chrome reporting that switch before the close from 25ms to 150ms, which is still shorter than a person can select a tab and then close the previous one
- Keep the tab the user selects right after closing a tab, even when the restore has not run yet
- When the restore target closes before Chrome's switch arrives, restore the next candidate, or keep Chrome's selection in history when none remains
- Ignore malformed pending-restore records in saved session state
- No permission, storage, or network changes

## 1.1.12

- Prevent Chrome's temporary neighboring-tab activation after a close from entering focus history
- Preserve the just-closed tab's persisted history while a suspended service worker starts
- Test both current removal-before-activation ordering and older activation-before-removal ordering

## 1.1.11

- Rewrite short and long store descriptions in all six supported languages
- Add setup, session-history, and support guidance to the English and Japanese website
- Expand background-event regression coverage and normal-use browser test instructions
- No extension behavior, permission, storage, or network changes

## 1.1.10

- Refresh the extension icon and promotional image with stronger contrast at small sizes
- No extension behavior, permission, storage, or network changes

## 1.1.9

- Add Italian and Russian store locales
- Clarify that closing a tab returns to the previously active tab, not a neighboring or reopened tab
- Add Chrome Web Store screenshots and a small promotional image
- Add English and Japanese official product pages
- No extension behavior, permission, storage, or network changes

## [1.1.8] - 2026-07-11

### Fixed
- Keep the current tab focused when a recently used background tab is closed

### Changed
- Removed the unnecessary `tabs` permission; only in-memory session storage permission remains
- Packaged the extension as version `1.1.8`

## [1.1.7] - 2026-06-07

### Changed
- Replaced the extension icons with a generated tab-focus icon
- Packaged the extension as version `1.1.7`

### Removed
- Removed the unused source SVG icon

## [1.1.6] - 2026-06-07

### Added
- Added Chrome extension localization metadata for English, Japanese, Simplified Chinese, and Traditional Chinese
- Added localized Chrome Web Store description drafts for the same locales

### Changed
- Packaged the extension as version `1.1.6`

## [1.1.5] - 2026-05-31

### Fixed
- Preserve tab focus history when Chrome replaces a tab ID during prerendering or instant navigation

### Changed
- Reduced repeated history normalization work during tab history updates
- Packaged the extension as version `1.1.5`

## [1.1.4] - 2026-04-24

### Fixed
- Fall back to a valid opener tab when stored focus history points at a stale tab

### Changed
- Packaged the extension as version `1.1.4`

## [1.1.3] - 2026-04-19

### Fixed
- Retry session-state hydration up to 3 times before falling back to an empty in-memory state
- Document why detached tabs keep their original `windowId` metadata until `onAttached` finishes

### Changed
- Explicitly declare `content_security_policy.extension_pages` in the MV3 manifest
- Packaged the extension as version `1.1.3`

## [1.1.2] - 2026-04-14

### Fixed
- Treated immediate tab clicks after an automatic restore as explicit user actions instead of ignoring them
- Refreshed window-scoped tab metadata when tabs move between windows to keep restore fallback behavior correct

### Changed
- Packaged the extension as version `1.1.2`

## [1.1.1] - 2026-03-29

### Fixed
- Corrected focus restoration when closing tabs opened in sequence, such as `A -> B -> C`, so closing `C` returns to `B` and closing `B` returns to `A`
- Prevent close-induced transient activations from polluting the restore history

### Changed
- Added opener-aware fallback logic for edge cases where the previous tab is not still in focus history
- Rewrote project and store documentation to describe the extension as a single-purpose last-used-tab restore tool
- Updated the release package target to `1.1.1`

## [1.1.0] - 2026-03-29

### Changed
- Persist tab history in `chrome.storage.session` so MV3 service worker restarts no longer drop the in-session focus history
- Track history per window and restore focus only within the same window as the closed tab
- Remove timing-based focus restoration and use serialized event handling for more predictable behavior
- Keep discarded tabs eligible for focus restoration instead of treating them as invalid
- Raise the minimum supported Chrome version to 102 to match `chrome.storage.session`

### Added
- Pure history helpers in `history.mjs`
- Lightweight regression tests in `history.test.mjs`
- Manual verification checklist in `TESTING.md`

## [1.0.0] - 2024-06-22

### Added
- Initial release of Last Tab Focus extension
- Smart tab switching to previously focused tab when closing current tab
- Multi-window support with independent tab history per window
- Performance optimized tab history management (max 50 tabs)
- Automatic cleanup of invalid/closed tabs
- Robust error handling for edge cases
- Chrome Extension Manifest V3 compatibility
- Support for Chrome 88+ browsers

### Technical Details
- Service worker background script architecture
- Uses `chrome.tabs` API for tab management
- Uses `chrome.windows` API for window information
