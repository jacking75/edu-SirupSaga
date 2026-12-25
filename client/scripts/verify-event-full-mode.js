async page => {
  await page.evaluate(() => { window.__sirupEventMode = 'kerning-full'; window.__sirupFullFarmIndex = 1; });
  return { fullKerningNativeCombatMode: true };
}
