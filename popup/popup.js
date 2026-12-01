const NATIVE_NS = "studocu-native-print";
const SPEED_KEY = "docsave:speed";

const SPEEDS = {
  1: { label: "Chậm", scrollStep: 0.125 },
  2: { label: "Vừa", scrollStep: 0.25 },
  3: { label: "Nhanh", scrollStep: 0.5 },
  4: { label: "Rất nhanh", scrollStep: 1 }
};

const OLD_SPEEDS = { 1: "slow", 2: "normal", 3: "fast", 4: "fast" };

const elements = {
  host: document.getElementById("host"),
  docTitle: document.getElementById("docTitle"),
  docMeta: document.getElementById("docMeta"),
  studocu: document.getElementById("studocu"),
  other: document.getElementById("other"),
  speed: document.getElementById("speed"),
  download: document.getElementById("download"),
  restore: document.getElementById("restore"),
  clearcookies: document.getElementById("clearcookies"),
  odownload: document.getElementById("odownload"),
  oprint: document.getElementById("oprint"),
  log: document.getElementById("log")
};

let tab = null;
let site = "none";
let currentUrl = null;
let busy = false;
let injected = false;
let frameId = 0;
let pollTimer = null;

function setLog(text, kind) {
  elements.log.textContent = text || "";
  elements.log.className = "log" + (kind ? " " + kind : "");
}

function setBusy(value) {
  busy = value;
  [
    elements.download,
    elements.restore,
    elements.clearcookies,
    elements.odownload,
    elements.oprint
  ].forEach((button) => {
    button.disabled = value;
  });
}

function siteName(hostname) {
  const host = String(hostname || "").replace(/^www\./i, "");
  const match = host.match(
    /(studocu\.(?:com|vn|id)|studeersnel\.nl|scribd\.com|slideshare\.net)$/i
  );
  return match ? match[1].toLowerCase() : host;
}

function cleanTitle() {
  return String(tab?.title || "document")
    .replace(/\s*[|–-]\s*(Studocu|Studeersnel|Scribd|SlideShare).*$/i, "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^[ .]+|[ .]+$/g, "")
    .slice(0, 140);
}

function sendToPage(message) {
  return chrome.tabs.sendMessage(
    tab.id,
    { target: "docsave-page", ...message },
    { frameId }
  );
}

async function ensureContent() {
  if (injected) return true;
  const allFrames = site === "other";
  try {
    const pong = await sendToPage({ cmd: "ping" });
    if (pong?.ok) {
      injected = true;
      return true;
    }
  } catch (_) {}

  try {
    await chrome.scripting.insertCSS({
      target: { tabId: tab.id, allFrames },
      files: ["content/content.css"]
    });
  } catch (_) {}

  await chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames },
    files: ["content/content.js"]
  });
  await new Promise((resolve) => setTimeout(resolve, 150));
  injected = true;
  return true;
}

async function findFrame() {
  if (!tab?.id || frameId || site !== "other") return frameId;
  let frames = [];
  try {
    frames = (await chrome.webNavigation.getAllFrames({ tabId: tab.id })) || [];
  } catch (_) {
    frames = [{ frameId: 0 }];
  }
  let best = null;
  for (const frame of frames) {
    try {
      const pong = await chrome.tabs.sendMessage(
        tab.id,
        { target: "docsave-page", cmd: "ping" },
        { frameId: frame.frameId }
      );
      if (pong?.ok && pong.detected > 0 && (!best || pong.detected > best.detected)) {
        best = { frameId: frame.frameId, detected: pong.detected };
      }
    } catch (_) {}
  }
  if (best) frameId = best.frameId;
  return frameId;
}

async function injectNative() {
  try {
    await chrome.scripting.insertCSS({
      target: { tabId: tab.id, frameIds: [0] },
      files: ["native-print.css"]
    });
  } catch (_) {}
  await chrome.scripting.executeScript({
    target: { tabId: tab.id, frameIds: [0] },
    files: ["vendor/qrcode.js", "native-print.js"]
  });
  await new Promise((resolve) => setTimeout(resolve, 120));
}

async function sendNative(command, options) {
  const message = { namespace: NATIVE_NS, command, ...(options ? { options } : {}) };
  try {
    return await chrome.tabs.sendMessage(tab.id, message, { frameId: 0 });
  } catch (_) {
    await injectNative();
    return chrome.tabs.sendMessage(tab.id, message, { frameId: 0 });
  }
}

