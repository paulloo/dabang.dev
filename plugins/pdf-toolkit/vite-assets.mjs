import { cp } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

const require = createRequire(import.meta.url);

/**
 * @file pdf.js 的运行时静态资源（CMap / 标准字体 / wasm 解码器 / ICC 配置）不会进入
 * JS bundle，渲染时按需 fetch。插件 manifest 声明 `network: false`，所以宿主必须把
 * 它们跟自己一起部署，不能回退到 pdf.js 默认的 CDN 路径。
 *
 * 这里没有用 vite-plugin-static-copy：它会无条件把源文件相对 vite root 的整段目录
 * 结构拼到 dest 下，而 bun 的真实包路径是 `node_modules/.bun/pdfjs-dist@<版本>/...`，
 * 产物会变成带版本号的深层嵌套目录。自己 cp 目录反而更短也更稳。
 */

/** 必须与 `src/config.ts` 的 PDFJS_ASSET_BASE 保持一致。 */
export const PDFJS_ASSET_DEST = "_studio/pdfjs";

/**
 * 缺 cmaps 时使用预定义 CMap 的中文 PDF 会渲染成乱码，缺 standard_fonts 时未嵌入
 * 标准 14 字体的 PDF 会掉字，因此这两项不是可选优化。wasm 供 JPEG2000 / JBIG2 解码，
 * iccs 供预定义 ICC 色彩空间。
 */
const ASSET_DIRECTORIES = ["cmaps", "standard_fonts", "wasm", "iccs"];

function pdfjsRoot() {
  return dirname(require.resolve("pdfjs-dist/package.json"));
}

/**
 * 把 pdf.js 的运行时资源提供给宿主：dev 下重写到 Vite 的 `/@fs/` 通道，
 * build 时整目录拷进产物。
 *
 * @param {string} [dest] 相对 `build.outDir` 的目标目录，同时也是 URL 前缀
 * @returns {import("vite").Plugin}
 */
export function pdfjsAssets(dest = PDFJS_ASSET_DEST) {
  const root = pdfjsRoot();
  const urlBase = `/${dest}/`;
  /** @type {string} */
  let outDir;

  return {
    name: "pdf-toolkit:pdfjs-assets",

    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
      // /@fs/ 只服务白名单内的路径，bun store 在项目 node_modules 之外，必须放行。
      // 必须在此追加而不是从 config() 返回：后者会整个替换掉 Vite 算好的默认
      // 白名单（工作区根目录），导致项目自身的文件反被拦下。
      config.server.fs.allow.push(root);
    },

    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url?.startsWith(urlBase)) {
          req.url = `/@fs${root}/${req.url.slice(urlBase.length)}`;
        }
        next();
      });
    },

    async writeBundle() {
      await Promise.all(
        ASSET_DIRECTORIES.map((directory) =>
          cp(join(root, directory), join(outDir, dest, directory), {
            recursive: true,
          }),
        ),
      );
    },
  };
}
