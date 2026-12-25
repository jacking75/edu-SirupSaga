import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const document = JSON.parse(await readFile(resolve(root, "src/generated/api-openapi.json"), "utf8"));
const type = schema => {
  let result;
  if (schema.$ref) result = schema.$ref.split("/").at(-1);
  else if (schema.type === "array") result = `${type(schema.items)}[]`;
  else if (schema.type === "object" && schema.additionalProperties) result = `Record<string, ${type(schema.additionalProperties)}>`;
  else if (schema.type === "integer" || schema.type === "number") result = "number";
  else if (schema.type === "boolean") result = "boolean";
  else if (schema.type === "string") result = "string";
  else throw new Error(`지원하지 않는 API schema다: ${JSON.stringify(schema)}`);
  return schema.nullable ? `${result} | null` : result;
};
let output = "// 서버 OpenAPI에서 생성한다. client/scripts/generate-api.mjs를 사용한다.\n";
for (const [name, schema] of Object.entries(document.components.schemas)) {
  output += `export interface ${name} {\n`;
  for (const [key, value] of Object.entries(schema.properties)) output += `  ${key}${schema.required.includes(key) ? "" : "?"}: ${type(value)};\n`;
  output += "}\n";
}
const target = resolve(root, "src/generated/api.ts");
if (process.argv.includes("--check")) {
  if (await readFile(target, "utf8") !== output) throw new Error("OpenAPI TypeScript 생성물과 서버 schema가 다르다.");
} else await writeFile(target, output);