async function setPrintTitle() {
  const name = `[${siteName(currentUrl.hostname)}] - ${cleanTitle()}`;
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [0] },
      func: (title) => {
        document.title = title;
      },
      args: [name]
    });
  } catch (_) {}
  return name;
}

function renderNative(state) {
  if (!state || typeof state !== "object") return;
  if (state.pageCount) {
    const parts = [`${state.pageCount} trang`];
    if (state.textPageCount !== undefined) parts.push(`${state.textPageCount} có chữ`);
    elements.docMeta.textContent = parts.join(" • ");
  }
  if (state.phase === "printing") {
    elements.restore.hidden = false;
    setLog(
      `${state.message || "Đã chuẩn bị xong."} — chọn "Save as PDF" rồi Lưu.`,
      "done"
    );
  } else if (state.phase === "preparing") {
    elements.restore.hidden = true;
    setLog(state.message || "Đang chuẩn bị…");
  } else if (state.phase === "error") {
    elements.restore.hidden = true;
    setLog(state.message || "Không chuẩn bị được trang.", "error");
  }
}

function startPoll() {
  stopPoll();
  pollTimer = setInterval(async () => {
    try {
      renderNative(
        await chrome.tabs.sendMessage(
          tab.id,
          { namespace: NATIVE_NS, command: "status" },
          { frameId: 0 }
        )
      );
    } catch (_) {
      stopPoll();
    }
  }, 700);
}

function stopPoll() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

async function connectNative() {
  try {
    await injectNative();
    const state = await sendNative("status");
    renderNative(state);
    if (state?.phase === "idle") {
      elements.docMeta.textContent = "Sẵn sàng";
      if (!elements.log.textContent) setLog('Bấm "Tải PDF" để chuẩn bị và mở hộp thoại in.');
    }
    startPoll();
  } catch (error) {
    setLog("Không kết nối được trang. Thử F5 rồi mở lại.", "error");
  }
}

async function runNativePrint() {
  if (busy) return;
  setBusy(true);
  stopPoll();
  setLog("Đang nạp đủ trang và dựng bố cục in… giữ tab, đừng cuộn.");
  try {
    const printTitle = await setPrintTitle();
    const selected = SPEEDS[elements.speed.value] || SPEEDS[2];
    const state = await sendNative("start", {
      scrollStep: selected.scrollStep,
      printTitle,
      docTitle: cleanTitle()
    });
    renderNative(state);
    if (state?.phase === "error") throw new Error(state.message);
    startPoll();
  } catch (error) {
    setLog(String(error?.message || error), "error");
  } finally {
    setBusy(false);
  }
}

async function runNativeRestore() {
  if (busy) return;
  setBusy(true);
  stopPoll();
  try {
    await sendNative("restore");
    elements.restore.hidden = true;
    elements.docMeta.textContent = "Sẵn sàng";
    setLog("Đã khôi phục trang.");
  } catch (error) {
    setLog(String(error?.message || error), "error");
  } finally {
    setBusy(false);
  }
}

async function refreshOther() {
  try {
    await ensureContent();
    await findFrame();
    const status = await sendToPage({ cmd: "status" });
    if (status?.ok) {
      elements.docTitle.textContent = status.title || tab.title || "—";
      const count = status.pageCount || status.detected;
      if (count) elements.docMeta.textContent = `${count} trang`;
      if (status.reader) {
        elements.restore.hidden = false;
        elements.docMeta.textContent += " • đang xử lý";
      }
    }
  } catch (_) {
    setLog("Không đọc được trang. Thử F5.", "error");
  }
}

async function runOtherDownload() {
  if (busy) return;
  setBusy(true);
  setLog("Đang nạp và in PDF…");
  try {
    await ensureContent();
    await findFrame();
    const result = await chrome.runtime.sendMessage({
      type: "docsave/download",
      tabId: tab.id,
      frameId,
      speed: OLD_SPEEDS[elements.speed.value] || "normal"
    });
    if (result?.ok && result.dialog) {
      setLog(
        `Đã mở hộp thoại in (${result.pageCount} trang). Chọn "Save as PDF".`,
        "done"
      );
      elements.restore.hidden = false;
      return;
    }
    if (result?.ok) {
      setLog(`Đã tải: ${result.filename}`, "done");
      elements.restore.hidden = false;
      return;
    }
    setLog(result?.error || "Không tạo được PDF.", "error");
  } catch (error) {
    setLog(String(error?.message || error), "error");
  } finally {
    setBusy(false);
  }
}

