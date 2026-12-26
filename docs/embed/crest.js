import { bundledCrest } from "../lib/team-artwork.js";
const assets = window.__STRIKESIGNAL_TEAM_ASSETS__ || {};
function initials(text) {
  return String(text || "?")
    .trim()
    .split(/\s+/)
    .map((part) => part.charAt(0))
    .join("")
    .slice(0, 3)
    .toUpperCase();
}
export function attachCrests(root) {
  for (const node of root.querySelectorAll("[data-club]")) {
    const name = node.getAttribute("data-club");
    const key = name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    const url = bundledCrest(key) || assets[key]?.logo_url;
    node.textContent = initials(name);
    if (!url) continue;
    const image = new Image();
    image.alt = "";
    if (url.endsWith("/ninjas_in_pyjamas.png"))
      image.dataset.key = "ninjas_in_pyjamas";
    image.referrerPolicy = "no-referrer";
    image.decoding = "async";
    image.addEventListener("load", () => node.replaceWith(image), {
      once: true,
    });
    image.src = url;
  }
}
