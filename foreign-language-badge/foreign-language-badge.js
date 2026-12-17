/**
 * Foreign-language dialog badge (JavaScript Injector).
 *
 * Shows a small ISO language code on movie, episode, series, and season
 * posters (card grids, list rows, and detail heroes) when the primary
 * *defined* audio track is not English. Series/season badges use the majority
 * episode language. Undefined/missing/und language tags are ignored.
 *
 * Install: see foreign-language-badge/README.md (JavaScript Injector + Custom CSS).
 *
 * Uses session AccessToken from localStorage. Leave API_TOKEN empty on normal web.
 */
(function () {
  "use strict";

  const API_BASE = window.location.origin;
  const API_TOKEN = "";
  /** Preferred dialogue languages (no badge). Normalized to lowercase. */
  const PREFERRED = { eng: 1, en: 1, "en-us": 1, "en-gb": 1, english: 1 };
  /** Skip these - never show a badge for undefined/missing tags. */
  const IGNORE = {
    und: 1,
    unk: 1,
    zxx: 1,
    mul: 1,
    mis: 1,
    xxx: 1,
    "": 1,
    undefined: 1,
    unknown: 1,
    null: 1,
    none: 1,
  };
  /** ISO 639-2/3 (and names) → short badge text. */
  const TO_BADGE = {
    jpn: "JP",
    japanese: "JP",
    ja: "JP",
    spa: "ES",
    spanish: "ES",
    es: "ES",
    "es-mx": "ES",
    "es-419": "ES",
    fra: "FR",
    fre: "FR",
    french: "FR",
    fr: "FR",
    ger: "DE",
    deu: "DE",
    german: "DE",
    de: "DE",
    ita: "IT",
    italian: "IT",
    it: "IT",
    kor: "KR",
    korean: "KR",
    ko: "KR",
    chi: "ZH",
    zho: "ZH",
    cmn: "ZH",
    chinese: "ZH",
    zh: "ZH",
    "zh-cn": "ZH",
    "zh-tw": "ZH",
    "zh-hans": "ZH",
    "zh-hant": "ZH",
    por: "PT",
    portuguese: "PT",
    pt: "PT",
    "pt-br": "BR",
    rus: "RU",
    russian: "RU",
    ru: "RU",
    hin: "HI",
    hindi: "HI",
    hi: "HI",
    ara: "AR",
    arabic: "AR",
    ar: "AR",
    tha: "TH",
    thai: "TH",
    th: "TH",
    vie: "VI",
    vietnamese: "VI",
    vi: "VI",
    pol: "PL",
    polish: "PL",
    pl: "PL",
    nld: "NL",
    dut: "NL",
    dutch: "NL",
    nl: "NL",
    swe: "SV",
    swedish: "SV",
    sv: "SV",
    nor: "NO",
    norwegian: "NO",
    no: "NO",
    dan: "DA",
    danish: "DA",
    da: "DA",
    fin: "FI",
    finnish: "FI",
    fi: "FI",
    tur: "TR",
    turkish: "TR",
    tr: "TR",
    heb: "HE",
    hebrew: "HE",
    he: "HE",
    hun: "HU",
    hungarian: "HU",
    hu: "HU",
    ces: "CS",
    cze: "CS",
    czech: "CS",
    cs: "CS",
    ron: "RO",
    rum: "RO",
    romanian: "RO",
    ro: "RO",
    ukr: "UK",
    ukrainian: "UK",
    uk: "UK",
    gre: "EL",
    ell: "EL",
    greek: "EL",
    el: "EL",
    ind: "ID",
    indonesian: "ID",
    id: "ID",
    may: "MS",
    msa: "MS",
    malay: "MS",
    ms: "MS",
    tam: "TA",
    tamil: "TA",
    ta: "TA",
    tel: "TE",
    telugu: "TE",
    te: "TE",
    ben: "BN",
    bengali: "BN",
    bn: "BN",
    yue: "ZH",
    cantonese: "ZH",
  };

  const cache = new Map();
  const pendingIds = new Set();
  let userId = "";
  let accessToken = "";
  let flushTimer = null;
  const BATCH = 40;

  function getCredentials() {
    try {
      var keys = Object.keys(localStorage);
      var key = null;
      for (var i = 0; i < keys.length; i++) {
        if (keys[i].indexOf("jellyfin_credentials") === 0) {
          key = keys[i];
          break;
        }
      }
      if (!key) return { userId: "", accessToken: "" };
      var creds = JSON.parse(localStorage.getItem(key));
      if (!creds || !creds.Servers || !creds.Servers[0]) {
        return { userId: "", accessToken: "" };
      }
      var server = creds.Servers[0];
      return {
        userId: server.UserId || "",
        accessToken: server.AccessToken || "",
      };
    } catch (e) {
      return { userId: "", accessToken: "" };
    }
  }

  function getAuthToken() {
    return accessToken || API_TOKEN || "";
  }

  async function apiFetch(path) {
    var token = getAuthToken();
    if (!token) throw new Error("no auth token");
    // Jellyfin 10.11+/12: X-Emby-Token returns 401. Authorization works.
    const r = await fetch(API_BASE + path, {
      headers: { Authorization: 'MediaBrowser Token="' + token + '"' },
    });
    if (!r.ok) throw new Error(r.status + " " + path);
    return r.json();
  }

  function normalizeLang(raw) {
    if (raw == null) return "";
    return String(raw).trim().toLowerCase().replace(/_/g, "-");
  }

  function isIgnored(norm) {
    if (!norm) return true;
    if (IGNORE[norm]) return true;
    var base = norm.split("-")[0];
    return !!IGNORE[base];
  }

  function isPreferred(norm) {
    if (!norm) return false;
    if (PREFERRED[norm]) return true;
    var base = norm.split("-")[0];
    return !!PREFERRED[base];
  }

  function badgeText(norm) {
    if (TO_BADGE[norm]) return TO_BADGE[norm];
    var base = norm.split("-")[0];
    if (TO_BADGE[base]) return TO_BADGE[base];
    if (base.length <= 3) return base.toUpperCase();
    return base.slice(0, 3).toUpperCase();
  }

  /** First defined audio language: prefer IsDefault, else stream order. */
  function pickPrimary(streams) {
    var audio = [];
    for (var i = 0; i < (streams || []).length; i++) {
      if ((streams[i].Type || "") === "Audio") audio.push(streams[i]);
    }
    if (!audio.length) return null;

    audio.sort(function (a, b) {
      var ad = a.IsDefault ? 0 : 1;
      var bd = b.IsDefault ? 0 : 1;
      return ad - bd;
    });

    for (var j = 0; j < audio.length; j++) {
      var norm = normalizeLang(audio[j].Language);
      if (isIgnored(norm)) continue;
      if (isPreferred(norm)) return { english: true, code: null };
      return { english: false, code: badgeText(norm) };
    }
    return null;
  }

  function pickForeignBadge(streams) {
    var primary = pickPrimary(streams);
    return primary && primary.code ? primary.code : null;
  }

  /** Majority defined primary language across on-disk episodes. */
  function pickFolderBadge(episodes) {
    var counts = {};
    var english = 0;
    var foreign = 0;
    for (var i = 0; i < (episodes || []).length; i++) {
      var ep = episodes[i];
      if ((ep.LocationType || "") === "Virtual" || ep.IsVirtualItem) continue;
      var primary = pickPrimary(ep.MediaStreams);
      if (!primary) continue;
      if (primary.english) {
        english++;
        continue;
      }
      if (!primary.code) continue;
      counts[primary.code] = (counts[primary.code] || 0) + 1;
      foreign++;
    }
    if (!foreign || english > foreign) return null;
    var best = null;
    var bestN = 0;
    for (var code in counts) {
      if (!Object.prototype.hasOwnProperty.call(counts, code)) continue;
      if (counts[code] > bestN) {
        best = code;
        bestN = counts[code];
      }
    }
    return best;
  }

  function buildBadge(code) {
    var div = document.createElement("div");
    div.className = "jf-foreign-lang-badge";
    div.setAttribute("aria-label", "Audio: " + code);
    div.setAttribute("title", "Primary audio: " + code);
    div.textContent = code;
    return div;
  }

  function badgeHost(el) {
    if (el.classList && el.classList.contains("listItem")) {
      return el.querySelector(".listItemImage") || el;
    }
    return el.querySelector(".cardImageContainer") || el;
  }

  function applyBadge(el, code) {
    var host = badgeHost(el);
    var old = host.querySelector(".jf-foreign-lang-badge");
    if (old) old.parentNode.removeChild(old);
    if (!code) return;
    host.appendChild(buildBadge(code));
  }

  function pageItemId() {
    var m = String(location.hash || "").match(/[?&]id=([a-f0-9]{32})/i);
    return m ? m[1] : null;
  }

  function elementItemId(el) {
    if (el.dataset && el.dataset.id) return el.dataset.id;
    if (el.closest && el.closest(".detailImageContainer")) return pageItemId();
    var link = el.querySelector("a[href]");
    if (!link) return null;
    var href = link.getAttribute("href") || "";
    var m = href.match(/[?&]id=([a-f0-9]{32})/i);
    return m ? m[1] : null;
  }

  function elementType(el) {
    return ((el.dataset && el.dataset.type) || "").toLowerCase();
  }

  function skipType(type) {
    return (
      type === "boxset" ||
      type === "folder" ||
      type === "collectionfolder" ||
      type === "person" ||
      type === "actor" ||
      type === "director" ||
      type === "producer" ||
      type === "writer" ||
      type === "gueststar" ||
      type === "musicalbum" ||
      type === "musicartist" ||
      type === "audio" ||
      type === "playlist"
    );
  }

  async function mapPool(items, limit, fn) {
    var next = 0;
    async function worker() {
      while (next < items.length) {
        var idx = next++;
        await fn(items[idx]);
      }
    }
    var workers = [];
    var n = Math.min(limit, items.length);
    for (var w = 0; w < n; w++) workers.push(worker());
    await Promise.all(workers);
  }

  async function fetchFolderBadge(item) {
    var type = (item.Type || "").toLowerCase();
    var path = "";
    if (type === "series") {
      path =
        "/Shows/" +
        item.Id +
        "/Episodes?userId=" +
        userId +
        "&Fields=MediaStreams,LocationType,IsVirtualItem&Limit=1000";
    } else if (type === "season") {
      if (!item.SeriesId) {
        cache.set(item.Id, null);
        return;
      }
      path =
        "/Shows/" +
        item.SeriesId +
        "/Episodes?userId=" +
        userId +
        "&seasonId=" +
        item.Id +
        "&Fields=MediaStreams,LocationType,IsVirtualItem&Limit=1000";
    } else {
      cache.set(item.Id, null);
      return;
    }
    try {
      var data = await apiFetch(path);
      cache.set(item.Id, pickFolderBadge(data.Items || []));
    } catch (e) {
      cache.set(item.Id, null);
    }
  }

  async function flushBatch(ids) {
    if (!ids.length || !userId) return;
    var unique = [];
    var seen = {};
    for (var i = 0; i < ids.length; i++) {
      if (seen[ids[i]] || cache.has(ids[i])) continue;
      seen[ids[i]] = 1;
      unique.push(ids[i]);
    }
    var folders = [];
    for (var start = 0; start < unique.length; start += BATCH) {
      var slice = unique.slice(start, start + BATCH);
      try {
        var data = await apiFetch(
          "/Users/" +
            userId +
            "/Items?Ids=" +
            slice.join(",") +
            "&Fields=MediaStreams,Type,SeriesId&Limit=" +
            slice.length,
        );
        var byId = {};
        var items = data.Items || data || [];
        for (var k = 0; k < items.length; k++) {
          byId[items[k].Id] = items[k];
        }
        for (var s = 0; s < slice.length; s++) {
          var id = slice[s];
          var item = byId[id];
          if (!item) {
            cache.set(id, null);
            continue;
          }
          var type = (item.Type || "").toLowerCase();
          if (type === "series" || type === "season") {
            folders.push(item);
          } else if (type === "movie" || type === "episode" || type === "video") {
            cache.set(id, pickForeignBadge(item.MediaStreams));
          } else {
            cache.set(id, null);
          }
        }
      } catch (e) {
        for (var f = 0; f < slice.length; f++) {
          cache.set(slice[f], null);
        }
      }
    }
    await mapPool(folders, 6, fetchFolderBadge);
  }

  function decorateTarget(el) {
    var id = elementItemId(el);
    if (!id) return;
    if (el.dataset.jfForeignLangDone === id) return;
    var type = elementType(el);
    if (type && skipType(type)) {
      el.dataset.jfForeignLangDone = id;
      return;
    }

    if (!cache.has(id)) {
      pendingIds.add(id);
      scheduleFlush();
      return;
    }

    applyBadge(el, cache.get(id));
    el.dataset.jfForeignLangDone = id;
  }

  function forEachTarget(fn) {
    document.querySelectorAll(".card, .listItem").forEach(fn);
  }

  function scheduleFlush() {
    clearTimeout(flushTimer);
    flushTimer = setTimeout(async function () {
      var ids = Array.from(pendingIds);
      pendingIds.clear();
      await flushBatch(ids);
      forEachTarget(decorateTarget);
    }, 250);
  }

  function scanCards() {
    forEachTarget(decorateTarget);
  }

  var scanTimer = null;
  var observer = new MutationObserver(function () {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scanCards, 300);
  });

  function main() {
    var creds = getCredentials();
    userId = creds.userId;
    accessToken = creds.accessToken;
    if (!userId || !getAuthToken()) {
      setTimeout(main, 1500);
      return;
    }
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("hashchange", scanCards);
    scanCards();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", main);
  } else {
    setTimeout(main, 800);
  }
})();
