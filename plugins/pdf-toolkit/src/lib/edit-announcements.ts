import {
  normalizeQuarter,
  pageLabel,
  type EditAction,
  type EditedPage,
} from "./page-edits";

/** 供 aria-live 播报。基于动作执行**前**的页面序列计算。 */
export function describeEdit(
  pages: readonly EditedPage[],
  action: EditAction,
): string {
  switch (action.type) {
    case "undo":
      return "已撤销";
    case "redo":
      return "已重做";
    case "reset":
      return "已重置为原始页面";
    case "rotateAll":
      return `全部页面已${action.delta > 0 ? "右" : "左"}转`;
    default:
      break;
  }
  const index = pages.findIndex((page) => page.id === action.id);
  if (index < 0) return "";
  const page = pages[index];
  const label = pageLabel(page, index);
  switch (action.type) {
    case "rotate":
      return `${label}已${action.delta > 0 ? "右" : "左"}转，现为 ${normalizeQuarter(page.rotationDelta + action.delta)} 度`;
    case "remove":
      return `已删除${label}，可撤销`;
    case "insertBlankAfter":
      return `已在${label}后插入空白页`;
    case "move":
      return `${label}已移到第 ${Math.max(0, action.toIndex) + 1} 位`;
  }
}
