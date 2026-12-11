// Small helpers shared by the newer admin and dashboard screens.
import { getJWT } from "./auth.js";

export const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
export const day = v => {
  if (!v) return "";
  const d = new Date(String(v).length === 10 ? `${v}T00:00:00` : v);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};

// Opens a private file in a new tab. The tab is opened first, while the click still counts as a user gesture.
export async function openFile(url, button) {
  button.disabled = true;
  const win = window.open("", "_blank");
  try {
    if (!win) throw new Error("Pop-up blocked. Allow pop-ups and try again.");
    win.opener = null;
    const response = await fetch(url, { headers: { Authorization: `Bearer ${await getJWT()}` } });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "Unable to open this file.");
    const blobUrl = URL.createObjectURL(await response.blob());
    win.location.href = blobUrl;
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  } catch (error) {
    if (win && !win.closed) win.close();
    alert(error.message);
  } finally {
    button.disabled = false;
  }
}

const MIME = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel", csv: "text/csv",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", zip: "application/zip"
};
export async function uploadPrivate(folder, file) {
  const type = MIME[file.name.toLowerCase().split(".").pop()];
  if (!type) throw new Error("This file type is not allowed.");
  if (file.size > 25 * 1024 * 1024) throw new Error("Files can be up to 25 MB.");
  const { upload } = await import("https://cdn.jsdelivr.net/npm/@vercel/blob@2.8.0/client/+esm");
  return upload(`${folder}${Date.now()}-${file.name}`, file, {
    access: "private", contentType: type, handleUploadUrl: `${location.origin}/api/upload`,
    headers: { Authorization: `Bearer ${await getJWT()}` }
  });
}
