<p align="right">
  <strong>简体中文</strong> · <a href="./docs/README_EN.md">English</a>
</p>

# OpenAI Translator for Bob

使用 OpenAI、Claude、Google Gemini、MiniMax 或 OpenAI 兼容 API 进行翻译、润色和语法修正的 [Bob](https://bobtranslate.com/) 插件。

默认配置使用 OpenAI。安装后填写 API Key 即可开始翻译，其他选项按需修改。

## 安装与使用

1. 安装 [Bob](https://bobtranslate.com/guide/) 1.8.0 或更高版本。
2. 下载并打开最新版本的 [`openai-translator-<版本号>.bobplugin`](https://github.com/nextai-translator/bob-plugin-openai-translator/releases/latest)。
3. 打开 Bob 的服务配置，找到 OpenAI Translator，填写 API Key。
4. 保存配置后即可翻译。

## 配置

使用 Claude、Gemini 或 MiniMax 官方 API 时，选择对应的[模型](./docs/configuration_manual_CN.md#模型)，填写该服务的 API Key，留空 API URL。

使用第三方服务时，按服务商的说明填写模型和完整的 [API URL](./docs/configuration_manual_CN.md#api-url)，包括请求路径。

## 功能

- 翻译 Bob 支持的语言。
- 源语言与目标语言相同时，自动进行润色和语法修正。
- 默认启用流式输出，并支持取消请求。
- 默认由模型决定[推理](./docs/configuration_manual_CN.md#推理)强度。部分模型支持关闭推理或降至最低档。
- 用[系统指令](./docs/configuration_manual_CN.md#系统指令)指定术语、语气或格式。

## 开发与贡献

[贡献指南](./.github/contributing.md)介绍如何搭建开发环境、运行检查和提交改动。[架构说明](./docs/architecture.md)记录了设计取舍和否决过的方案。
