import { defineMessages } from "@repo/i18n";

export type RiskKey = "unknown" | "gps" | "fingerprint" | "clean";
export type StatusKey = "reading" | "ready" | "cleaning" | "error";
export type StripErrorKey = "failed" | "notJpeg" | "notWebp" | "unsupported";

type Fact = { tag: string; text: string };

export type ImagePrivacyMessages = {
  hero: {
    title: string;
    copyLead: string;
    copyEmphasis: string;
    copyEnd: string;
    factsLabel: string;
    facts: readonly [Fact, Fact, Fact];
  };
  workspaceLabel: string;
  dropZone: { label: string; title: string; hint: string };
  rejectedItem: (name: string, reason: string) => string;
  skipped: (list: string) => string;
  readFailed: string;
  summary: { images: (count: number) => string; gps: string; cleaned: string };
  risk: Record<RiskKey, string>;
  status: Record<StatusKey, string>;
  chips: {
    camera: (value: string) => string;
    takenAt: (value: string) => string;
    software: (value: string) => string;
    tagCount: (count: number) => string;
  };
  viewAll: string;
  download: string;
  removeLabel: (name: string) => string;
  clearList: string;
  downloadZip: string;
  cleaning: string;
  cleanAll: (count: number) => string;
  stripErrors: Record<StripErrorKey, string>;
};

export const imagePrivacyMessages = defineMessages<ImagePrivacyMessages>({
  en: {
    hero: {
      title: "Strip private data from your photos",
      copyLead:
        "Remove GPS location, camera model and capture time without touching quality or format. It all happens locally in your browser — ",
      copyEmphasis: "files never leave this device",
      copyEnd: ".",
      factsLabel: "Highlights",
      facts: [
        {
          tag: "Lossless",
          text: "Pixels and format stay exactly as they were",
        },
        { tag: "Local", text: "No uploads, no network requests" },
        { tag: "Batch", text: "Clean many images at once and zip them up" },
      ],
    },
    workspaceLabel: "Privacy cleanup workspace",
    dropZone: {
      label: "Choose or drop JPEG, PNG or WebP images",
      title: "Drop images here or click to choose",
      hint: "JPEG · PNG · WebP, several at once",
    },
    rejectedItem: (name, reason) => `${name} (${reason})`,
    skipped: (list) => `Skipped: ${list}`,
    readFailed: "Couldn't read metadata",
    summary: {
      images: (count) => (count === 1 ? "image" : "images"),
      gps: "with GPS location",
      cleaned: "cleaned",
    },
    risk: {
      unknown: "No metadata found",
      gps: "Contains GPS location",
      fingerprint: "Contains device / time",
      clean: "Nothing sensitive found",
    },
    status: {
      reading: "Reading",
      ready: "Ready to clean",
      cleaning: "Cleaning",
      error: "Failed",
    },
    chips: {
      camera: (value) => `Camera ${value}`,
      takenAt: (value) => `Taken ${value}`,
      software: (value) => `Software ${value}`,
      tagCount: (count) =>
        `${count} metadata ${count === 1 ? "field" : "fields"}`,
    },
    viewAll: "View all metadata",
    download: "Download",
    removeLabel: (name) => `Remove ${name}`,
    clearList: "Clear list",
    downloadZip: "Download ZIP",
    cleaning: "Cleaning…",
    cleanAll: (count) => (count > 0 ? `Clean all (${count})` : "Clean all"),
    stripErrors: {
      failed: "Couldn't strip this file's metadata. Please try again.",
      notJpeg: "This file isn't a valid JPEG.",
      notWebp: "This file isn't a valid WebP.",
      unsupported: "This format isn't supported.",
    },
  },
  zh: {
    hero: {
      title: "清除照片里的隐私信息",
      copyLead:
        "去掉 GPS 定位、相机型号和拍摄时间，画质与格式完全不变。全程在浏览器本地完成——",
      copyEmphasis: "文件不离开本设备",
      copyEnd: "。",
      factsLabel: "工具特点",
      facts: [
        { tag: "无损", text: "像素与格式原样保留" },
        { tag: "本地", text: "无上传、无网络请求" },
        { tag: "批量", text: "多图一次清除并打包" },
      ],
    },
    workspaceLabel: "隐私清理工作区",
    dropZone: {
      label: "选择或拖入 JPEG、PNG、WebP 图片",
      title: "拖入或点击选择图片",
      hint: "支持 JPEG · PNG · WebP，可一次多张",
    },
    rejectedItem: (name, reason) => `${name}（${reason}）`,
    skipped: (list) => `已跳过：${list}`,
    readFailed: "读取失败",
    summary: {
      images: () => "张图片",
      gps: "含 GPS 位置",
      cleaned: "已清除",
    },
    risk: {
      unknown: "未检出元数据",
      gps: "含 GPS 位置",
      fingerprint: "含设备 / 时间",
      clean: "未发现敏感信息",
    },
    status: {
      reading: "读取中",
      ready: "待清除",
      cleaning: "清除中",
      error: "失败",
    },
    chips: {
      camera: (value) => `相机 ${value}`,
      takenAt: (value) => `拍摄 ${value}`,
      software: (value) => `软件 ${value}`,
      tagCount: (count) => `${count} 项元数据`,
    },
    viewAll: "查看全部元数据",
    download: "下载",
    removeLabel: (name) => `移除 ${name}`,
    clearList: "清空列表",
    downloadZip: "打包下载 ZIP",
    cleaning: "清除中…",
    cleanAll: (count) => `清除全部${count > 0 ? ` (${count})` : ""}`,
    stripErrors: {
      failed: "无法清除该文件的元数据，请重试。",
      notJpeg: "该文件不是有效的 JPEG。",
      notWebp: "该文件不是有效的 WebP。",
      unsupported: "不支持该格式。",
    },
  },
});
