import { describe, expect, it } from 'bun:test';
import info from '../../public/info.json';
import { runTranslate, runValidate } from './host';

describe('configuration errors', () => {
  it.each([
    [{ apiKeys: ' , ' }, 'secretKey', '请填写 API Key'],
    [{ apiUrl: 'ftp://a.example/responses' }, 'param', 'API URL 格式不正确'],
    [{ apiUrl: 'https://a.example/v1' }, 'param', 'API URL 须以'],
    [{ model: 'custom', customModel: ' ' }, 'param', '请填写自定义模型'],
    [{ reasoningMode: 'minimal' }, 'param', '未知推理模式'],
    [{ stream: 'sometimes' }, 'param', '未知流式输出设置'],
  ])('reports %p with the manual', async (options, type, message) => {
    const error = {
      type,
      message: expect.stringContaining(`配置错误：${message}`),
      troubleshootingLink: info.homepage,
    };
    const translation = await runTranslate(options, {});
    expect(translation.completion).toMatchObject({ error });
    expect(translation.requests).toEqual([]);

    const { requests, validation } = await runValidate(options, {});
    expect(validation).toMatchObject({ result: false, error });
    expect(requests).toEqual([]);
  });
});
