import { reportClientError } from "@/lib/client-errors";

window.addEventListener("error", (event) => void reportClientError(event.error));
window.addEventListener("unhandledrejection", (event) => void reportClientError(event.reason));
