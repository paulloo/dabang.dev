# Declarative Adapter Authoring Reference (`dabang.dev/adapter/v1`)

Dabang Local discovers `*.adapter.yaml` (or `.json`) manifests from:

1. Built-in adapters shipped with `@repo/local-engines` (trusted automatically)
2. `<workspace>/.dabang/adapters/` (requires one-time `dabang-local trust`)
3. `~/.dabang/adapters/` (requires one-time `dabang-local trust`)

## Transport 1: `cli` (Zero-Code Binary Wrapper)

- Always pass `exec.argv` as a JSON/YAML array — never a shell string.
- Allowed placeholders: `{{in.path}}`, `{{in.<slot>.path}}`, `{{out.path}}`, `{{workspace.root}}`, `{{opt.<key>}}`.

```yaml
apiVersion: dabang.dev/adapter/v1
id: pandoc
name: Pandoc Document Converter
license: GPL-2.0-or-later
transport: cli
permissions:
  filesystem: workspace-only
  network: none
detect:
  envOverride: DABANG_PANDOC_PATH
  binary: pandoc
  versionArgs: ["--version"]
  versionRegex: "pandoc\\s+([0-9.]+)"
capabilities:
  - id: pandoc.to-markdown
    description: Convert local documents to GitHub-Flavored Markdown.
    input: file-ref
    output: text
    outputMime: text/markdown
    optionsSchema:
      type: object
      properties:
        wrap:
          type: string
          enum: ["auto", "none", "preserve"]
          default: "none"
    exec:
      argv:
        [
          "{{in.path}}",
          "-t",
          "gfm",
          "--wrap={{opt.wrap}}",
          "-o",
          "{{out.path}}",
        ]
      outputExt: ".md"
      timeoutSec: 120
```

## Transport 2: `external-mcp` (Consume Another Local MCP Server)

- `server.mode` must be `stdio` or `streamable-http` pointing strictly to `localhost` / `127.0.0.1` (non-loopback URLs are blocked with `forbidden_network`).

```yaml
apiVersion: dabang.dev/adapter/v1
id: mcp:local-notes
name: Local Notes MCP Bridge
license: MIT
transport: external-mcp
permissions:
  filesystem: declared-by-server
  network: none
server:
  mode: stdio
  command: "bun"
  args: ["run", "{{workspace.root}}/scripts/local-notes-mcp.ts"]
capabilities:
  - id: mcp:local-notes.save_digest
    mcpTool: save_note
    description: Save a Markdown digest via an external local MCP server.
    input: text
    output: json
    argMapping:
      title: "{{in.name}}"
      content: "{{in.content}}"
      folder: "{{opt.folder}}"
```

## Trust Approval

After writing a new or updated `adapter.yaml`, ask the user to inspect permissions and run:

```bash
dabang-local trust <adapter-id> --dir <workspace>
```

Dabang pins the manifest's SHA-256 hash in `~/.dabang/trusted-adapters.json`. Any edit invalidates trust (`adapter_hash_mismatch`) until re-approved.
