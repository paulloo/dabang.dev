/** pdf.js 按需 fetch 的运行时资源，由宿主部署（见 `../vite-assets.mjs`）。 */
export type PdfjsAssetUrls = {
  cMapUrl: string;
  standardFontDataUrl: string;
  wasmUrl: string;
  iccUrl: string;
};

/** 必须与 `../vite-assets.mjs` 的 PDFJS_ASSET_DEST 保持一致。 */
const PDFJS_ASSET_BASE = "/_studio/pdfjs";

/** pdf.js 要求每个 URL 以斜杠结尾，否则会拼出 `.../cmapsAdobe-GB1-UCS2.bcmap`。 */
export const PDFJS_ASSETS: PdfjsAssetUrls = {
  cMapUrl: `${PDFJS_ASSET_BASE}/cmaps/`,
  standardFontDataUrl: `${PDFJS_ASSET_BASE}/standard_fonts/`,
  wasmUrl: `${PDFJS_ASSET_BASE}/wasm/`,
  iccUrl: `${PDFJS_ASSET_BASE}/iccs/`,
};
