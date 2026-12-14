// content.js runs in web pages; jsdom stands in for the page here.
const content = require('../content.js');
const { buildProviderUrl, buildApiPrompt, isFullPageIntent, renderVisualAids, isSafeImageUrl, MAX_FINAL_PROMPT_CHARS, MAX_QUERY_URL_LENGTH } = content;

describe('handing a question to another AI site', () => {
  test('ChatGPT, Claude and Perplexity get the prompt in the address', () => {
    expect(buildProviderUrl('chatgpt', 'what is a stack?')).toEqual({ url: 'https://chatgpt.com/?q=what%20is%20a%20stack%3F', prefilled: true });
    expect(buildProviderUrl('claude', 'hi').url).toBe('https://claude.ai/new?q=hi');
    expect(buildProviderUrl('perplexity', 'hi').url).toBe('https://www.perplexity.ai/search?q=hi');
  });

  test('Gemini, and prompts that are too long, open the site and rely on the clipboard', () => {
    expect(buildProviderUrl('gemini', 'hi')).toEqual({ url: 'https://gemini.google.com/app', prefilled: false });
    const long = 'x'.repeat(MAX_QUERY_URL_LENGTH);
    expect(buildProviderUrl('claude', long)).toEqual({ url: 'https://claude.ai/new', prefilled: false });
  });
});

describe('prompt building', () => {
  test('includes the question and selection, and stays within the size limit', () => {
    const prompt = buildApiPrompt('Why does this happen?', 'selected words', {
      siteType: 'llm-chat',
      title: 'Chat',
      url: 'https://chatgpt.com/c/1',
      llmConversation: 'a'.repeat(100000),
    });
    expect(prompt).toContain('User question: Why does this happen?');
    expect(prompt).toContain('selected words');
    expect(prompt.length).toBeLessThanOrEqual(MAX_FINAL_PROMPT_CHARS);
  });

  test('recognises when the user wants the whole page', () => {
    expect(isFullPageIntent('summarize the entire article')).toBe(true);
    expect(isFullPageIntent('what does this word mean')).toBe(false);
  });
});

describe('image cards', () => {
  const makePanel = () => {
    const panel = document.createElement('div');
    panel.innerHTML = '<div id="visual-aids"></div>';
    return panel;
  };

  test('titles are shown as text, never as HTML', () => {
    const panel = makePanel();
    renderVisualAids(panel, [{ title: '<img src=x onerror=alert(1)>', imageUrl: 'https://upload.wikimedia.org/a.png', pageUrl: 'https://en.wikipedia.org/wiki/A' }], 'stack <b>');
    const wrap = panel.querySelector('#visual-aids');
    expect(wrap.querySelectorAll('img')).toHaveLength(1);
    expect(wrap.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(wrap.textContent).toContain('Images for: stack <b>');
  });

  test('unsafe image and page URLs are dropped', () => {
    const panel = makePanel();
    renderVisualAids(panel, [
      { title: 'bad', imageUrl: 'javascript:alert(1)' },
      { title: 'ok', imageUrl: 'https://upload.wikimedia.org/b.png', pageUrl: 'javascript:alert(1)' },
    ], 'q');
    const imgs = panel.querySelectorAll('img');
    expect(imgs).toHaveLength(1);
    expect(panel.querySelector('a').getAttribute('href')).toBe('https://en.wikipedia.org');
    expect(isSafeImageUrl('data:image/png;base64,AAAA')).toBe(true);
    expect(isSafeImageUrl('http://plain-http.example/a.png')).toBe(false);
  });
});
