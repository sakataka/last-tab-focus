# Privacy Policy for Last Tab Focus

**Last Updated: December 24, 2026**

## Overview

Last Tab Focus returns focus to a previously used tab in the same window after a tab closes or, optionally, a tab group collapses.

## Data Collection and Usage

### What Data We Collect

**We collect NO personal data.** The extension only processes:

- Tab IDs and window IDs provided by Chrome's Tab API
- Tab opener relationships used to return to the previously used tab after closing
- Tab focus history within the current browser session
- Tab load and selection state to identify an unloaded tab that Chrome temporarily selected and check whether it can be discarded again
- With your permission, tab group IDs, membership and collapse state to choose a visible tab outside the collapsed group

The only required permission is `storage`. If you turn on tab group support, Chrome asks for the optional `tabGroups` permission to view and manage tab groups. The extension does not modify your groups or use their names or colors. Turning off the option removes this permission. The extension does not request the `tabs` permission or any host permissions and does not read page URLs, titles, or content.

### How We Use Data

- **Tab IDs**: Used only to track the last used tab in the current window
- **Tab History**: Stored temporarily to determine which tab to focus when another tab is closed
- **No External Transmission**: All data processing happens locally within your browser

### What We Don't Collect

- Personal information
- Browsing history
- Website content
- User credentials
- Any data that could identify you

## Data Storage and Retention

- **Local Only**: Tab IDs (including those of unloaded tabs), window IDs, opener relationships, and focus history are stored with Chrome's `storage.session` API in memory. Group information is not saved. Chrome remembers the optional permission across restarts.
- **Session-Based**: Tab history is kept only for the current browser session and is reset when Chrome restarts or the extension is reloaded/updated
- **No URLs or Page Data**: The extension never stores page URLs, titles, or content
- **No External Servers**: The extension does not communicate with any external servers

Chrome may reload a page when it temporarily selects an unloaded tab. Returning it to the unloaded state cannot undo page requests already made. If Chrome selects the tab again, the page may make new requests to its site.

## Third-Party Data Sharing

**We share NO data with third parties.** Since we don't collect personal data and all processing is local, there is nothing to share.

## User Rights

- **Full Control**: You can disable or uninstall the extension at any time
- **No Account Required**: The extension works without any registration or account creation
- **Open Source**: The complete source code is available for inspection

## Contact Information

If you have questions about this privacy policy, please:

- Create an issue on our GitHub repository: [Last Tab Focus](https://github.com/sakataka/last-tab-focus)

## Changes to This Policy

We may update this privacy policy from time to time. Any changes will be posted in this document with an updated "Last Updated" date.

## Compliance

This extension complies with:
- Chrome Web Store policies
- General privacy best practices
- Minimal data collection principles

---

**Note**: This extension is intentionally limited in scope. It operates entirely within your browser and does not send data to external services.
