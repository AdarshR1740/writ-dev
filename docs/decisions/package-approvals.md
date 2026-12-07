# Package approvals

One line per direct package in `web` and `mcp-server`: why it is there, its license and whether it is real.

- **Why** is the package's own description. The reason it is in Writ is in the code that imports it.
- **License** comes from `package-lock.json`.
- **Real** is "yes" when the lockfile has a `registry.npmjs.org` address and an integrity hash for the exact version.
- Recorded on 7 Dec 2026 from `package.json` and the lockfiles. The owner approves this list when the pull request is merged.
- Supabase edge functions import from Deno URLs, not npm. They are not listed here.
- Rule: ask before adding any package, then add one line here in the same pull request.

## web

- `@supabase/supabase-js` ^2.120.0 (runtime, locked 2.120.0). Why: Isomorphic Javascript SDK for Supabase. License: MIT. Real: yes.
- `@tiptap/extension-table` ^3.35.1 (runtime, locked 3.35.1). Why: table extension for tiptap. License: MIT. Real: yes.
- `@tiptap/markdown` ^3.35.1 (runtime, locked 3.35.1). Why: markdown parser and serializer for tiptap. License: MIT. Real: yes.
- `@tiptap/pm` ^3.35.1 (runtime, locked 3.35.1). Why: prosemirror wrapper package for tiptap. License: MIT. Real: yes.
- `@tiptap/react` ^3.35.1 (runtime, locked 3.35.1). Why: React components for tiptap. License: MIT. Real: yes.
- `@tiptap/starter-kit` ^3.35.1 (runtime, locked 3.35.1). Why: starter kit for tiptap. License: MIT. Real: yes.
- `diff` ^9.0.0 (runtime, locked 9.0.0). Why: A JavaScript text diff implementation. License: BSD-3-Clause. Real: yes.
- `docx` 9.16.2 (runtime, locked 9.16.2). Why: Easily generate .docx files with JS/TS with a nice declarative API. Works for Node and on the Browser. License: MIT. Real: yes.
- `mammoth` ^1.13.0 (runtime, locked 1.13.0). Why: Convert Word documents from docx to simple HTML and Markdown. License: BSD-2-Clause. Real: yes.
- `papaparse` ^5.7.1 (runtime, locked 5.7.1). Why: Fast and powerful CSV parser for the browser that supports web workers and streaming large files. Converts CSV to JSON and JSON to CSV. License: MIT. Real: yes.
- `pdfjs-dist` ^6.5.438 (runtime, locked 6.5.438). Why: Generic build of Mozilla's PDF.js library. License: Apache-2.0. Real: yes.
- `react` ^19.3.1 (runtime, locked 19.3.1). Why: React is a JavaScript library for building user interfaces. License: MIT. Real: yes.
- `react-dom` ^19.3.1 (runtime, locked 19.3.1). Why: React package for working with the DOM. License: MIT. Real: yes.
- `react-router-dom` ^7.18.7 (runtime, locked 7.18.7). Why: Declarative routing for React web applications. License: MIT. Real: yes.
- `@axe-core/playwright` ^4.14.1 (dev, locked 4.14.1). Why: Provides a method to inject and analyze web pages using axe. License: MPL-2.0. Real: yes.
- `@playwright/test` ^1.65.2 (dev, locked 1.65.2). Why: A high-level API to automate web browsers. License: Apache-2.0. Real: yes.
- `@testing-library/dom` ^10.4.2 (dev, locked 10.4.2). Why: Simple and complete DOM testing utilities that encourage good testing practices. License: MIT. Real: yes.
- `@testing-library/react` ^16.3.3 (dev, locked 16.3.3). Why: Simple and complete React DOM testing utilities that encourage good testing practices. License: MIT. Real: yes.
- `@types/papaparse` ^5.5.2 (dev, locked 5.5.2). Why: TypeScript definitions for papaparse. License: MIT. Real: yes.
- `@types/react` ^19.3.3 (dev, locked 19.3.3). Why: TypeScript definitions for react. License: MIT. Real: yes.
- `@types/react-dom` ^19.3.0 (dev, locked 19.3.0). Why: TypeScript definitions for react-dom. License: MIT. Real: yes.
- `@vitejs/plugin-react` ^6.3.1 (dev, locked 6.3.1). Why: The default Vite plugin for React projects. License: MIT. Real: yes.
- `jsdom` ^31.0.1 (dev, locked 31.0.1). Why: A JavaScript implementation of many web standards. License: MIT. Real: yes.
- `oxlint` ^1.96.0 (dev, locked 1.96.0). Why: Linter for the JavaScript Oxidation Compiler. License: MIT. Real: yes.
- `typescript` ^7.0.2 (dev, locked 7.0.2). Why: TypeScript is a language for application scale JavaScript development. License: Apache-2.0. Real: yes.
- `vite` ^8.4.1 (dev, locked 8.4.1). Why: Native-ESM powered web dev build tool. License: MIT. Real: yes.
- `vitest` ^5.1.2 (dev, locked 5.1.2). Why: Next generation testing framework powered by Vite. License: MIT. Real: yes.

## mcp-server

- `@modelcontextprotocol/sdk` ^1.32.2 (runtime, locked 1.32.2). Why: Model Context Protocol implementation for TypeScript. License: MIT. Real: yes.
- `@supabase/supabase-js` ^2.120.0 (runtime, locked 2.120.0). Why: Isomorphic Javascript SDK for Supabase. License: MIT. Real: yes.
- `zod` ^4.6.7 (runtime, locked 4.6.7). Why: TypeScript-first schema declaration and validation library with static type inference. License: MIT. Real: yes.
- `@types/node` ^26.6.11 (dev, locked 26.6.11). Why: TypeScript definitions for node. License: MIT. Real: yes.
- `oxlint` ^1.96.0 (dev, locked 1.96.0). Why: Linter for the JavaScript Oxidation Compiler. License: MIT. Real: yes.
- `typescript` ^7.0.2 (dev, locked 7.0.2). Why: TypeScript is a language for application scale JavaScript development. License: Apache-2.0. Real: yes.
- `vitest` ^5.1.2 (dev, locked 5.1.2). Why: Next generation testing framework powered by Vite. License: MIT. Real: yes.
