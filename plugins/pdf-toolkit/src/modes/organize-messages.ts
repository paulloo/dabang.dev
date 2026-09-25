import { defineMessages } from "@repo/i18n";

const capitalize = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);

const pagesEn = (count: number): string =>
  count === 1 ? "1 page" : `${count} pages`;

export type EditSummaryText = {
  total: number;
  original: number;
  rotated: number;
  deleted: number;
};

/**
 * Page-edit copy. `label` values come from `sourcePage` / `blankPage` and are
 * written mid-sentence (lowercase in English); sentence starts capitalize them.
 */
export const organizeMessages = defineMessages<{
  sourcePage: (page: number) => string;
  blankPage: (position: number) => string;
  card: {
    original: (page: number) => string;
    blank: string;
    rotateLeft: (label: string) => string;
    rotateRight: (label: string) => string;
    remove: (label: string) => string;
    more: (label: string) => string;
    insertAfter: (label: string) => string;
    insertBlank: string;
    moveEarlierAria: (label: string) => string;
    moveEarlier: string;
    moveLaterAria: (label: string) => string;
    moveLater: string;
  };
  toolbar: { undo: string; redo: string; rotateAll: string; reset: string };
  summary: (summary: EditSummaryText) => string;
  previewUnavailable: string;
  structureNote: string;
  announce: {
    undo: string;
    redo: string;
    reset: string;
    rotateAll: (right: boolean) => string;
    rotated: (label: string, right: boolean, degrees: number) => string;
    removed: (label: string) => string;
    inserted: (label: string) => string;
    moved: (label: string, position: number) => string;
  };
}>({
  en: {
    sourcePage: (page) => `page ${page}`,
    blankPage: (position) => `the blank page at position ${position}`,
    card: {
      original: (page) => `Orig. ${page}`,
      blank: "Blank",
      rotateLeft: (label) => `Rotate ${label} left 90°`,
      rotateRight: (label) => `Rotate ${label} right 90°`,
      remove: (label) => `Delete ${label}`,
      more: (label) => `More actions for ${label}`,
      insertAfter: (label) => `Insert a blank page after ${label}`,
      insertBlank: "Insert blank page",
      moveEarlierAria: (label) => `Move ${label} earlier`,
      moveEarlier: "Move earlier",
      moveLaterAria: (label) => `Move ${label} later`,
      moveLater: "Move later",
    },
    toolbar: {
      undo: "Undo",
      redo: "Redo",
      rotateAll: "Rotate all right 90°",
      reset: "Reset",
    },
    summary: ({ total, original, rotated, deleted }) =>
      `${pagesEn(total)} (originally ${original}) · ${rotated} rotated · ${deleted} deleted`,
    previewUnavailable:
      "Previews aren't available, but you can still work by page number.",
    structureNote:
      "Bookmarks, outlines and other document-level structure may not be kept when pages are copied.",
    announce: {
      undo: "Undone",
      redo: "Redone",
      reset: "Reset to the original pages",
      rotateAll: (right) => `All pages rotated ${right ? "right" : "left"}`,
      rotated: (label, right, degrees) =>
        `${capitalize(label)} rotated ${right ? "right" : "left"}, now at ${degrees}°`,
      removed: (label) => `Deleted ${label}. You can undo this.`,
      inserted: (label) => `Inserted a blank page after ${label}`,
      moved: (label, position) =>
        `${capitalize(label)} moved to position ${position}`,
    },
  },
  zh: {
    sourcePage: (page) => `第 ${page} 页`,
    blankPage: (position) => `第 ${position} 位的空白页`,
    card: {
      original: (page) => `原 ${page}`,
      blank: "空白",
      rotateLeft: (label) => `将${label}左转 90 度`,
      rotateRight: (label) => `将${label}右转 90 度`,
      remove: (label) => `删除${label}`,
      more: (label) => `${label}的更多操作`,
      insertAfter: (label) => `在${label}后插入空白页`,
      insertBlank: "插入空白页",
      moveEarlierAria: (label) => `将${label}前移`,
      moveEarlier: "前移",
      moveLaterAria: (label) => `将${label}后移`,
      moveLater: "后移",
    },
    toolbar: {
      undo: "撤销",
      redo: "重做",
      rotateAll: "全部右转 90°",
      reset: "重置",
    },
    summary: ({ total, original, rotated, deleted }) =>
      `共 ${total} 页（原 ${original} 页）· 已旋转 ${rotated} 页 · 已删除 ${deleted} 页`,
    previewUnavailable: "无法生成预览，仍可按页码操作。",
    structureNote: "复制页面时，书签、大纲等文档级结构可能不会保留。",
    announce: {
      undo: "已撤销",
      redo: "已重做",
      reset: "已重置为原始页面",
      rotateAll: (right) => `全部页面已${right ? "右" : "左"}转`,
      rotated: (label, right, degrees) =>
        `${label}已${right ? "右" : "左"}转，现为 ${degrees} 度`,
      removed: (label) => `已删除${label}，可撤销`,
      inserted: (label) => `已在${label}后插入空白页`,
      moved: (label, position) => `${label}已移到第 ${position} 位`,
    },
  },
});

export type OrganizeMessages = (typeof organizeMessages)["en"];
