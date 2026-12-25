async page => {
  await page.evaluate(() => { window.__sirupEventMode = 'deadmine-full'; });
  return { deadMineNativeReactorMode: true };
}
