// 프롬프트 = 스타일 기준서 공통 문장 + 템플릿 문장 + 대상 설명 + 기술 제약(계획 6.4.3).
// 생성 모델의 지시 이행이 영어에서 더 안정적이어서 프롬프트 문장은 영어로 둔다.
// 공통 문장은 assets-src/art/style/style-guide.md의 "프롬프트 공통 문장"과 같게 유지한다.
import { sha256 } from './common.mjs';
import { ORIGINAL_NAME_PATTERNS } from '../content/display-names.mjs';

export const PROMPT_VERSION = 1;

export const STYLE_COMMON =
  'Original modern 2D side-scrolling fantasy MMORPG game art. ' +
  'Clean hand-drawn look with smooth, even dark warm-brown outlines (about 3 px thick at 1024 px), cel shading in exactly three tones per material (highlight, base, shadow), ' +
  'single soft light source from the top-left, bright and cheerful saturated colors that are not neon, simple readable shapes, no realistic textures or photographic detail.';

const TEMPLATE_SENTENCES = {
  single: 'Draw exactly one subject, isolated and centered, occupying about 80% of the image height, with empty space around it.',
  'single-bust': 'Draw exactly one character portrait for a dialog window, isolated and centered, occupying about 85% of the image height, with empty space around it.',
  'part-sheet':
    'The attached reference image is a layout sheet. Use it only as a strict placement guide: draw each body part separately, inside the area of its cell, ' +
    'with the same size, position and orientation as the grey mannequin part in that cell, so that the joints sit at the marked circles. ' +
    'Do not draw the grid lines, cell borders, circles, markers or the grey mannequin itself, and do not connect the parts to each other.',
  'key-art': 'A wide scenic illustration of a location seen from the side, as a game background, full-bleed and fully opaque, no characters in the foreground.',
  'edit-sheet':
    'The first attached image is a base sheet of separate character body parts on a flat magenta background. Edit that image and return the whole sheet: ' +
    'keep the same canvas framing, and keep every part at exactly the same position, size, silhouette and orientation as in the base sheet, ' +
    'with the same magenta gaps between the parts. Do not move, merge, add or remove parts. Any other attached image is only a style reference: do not copy its character or layout.',
  'edit-figure':
    'The first attached image is a plain bald mannequin character standing on a flat magenta background. Edit that image and return the whole picture: ' +
    'keep the same canvas framing, and keep the mannequin at exactly the same position, size, pose, body proportions and limb angles. ' +
    'Only paint the requested clothing onto the body so that it follows the body and limbs. Any other attached image is only a style reference: do not copy its character or layout.',
  'material-sheet':
    'A game terrain material sheet: several separate pieces arranged in rows with clear empty gaps between them, each piece seen straight from the side.',
  // CL16 수직 단면: procart 임시 그림을 기준으로 다시 그리는 편집(editTarget)
  'edit-creature':
    'The first attached image is a base sheet of the separate body parts of one creature (and the assembled creature) on a flat magenta background. Edit that image and return the whole sheet: ' +
    'keep the same canvas framing, and keep every part at exactly the same position, size, silhouette and orientation as in the base sheet, with the same magenta gaps between the parts. ' +
    'Do not move, merge, add or remove parts. The second attached image shows the finished design of this same creature: match its colors, materials, face and small details, but keep the part shapes of the base sheet.',
  // CL26 전 지역 적용: 완성 디자인 그림이 없는 새 몹(기준 그림은 화풍 참고용)
  'edit-creature-new':
    'The first attached image is a base sheet of the separate body parts of one creature (and the assembled creature) on a flat magenta background. Edit that image and return the whole sheet: ' +
    'keep the same canvas framing, and keep every part at exactly the same position, size, silhouette and orientation as in the base sheet, with the same magenta gaps between the parts. ' +
    'Do not move, merge, add or remove parts. Any other attached image is only a style reference for line, shading and finish: do not copy its creature, colors or layout.',
  'edit-props':
    'The first attached image is a base sheet of separate game props and terrain pieces on a flat magenta background. Edit that image and return the whole sheet: ' +
    'keep the same canvas framing, and keep every piece at exactly the same position, size, silhouette and orientation, with the same magenta gaps between the pieces. ' +
    'Pieces that repeat side by side or top to bottom must stay seamless and continuous across the repeats. Do not move, merge, add or remove pieces. Any other attached image is only a style reference: do not copy its layout.',
  'edit-strip':
    'The first attached image is one wide parallax background layer on a flat magenta background. Edit that image and return the whole picture: ' +
    'keep the same canvas framing, and keep the layer silhouette at the same position and height, filling the full width from the left edge to the right edge so that the left and right ends could connect. ' +
    'Any other attached image is only a style reference: do not copy its layout.',
  // 2026-10-10 Codex 그림: 아이콘 묶음 시트·이펙트 frame 시트
  'edit-icons':
    'The first attached image is a base sheet of separate small square game icons on a flat magenta background. Edit that image and return the whole sheet: ' +
    'keep the same canvas framing, and keep every icon at exactly the same position and size, each icon redrawn as the same kind of object with the same main colors, with the same magenta gaps between the icons. ' +
    'Do not move, merge, add or remove icons. Any other attached image is only a style reference: do not copy its layout.',
  'edit-effects':
    'The first attached image is a base sheet of the separate animation frames of one game visual effect on a flat magenta background, in reading order (left to right, then the next row). Edit that image and return the whole sheet: ' +
    'keep the same canvas framing, and keep every frame at exactly the same position and size with the same overall shape, so that the frames still play as one smooth animation, with the same magenta gaps between the frames. ' +
    'Do not move, merge, add or remove frames. Any other attached image is only a style reference: do not copy its layout.',
  'edit-character':
    'The first attached image is one standing game character on a flat magenta background. Edit that image and return the whole picture: ' +
    'keep the same canvas framing, and keep the character at exactly the same position, size, pose, body proportions, outfit design and colors. ' +
    'Any other attached image is only a style reference: do not copy its character or layout.',
  'edit-eyes':
    'The first attached image is one standing game character on a flat magenta background. Edit that image and return the whole picture unchanged except for the eyes: ' +
    'draw the eyes gently closed as short curved lines in the same outline color, and keep every other pixel, color, outline and the position of the character exactly the same.',
};

