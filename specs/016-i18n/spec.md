# Feature Specification: 中英文国际化（016）

**Feature Branch**: `016-i18n`
**Created**: 2026-09-25
**Status**: Shipped（2026-09-25 合并，commit `bcd4afe`）
**Input**: Studio 与 web 需要中英文双语，且错误码等后端产生的内容也要能本地化。

> **本文件为追溯性补档**（写于 2026-10-18）。017 与 018 均声明依赖 `016-i18n`，但本目录此前缺失，属依赖断裂。本档案依据实际交付代码与提交记录还原，非原始设计文档。后续引用 016 约定时以本文件与 `packages/i18n/` 源码为准。

---

## 交付内容

新增包 `packages/i18n`，并在 `apps/web` 与 `apps/studio` 全量应用。

| 文件 | 行数 | 职责 |
|---|---|---|
| `packages/i18n/src/locale.ts` | 76 | 语言状态、持久化、订阅 |
| `packages/i18n/src/messages.ts` | 44 | 消息目录声明与读取 |
| `packages/i18n/src/locale.test.tsx` | 103 | 行为测试 |

---

## 已确立的约定（下游 spec 必须遵守）

### 1. 语言与默认值

```ts
export const LOCALES = ["en", "zh"] as const;
export const DEFAULT_LOCALE: Locale = "en";   // 英文为默认，与浏览器语言无关
export const LOCALE_STORAGE_KEY = "dabang.locale";
export const HTML_LANG = { en: "en", zh: "zh-CN" };
export const LOCALE_LABELS = { en: "English", zh: "中文" };  // 每个标签用自身语言书写
```

**约定**：默认英文、中文需主动选择；不做浏览器语言自动探测。

### 2. 消息目录由 `en` 定义形状

```ts
defineMessages<T>({ en: T; zh: NoInfer<T> }): Catalog<T>
```

**关键收益**：`en` 定义类型，`zh` 标注 `NoInfer<T>`。**中文缺键或错拼在编译期即报错，不会在运行时漏译。**

> 这是本项目最值得复用的模式——把「翻译完整性」从人工检查变成类型强制。新增文案时必须走 `defineMessages`，不允许散落硬编码字符串。

### 3. 读取方式

- `useMessages(catalog)` —— React 组件，响应式
- `getMessages(catalog, locale?)` —— 普通函数，非响应式

### 4. 存储容错

`readStoredLocale()` 在 storage 缺失（Worker、SSR）或抛异常（隐私模式）时，一律回落到 `DEFAULT_LOCALE`，不抛错。

### 5. 响应式实现

`locale.ts` 使用 `useSyncExternalStore`，语言切换无需重载。

---

## 下游影响

- **017-pro-license**：界面只传错误码，文案由界面层按 `en`/`zh` 本地化（沿用本包约定）
- **018-workflows-templates**：FR-021 要求模板名称、说明、能力名称、错误码全部经本包提供中英文
- **016 的引用方式**：后续 spec 在 `Depends on` 中写 `016-i18n` 时，指向本文件与 `packages/i18n/`

---

## 验证情况

- 单元测试：`packages/i18n/src/locale.test.tsx`（103 行）
- **无 `browser-verification.md`** —— 属验证覆盖率缺口，见 `docs/process/workflow.md` 风险 R-003

---

## 遗留事项

- [ ] 补浏览器验证记录：语言切换的持久化、`<html lang>` 属性更新、无硬编码文案抽查
- [ ] 建立「新文案必须走 defineMessages」的检查手段（当前依赖人工评审）
- [ ] 中文文案的翻译质量尚无评审机制