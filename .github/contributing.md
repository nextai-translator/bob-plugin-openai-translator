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

## Change models or providers

The menu lists two models per provider: the most efficient current one and the next tier above it. To change it, edit the sorted menu in `public/info.json` and give the model its lowest reasoning setting in `src/reasoning.ts`, taken from the provider's current API documentation. Keep the settings of models that leave the menu, because saved configurations still name them. Start from these pages:

- [Claude models](https://platform.claude.com/docs/en/about-claude/models/overview) and [effort](https://platform.claude.com/docs/en/build-with-claude/effort)
- [Gemini models](https://aistudio.google.com/docs/models) and [thinking levels](https://aistudio.google.com/docs/thinking.md?generate-content=true)
- [MiniMax models](https://platform.minimax.io/docs/guides/text-models-matrix) and [pricing, which marks legacy models](https://platform.minimax.io/docs/guides/pricing-paygo)
- [OpenAI models](https://developers.openai.com/api/docs/models) and [deprecations](https://developers.openai.com/api/docs/deprecations)

When adding a provider, select it and its official endpoint in `src/config.ts`. Keep its authentication and its request, response, error, and streaming formats in the object for its wire protocol in `src/protocols.ts`; `src/validate.ts` chooses the validation request and decides which response passes. Reuse the shared transport and keep provider selection internal unless a documented provider contract requires a different boundary.

## Validate the change

Every change should pass:

```bash
bun run lint
bun run test
git diff --check
```

`bun run lint` includes Biome and TypeScript checking. `src/tsconfig.json` knows only JavaScript built-ins and Bob's globals, so using anything else there, such as `fetch` or `URL`, is a type error.

For runtime changes, create a fresh local package:

```bash
bun run package
```

This command builds the plugin, checks Bob runtime compatibility, and creates `dist/openai-translator-dev.bobplugin`. Its generated version extends the repository version only inside the archive, so repeated local builds can be installed without consuming the next stable version. Install it in Bob and verify the affected settings and behavior as described in [Test in Bob](#test-in-bob).

Run `bun run benchmark` when a change can affect a local hot path or bundle size. `bun run test` never contacts a provider: tests replace Bob's `$http`, call the plugin's exported functions, and must not read local credential files.

### Test in Bob

Unit tests replace Bob's `$http`, so only Bob shows what a person sees and what the host really delivers. Changes to request handling require one streaming and one non-streaming translation there.

1. Run `bun run bob:mock`. It serves a local Chat Completions API and prints its URL and the replies it can give, such as HTTP errors and dropped connections.
2. In Bob, add a second service with this plugin, any API Key, and that URL. Check that every setting is shown and that validation succeeds. Leave your own services on: with only the mock enabled, everything you translate gets a mock reply.
3. Translate `mock NAME` for the replies your change affects, with streaming on and off. Bob's [AppleScript interface](https://bobtranslate.com/guide/integration/applescript.html) starts a translation without the shortcut, which helps when an agent runs the test:

   ```bash
   osascript -l JavaScript -e 'Application("com.hezongyidev.Bob").request(JSON.stringify({ path: "translate", body: { action: "translateText", text: "mock drop" } }))'
   ```

4. To check cancellation, translate `mock slow`, then `mock ok` before it finishes. The mock should print that the first connection closed early.
5. Delete the service.

### Evaluate translations

Model behavior varies between runs, so it is measured by hand instead of in `bun run test`. Before changing a default prompt or the model menu, send the cases in `scripts/eval-cases.mts` through the plugin's own code to each affected model:

```bash
EVAL_API_KEY=... bun run eval --model claude-haiku-5-5
```

The provider charges for every request, one per case and run. The script reports failed requests without retrying them. `--api-url`, `--reasoning`, `--runs`, and `--set` change the target and the sample.

Compare failure rates with the same command on the default branch. The script flags errors, replies in an unexpected writing system, and translations that include the whole source. For polishing, set `needsCorrection: true` only when the wording needs a fix. An unchanged reply then counts as a missed correction, even if the model added or removed whitespace around the passage. Read each reply to check that the model did the task and preserved the meaning.

Before trusting a new or changed case, run it once with a prompt known to fail. When a translation fails in real use, add a rewritten case of the same kind rather than the original text.

## Open the pull request

Use a [Conventional Commit](https://www.conventionalcommits.org/) title. In the description, state the user-visible or runtime behavior changed, list the validation performed, and link any related issue. Do not include unrelated formatting or generated-file changes.

## Release

Maintainers release by merging a pull request that contains only the output of:

```bash
bun run release <version> "<release notes>"
```

Before a release, repeat [Test in Bob](#test-in-bob) in Bob 1.8.0, the oldest supported version, as well as in the current one, because they display results through different fields.

The version must be newer than the latest release, and the previous release must have finished: the command refuses to start while its Appcast pull request is still open. Wait for that before merging a release pull request prepared earlier, because the workflow releases only the version on `main`. The notes are one line of Chinese for users: they become the tag message, the GitHub release text, and the update description Bob shows. The command updates `package.json`, `public/info.json`, and `release-notes.json`, then builds and packages the plugin. After the merge, the release workflow tags that commit, publishes the release, and opens an Appcast pull request that merges itself once its checks pass. If a run fails, fix the cause and rerun the workflow; it continues from where the release stopped.
