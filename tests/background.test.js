global.chrome = undefined; // background.js only registers listeners when chrome exists
const { getAIConfig, describeHttpError } = require('../background.js');

test('Groq keys use Groq and a current model', () => {
  expect(getAIConfig({ apiKey: 'gsk_abc' })).toMatchObject({
    providerName: 'Groq',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    model: 'openai/gpt-oss-120b',
  });
});

test('other keys use OpenAI; a model override wins', () => {
  expect(getAIConfig({ apiKey: 'sk-abc' })).toMatchObject({ providerName: 'OpenAI', model: 'gpt-4o-mini' });
  expect(getAIConfig({ apiKey: 'sk-abc', model: 'gpt-4.1-mini' }).model).toBe('gpt-4.1-mini');
});

test('a custom endpoint is used as given', () => {
  expect(getAIConfig({ apiKey: 'x', baseUrl: 'https://my.host/v1/chat/completions', model: 'm' })).toMatchObject({
    providerName: 'Custom',
    endpoint: 'https://my.host/v1/chat/completions',
    model: 'm',
  });
});

test('provider errors become sentences a user can act on', () => {
  const config = { providerName: 'Groq', model: 'old-model' };
  expect(describeHttpError(401, '', config)).toMatch(/rejected the API key/);
  expect(describeHttpError(404, '{"error":{"code":"model_not_found"}}', config)).toMatch(/"old-model" isn't available/);
  expect(describeHttpError(429, 'Please try again in 16.6s.', config)).toMatch(/about 17 seconds/);
});
