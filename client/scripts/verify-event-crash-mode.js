async page => { await page.evaluate(() => { window.__sirupEventMode = 'crash'; }); return { scenario: 'actual-node-gateway-crash-original-id-query' }; }
