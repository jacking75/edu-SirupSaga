async page => {
  const result = await page.evaluate(async () => (await import('/scripts/movement-pause-contract.js')).verifyMovementPause());
  if (!result.runningInputs || result.afterSameBaseline || result.afterNewBaseline || !result.resumedInputs || result.whilePartial || result.recoveries !== 1 || result.duringRecovery || !result.recoveredInputs) throw new Error('MOVEMENT_PAUSE_DIAGNOSTIC:' + JSON.stringify(result));
  return result;
}
