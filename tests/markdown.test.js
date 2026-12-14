const { render } = require('../markdown.js');

test('formats headings, bold, italic, lists and code', () => {
  const html = render('## Quick meaning\nA **stack** is *LIFO*.\n\n- push `x`\n- pop\n\n1. one\n2. two');
  expect(html).toContain('<h4>Quick meaning</h4>');
  expect(html).toContain('<strong>stack</strong>');
  expect(html).toContain('<em>LIFO</em>');
  expect(html).toContain('<ul><li>push <code>x</code></li><li>pop</li></ul>');
  expect(html).toContain('<ol><li>one</li><li>two</li></ol>');
});

test('escapes HTML from the model so nothing can be injected', () => {
  const html = render('<img src=x onerror=alert(1)>\n```\n<script>bad()</script>\n```');
  expect(html).not.toMatch(/<img|<script/);
  expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  expect(html).toContain('<pre><code>&lt;script&gt;bad()&lt;/script&gt;</code></pre>');
});

test('only http(s) links become links', () => {
  const html = render('[ok](https://example.com) [bad](javascript:alert(1))');
  expect(html).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer">ok</a>');
  expect(html).not.toContain('href="javascript');
});

test('code spans are not formatted inside', () => {
  expect(render('use `a*b*c` here')).toContain('<code>a*b*c</code>');
});
