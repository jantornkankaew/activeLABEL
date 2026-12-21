export interface FontOption {
  name: string;
  group: 'Thai & Modern' | 'Sans-Serif' | 'Serif' | 'Monospace' | 'Display';
}

export const FONT_OPTIONS: FontOption[] = [
  // Thai & Modern (loaded via Google Fonts + system fallback)
  { name: 'Noto Sans Thai', group: 'Thai & Modern' },
  { name: 'Prompt', group: 'Thai & Modern' },
  { name: 'Kanit', group: 'Thai & Modern' },
  { name: 'Sarabun', group: 'Thai & Modern' },
  { name: 'IBM Plex Sans Thai', group: 'Thai & Modern' },
  { name: 'Bai Jamjuree', group: 'Thai & Modern' },
  { name: 'Chakra Petch', group: 'Thai & Modern' },
  { name: 'Mitr', group: 'Thai & Modern' },
  { name: 'K2D', group: 'Thai & Modern' },
  { name: 'Athiti', group: 'Thai & Modern' },
  { name: 'Niramit', group: 'Thai & Modern' },
  { name: 'Pridi', group: 'Thai & Modern' },
  { name: 'Taviraj', group: 'Thai & Modern' },
  { name: 'Anuphan', group: 'Thai & Modern' },

  // Sans-Serif
  { name: 'Noto Sans', group: 'Sans-Serif' },
  { name: 'Inter', group: 'Sans-Serif' },
  { name: 'Roboto', group: 'Sans-Serif' },
  { name: 'Open Sans', group: 'Sans-Serif' },
  { name: 'Lato', group: 'Sans-Serif' },
  { name: 'Montserrat', group: 'Sans-Serif' },
  { name: 'Poppins', group: 'Sans-Serif' },
  { name: 'Arial', group: 'Sans-Serif' },
  { name: 'Helvetica', group: 'Sans-Serif' },
  { name: 'Tahoma', group: 'Sans-Serif' },
  { name: 'Verdana', group: 'Sans-Serif' },
  { name: 'Segoe UI', group: 'Sans-Serif' },
  { name: 'DejaVu Sans', group: 'Sans-Serif' },

  // Serif
  { name: 'Noto Serif Thai', group: 'Serif' },
  { name: 'Noto Serif', group: 'Serif' },
  { name: 'Playfair Display', group: 'Serif' },
  { name: 'Georgia', group: 'Serif' },
  { name: 'Times New Roman', group: 'Serif' },
  { name: 'Garamond', group: 'Serif' },

  // Monospace (SKU / Serial / Industrial)
  { name: 'JetBrains Mono', group: 'Monospace' },
  { name: 'Roboto Mono', group: 'Monospace' },
  { name: 'IBM Plex Mono', group: 'Monospace' },
  { name: 'Consolas', group: 'Monospace' },
  { name: 'Courier New', group: 'Monospace' },
  { name: 'DejaVu Sans Mono', group: 'Monospace' },

  // Display / Packaging
  { name: 'Oswald', group: 'Display' },
  { name: 'Bebas Neue', group: 'Display' },
  { name: 'Impact', group: 'Display' },
];

export const FONT_GROUPS: FontOption['group'][] = [
  'Thai & Modern',
  'Sans-Serif',
  'Serif',
  'Monospace',
  'Display',
];
