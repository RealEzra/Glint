// Runs in macOS's own `osascript`, and looks for open music sites in browsers that let other apps
// see their tabs. Glint asks with the browsers that play sound right now, as one line of JSON, and
// gets one line back. Titles are only read from tabs on the sites given as arguments. Nothing about
// other tabs or private windows leaves this script.
//
// macOS asks the person before Glint may talk to each browser. A browser that isn't open is never started.
ObjC.import("AppKit");

const SAFARI = "com.apple.Safari";

function isOpen(id) {
  return $.NSRunningApplication.runningApplicationsWithBundleIdentifier(id).count > 0;
}

/** Safari doesn't tell which windows are private. Windows of other browsers have to say they aren't. */
function isPrivate(id, window) {
  if (id === SAFARI) return false;
  try {
    return window.mode() !== "normal";
  } catch {
    // Arc has this instead
    try {
      return window.incognito() !== false;
    } catch {
      return true;
    }
  }
}

function activeTab(id, window) {
  try {
    return (id === SAFARI ? window.currentTab.index() : window.activeTabIndex()) - 1;
  } catch {
    // Arc only says which tab it is, not where
    try {
      return window.tabs.id().indexOf(window.activeTab.id());
    } catch {
      return -1;
    }
  }
}

function readTabs(id, sites) {
  const tabs = [];
  const app = Application(id);
  const count = app.windows.length;
  for (let w = 0; w < count; w++) {
    try {
      const window = app.windows[w];
      if (isPrivate(id, window)) continue;
      const active = w === 0 ? activeTab(id, window) : -1;
      window.tabs.url().forEach((url, t) => {
        const [, host, page] = /^https:\/\/([^/?#:@]+)\/?([^/?#]*)/i.exec(url ?? "") ?? [];
        const site = host && sites.find((s) => host === s || host.endsWith(`.${s}`));
        if (!site) return;
        const tab = window.tabs[t];
        const title = id === SAFARI ? tab.name() : tab.title();
        // The tabs may have moved since
        if (title && tab.url() === url) {
          tabs.push({ browser: id, site, page, title, inFront: t === active });
        }
      });
    } catch {
      // A window without tabs, or closing
    }
  }
  return tabs;
}

function run(sites) {
  const input = $.NSFileHandle.fileHandleWithStandardInput;
  const output = $.NSFileHandle.fileHandleWithStandardOutput;
  for (;;) {
    // Waits for the next question. It's empty once Glint is gone.
    const line = input.availableData;
    if (line.length === 0) return;
    const ids = JSON.parse(ObjC.unwrap($.NSString.alloc.initWithDataEncoding(line, $.NSUTF8StringEncoding)));
    const tabs = ids.filter(isOpen).flatMap((id) => {
      try {
        return readTabs(id, sites);
      } catch {
        return []; // Not allowed
      }
    });
    output.writeData($(JSON.stringify(tabs) + "\n").dataUsingEncoding($.NSUTF8StringEncoding));
  }
}