async function runOtherPrint() {
  if (busy) return;
  setBusy(true);
  try {
    await ensureContent();
    await findFrame();
    await sendToPage({ cmd: "print", speed: OLD_SPEEDS[elements.speed.value] || "normal" });
    setLog('Đã mở hộp thoại in. Chọn "Save as PDF".');
    elements.restore.hidden = false;
  } catch (error) {
    setLog(String(error?.message || error), "error");
  } finally {
    setBusy(false);
  }
}

async function runOtherRestore() {
  if (busy) return;
  setBusy(true);
  try {
    await ensureContent();
    await findFrame();
    await sendToPage({ cmd: "restore" });
    elements.restore.hidden = true;
    elements.docMeta.textContent = "Sẵn sàng";
    setLog("Đã khôi phục trang.");
  } catch (error) {
    setLog(String(error?.message || error), "error");
  } finally {
    setBusy(false);
  }
}

async function clearCookiesAndReload() {
  if (busy) return;
  setBusy(true);
  setLog("Đang xóa cookie Studocu…");
  try {
    const cookies = await chrome.cookies.getAll({});
    let count = 0;
    for (const cookie of cookies) {
      if (!/studocu|studeersnel/i.test(cookie.domain)) continue;
      const domain = cookie.domain.replace(/^\./, "");
      const url = `${cookie.secure ? "https" : "http"}://${domain}${cookie.path}`;
      try {
        await chrome.cookies.remove({ url, name: cookie.name, storeId: cookie.storeId });
        count += 1;
      } catch (_) {}
    }
    setLog(`Đã xóa ${count} cookie. Đang tải lại trang…`, "done");
    await chrome.tabs.reload(tab.id);
    window.close();
  } catch (error) {
    setLog(String(error?.message || error), "error");
    setBusy(false);
  }
}

async function init() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) {
    setLog("Không xác định được tab đang mở.", "error");
    return;
  }

  try {
    currentUrl = new URL(tab.url);
  } catch (_) {
    setLog("Trang này không hỗ trợ.", "error");
    return;
  }

  const hostname = currentUrl.hostname;
  const isStudocu = /(^|\.)(studocu\.(?:com|vn|id)|studeersnel\.nl)$/i.test(hostname);
  const isIframe = /(^|\.)(scribd\.com|slideshare\.net)$/i.test(hostname);
  site = isStudocu ? "studocu" : isIframe ? "other" : "none";

  elements.host.textContent = hostname + (isStudocu || isIframe ? " • tài liệu" : " • không hỗ trợ");
  elements.docTitle.textContent = tab.title || "—";

  if (site === "none") {
    elements.docMeta.textContent = "Mở tài liệu Studocu/Scribd trước.";
    setLog("Extension chỉ chạy trên trang tài liệu Studocu, Scribd, SlideShare.", "error");
    elements.restore.hidden = true;
    return;
  }

  elements.studocu.hidden = site !== "studocu";
  elements.other.hidden = site !== "other";

  const stored = await chrome.storage.local.get(SPEED_KEY);
  elements.speed.value = stored?.[SPEED_KEY] || "2";
  elements.speed.addEventListener("change", () => {
    chrome.storage.local.set({ [SPEED_KEY]: elements.speed.value });
  });

  if (site === "studocu") {
    elements.docMeta.textContent = "Sẵn sàng";
    elements.download.addEventListener("click", runNativePrint);
    elements.clearcookies.addEventListener("click", clearCookiesAndReload);
    elements.restore.addEventListener("click", runNativeRestore);
    await connectNative();
  } else {
    elements.docMeta.textContent = "Sẵn sàng";
    elements.odownload.addEventListener("click", runOtherDownload);
    elements.oprint.addEventListener("click", runOtherPrint);
    elements.restore.addEventListener("click", runOtherRestore);
    chrome.runtime.onMessage.addListener((message) => {
      if (message?.type === "docsave/progress") {
        setLog(message.message || "");
        if (message.pageCount) elements.docMeta.textContent = `${message.pageCount} trang`;
      }
    });
    await refreshOther();
  }
}

window.addEventListener("pagehide", stopPoll);
init().catch((error) => setLog(String(error?.message || error), "error"));
