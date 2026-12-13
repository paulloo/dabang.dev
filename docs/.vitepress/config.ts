import { defineConfig } from "vitepress";

/**
 * VitePress configuration.
 * @see https://vitepress.dev/reference/site-config
 */
export default defineConfig({
  title: "Dabang.dev",
  description:
    "Private, composable local-first tools, declarative Recipe v2 DAG runner, and built-in MCP server.",

  markdown: {
    config(md) {
      const fence = md.renderer.rules.fence!;
      md.renderer.rules.fence = (tokens, idx, options, env, self) => {
        const token = tokens[idx];
        if (token.info === "mermaid") {
          const code = token.content.trim().replace(/"/g, "&quot;");
          return `<Mermaid code="${code}" />`;
        }
        return fence(tokens, idx, options, env, self);
      };
    },
  },

  lastUpdated: true,
  cleanUrls: true,
  metaChunk: true,
  srcExclude: [
    "adr/**",
    "superpowers/**",
    "launch/**",
    "process/**",
    "roadmap/**",
    "specs/**",
  ],
  ignoreDeadLinks: [/%5B.*_URL%5D/],

  sitemap: {
    hostname: "https://dabang.dev",
  },

  head: [
    ["meta", { name: "theme-color", content: "#6366f1" }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:site_name", content: "Dabang.dev" }],
  ],

  themeConfig: {
    // https://vitepress.dev/reference/default-theme-config
    nav: [
      { text: "Home", link: "/" },
      { text: "Docs", link: "/getting-started" },
    ],

    search: {
      provider: "local",
    },

    editLink: {
      pattern: "https://github.com/paulloo/dabang.dev/edit/main/docs/:path",
      text: "Edit this page on GitHub",
    },

    footer: {
      message: "Released under the MIT License.",
      copyright: "Copyright © 2026-present Dabang.dev",
    },

    sidebar: [
      {
        text: "Documentation",
        items: [
          { text: "Getting Started", link: "/getting-started" },
          { text: "UI Components", link: "/ui-components" },
          { text: "Database Schema", link: "/database-schema" },
          { text: "Deployment", link: "/deployment" },
        ],
      },
      {
        text: "Security",
        items: [
          { text: "Security Checklist", link: "/security/checklist" },
          { text: "Incident Playbook", link: "/security/incident-playbook" },
          {
            text: "Security Policy Template",
            link: "/security/SECURITY.template",
          },
        ],
      },
    ],

    socialLinks: [
      {
        icon: "github",
        link: "https://github.com/paulloo/dabang.dev",
      },
    ],
  },
});
