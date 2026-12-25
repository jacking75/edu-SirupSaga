import type { ContentPreview } from "./generated/api";
export type { ContentPreview, ActorContent, MapContent, Point, Bounds } from "./generated/api";

export async function loadPreview(): Promise<ContentPreview> {
  const response = await fetch("/api/content/preview");
  if (!response.ok) throw new Error(`콘텐츠 API 응답 실패: ${response.status}`);
  const preview = await response.json() as ContentPreview;
  if (preview.schemaVersion !== 1 || preview.unitsPerPixel !== 1) throw new Error("지원하지 않는 콘텐츠 schema 또는 좌표 단위다.");
  return preview;
}
