import { getMessages } from "@repo/i18n";
import {
  organizeMessages,
  type OrganizeMessages,
} from "../modes/organize-messages";
import {
  normalizeQuarter,
  type EditAction,
  type EditedPage,
} from "./page-edits";

export function pageLabel(
  page: EditedPage,
  index: number,
  messages: OrganizeMessages = getMessages(organizeMessages),
): string {
  return page.kind === "source"
    ? messages.sourcePage(page.sourcePage)
    : messages.blankPage(index + 1);
}

/** 供 aria-live 播报。基于动作执行**前**的页面序列计算。 */
export function describeEdit(
  pages: readonly EditedPage[],
  action: EditAction,
  messages: OrganizeMessages = getMessages(organizeMessages),
): string {
  const { announce } = messages;
  switch (action.type) {
    case "undo":
      return announce.undo;
    case "redo":
      return announce.redo;
    case "reset":
      return announce.reset;
    case "rotateAll":
      return announce.rotateAll(action.delta > 0);
    default:
      break;
  }
  const index = pages.findIndex((page) => page.id === action.id);
  if (index < 0) return "";
  const page = pages[index];
  const label = pageLabel(page, index, messages);
  switch (action.type) {
    case "rotate":
      return announce.rotated(
        label,
        action.delta > 0,
        normalizeQuarter(page.rotationDelta + action.delta),
      );
    case "remove":
      return announce.removed(label);
    case "insertBlankAfter":
      return announce.inserted(label);
    case "move":
      return announce.moved(label, Math.max(0, action.toIndex) + 1);
  }
}
