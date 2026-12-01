/** The pure-JS core of qrcode 1.5.4: no Node modules, so it bundles for React Native. */
declare module "qrcode/lib/core/qrcode" {
  export function create(text: string, options?: { errorCorrectionLevel?: "L" | "M" | "Q" | "H" }): {
    modules: { size: number; get(row: number, col: number): number | boolean };
  };
}
