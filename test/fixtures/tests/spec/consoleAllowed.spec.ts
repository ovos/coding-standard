it('reports through the console methods that ban-log allows', () => {
  console.info('info');
  console.warn('warn');
  console.error('error');
  expect(1).toBe(1);
});
