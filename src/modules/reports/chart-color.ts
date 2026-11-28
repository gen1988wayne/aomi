/** WCAG contrast between two #rrggbb colours. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const SURFACE = { light: "#ffffff", dark: "#1e1b19" } as const;
const FALLBACK = { light: "#6f6760", dark: "#a99f97" } as const;

/** Brand colour for chart marks when it stands out (>= 3:1) on the card; otherwise a neutral ink. */
export function chartColor(brand: string, theme: "light" | "dark"): string {
  return /^#[0-9a-f]{6}$/i.test(brand) && contrast(brand, SURFACE[theme]) >= 3 ? brand : FALLBACK[theme];
}
