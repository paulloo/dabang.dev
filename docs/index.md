---
# https://vitepress.dev/reference/default-theme-home-page
layout: home

hero:
  name: "Dabang.dev"
  tagline: Private, composable local-first tools that run where your files are — powered by the dabang CLI, declarative Recipe v2 DAGs, zero-code Adapters, and a built-in MCP server.
  actions:
    - theme: brand
      text: Getting Started
      link: /getting-started
    - theme: alt
      text: dabang on npm
      link: https://www.npmjs.com/package/dabang
    - theme: alt
      text: View on GitHub
      link: https://github.com/paulloo/dabang.dev

features:
  - icon: 🤖
    title: AI-First Local Harness
    details: Built-in stdio and Streamable HTTP MCP server plus an official Agent Skill for Claude Code, Codex, and Cursor
  - icon: 🧩
    title: Declarative Recipe v2 DAGs
    details: Compose FFmpeg, whisper.cpp, Ollama, Pandoc, ImageMagick, QPDF, Tesseract, and Wasm image tools with zero-token static validation
  - icon: 🔐
    title: Trust Before Growth
    details: Strict realpath workspace allowlists, SHA-256 pinned adapter trust gates, loopback-first auth, and zero silent egress
  - icon: 🖼️
    title: Local Studio & Review UI
    details: Browser-sandboxed media, PDF, and image tools plus interactive /review/<jobId> visual inspection served straight from npx dabang serve
  - icon: 🚀
    title: Edge-First Web Stack
    details: React 19, Vite, Astro 5, TanStack Router, Hono, tRPC, Drizzle ORM, and Cloudflare Workers in one Bun monorepo
  - icon: ⚡
    title: Zero-Dependency CLI
    details: Run instantly with npx dabang (Node.js 20+) or bunx dabang (Bun 1.3+) without installing workspace dependencies
---
