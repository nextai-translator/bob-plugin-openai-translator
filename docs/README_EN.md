<p align="right">
  <a href="../README.md">简体中文</a> · <strong>English</strong>
</p>

# OpenAI Translator for Bob

Translate, polish, and correct grammar in [Bob](https://bobtranslate.com/) with OpenAI, Claude, Google Gemini, MiniMax, or an OpenAI-compatible API.

The default configuration uses OpenAI. Enter an API key after installation and start translating. Change the other settings only when needed.

## Install and use

1. Install [Bob](https://bobtranslate.com/guide/) 1.8.0 or later.
2. Download and open the latest [`openai-translator-<version>.bobplugin`](https://github.com/nextai-translator/bob-plugin-openai-translator/releases/latest).
3. Open Bob's service settings, find OpenAI Translator, and enter an API key.
4. Save the configuration and translate.

## Configuration

For the official Claude, Gemini, or MiniMax API, select a [model](./configuration_manual_EN.md#model), enter the provider's API key, and leave API URL blank.

For a third-party service, enter the model and full [API URL](./configuration_manual_EN.md#api-url) from the provider, including the request path.

## Features

- Translate every language supported by Bob.
- Polish and correct grammar when source and target languages match.
- Stream results by default and cancel in-flight requests.
- Use the model's default [reasoning](./configuration_manual_EN.md#reasoning) settings. Some models let you disable reasoning or reduce it to the lowest level.
- Set terminology, tone, or formatting with the [system prompt](./configuration_manual_EN.md#system-prompt).

## Development and contributions

The [contribution guide](../.github/contributing.md) explains how to set up the project, run checks, and submit changes. The [architecture notes](./architecture.md) record design decisions and rejected alternatives.
