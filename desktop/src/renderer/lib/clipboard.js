export async function copyText(text, options = {}) {
  const value = String(text ?? "");
  const clipboard = "clipboard" in options ? options.clipboard : (typeof navigator !== "undefined" ? navigator.clipboard : undefined);
  const doc = "document" in options ? options.document : (typeof document !== "undefined" ? document : undefined);
  try {
    if (clipboard && typeof clipboard.writeText === "function") {
      await clipboard.writeText(value);
      return true;
    }
  } catch { /* fall through to the textarea fallback */ }
  if (!doc || typeof doc.createElement !== "function" || !doc.body || typeof doc.body.appendChild !== "function") return false;
  let area;
  try {
    area = doc.createElement("textarea");
    area.value = value;
    if (typeof area.setAttribute === "function") area.setAttribute("readonly", "");
    if (area.style) { area.style.position = "fixed"; area.style.left = "-9999px"; area.style.opacity = "0"; }
    doc.body.appendChild(area);
    if (typeof area.select === "function") area.select();
    const ok = typeof doc.execCommand === "function" ? Boolean(doc.execCommand("copy")) : false;
    return ok;
  } catch { return false; }
  finally { try { area?.remove?.(); } catch { /* best effort cleanup */ } }
}
