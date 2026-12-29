import { defineMessages } from "@repo/i18n";
import type { ItemStatus, WorkflowErrorCode } from "@repo/workflow-core";

export type WorkflowCapabilityId =
  | "image.decode"
  | "image.remove-background"
  | "image.fit"
  | "image.resize"
  | "image.encode";

export const workflowMessages = defineMessages<{
  listTitle: string;
  listLead: string;
  open: string;
  comingSoon: string;
  pdfKnowledgeBase: string;
  pdfNote: string;
  stepNames: Record<WorkflowCapabilityId, string>;
  stepDetails: {
    crop: string;
    margin: (pct: number) => string;
    white: string;
    transparent: string;
    longSide: (px: number) => string;
    quality: (pct: number) => string;
    maxMb: (mb: string) => string;
    maxKb: (kb: number) => string;
  };
  errors: Record<WorkflowErrorCode, string>;
  back: string;
  notFound: string;
  steps: string;
  removeBackground: string;
  removeBackgroundHint: string;
  modelConsent: (sizeMb: number) => string;
  downloadModel: string;
  cancelDownload: string;
  modelChecking: string;
  modelReady: string;
  modelDownloading: (pct: number | null) => string;
  modelUnsupported: string;
  modelError: string;
  dropTitle: string;
  dropHint: string;
  choose: string;
  addMore: string;
  skippedFiles: (files: string) => string;
  start: string;
  cancel: string;
  downloadAll: string;
  download: string;
  retry: string;
  remove: string;
  clear: string;
  status: Record<ItemStatus, string>;
  stepProgress: (step: number, count: number) => string;
  notUpscaled: string;
  duplicateEdit: string;
  proSuffix: string;
  comingIn019: string;
}>({
  en: {
    listTitle: "Workflow templates",
    listLead:
      "One-click image pipelines tuned for real platforms. Everything runs locally in your browser.",
    open: "Open",
    comingSoon: "Coming soon",
    pdfKnowledgeBase: "PDF knowledge base",
    pdfNote: "Extract text and chunks from PDFs for AI retrieval.",
    stepNames: {
      "image.decode": "Read image",
      "image.remove-background": "Remove background",
      "image.fit": "Fit to ratio",
      "image.resize": "Resize",
      "image.encode": "Export",
    },
    stepDetails: {
      crop: "crop",
      margin: (pct) => `${pct}% margin`,
      white: "white",
      transparent: "transparent",
      longSide: (px) => `long side ${px}px`,
      quality: (pct) => `quality ${pct}%`,
      maxMb: (mb) => `≤ ${mb} MB`,
      maxKb: (kb) => `≤ ${kb} KB`,
    },
    errors: {
      decode_failed: "Couldn't decode this image. Try JPEG, PNG, or WebP.",
      model_not_ready: "Background removal model isn't loaded",
      size_limit_unreachable:
        "Couldn't get under the size limit even at the lowest quality",
      invalid_workflow: "This workflow configuration is invalid.",
      unknown_capability: "This workflow contains an unsupported step.",
      cancelled: "Cancelled",
      engine_missing:
        "Required local engine is missing. Open Local Engines to check or install it.",
      ollama_unreachable:
        "No local Ollama or LM Studio server detected. Start it locally or switch to the pure subtitles template.",
      path_outside_workspace:
        "Blocked: requested file path is outside the authorized workspace directory.",
      process_failed:
        "Local engine process exited with an error. Check the input file and engine status.",
      checksum_mismatch:
        "Download verification failed (SHA-256 mismatch). The partial file was removed.",
      unsupported_runtime:
        "This template requires Dabang Local Runtime on your device.",
      dag_cycle:
        "Circular dependency detected in recipe steps. Workflows must be acyclic.",
      unknown_step_ref:
        "A recipe step or output references an unknown input or step ID.",
      kind_mismatch:
        "Output data kind does not match the downstream step's expected input kind.",
      invalid_options: "One or more step options failed schema validation.",
      adapter_untrusted:
        "Adapter is not trusted yet. Review permissions and approve it in Local Engines or via `dabang trust`.",
      adapter_hash_mismatch:
        "Adapter manifest changed since approval (SHA-256 mismatch). Re-inspect and trust it again.",
      approval_required:
        "Destructive or in-place write requires explicit human approval.",
      external_mcp_failed:
        "External local MCP tool call failed. Check the local MCP server status.",
      forbidden_network:
        "Blocked: external adapter attempted to access a non-loopback network endpoint.",
      pro_required:
        "This automation or library feature requires Dabang Local Pro (offline ES256 license).",
      license_required:
        "This professional kit capability requires an active Dabang Local kit license (offline ES256 token).",
      invalid_cron:
        "Invalid 5-field cron expression. Expected minute hour day month weekday (e.g. '0 21 * * *').",
      recipe_limit_reached:
        "Free library limit reached (3 saved recipes). Update an existing recipe, run files directly, or upgrade to Pro for unlimited recipes.",
      automation_paused_untrusted:
        "Automation rule paused because a referenced adapter is untrusted or changed (SHA-256 mismatch). Re-inspect and trust it first.",
      internal_error:
        "Something went wrong while processing. Please try again.",
    },
    back: "Back to templates",
    notFound: "Template not found",
    steps: "Steps",
    removeBackground: "Remove background",
    removeBackgroundHint:
      "Cut out the subject before filling the background color.",
    modelConsent: (sizeMb) =>
      `Needs a one-time ${sizeMb} MB model download to this device's browser cache.`,
    downloadModel: "Download & enable",
    cancelDownload: "Cancel download",
    modelChecking: "Checking local model cache…",
    modelReady: "Model ready on this device",
    modelDownloading: (pct) =>
      pct === null ? "Downloading model…" : `Downloading model (${pct}%)`,
    modelUnsupported: "This browser can't run local background removal.",
    modelError:
      "Couldn't download the background removal model. Check your connection and try again.",
    dropTitle: "Drop or choose images",
    dropHint: "JPEG · PNG · WebP · stays on this device",
    choose: "Choose images",
    addMore: "Add more",
    skippedFiles: (files) => `Skipped unsupported file(s): ${files}`,
    start: "Start",
    cancel: "Cancel",
    downloadAll: "Download all",
    download: "Download",
    retry: "Retry",
    remove: "Remove",
    clear: "Clear",
    status: {
      pending: "Pending",
      running: "Processing",
      done: "Done",
      failed: "Failed",
      cancelled: "Cancelled",
    },
    stepProgress: (step, count) => `Step ${step} / ${count}`,
    notUpscaled: "Source smaller than recommended — kept original size",
    duplicateEdit: "Duplicate & edit",
    proSuffix: "Pro",
    comingIn019: "Coming soon",
  },
  zh: {
    listTitle: "场景模板",
    listLead: "针对真实平台调好的一键图片流水线，全程在本地浏览器运行。",
    open: "打开",
    comingSoon: "即将推出",
    pdfKnowledgeBase: "PDF 知识库",
    pdfNote: "从 PDF 提取正文并切分为可检索的知识片段。",
    stepNames: {
      "image.decode": "读取图片",
      "image.remove-background": "去背景",
      "image.fit": "适配比例",
      "image.resize": "缩放",
      "image.encode": "导出",
    },
    stepDetails: {
      crop: "裁剪",
      margin: (pct) => `留边 ${pct}%`,
      white: "白底",
      transparent: "透明",
      longSide: (px) => `长边 ${px}px`,
      quality: (pct) => `质量 ${pct}%`,
      maxMb: (mb) => `≤ ${mb} MB`,
      maxKb: (kb) => `≤ ${kb} KB`,
    },
    errors: {
      decode_failed: "无法解码这张图片，请尝试 JPEG、PNG 或 WebP。",
      model_not_ready: "去背景模型尚未就绪",
      size_limit_unreachable: "降到最低质量仍超过体积上限",
      invalid_workflow: "工作流配置无效。",
      unknown_capability: "工作流包含不支持的步骤。",
      cancelled: "已取消",
      engine_missing: "缺少所需的本机引擎，请前往「本地引擎」查看或按需安装。",
      ollama_unreachable:
        "未检测到运行中的本机 Ollama / LM Studio，请启动服务或改用纯本地字幕模板。",
      path_outside_workspace: "已拦截：请求路径超出已授权的工作目录白名单。",
      process_failed: "本机引擎执行失败，请检查输入文件与引擎状态。",
      checksum_mismatch: "下载校验失败（SHA-256 不匹配），临时文件已自动删除。",
      unsupported_runtime: "该模板需要在本机运行 Dabang Local Runtime。",
      dag_cycle: "检测到工作流步骤存在循环依赖，Recipe 必须为无环图（DAG）。",
      unknown_step_ref: "工作流步骤或输出引用了不存在的输入或步骤 ID。",
      kind_mismatch: "上游步骤的输出数据类型与下游步骤期望的输入类型不匹配。",
      invalid_options: "部分步骤参数未通过 Schema 校验，请检查参数值。",
      adapter_untrusted:
        "该外部适配器尚未经过信任审批，请在「本地引擎」或终端执行 `dabang trust` 确认权限。",
      adapter_hash_mismatch:
        "适配器文件自上次审批后发生变动（SHA-256 不匹配），请重新核验并授权。",
      approval_required: "覆盖原文件等敏感操作需要人工显式批准。",
      external_mcp_failed:
        "外部本机 MCP 工具调用失败，请检查该本地 MCP 服务状态。",
      forbidden_network: "已拦截：外部适配器试图访问非本机回环的网络地址。",
      pro_required:
        "该持续自动化或高阶编排功能需要 Dabang Local Pro（离线 ES256 许可）。",
      license_required:
        "该专业能力套件需要对应的 Dabang Local 离线 ES256 授权许可。",
      invalid_cron:
        "无效的 5 段 Cron 表达式，需满足「分 时 日 月 周」（例如 0 21 * * *）。",
      recipe_limit_reached:
        "免费版 Recipe 库已达上限（最多保存 3 条）。你可更新已有 Recipe、直接运行外部 YAML 文件，或升级 Pro 解锁无限保存。",
      automation_paused_untrusted:
        "自动化规则已自动暂停：关联的外部适配器未获信任或文件已变更（SHA-256 不匹配），请先重新核验并授权。",
      internal_error: "处理过程中出现错误，请重试。",
    },
    back: "返回模板列表",
    notFound: "未找到模板",
    steps: "处理步骤",
    removeBackground: "去背景",
    removeBackgroundHint: "先抠出主体，再填充目标背景色。",
    modelConsent: (sizeMb) =>
      `首次启用需下载约 ${sizeMb} MB 模型到本机浏览器缓存，之后可离线使用。`,
    downloadModel: "下载并启用",
    cancelDownload: "取消下载",
    modelChecking: "正在检查本机模型缓存…",
    modelReady: "模型已在本机就绪",
    modelDownloading: (pct) =>
      pct === null ? "正在下载模型…" : `正在下载模型（${pct}%）`,
    modelUnsupported: "当前浏览器不支持本地去背景推理。",
    modelError: "去背景模型下载失败，请检查网络后重试。",
    dropTitle: "拖入或选择图片",
    dropHint: "JPEG · PNG · WebP · 仅在本机处理",
    choose: "选择图片",
    addMore: "继续添加",
    skippedFiles: (files) => `已跳过不支持的文件：${files}`,
    start: "开始",
    cancel: "取消",
    downloadAll: "全部下载",
    download: "下载",
    retry: "重试",
    remove: "移除",
    clear: "清空",
    status: {
      pending: "待处理",
      running: "处理中",
      done: "已完成",
      failed: "失败",
      cancelled: "已取消",
    },
    stepProgress: (step, count) => `第 ${step} / ${count} 步`,
    notUpscaled: "源图小于推荐尺寸，未放大",
    duplicateEdit: "复制并编辑",
    proSuffix: "Pro",
    comingIn019: "即将推出",
  },
});

export type WorkflowMessages = (typeof workflowMessages)["en"];
