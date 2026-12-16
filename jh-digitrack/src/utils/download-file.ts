import { serverMessage } from "@/utils/server-message";

/** Fetches a file from a Frappe method and saves it; a failed call throws the server's message. */
export async function downloadFile(url: string, fallbackName: string, errorText: string) {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(serverMessage(body) || errorText);
  }

  const disposition = res.headers.get("Content-Disposition") || "";
  const filename = /filename="?([^";]+)"?/.exec(disposition)?.[1] || fallbackName;
  const href = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
}
