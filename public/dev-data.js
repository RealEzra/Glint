/*
 * Only loaded while the dev tools use test data, before anything else runs. Gives the page a second set of everything a
 * browser keeps: whatever Glint saves gets a name of its own, so the real settings and history can't be reached. The
 * files of the app are kept apart in the same way by devtools.rs. Plain JavaScript, because it runs before the bundle.
 */
(function (window) {
  "use strict";
  var PREFIX = "test-data:";
  // Both sets share the room that browsers give a page, so test data can't take what the real data needs
  var MOST_CHARS = 1500000;
  // Accounts that Glint reports to, and an alarm that would ring for real
  var LEFT_OUT = ["glint_listenbrainz_account", "glint_listenbrainz_waiting", "glint_alarm_v1", "glint_lan_adapter"];
  var PREFS = "glint_companion_prefs_v1";
  // Without the cache of answers from the internet, which fills itself again
  var DATABASES = ["glint_history", "glint_words", "glint_measured"];
  var ALL_DATABASES = DATABASES.concat("glint_companion_cache");
  var DONE = PREFIX + "#began";

  var dev = window.__GLINT_DEV__;
  var store = window.localStorage;
  var proto = Object.getPrototypeOf(store);
  var raw = {
    getItem: proto.getItem,
    setItem: proto.setItem,
    removeItem: proto.removeItem,
    key: proto.key,
    length: Object.getOwnPropertyDescriptor(proto, "length").get,
  };

  /** The names of one set, without what's in front of them. */
  function names(test) {
    var found = [];
    for (var i = 0; i < raw.length.call(store); i++) {
      var name = raw.key.call(store, i);
      if ((name.indexOf(PREFIX) === 0) !== test || name === DONE) continue;
      found.push(test ? name.slice(PREFIX.length) : name);
    }
    return found;
  }

  function used(without) {
    return names(true).reduce(function (sum, name) {
      return name === without ? sum : sum + name.length + raw.getItem.call(store, PREFIX + name).length;
    }, 0);
  }

  function put(name, value) {
    if (used(name) + name.length + value.length > MOST_CHARS) throw new window.DOMException("Test data is full.", "QuotaExceededError");
    raw.setItem.call(store, PREFIX + name, value);
  }

  function beginAgain(copy) {
    names(true).forEach(function (name) { raw.removeItem.call(store, PREFIX + name); });
    if (!copy) return;
    names(false).forEach(function (name) {
      if (name.indexOf("glint_") !== 0 || name === "glint_dev" || LEFT_OUT.indexOf(name) >= 0) return;
      var value = raw.getItem.call(store, name);
      if (name === PREFS) {
        try {
          var prefs = JSON.parse(value);
          prefs.discordStatus = false;
          value = JSON.stringify(prefs);
        } catch (e) {
          return;
        }
      }
      try {
        put(name, value);
      } catch (e) {
        // Too large to keep twice, like a cache
      }
    });
  }

  var factory = window.indexedDB;
  var factoryProto = factory && Object.getPrototypeOf(factory);
  var rawOpen = factoryProto && factoryProto.open;
  var rawDelete = factoryProto && factoryProto.deleteDatabase;

  function answer(request) {
    return new Promise(function (resolve, reject) {
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error); };
      request.onblocked = function () { reject(new Error("Another window is using it.")); };
    });
  }

  /** The real database, or null when there is none. Looking doesn't make one. */
  function openReal(name) {
    return new Promise(function (resolve) {
      var request = rawOpen.call(factory, name);
      request.onupgradeneeded = function () { request.transaction.abort(); };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function (e) {
        if (e.preventDefault) e.preventDefault();
        resolve(null);
      };
    });
  }

  function copyDatabase(name) {
    return openReal(name).then(function (from) {
      if (!from) return;
      var stores = Array.prototype.slice.call(from.objectStoreNames);
      if (!stores.length) return from.close();
      // Noted right away, since reading ends before the new one is there
      var read = from.transaction(stores, "readonly");
      var shapes = stores.map(function (name) {
        var old = read.objectStore(name);
        var options = { autoIncrement: old.autoIncrement };
        if (old.keyPath !== null) options.keyPath = old.keyPath;
        var indexes = Array.prototype.map.call(old.indexNames, function (index) {
          var was = old.index(index);
          return [index, was.keyPath, { unique: was.unique, multiEntry: was.multiEntry }];
        });
        return { name: name, options: options, indexes: indexes };
      });
      var request = rawOpen.call(factory, PREFIX + name, from.version);
      request.onupgradeneeded = function () {
        shapes.forEach(function (shape) {
          var made = request.result.createObjectStore(shape.name, shape.options);
          shape.indexes.forEach(function (index) { made.createIndex(index[0], index[1], index[2]); });
        });
      };
      return answer(request).then(function (to) {
        return stores.reduce(function (before, name) {
          return before.then(function () { return copyStore(from, to, name); });
        }, Promise.resolve()).then(function () {
          from.close();
          to.close();
        });
      });
    });
  }

  /** In parts, because covers can be large. */
  function copyStore(from, to, name, after) {
    var range = after === undefined ? null : window.IDBKeyRange.lowerBound(after, true);
    var read = from.transaction(name, "readonly").objectStore(name);
    return Promise.all([answer(read.getAllKeys(range, 200)), answer(read.getAll(range, 200))]).then(function (part) {
      var keys = part[0], values = part[1];
      if (!keys.length) return;
      return new Promise(function (resolve, reject) {
        var writing = to.transaction(name, "readwrite");
        var target = writing.objectStore(name);
        values.forEach(function (value, i) {
          if (target.keyPath === null) target.put(value, keys[i]);
          else target.put(value);
        });
        writing.oncomplete = resolve;
        writing.onerror = writing.onabort = function () { reject(writing.error); };
      }).then(function () { return copyStore(from, to, name, keys[keys.length - 1]); });
    });
  }

  function beginDatabases(copy) {
    if (!factory) return Promise.resolve();
    return Promise.all(ALL_DATABASES.map(function (name) {
      return answer(rawDelete.call(factory, PREFIX + name)).then(function () {
        if (copy && DATABASES.indexOf(name) >= 0) return copyDatabase(name);
      });
    }));
  }

  // Test data that begins again. Glint waits for it, and then the page loads once more.
  var reset = dev.reset;
  if (reset && raw.getItem.call(store, DONE) !== String(reset.id)) {
    if (!window.__TAURI_INTERNALS__ || window.__GLINT_ANDROID__ || window.__TAURI_INTERNALS__.metadata.currentWindow.label === "main") {
      window.stop();
      beginAgain(reset.from === "copy");
      window.__GLINT_DEV_READY__ = beginDatabases(reset.from === "copy").catch(function (problem) {
        window.console.error("Couldn't copy everything into the test data:", problem);
      }).then(function () {
        raw.setItem.call(store, DONE, String(reset.id));
        window.location.reload();
      });
      return;
    }
  }

  var mine = function (self) { return self === store; };
  // In a browser, this one says whether there is test data at all
  var own = function (self, name) { return mine(self) && String(name) !== "glint_dev"; };
  proto.getItem = function (name) { return raw.getItem.call(this, own(this, name) ? PREFIX + name : name); };
  proto.setItem = function (name, value) {
    if (own(this, name)) put(String(name), String(value));
    else raw.setItem.call(this, name, value);
  };
  proto.removeItem = function (name) { raw.removeItem.call(this, own(this, name) ? PREFIX + name : name); };
  var rawClear = proto.clear;
  proto.clear = function () {
    if (!mine(this)) return rawClear.call(this);
    names(true).forEach(function (name) { raw.removeItem.call(store, PREFIX + name); });
  };
  proto.key = function (i) {
    if (!mine(this)) return raw.key.call(this, i);
    var name = names(true)[i];
    return name === undefined ? null : name;
  };
  Object.defineProperty(proto, "length", {
    configurable: true,
    enumerable: true,
    get: function () { return mine(this) ? names(true).length : raw.length.call(this); },
  });

  // Other windows tell about changes with the name that's really saved
  window.addEventListener("storage", function (e) {
    if (e.storageArea !== store || e.key === null || e.glintTest) return;
    e.stopImmediatePropagation();
    if (e.key.indexOf(PREFIX) !== 0) return;
    var told = new window.StorageEvent("storage", { key: e.key.slice(PREFIX.length), oldValue: e.oldValue, newValue: e.newValue, url: e.url, storageArea: store });
    told.glintTest = true;
    window.dispatchEvent(told);
  }, true);

  if (factory) {
    factoryProto.open = function (name, version) {
      return version === undefined ? rawOpen.call(this, PREFIX + name) : rawOpen.call(this, PREFIX + name, version);
    };
    factoryProto.deleteDatabase = function (name) { return rawDelete.call(this, PREFIX + name); };
  }
})(window);
