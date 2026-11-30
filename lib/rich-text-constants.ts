// Fixed vocabulary of the Information page rich text (spec 0017). Shared by
// the sanitizer (server), the Word-paste mapping and the editor (client), so
// it must stay free of server-only imports. The CSS for every class below is
// defined once in app/globals.css under `.rich-content`; a test keeps the two
// in sync.

/**
 * Text colors. `light` is used on the light theme and `dark` on the dark
 * theme (both checked for a 4.5:1 contrast ratio against the page background
 * in tests/rich-text-css.test.ts). The default text color has no entry: it is
 * simply "no color class".
 */
export const RT_PALETTE = {
  red: { light: "#b91c1c", dark: "#f87171" },
  orange: { light: "#b45309", dark: "#fb923c" },
  green: { light: "#15803d", dark: "#4ade80" },
  teal: { light: "#0f766e", dark: "#2dd4bf" },
  blue: { light: "#1d4ed8", dark: "#60a5fa" },
  purple: { light: "#7e22ce", dark: "#c084fc" },
  gray: { light: "#52525b", dark: "#a1a1aa" },
} as const;

export type RtColor = keyof typeof RT_PALETTE;
export const RT_COLORS = Object.keys(RT_PALETTE) as RtColor[];

/** Text sizes besides "normal" (which is the absence of a size class). */
export const RT_SIZES = ["sm", "lg", "xl"] as const;
export type RtSize = (typeof RT_SIZES)[number];

export const RT_ALIGNMENTS = ["left", "center", "right", "justify"] as const;
export type RtAlign = (typeof RT_ALIGNMENTS)[number];

export const RT_MAX_INDENT = 3;
export const RT_INDENTS = [1, 2, 3] as const;

export const rtColorClass = (color: RtColor) => `rt-color-${color}`;
export const rtSizeClass = (size: RtSize) => `rt-size-${size}`;
export const rtAlignClass = (align: RtAlign) => `rt-align-${align}`;
export const rtIndentClass = (level: number) => `rt-indent-${level}`;

/** Image display sizes (spec 0018); full column width is the default (no class). */
export const RT_IMAGE_SIZES = ["sm", "md"] as const;
export type RtImageSize = (typeof RT_IMAGE_SIZES)[number];
export const rtImageClass = (size: RtImageSize) => `rt-img-${size}`;
export const RT_IMAGE_CLASSES = RT_IMAGE_SIZES.map(rtImageClass);

export const RT_COLOR_CLASSES = RT_COLORS.map(rtColorClass);
export const RT_SIZE_CLASSES = RT_SIZES.map(rtSizeClass);
export const RT_ALIGN_CLASSES = RT_ALIGNMENTS.map(rtAlignClass);
export const RT_INDENT_CLASSES = RT_INDENTS.map(rtIndentClass);

/** Every class a stored body may carry. */
export const RT_ALL_CLASSES = [
  ...RT_COLOR_CLASSES,
  ...RT_SIZE_CLASSES,
  ...RT_ALIGN_CLASSES,
  ...RT_INDENT_CLASSES,
  ...RT_IMAGE_CLASSES,
];
