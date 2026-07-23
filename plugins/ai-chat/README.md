# AI Chat / Local (Dabang Local Studio plugin)

Runs a small LLM entirely in the browser via WebGPU, using
[`@mlc-ai/web-llm`](https://github.com/mlc-ai/web-llm). Ported from the
`dabang-local-ai` prototype.

Unlike `plugins/image-optimize`, this plugin does not use
`@repo/plugin-sdk`'s `usePluginWorker`/`PluginWorkerRequest` protocol —
`@mlc-ai/web-llm`'s `CreateWebWorkerMLCEngine` manages its own Worker and
message protocol internally. `src/llm.worker.ts` only needs to hand incoming
messages to WebLLM's own `WebWorkerMLCEngineHandler`.

"Local AI" does not mean "usable fully offline from the first page load": the
model weights (~1.4 GB for the default `Qwen3-0.6B-q4f16_1-MLC`) are only
fetched once the user explicitly clicks to load the model, and are cached by
the browser's Cache API afterward. Inference itself always runs on-device.
