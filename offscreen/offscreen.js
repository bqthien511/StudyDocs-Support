chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.target !== "docsave-offscreen" || message?.type !== "blob-url") return false;
  try {
    const binary = atob(message.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: message.mime || "application/pdf" }));
    setTimeout(() => URL.revokeObjectURL(url), 120000);
    respond({ url });
  } catch (error) {
    respond({ error: String(error?.message || error) });
  }
  return true;
});
