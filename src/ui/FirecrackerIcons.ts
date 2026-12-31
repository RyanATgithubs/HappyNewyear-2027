import type { SpecificFirecrackerId } from './RadialWheelHud';

/**
 * Minimalist 24x24 single-weight SVG line-art silhouettes for each Filipino firecracker.
 * Uses `currentColor` so active, idle, and Pailaw/Paputok tinting work cleanly in CSS.
 */
const ICON_PATHS: Record<SpecificFirecrackerId, string> = {
  // Kwitis: slender sky rocket head + long diagonal bamboo stick + tail fuse spark
  kwitis: `
    <path d="M18.5 3.5L13 6l5 5 2.5-5.5L18.5 3.5Z"/>
    <path d="M13 6l-3.5 3.5 5 5L18 11"/>
    <path d="M10.5 13.5L4 20"/>
    <path d="M14.5 14.5l1.5 1.5"/>
  `,

  // Baby Rocket: compact whistler tube on thin stick with subtle motion trail
  baby_rocket: `
    <path d="M17.5 4.5l-4 1.5 4.5 4.5 1.5-4-2-2Z"/>
    <path d="M13.5 6l-2 2 4.5 4.5 2-2"/>
    <path d="M12 11.5L5.5 18"/>
    <path d="M6 12.5l2.5-2.5M11.5 18l2.5-2.5" opacity="0.55"/>
  `,

  // El Diablo: small paper cylinder cracker with curling fuse and spark
  el_diablo: `
    <rect x="6" y="10" width="9" height="5.5" rx="1.4" transform="rotate(-28 10.5 12.75)"/>
    <path d="M15.2 9.4c1.4-.9 2.4-.6 3.2-1.8"/>
    <path d="M19.2 5.2v1.6M21.4 7.4h-1.6M20.6 5.6l-1 1"/>
  `,

  // Bawang: wrapped garlic-bulb pyramid with criss-cross abaca twine + fuse
  bawang: `
    <path d="M12 6.5c-4.2 2.4-6.5 5.4-6.5 8.5a6.5 6.5 0 0 0 13 0c0-3.1-2.3-6.1-6.5-8.5Z"/>
    <path d="M8 11.5l8 5M16 11.5l-8 5" opacity="0.65"/>
    <path d="M12 6.5c0-1.6 1-2.6 2.5-3"/>
  `,

  // Small Triangulo: folded newspaper triangle with corner fuse
  small_triangulo: `
    <path d="M12 5.5L4.8 18.2h14.4L12 5.5Z"/>
    <path d="M12 10.5v7.5" opacity="0.45"/>
    <path d="M12 5.5c.3-1.4 1.2-2.2 2.6-2.5"/>
  `,

  // Sinturon ni Hudas: braided herringbone chain with terminal Bawang finale
  sinturon: `
    <path d="M12 3.5v13"/>
    <path d="M8 6.5l4 1.6 4-1.6M7.5 10l4.5 1.7L16.5 10M8 13.5l4 1.6 4-1.6"/>
    <circle cx="12" cy="18.6" r="2.2"/>
  `,

  // Bocaue Fountain: flat-bottom cone spraying arcing sparks
  fountain: `
    <path d="M9.5 11.5L6.8 20h10.4l-2.7-8.5H9.5Z"/>
    <path d="M12 11.5V4.5"/>
    <path d="M12 9.5c-1.8-2.8-3.8-4-5.5-4.2M12 9.5c1.8-2.8 3.8-4 5.5-4.2"/>
    <circle cx="6.2" cy="6.8" r="0.6" fill="currentColor" stroke="none"/>
    <circle cx="17.8" cy="6.8" r="0.6" fill="currentColor" stroke="none"/>
    <circle cx="12" cy="3.2" r="0.7" fill="currentColor" stroke="none"/>
  `,

  // Luces: slender wire sparkler with 8-point starburst tip
  luces_gold: `
    <path d="M5 19l8.5-8.5"/>
    <path d="M15 9V3.8M15 9h5.2M15 9v4.2M15 9h-4.2"/>
    <path d="M15 9l3.6-3.6M15 9l3.6 3.6M15 9l-3.6-3.6"/>
  `,
  luces_red: `
    <path d="M5 19l8.5-8.5"/>
    <path d="M15 9V3.8M15 9h5.2M15 9v4.2M15 9h-4.2"/>
    <path d="M15 9l3.6-3.6M15 9l3.6 3.6M15 9l-3.6-3.6"/>
  `,
  luces_green: `
    <path d="M5 19l8.5-8.5"/>
    <path d="M15 9V3.8M15 9h5.2M15 9v4.2M15 9h-4.2"/>
    <path d="M15 9l3.6-3.6M15 9l3.6 3.6M15 9l-3.6-3.6"/>
  `,
};

export function getFirecrackerIconMarkup(id: SpecificFirecrackerId): string {
  return ICON_PATHS[id] ?? ICON_PATHS.kwitis;
}

export function renderFirecrackerIconSvg(
  id: SpecificFirecrackerId,
  size = 20,
  className = 'fc-icon',
): string {
  return `<svg class="${className}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${getFirecrackerIconMarkup(id)}</svg>`;
}
