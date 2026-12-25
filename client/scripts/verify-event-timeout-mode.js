async page => { await page.evaluate(() => { window.__sirupEventMode = 'timeout'; }); return { scenario: 'actual-deadline-timeout' }; }
