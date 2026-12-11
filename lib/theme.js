const THEME_COOKIE = "lantern-theme";

export const THEME_COLORS = {
  light: "#f2ecdf",
  dark: "#171511",
};

export function documentTheme() {
  if (typeof document === "undefined") return "light";
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

export function applyTheme(theme) {
  if (typeof document === "undefined") return;
  const next = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", next);
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${THEME_COOKIE}=${next}; Max-Age=31536000; Path=/; SameSite=Lax${secure}`;
  } catch {
    // Cookies can be blocked; the current page still switches correctly.
  }
}
