// The burger in the phone top bar opens the Basecoat sidebar. Everything else (backdrop, Esc, closing on a tap, focus) is Basecoat's.
document.getElementById("sidebar-toggle")?.addEventListener("click", () => document.getElementById("sidebar")?.toggle?.());
