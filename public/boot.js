// Applies the saved look before the first paint (no flash of the light theme). The switcher lives in js/app.js.
(function () {
  var d = document.documentElement, p = {};
  try { p = JSON.parse(localStorage.getItem("iams.look")) || {}; } catch (e) {}
  var theme = p.theme === "light" || p.theme === "dark" ? p.theme : (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  d.dataset.theme = theme;
  d.dataset.style = p.style === "strict" ? "strict" : "soft";
  d.dataset.palette = ["graphite", "sea", "adjara", "clay", "plum"].indexOf(p.palette) > -1 ? p.palette : "adjara";
  try { var l = JSON.parse(localStorage.getItem("iams.lang")) || {}; if (l.ui) d.lang = l.ui; } catch (e) {}
})();
