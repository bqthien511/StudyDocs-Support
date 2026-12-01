const OFFSCREEN_URL = "offscreen/offscreen.html";
let creating = null;

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === "docsave/download") {
    downloadStudocu(message, sender).then(respond).catch((error) => respond({ ok: false, error: String(error?.message || error) }));
    return true;
  }
  if (message?.type === "docsave/generic-download") {
    downloadGeneric(message).then(respond).catch((error) => respond({ ok: false, error: String(error?.message || error) }));
    return true;
  }
  if (message?.type === "docsave/ping") {
    respond({ ok: true });
    return false;
  }
  return false;
});

async function ensureOffscreen() {
  if (chrome.offscreen.hasDocument && (await chrome.offscreen.hasDocument())) return;
  if (!creating) {
    creating = chrome.offscreen
      .createDocument({
        url: OFFSCREEN_URL,
        reasons: ["BLOBS"],
        justification: "Tao blob URL de tai file PDF ve may"
      })
      .finally(() => {
        creating = null;
      });
  }
  await creating;
}

async function toBlobUrl(base64, mime) {
  await ensureOffscreen();
  const response = await chrome.runtime.sendMessage({
    target: "docsave-offscreen",
    type: "blob-url",
    base64,
    mime
  });
  if (!response?.url) throw new Error("Khong tao duoc blob URL");
  return response.url;
}

async function printTabToPdf(tabId, paper) {
  await chrome.debugger.attach({ tabId }, "1.3");
  try {
    const params = {
      printBackground: true,
      preferCSSPageSize: true,
      transferMode: "ReturnAsBase64",
      marginTop: 0,
      marginBottom: 0,
      marginLeft: 0,
      marginRight: 0
    };
    if (paper?.w > 0 && paper?.h > 0) {
      params.paperWidth = (paper.w + 4) / 96;
      params.paperHeight = (paper.h + 4) / 96;
    }
    const result = await chrome.debugger.sendCommand({ tabId }, "Page.printToPDF", params);
    if (!result?.data) throw new Error("Chrome khong tra ve du lieu PDF");
    return result.data;
  } finally {
    try {
      await chrome.debugger.detach({ tabId });
    } catch (_) {}
  }
}

async function savePdf(base64, filename) {
  const url = await toBlobUrl(base64, "application/pdf");
  const downloadId = await chrome.downloads.download({
    url,
    filename,
    saveAs: false,
    conflictAction: "uniquify"
  });
  return downloadId;
}

async function sendAfterPrint(tabId, frameId) {
  try {
    await chrome.tabs.sendMessage(
      tabId,
      { target: "docsave-page", cmd: "after-print" },
      typeof frameId === "number" ? { frameId } : undefined
    );
  } catch (_) {}
}

async function downloadStudocu(message, sender) {
  const tabId = message.tabId || sender?.tab?.id;
  const frameId =
    typeof message.frameId === "number" ? message.frameId : sender?.frameId || 0;
  if (!tabId) return { ok: false, error: "Khong tim thay tab" };

  let prep;
  try {
    prep = await chrome.tabs.sendMessage(
      tabId,
      {
        target: "docsave-page",
        cmd: "prepare-print",
        speed: message.speed || "normal"
      },
      { frameId }
    );
  } catch (error) {
    return { ok: false, error: "Khong ket noi duoc trang: " + String(error?.message || error) };
  }
  if (!prep?.ok) return prep || { ok: false, error: "Khong chuan bi duoc tai lieu" };

  if (frameId !== 0) {
    try {
      await chrome.tabs.sendMessage(
        tabId,
        { target: "docsave-page", cmd: "open-print", speed: message.speed || "normal" },
        { frameId }
      );
      return { ok: true, dialog: true, filename: prep.filename, pageCount: prep.pageCount };
    } catch (error) {
      return { ok: false, error: "Khong mo duoc hop thoai in: " + String(error?.message || error) };
    }
  }

  let base64;
  try {
    base64 = await printTabToPdf(tabId, prep.paper);
  } catch (error) {
    await sendAfterPrint(tabId, frameId);
    return {
      ok: false,
      canPrint: true,
      error:
        "Khong in PDF truc tiep duoc (" +
        String(error?.message || error) +
        "). Hay dong DevTools neu dang mo roi thu lai, hoac dung In / Luu PDF."
    };
  }

  if (prep.pageCount > 1 && base64.length < 30000) {
    try {
      await chrome.tabs.sendMessage(
        tabId,
        { target: "docsave-page", cmd: "open-print", speed: message.speed || "normal" },
        { frameId }
      );
      return {
        ok: true,
        dialog: true,
        fallback: true,
        filename: prep.filename,
        pageCount: prep.pageCount
      };
    } catch (_) {}
  }

  try {
    const downloadId = await savePdf(base64, prep.filename);
    return { ok: true, downloadId, filename: prep.filename, pageCount: prep.pageCount };
  } catch (error) {
    return { ok: false, canPrint: true, error: "Khong luu duoc file: " + String(error?.message || error) };
  } finally {
    await sendAfterPrint(tabId, frameId);
  }
}

async function downloadGeneric(message) {
  const tabId = message.tabId;
  if (!tabId) return { ok: false, error: "Khong tim thay tab" };
  let base64;
  try {
    base64 = await printTabToPdf(tabId);
  } catch (error) {
    return {
      ok: false,
      canPrint: true,
      error: "Khong in PDF truc tiep duoc (" + String(error?.message || error) + ")."
    };
  }
  try {
    const downloadId = await savePdf(base64, message.filename || "document.pdf");
    return { ok: true, downloadId, filename: message.filename };
  } catch (error) {
    return { ok: false, error: "Khong luu duoc file: " + String(error?.message || error) };
  }
}
