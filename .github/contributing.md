# Contributing

This guide is for people changing the plugin. For installation or configuration help, start with the [configuration manual](../docs/configuration_manual_EN.md). Use [Issues](https://github.com/nextai-translator/bob-plugin-openai-translator/issues) for reproducible bugs and [Discussions](https://github.com/nextai-translator/bob-plugin-openai-translator/discussions) for usage questions or proposed features.

## Before you start

- Search existing issues and discussions.
- Include a reproduction when fixing a bug.
- Discuss new user-facing behavior before implementing it.
- Keep a pull request focused on one change.

Small documentation fixes and contained maintenance changes can go directly to a pull request.

## Set up the repository

Use the Bun version declared in `package.json`, then install dependencies:

```bash
bun install
```

Bob runs the built plugin in JavaScriptCore, not Node.js or a browser. Runtime code can use JavaScript built-ins, Bob globals, and bundled pure JavaScript. It cannot use Node.js APIs, browser APIs such as `fetch`, provider SDKs, or files outside the plugin package.

Read the [architecture notes](../docs/architecture.md) before changing settings, providers, prompts, or releases. They record the reasons and rejected alternatives that the code does not show.

## Find the owning code

| Change | Start here |
| --- | --- |
| Settings shown in Bob | `public/info.json`, `src/config.ts` |
| Built-in models | `public/info.json` |
| Reasoning settings | `src/utils/model-capabilities.ts` |
| Prompt behavior | `src/utils/prompt.ts` |
| Provider request or response format | `src/adapter/` |
| Cancellation, completion, or SSE handling | `src/adapter/base.ts`, `src/utils/sse.ts` |
| User guidance | `README.md`, `docs/configuration_manual_*.md` |

The menu lists two models per provider: the most efficient current one and the next tier above it. To change it, edit the sorted menu in `public/info.json` and give the model its lowest reasoning setting in `src/utils/model-capabilities.ts`, taken from the provider's current API documentation. Keep the settings of models that leave the menu, because saved configurations still name them. Start from these pages:

- [Claude models](https://platform.claude.com/docs/en/about-claude/models/overview) and [effort](https://platform.claude.com/docs/en/build-with-claude/effort)
- [Gemini models](https://aistudio.google.com/docs/models) and [thinking levels](https://aistudio.google.com/docs/thinking.md?generate-content=true)
- [MiniMax models](https://platform.minimax.io/docs/guides/text-models-matrix) and [pricing, which marks legacy models](https://platform.minimax.io/docs/guides/pricing-paygo)
- [OpenAI models](https://developers.openai.com/api/docs/models) and [deprecations](https://developers.openai.com/api/docs/deprecations)

When adding a provider, keep its URL, authentication, payload, response, error, streaming, and validation behavior in one adapter. Reuse the shared transport and keep provider selection internal unless a documented provider contract requires a different boundary.

## Validate the change

Every change should pass:

```bash
bun run lint
bun run test
git diff --check
```

`bun run lint` includes Biome and TypeScript checking.

For runtime changes, create a fresh local package:

```bash
bun run package
```

This command builds the plugin, checks Bob runtime compatibility, and creates `dist/openai-translator-dev.bobplugin`. Its generated version extends the repository version only inside the archive, so repeated local builds can be installed without consuming the next stable version. Install it in Bob and verify the affected settings and behavior. Changes to request handling require one streaming and one non-streaming translation.

Run `bun run benchmark` when a change can affect a local hot path or bundle size. Live-provider cases are part of `bun run test` but stay skipped unless `RUN_LIVE_TESTS=1` and the corresponding API Key are explicitly supplied. Tests must never read local credential files.

## Open the pull request

Use a [Conventional Commit](https://www.conventionalcommits.org/) title. In the description, state the user-visible or runtime behavior changed, list the validation performed, and link any related issue. Do not include unrelated formatting or generated-file changes.

## Release

Maintainers release by merging a pull request that contains only the output of:

```bash
bun run release <version> "<release notes>"
```

The version must be newer than the latest release, and the previous release must have finished: the command refuses to start while its Appcast pull request is still open. Wait for that before merging a release pull request prepared earlier, because the workflow releases only the version on `main`. The notes are one line of Chinese for users: they become the tag message, the GitHub release text, and the update description Bob shows. The command updates `package.json`, `public/info.json`, and `release-notes.json`, then builds and packages the plugin. After the merge, the release workflow tags that commit, publishes the release, and opens an Appcast pull request that merges itself once its checks pass. If a run fails, fix the cause and rerun the workflow; it continues from where the release stopped.
