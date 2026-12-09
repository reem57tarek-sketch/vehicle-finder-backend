// Light/dark theme for Swagger UI. The choice is remembered in the browser and defaults to the OS setting.
const css = `
.swagger-ui .topbar { display: none; }
html { color-scheme: light; }
html.vf-dark { color-scheme: dark; background: #0f0f10; }
html.vf-dark body { background: #0f0f10; }
html.vf-dark #swagger-ui { filter: invert(100%) hue-rotate(180deg) brightness(0.92) contrast(1.05); }
html.vf-dark #swagger-ui .microlight, html.vf-dark #swagger-ui img { filter: invert(100%) hue-rotate(180deg); }
.swagger-ui .info { margin: 24px 0 16px; }
#vf-theme-toggle { position: fixed; top: 12px; right: 16px; z-index: 9999; padding: 8px 14px; border-radius: 999px;
  border: 1px solid #8b8b8b; background: #fff; color: #222; cursor: pointer; font: 600 13px system-ui, sans-serif; }
html.vf-dark #vf-theme-toggle { background: #262626; color: #eee; border-color: #666; }
`;
const js = `
(function () {
  var KEY = "vf-theme", root = document.documentElement, mode, button;
  function read() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function write(value) { try { localStorage.setItem(KEY, value); } catch (e) {} }
  function apply() {
    root.classList.toggle("vf-dark", mode === "dark");
    if (button) button.textContent = mode === "dark" ? "\\u2600\\uFE0F Light" : "\\uD83C\\uDF19 Dark";
  }
  function start() {
    if (button) return;
    mode = read() || (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    button = document.createElement("button");
    button.id = "vf-theme-toggle";
    button.type = "button";
    button.setAttribute("aria-label", "Toggle dark mode");
    button.onclick = function () { mode = mode === "dark" ? "light" : "dark"; write(mode); apply(); };
    document.body.appendChild(button);
    apply();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
`;
module.exports = { css, js };
