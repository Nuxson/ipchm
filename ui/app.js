import { hasTauri, normalizeError } from "./js/core.js";
import { init } from "./js/events.js";
import { refreshUI } from "./js/render.js";
import { state } from "./js/state.js";

if (!hasTauri()) {
  document.getElementById("view-root").innerHTML =
    '<div class="loading-state"><div class="empty-state-card"><h3>Интерфейс доступен только внутри приложения</h3><p>Запустите IPCHM через Tauri (например, командой <b>cargo run --manifest-path src-tauri/Cargo.toml</b>).</p></div></div>';
} else {
  init().catch((error) => {
    console.error(error);
    state.loading = false;
    state.fatalError = normalizeError(error);
    refreshUI();
  });
}