// 캐릭터·몹 대상에만 붙이는 비율 문장(배경·지형에는 붙이지 않는다).
export const ACTOR_PROPORTION = 'Characters and creatures use cute chibi proportions: the head is about as tall as the rest of the body (head to body about 1:1.2).';

const KEY_NAMES = { '#FF00FF': 'magenta', '#00FF00': 'pure green' };

function technicalConstraints(job) {
  const noText = 'No text, no letters, no numbers, no labels, no logo, no watermark, no signature, no frame or border.';
  if (job.kind === 'key-art') return noText;
  const key = job.keyColor;
  const name = KEY_NAMES[key];
  const view = {
    'material-sheet': 'Every piece is fully visible and not cropped by the image edge.',
    'part-sheet': 'Every part is drawn in side view facing left like the layout sheet, fully visible and not cropped.',
    'edit-sheet': 'Every part keeps the side view facing left of the base sheet, fully visible and not cropped.',
    single: 'Side view facing left, full body fully visible and not cropped by the image edge.',
  }[job.kind];
  // CL16 NPC 초상화: 대화 창용 상반신(전신 문장 대신)
  const viewText = job.kind === 'single' && job.framing === 'bust'
    ? 'Head and upper body only (cropped at the waist), three-quarter view facing left, not cropped at the top or sides.'
    : view;
  if (job.kind === 'edit-sheet' && job.editTarget === 'strip') {
    return [
      '2D side-scrolling game background layer that spans the full image width.',
      `Solid flat ${name} (${key}) background above and around the layer: one uniform chroma key color with no gradient, texture, vignette or lighting.`,
      `Do not use ${name} or similar colors anywhere in the layer.`,
      noText,
    ].join(' ');
  }
  return [
    '2D side-scrolling game sprite.',
    viewText,
    `Solid flat ${name} (${key}) background: one uniform chroma key color with no gradient, texture, vignette or lighting.`,
    `Do not use ${name} or similar colors anywhere on the subject.`,
    'No cast shadow, no ground shadow, no floor line.',
    noText,
  ].join(' ');
}

/**
 * 원작 게임·회사·캐릭터·지역 이름을 프롬프트에 넣지 않는다(AGENTS.md, 계획 6.4.3).
 * 대상 설명에 섞여 들어오면 요청 전에 멈춘다.
 */
const FORBIDDEN = ORIGINAL_NAME_PATTERNS;

export function assertNoForbiddenNames(text) {
  const hit = FORBIDDEN.find((re) => re.test(text));
  if (hit) throw new Error(`프롬프트에 금지된 원작 이름 패턴이 있다: ${hit}`);
}

export function buildPrompt(job) {
  const style = ['single', 'part-sheet'].includes(job.kind) ? `${STYLE_COMMON} ${ACTOR_PROPORTION}` : STYLE_COMMON;
  // edit-sheet의 기준이 조립 마네킹(editTarget: figure)이면 "분리된 부위" 문장 대신 마네킹 문장을 쓴다(CL09).
  const sentence = job.kind === 'edit-sheet' && job.editTarget ? TEMPLATE_SENTENCES[`edit-${job.editTarget}`]
    : job.kind === 'single' && job.framing === 'bust' ? TEMPLATE_SENTENCES['single-bust'] : TEMPLATE_SENTENCES[job.kind];
  if (!sentence) throw new Error(`알 수 없는 editTarget: ${job.editTarget}`);
  const prompt = [style, sentence, `Subject: ${job.subject}`, technicalConstraints(job)].join('\n');
  assertNoForbiddenNames(prompt);
  return prompt;
}

export const promptHash = (prompt) => sha256(prompt);
