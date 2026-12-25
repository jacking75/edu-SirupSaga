// 레시피 목록(분류 8종). provenance는 `procart:<id>@<version>`이다. 레시피의 그림이 바뀌면 version을 올린다.
import type { Recipe } from "../core/types.ts";
import { backgroundRecipes } from "./background.ts";
import { effectRecipes } from "./effect.ts";
import { equipRecipes } from "./equip.ts";
import { humanoidRecipes } from "./humanoid.ts";
import { iconRecipes } from "./icon.ts";
import { mobRecipes } from "./mob.ts";
import { objectRecipes } from "./object.ts";
import { terrainRecipes } from "./terrain.ts";

const all: Recipe[] = [
  ...mobRecipes, ...humanoidRecipes, ...equipRecipes, ...terrainRecipes,
  ...backgroundRecipes, ...objectRecipes, ...iconRecipes, ...effectRecipes
];

export const RECIPES = new Map<string, Recipe>();
for (const recipe of all) {
  if (RECIPES.has(recipe.id)) throw new Error(`레시피 ID가 중복된다: ${recipe.id}`);
  RECIPES.set(recipe.id, recipe);
}
