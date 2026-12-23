import type { PluginConfig } from './config';
import type { Json } from './json';

// Each table gives a model's lowest reasoning setting. Models that have left
// the menu stay listed because saved configurations still name them.

const LOW_CLAUDE_EFFORT = { output_config: { effort: 'low' } };

const ANTHROPIC_SETTINGS = new Map<string, Json>([
  ['claude-fable-5-2', LOW_CLAUDE_EFFORT],
  ['claude-haiku-5-5', { thinking: { type: 'disabled' } }],
  ['claude-opus-5-5', LOW_CLAUDE_EFFORT],
  ['claude-opus-5-6', LOW_CLAUDE_EFFORT],
  ['claude-sonnet-5-5', { thinking: { type: 'between_tools' } }],
  ['claude-sonnet-5-6', LOW_CLAUDE_EFFORT],
]);

const GEMINI_THINKING_LEVELS = new Map([
  ['gemini-3-flash-preview', 'minimal'],
  ['gemini-3.1-flash-lite', 'minimal'],
  ['gemini-3.1-pro-preview', 'low'],
  ['gemini-3.5-flash-lite', 'minimal'],
  ['gemini-3.6-flash', 'minimal'],
  ['gemini-3.8-flash', 'low'],
  ['gemini-4-argon', 'low'],
  ['gemini-4-carbon', 'low'],
  ['gemini-4-hydrogen', 'low'],
  ['gemini-4-neon', 'low'],
  ['gemini-helium', 'minimal'],
]);

const MINIMAX_SETTINGS = new Map<string, Json>([
  ['MiniMax-M3', { thinking: { type: 'disabled' } }],
  ['MiniMax-M3.1-Flash', { reasoning_effort: 'low' }],
  ['MiniMax-M4', { reasoning_effort: 'low' }],
  ['MiniMax-M4-Highspeed', { reasoning_effort: 'low' }],
]);

const OPENAI_EFFORTS = new Map([
  ['gpt-5', 'minimal'],
  ['gpt-5.3-codex', 'low'],
  ['gpt-5.4-mini', 'none'],
  ['gpt-5.6', 'none'],
  ['gpt-5.6-luna', 'none'],
  ['gpt-5.6-sol', 'none'],
  ['gpt-5.6-terra', 'none'],
  ['gpt-6-luna', 'none'],
  ['gpt-6.1-terra', 'none'],
  ['gpt-6.2-astra', 'low'],
  ['gpt-6.2-sol', 'low'],
  ['gpt-6.3-astra', 'low'],
]);

export const getLowestReasoning = ({
  model,
  protocol,
  provider,
}: PluginConfig): Json => {
  // A gateway that speaks a provider's native format may namespace the same model ID.
  const nativeModel = model.slice(model.lastIndexOf('/') + 1);
  if (protocol === '/messages') {
    return ANTHROPIC_SETTINGS.get(nativeModel) ?? {};
  }
  if (protocol === '/models') {
    const thinkingLevel = GEMINI_THINKING_LEVELS.get(nativeModel);
    return thinkingLevel
      ? { generationConfig: { thinkingConfig: { thinkingLevel } } }
      : {};
  }
  if (provider === 'minimax') return MINIMAX_SETTINGS.get(model) ?? {};

  const effort = OPENAI_EFFORTS.get(model);
  if (!effort) return {};
  return protocol === '/responses'
    ? { reasoning: { effort } }
    : { reasoning_effort: effort };
};
