# Last Tab Focus

Last Tab Focus is a Chrome extension focused on one thing: when you close the current tab, it brings focus back to the tab you were using just before it in the same window.

You can also choose to go back when you collapse the current tab group. Focus history stays in the current browser session.

- [Official website](https://sakataka.github.io/last-tab-focus/)
- [日本語の公式ページ](https://sakataka.github.io/last-tab-focus/ja/)
- [Chrome Web Store](https://chromewebstore.google.com/detail/last-tab-focus/ajcopfjanohkekmmpcjncmoicfgfebag)

The extension, its Chrome Web Store listing and the website are available in 31 languages. See [`LOCALIZATION.md`](./LOCALIZATION.md).

日本語: Chromeで今のタブを閉じると、同じウィンドウ内で右隣や左隣ではなく、直前まで使っていたタブへ戻る拡張機能です。閉じたタブを復元する機能ではありません。

## Features

- **Last-used tab restore**: Returns to the tab you were actually using, not simply the tab to the left or right
- **Same-window behavior**: Restores focus only within the same browser window
- **Sleeping tabs**: If Chrome briefly activates an unloaded neighbor on the way back, Last Tab Focus tries to put it back to sleep after restoring focus
- **Optional tab group support**: Return to the last tab used outside the group when collapsing it and skip collapsed groups when going back
- **Small and local**: No analytics, no remote services, and no external data transmission

## Installation

### From Chrome Web Store (Recommended)

Install the published extension from the Chrome Web Store listing if you want automatic updates:

[Install Last Tab Focus from the Chrome Web Store](https://chromewebstore.google.com/detail/last-tab-focus/ajcopfjanohkekmmpcjncmoicfgfebag)

### From Source (Developer Mode)

1. Clone this repository:
   ```bash
   git clone https://github.com/sakataka/last-tab-focus.git
   cd last-tab-focus
   ```
2. Open Chrome and navigate to `chrome://extensions/`
3. Enable "Developer mode" in the top right
4. Click "Load unpacked" and select the project directory
5. The extension will be loaded and ready to use

## Usage

1. Open multiple tabs in Chrome
2. Switch between tabs to build focus history
3. Close an active tab (Ctrl+W / ⌘+W)
4. The extension will automatically focus the last tab you were using in the same window
5. If no valid history entry exists, Chrome keeps its default tab-selection behavior

Open **Extensions → Manage Extensions → Last Tab Focus → Details → Extension options** to enable tab group support. Chrome asks for permission to view and manage tab groups. Last Tab Focus only checks group membership and collapse state. Turning the switch off removes this permission. A rapid manual switch just before collapsing a group can be mistaken for Chrome's automatic selection.

Chrome may start loading a sleeping neighbor before focus returns. The first request, a brief flash or playback may still occur. Closing several tabs next to the same sleeping tab can trigger repeated requests. Tabs that were already loaded are left alone.

日本語では、拡張機能の詳細から「拡張機能のオプション」を開き、「タブグループを折りたたんだときも前のタブに戻る」をオンにします。初期設定はオフです。

## Technical Details

- **Manifest Version**: 3 (latest Chrome extension standard)
- **Permissions**: `storage` is required. Only the optional group feature requests `tabGroups`. No `tabs` or host permissions are requested.
- **Architecture**: Service Worker background script
- **Session Storage**: `chrome.storage.session` keeps in-memory history across service worker restarts
- **Minimum Chrome Version**: 102

## Development

### Testing

Run the regression tests and the translation check:

```bash
bun run test
```

Translations live in `i18n/<locale>.json`. After editing them, regenerate `_locales/`, `STORE_DESCRIPTION.md` and the website with `bun run i18n:build`. Build the store package with `bun run package`.

Then follow the manual checklist in [`TESTING.md`](./TESTING.md) to verify browser behavior.

### Debugging

1. Go to `chrome://extensions/`
2. Find "Last Tab Focus" extension
3. Click "service worker" inspection link
4. View logs in the developer console

### Making Changes

1. Make your changes to the source code
2. Test thoroughly using the regression tests and manual checklist
3. Ensure no console errors in service worker
4. Test in different scenarios (single window, multiple windows, many tabs)

## License

MIT License - Feel free to use and modify as needed.

## Contributing

We welcome contributions! Please follow these steps:

### Reporting Issues

1. Check existing issues to avoid duplicates
2. Use the issue template (if available)
3. Include:
   - Chrome version
   - Extension version
   - Steps to reproduce
   - Expected vs actual behavior
   - Console logs (if applicable)

### Contributing Code

1. Fork the repository
2. Create a feature branch:
   ```bash
   git checkout -b feature/your-feature-name
   ```
3. Make your changes following the existing code style
4. Test thoroughly:
   - Run `node --test *.test.mjs`
   - Follow [`TESTING.md`](./TESTING.md)
   - Test with multiple tabs and windows
   - Check service worker console for errors
5. Commit your changes with clear messages
6. Push to your fork and submit a pull request

### Code Guidelines

- Follow the existing code style and structure
- Add comments for complex logic
- Include error handling for new features
- Maintain compatibility with Chrome 102+
- Keep the extension lightweight and fast

### Pull Request Process

1. Ensure your code passes all tests
2. Update documentation if needed
3. Keep PRs focused on a single feature/fix
4. Describe what your PR does and why
5. Reference any related issues

## Support

If you encounter any issues:

1. Check the browser console for errors
2. Review the service worker logs
3. Try disabling and re-enabling the extension
4. Create an issue with detailed reproduction steps
