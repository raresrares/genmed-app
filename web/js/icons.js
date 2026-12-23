// Stroke icons (24×24) drawn for genMed web; counterparts of the SF Symbols used by the iOS app.
const P = {
  house: "M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10",
  checklist: "M4 6l1.5 1.5L8 5M4 13l1.5 1.5L8 12M11 6h9M11 13h9M4 19h.01M11 19h9",
  book: "M12 6c-2-1.5-5-2-8-1.5V19c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V4.5C17 4 14 4.5 12 6zM12 6v14.5",
  cards: "M7 7V5a1 1 0 011-1h11a1 1 0 011 1v10a1 1 0 01-1 1h-2M4 8h12a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z",
  gear: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z",
  timer: "M10 2h4M12 14l3-3M12 22a8 8 0 100-16 8 8 0 000 16z",
  bolt: "M13 2L4 14h7l-1 8 9-12h-7l1-8z",
  redo: "M3 12a9 9 0 109-9 9.5 9.5 0 00-6.7 2.8L3 8M3 3v5h5",
  pages: "M8 3h9a2 2 0 012 2v14a2 2 0 01-2 2H8a2 2 0 01-2-2V5a2 2 0 012-2zM9.5 8h6M9.5 12h6M9.5 16h4M4 7v12a2 2 0 002 2",
  brain: "M9.5 3A2.5 2.5 0 007 5.5v.5A3 3 0 004 9a3 3 0 001 2.2A3 3 0 006 16.5 3 3 0 009.5 20 2.5 2.5 0 0012 18V5.5A2.5 2.5 0 009.5 3zM14.5 3A2.5 2.5 0 0117 5.5v.5a3 3 0 013 3 3 3 0 01-1 2.2 3 3 0 01-1 5.3 3 3 0 01-3.5 3.5A2.5 2.5 0 0112 18",
  insert: "M3 6h6M3 12h18M3 18h18M13 6h8M7 3l3 3-3 3",
  note: "M5 4h14v16H5zM8 9h8M8 13h8M8 17h5",
  books: "M4 4h4v16H4zM10 4h4v16h-4zM15.5 5l3.9-1 3.6 15.5-3.9 1z",
  people: "M9 11a4 4 0 100-8 4 4 0 000 8zM2 21v-1a6 6 0 0112 0v1M16 3.2a4 4 0 010 7.6M22 21v-1a6 6 0 00-4-5.7",
  pencil: "M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z",
  flag: "M5 21V4M5 4h11l-2 4 2 4H5",
  flagFill: "M5 21V4M5 4h11l-2 4 2 4H5z",
  grid: "M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM4 16h4v4H4zM10 16h4v4h-4zM16 16h4v4h-4z",
  chevronLeft: "M15 18l-6-6 6-6",
  chevronRight: "M9 18l6-6-6-6",
  updown: "M8 9l4-4 4 4M8 15l4 4 4-4",
  check: "M20 6L9 17l-5-5",
  checkCircle: "M22 12a10 10 0 11-20 0 10 10 0 0120 0zM8 12l3 3 5-6",
  x: "M18 6L6 18M6 6l12 12",
  xCircle: "M22 12a10 10 0 11-20 0 10 10 0 0120 0zM15 9l-6 6M9 9l6 6",
  sparkles: "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z",
  flame: "M12 22c4 0 7-3 7-7 0-3-2-6-4-8 0 3-2 4-3 4 0-3-1-6-4-9 0 4-3 6-3 11 0 4 3 9 7 9z",
  play: "M7 4l13 8-13 8z",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  zoomIn: "M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-4.3-4.3M11 8v6M8 11h6",
  zoomOut: "M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-4.3-4.3M8 11h6",
  download: "M12 3v12M7 10l5 5 5-5M5 21h14",
  upload: "M12 21V9M7 14l5-5 5 5M5 3h14",
  lock: "M6 11h12v10H6zM8 11V7a4 4 0 018 0v4",
  crossCase: "M3 7h18v13H3zM8 7V5a2 2 0 012-2h4a2 2 0 012 2v2M12 10v7M8.5 13.5h7",
  warning: "M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0zM12 9v4M12 17h.01",
  info: "M22 12a10 10 0 11-20 0 10 10 0 0120 0zM12 16v-4M12 8h.01",
  trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6",
  mindmap: "M5 12a2 2 0 100-4 2 2 0 000 4zM19 6a2 2 0 100-4 2 2 0 000 4zM19 14a2 2 0 100-4 2 2 0 000 4zM19 22a2 2 0 100-4 2 2 0 000 4zM7 10h3l2-6h5M10 10h7M10 10l2 10h5",
  list: "M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01",
  server: "M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01",
  stethoscope: "M5 3v6a5 5 0 0010 0V3M10 14v2a5 5 0 0010 0v-3M20 13a2 2 0 100-4 2 2 0 000 4z",
  hand: "M7 11V6a1.5 1.5 0 013 0v5M10 10V4.5a1.5 1.5 0 013 0V10M13 10V5.5a1.5 1.5 0 013 0V11M16 11V8a1.5 1.5 0 013 0v6a8 8 0 01-8 8 7 7 0 01-6-3.5L3 14a1.5 1.5 0 012.6-1.5L7 14",
  drive: "M3 14h18l-2.5-8h-13zM3 14v5h18v-5M7 17h.01",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-4.3-4.3",
  shuffle: "M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5",
  circle: "M22 12a10 10 0 11-20 0 10 10 0 0120 0z",
  dashed: "M12 2a10 10 0 012.6.3M19 5a10 10 0 012.5 4.4M21.7 14.6A10 10 0 0119 19M14.6 21.7a10 10 0 01-5.2 0M5 19a10 10 0 01-2.7-4.4M2.3 9.4A10 10 0 015 5M9.4 2.3",
  half: "M22 12a10 10 0 11-20 0 10 10 0 0120 0zM12 2v20",
  seal: "M12 2l2.4 1.8 3-.2.9 2.9 2.5 1.7-.9 2.9.9 2.9-2.5 1.7-.9 2.9-3-.2L12 20.2l-2.4-1.8-3 .2-.9-2.9-2.5-1.7.9-2.9-.9-2.9 2.5-1.7.9-2.9 3 .2zM8.5 11.5l2.5 2.5 4.5-5",
  octagon: "M7.9 2h8.2L22 7.9v8.2L16.1 22H7.9L2 16.1V7.9zM12 8v4M12 16h.01",
  user: "M12 11a4 4 0 100-8 4 4 0 000 8zM4 21v-1a8 8 0 0116 0v1",
  folderPlus: "M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2zM12 10v6M9 13h6",
  bug: "M8 9a4 4 0 018 0v6a4 4 0 01-8 0zM12 9v10M4 13h4M16 13h4M5 7l3 2M19 7l-3 2M5 19l3-2M19 19l-3-2",
  doc: "M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6",
  share: "M12 3v12M7 8l5-5 5 5M5 13v8h14v-8",
  plusCard: "M4 7h12v12H4zM8 3h12v12M10 10v6M7 13h6",
  noteplus: "M5 4h14v16H5zM8 9h8M8 13h4M15 15v5M12.5 17.5h5",
};

const FILLED = new Set(["flagFill", "play"]);

export function icon(name, size = 20, label = null) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.setAttribute("fill", FILLED.has(name) ? "currentColor" : "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.9");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  if (label) { svg.setAttribute("role", "img"); svg.setAttribute("aria-label", label); } else svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", P[name] ?? P.circle);
  svg.appendChild(path);
  return svg;
}
