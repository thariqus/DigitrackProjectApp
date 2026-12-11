import { FrappeApp } from "frappe-js-sdk";
import { toast } from "sonner";

const frappe = new FrappeApp(import.meta.env.VITE_FRAPPE_API_URL);

// Show the server's error message (frappe.throw) as a toast, then pass the error on so the
// page's own catch still runs. HtmlRender is a component and cannot be called here.
frappe.axios.interceptors.response.use(undefined, function (error) {
  try {
    const errors = JSON.parse(error?.response?.data?._server_messages || "[]") || [];
    const err = errors.at(-1);
    const message = err ? JSON.parse(err).message : "";
    if (message) {
      toast.error(String(message).replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""));
    } else if (error?.response?.status && error.response.status !== 401) {
      // No message from the server (e.g. an unexpected error): still tell the user it did not work.
      const exception = String(error.response.data?.exception || "").split(":").slice(1).join(":").trim();
      toast.error(exception || "The request failed. Please try again.");
    }
  } catch (parseError) {
    console.error(parseError);
  }
  return Promise.reject(error);
});

export default {
  api: frappe.call(),
  db: frappe.db(),
  auth: frappe.auth(),
  file: frappe.file(),
};
