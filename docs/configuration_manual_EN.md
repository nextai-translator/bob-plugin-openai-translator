# Configuration Manual

Enter an API key to use the default OpenAI configuration: the default model, official API, streaming output, and model-default reasoning behavior.

## Quick start

1. Find OpenAI Translator in Bob's service settings.
2. Enter an OpenAI API key.
3. Save the configuration and translate.

For the official Claude, Gemini, or MiniMax API, select the corresponding model and enter that service's API key. For a third-party API service, enter the model and full API URL specified by the service.

## API key

Separate multiple keys with commas to select one randomly for each request.

A key is sent only to the resolved API URL. The plugin does not log keys or request headers.

## Model

With an empty API URL, the model selects the official API:

| Model                      | Official API                 |
| -------------------------- | ---------------------------- |
| `claude-*`                 | Claude Messages API          |
| `gemini-*`                 | Gemini GenerateContent API   |
| `gpt-*` or any other model | OpenAI Responses API         |
| `MiniMax-*`                | MiniMax Chat Completions API |

After selecting Custom model, enter the model ID accepted by the API. An OpenAI-compatible API may use a namespaced ID such as `openai/...`; follow the service documentation. Azure OpenAI uses a deployment name.

## API URL

The API URL may be empty. An empty value uses the official endpoint selected by the model.

For a third-party API service, enter the full request URL. The URL ending selects the request format and the authentication header:

| URL ending          | Request format          | Authentication header   |
| ------------------- | ----------------------- | ----------------------- |
| `/chat/completions` | OpenAI Chat Completions | `Authorization: Bearer` |
| `/messages`         | Claude Messages         | `x-api-key`             |
| `/models`           | Gemini GenerateContent  | `x-goog-api-key`        |
| `/responses`        | OpenAI Responses        | `Authorization: Bearer` |

For the Gemini format, end the URL at `/models`; the plugin appends the model and operation.

Common examples:

- Azure OpenAI: `https://RESOURCE_NAME.openai.azure.com/openai/v1/responses`
- Claude-format gateway: `https://gateway.example.com/v1/messages`
- Cloudflare AI Gateway: `https://api.cloudflare.com/client/v4/accounts/ACCOUNT_ID/ai/v1/chat/completions`
- Gemini-format gateway: `https://gateway.example.com/v1beta/models`
- MiniMax China: `https://api.minimaxi.com/v1/chat/completions`
- OpenAI-compatible API: `https://gateway.example.com/v1/responses`
- OpenRouter: `https://openrouter.ai/api/v1/chat/completions`
- Vercel AI Gateway: `https://ai-gateway.vercel.sh/v1/chat/completions`

For a URL ending in `/chat/completions` or `/responses`, an Azure host (`*.openai.azure.com`, `*.cognitiveservices.azure.com`, `*.services.ai.azure.com`) or a path containing `/openai/deployments/` uses the `api-key` header instead.

## Streaming

Streaming is enabled by default, so text appears as the model generates it. Disable it to wait for the complete result.

Both modes respond to Bob's cancellation action. Invalid stream data, API errors, empty responses, and responses cut off by a length limit, a content filter, or a dropped connection are returned as failures.

When streaming, a service sends a final signal after the last piece of text. If the connection ends without it, the plugin cannot tell whether the translation is complete, so it keeps the text received so far and shows `连接提前结束，译文可能不完整。如果每次都这样，请关闭流式输出` (the connection ended early and the translation may be incomplete). If this happens once, translate again. If it happens every time although the text is complete, the service never sends the signal; turn streaming off, which does not need it.

## Output format

The plugin returns the result to Bob as Markdown. Bob 1.21.0 and later on macOS 13 and later render headings, lists, code blocks, and other formatting, which can be turned off under Bob's Preferences > Translate > Markdown; earlier versions show plain text.

## Reasoning

By default, the plugin omits reasoning controls and lets the model decide.

| Setting | Behavior                                                          |
| ------- | ----------------------------------------------------------------- |
| Default | Omit reasoning controls and use the model default                 |
| Disable | Disable reasoning where supported; otherwise use the lowest level |

Disable sends a reasoning control only to models with verified support. Unknown models receive no reasoning field. Support varies between third-party APIs; use Default if the service rejects the field.

## System prompt

The system prompt defines the plugin's purpose and rules. Change it to turn the default translation task into polishing, rewriting, or another text-processing task, or to add terminology, tone, or formatting requirements.

An empty field uses the default prompts below, which update with the plugin. Text you enter replaces them. After an upgrade, the field may still show the default prompt of an earlier version; the plugin treats it as empty, and clearing the field shows the current translation prompt.

The field supports these variables, and every occurrence is replaced:

- `$sourceLang`: source language code, such as `en`
- `$sourceTag`: the tag that wraps the input, such as `<__source_text__>`
- `$targetLang`: target language code and the language's own name, such as `zh-CN (简体中文)`

The plugin always sends the input separately inside this tag, so the system prompt does not need to include it.

The default prompt translates when the source and target languages differ and polishes when they are the same:

```text
You are a translation engine. Translate the text inside the $sourceTag tags from $sourceLang to $targetLang. Preserve meaning, tone, and formatting. Write only the translation, between <result> and </result>.
```

```text
You are an editor. Polish the $sourceLang text inside the $sourceTag tags, fixing grammar, spelling, and awkward wording while preserving meaning, tone, and formatting. Write only the polished text, between <result> and </result>.
```

A custom prompt is used for every request, whatever the languages. The plugin then no longer repeats the target language after the input, as it does with the default translation prompt, so weaker models may answer in the wrong language more often. To add your own rules, copy a default prompt and insert them, for example `Keep technical terms in English and preserve Markdown.` before `Write only`.

Keep the last sentence, which asks for `<result>` tags. When the prompt contains `<result>`, the plugin shows only the text inside the tags, so notes the model writes outside them stay out of the translation; a reply without the tags is shown whole. Without that sentence, the plugin always shows the whole reply, and weaker models occasionally return the input untranslated or show their reasoning.

## Troubleshooting

- Validation fails with only an API key: confirm that it is a valid OpenAI key with access to the default model.
- `API 响应未完成：max_tokens`, `length`, or `MAX_TOKENS`: the model's reasoning and result together exceeded the output limit for one request; retry with shorter text or with Reasoning disabled.
- The translation API rejects reasoning fields: set Reasoning to Default.
