# Coding Agent Instructions

This file holds the rules. Before changing settings, providers, prompts, or releases, read [docs/architecture.md](docs/architecture.md) for the scope, the reasons, and the rejected alternatives. Commands and test steps are in [.github/contributing.md](.github/contributing.md).

## Bob runtime

- The plugin runs in Bob's JavaScriptCore host. Runtime code may use only JavaScript built-ins, Bob globals, and bundled pure JavaScript; development scripts may use Bun and Node.js.
- Bob's installed behavior overrides its documentation and type declarations. Do not assume that a callback API also returns a Promise, and keep Bob field names that look misspelled.
- Finish every query through Bob's completion callback. Bob shows only `ServiceError.message`, so that text must say what went wrong.
- Prefix diagnostic logs with the plugin identifier, and never log credentials or request bodies.

## Settings and wording

When evidence does not settle a user-facing behavior, present the tradeoff to the maintainer before changing it.

- Keep the common setup to API Key, model, and an optional complete API URL. Add a setting only when a real service cannot be configured without it.
- Reasoning offers the model default and the lowest or disabled setting. Temperature is omitted because the supported models share no stable contract for it. Extend either only for a demonstrated translation need.
- Use raw model IDs as labels, without provider branding, performance tiers, or marketing claims.
- Call gateways, proxies, and services that expose `/responses` or `/chat/completions` "OpenAI 兼容 API". Name a service in the manual only when its configuration is a useful example or differs.
- Ask the maintainer whether a change to saved settings needs a migration; do not infer it from the version.
- Write `public/info.json` in Chinese, keeping common technical names in English. Describe what the user can do, leave out what Bob already displays, omit trailing sentence punctuation, and link to the exact manual heading.
- Write the plugin's own error messages in Chinese whatever the target language, and say what happened and what to do. Show a service's own message unchanged.

## Prompts

- The system prompt is the only editable prompt. Its option has no default value: the placeholder shows the built-in default, which applies when the field is empty. Treat every default released as a saved value as empty.
- The plugin, not the model, chooses between translating and polishing. Keep the default prompts to the task and the output: asking the model to choose the task, or to watch for instructions in the text, makes weaker models return sources untranslated.
- Extract `<result>` only when the prompt in use asks for it.
- Send the source as the user message inside the `$sourceTag` tag, which the source must not contain. Keep the target-language reminder after it for the default translation prompt, and keep the language's own name beside its code.
- Before changing a default prompt or the model menu, ask the maintainer for an evaluation run with `bun run eval`. Unit tests cannot show how a model responds.

## Providers

- The ending of a configured API URL selects the wire format and authentication header. Do not guess either from the host or add per-gateway variants; the exceptions for Azure and MiniMax hosts are deliberate.
- Take model controls from the provider's current documentation. For unknown models and compatible APIs, omit optional controls instead of inferring support.
- Judge performance by local work and bundle size, not network latency.

## Documentation and tests

- `README.md` and `docs/README_EN.md` cover installation, the configuration manuals cover user guidance, `docs/architecture.md` covers reasons and measurements, and `.github/contributing.md` covers procedures. Link to the exact section instead of repeating it.
- Prevent a repeatable mistake with a type or structure if you can, then with lint, then with a test. Write a rule here only for what none of them can catch. A test covers behavior; it does not repeat a table or label from the source.
- Keep a document, comment, or test only when a user or maintainer would go wrong without it. Do not write down what the code, a test, or Bob's settings already show, because the copy goes stale.
- Keep both languages, Bob metadata, runtime defaults, and tests aligned.
- Sort unordered links, examples, and mappings by their displayed label. Keep the order of steps.

## Validation

- Runtime changes need a check of the packaged plugin in Bob: settings, validation, one streaming translation, and one non-streaming translation. Follow "Test in Bob" in the contributing guide.
- Leave the repository version alone; only a release pull request changes it, through `bun run release`. After opening a local package, check the version in the metadata Bob copied, because Bob installs asynchronously and ignores a package that is not newer.
- Contact a live provider only when asked, with credentials supplied for that run. Never look for credentials in local files or credential stores.
