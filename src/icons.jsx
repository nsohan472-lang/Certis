// Small stroke icons, drawn for this prototype.
const P = {
  search: 'M11 11l3.5 3.5M7 12.5A5.5 5.5 0 1 0 7 1.5a5.5 5.5 0 0 0 0 11z',
  bell: 'M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3L4 11zM6.5 14.5h3',
  building: 'M3 14.5V2.5h7v12M10 6.5h3v8M5.5 5h2M5.5 8h2M5.5 11h2M2 14.5h12',
  rings: 'M6 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM10 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  person: 'M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2.5 14.5c.6-2.8 2.8-4.5 5.5-4.5s4.9 1.7 5.5 4.5',
  check: 'M2.5 2.5h11v11h-11zM5 8l2 2 4-4',
  calendar: 'M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3',
  note: 'M3 2.5h7l3 3v8H3zM10 2.5v3h3M5.5 8.5h5M5.5 11h3',
  plus: 'M8 3v10M3 8h10',
  chat: 'M3 3.5h10v7H7l-3 2.5v-2.5H3z',
  collapse: 'M8.5 4L5 8l3.5 4M12.5 4L9 8l3.5 4',
  link: 'M7 9a3 3 0 0 0 4.2 0l2-2a3 3 0 0 0-4.2-4.2l-.7.7M9 7a3 3 0 0 0-4.2 0l-2 2a3 3 0 0 0 4.2 4.2l.7-.7',
  clip: 'M12.5 7.5l-5 5a3 3 0 0 1-4.2-4.2l5.5-5.5a2 2 0 0 1 2.8 2.8L6.3 11a1 1 0 0 1-1.4-1.4L9.5 5',
  history: 'M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v2.5H5M8 5v3l2 1.5',
  dots: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  send: 'M13 3.5v4.5a2 2 0 0 1-2 2H3M6 7L3 10l3 3',
  plane: 'M13.5 2.5L2.5 7l4.2 1.8 1.8 4.7zM13.5 2.5L6.7 8.8',
  stop: 'M5 5h6v6H5z',
  mic: 'M8 10a2.5 2.5 0 0 0 2.5-2.5v-3a2.5 2.5 0 0 0-5 0v3A2.5 2.5 0 0 0 8 10zM4 7.5a4 4 0 0 0 8 0M8 11.5v2.5M5.5 14h5',
  speaker: 'M2.5 6h2.5l3.5-3v10L5 10H2.5zM11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.5a6.5 6.5 0 0 1 0 9',
  filter: 'M2.5 4h11M4.5 8h7M6.5 12h3',
  sliders: 'M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6M10 3v3M6 10v3',
  upload: 'M8 11V3M5 5.5L8 2.5l3 3M3 13.5h10',
  x: 'M4 4l8 8M12 4l-8 8',
  chevron: 'M6 4l4 4-4 4',
  down: 'M4 6l4 4 4-4',
  arrowDown: 'M8 3v10M4.5 9.5L8 13l3.5-3.5',
  arrowUp: 'M8 13V3M4.5 6.5L8 3l3.5 3.5',
  arrowRight: 'M3 8h10M9 4l4 4-4 4',
  arrowLeft: 'M13 8H3M7 4L3 8l4 4',
  clock: 'M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM8 4.5V8l2.5 1.5',
  rupee: 'M4.5 3h7M4.5 6h7M6 3c3.5 0 3.5 6 0 6H4.5L10 14',
  people: 'M5.5 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM1.5 13.5c.4-2.3 2-3.5 4-3.5s3.6 1.2 4 3.5M10.5 7a2 2 0 1 0 0-4M12 9.5c1.4.4 2.3 1.6 2.5 3.5',
  chart: 'M2.5 13.5h11M4.5 11V8M8 11V5M11.5 11V2.5',
  globe: 'M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM1.5 8h13M8 1.5c-2 2.2-2 10.8 0 13M8 1.5c2 2.2 2 10.8 0 13',
  at: 'M10.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM10.5 8v1a2 2 0 0 0 4 0V8a6.5 6.5 0 1 0-2.5 5.1',
  gear: 'M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4',
  trash: 'M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.5 9h6l.5-9',
  logout: 'M6.5 13.5h-3v-11h3M10 5l3 3-3 3M13 8H6.5',
  tag: 'M2.5 2.5h5l6 6-5 5-6-6zM5 5h.01',
  doc: 'M4 1.5h5.5l2.5 2.5v10.5H4zM9.5 1.5V4H12',
  star: 'M8 2l1.8 3.7 4 .6-2.9 2.8.7 4L8 11.2l-3.6 1.9.7-4L2.2 6.3l4-.6z',
  tick: 'M3 8.5l3 3 7-7',
  alert: 'M8 2.5l6 11H2zM8 7v3M8 12h.01',
  spark: 'M8 2v3M8 11v3M2 8h3M11 8h3M4 4l2 2M10 10l2 2M12 4l-2 2M6 10l-2 2',
  undo: 'M5 6.5H10a3 3 0 0 1 0 6H7M5 6.5L7.5 4M5 6.5L7.5 9',
  help: 'M6 6a2 2 0 1 1 2.8 1.8c-.5.3-.8.7-.8 1.2v.5M8 12h.01',
  mail: 'M2 4h12v8H2zM2 4.5l6 4 6-4',
  expand: 'M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9',
  whatsapp: 'M3 13l.8-2.6A5.5 5.5 0 1 1 6 12.4L3 13zM6 6.2c.2 1.6 1.7 3.1 3.6 3.6l.8-.9 1.2.6',
  phone: 'M3.5 2.5h2.5l1 3-1.5 1a7 7 0 0 0 4 4l1-1.5 3 1v2.5a1 1 0 0 1-1 1A10.5 10.5 0 0 1 2.5 3.5a1 1 0 0 1 1-1z',
  eye: 'M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8s-2.4 4.5-6.5 4.5S1.5 8 1.5 8zM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  kanban: 'M2.5 2.5h3v11h-3zM6.5 2.5h3v7h-3zM10.5 2.5h3v9h-3z',
  table: 'M2.5 2.5h11v11h-11zM2.5 6h11M2.5 9.5h11M6.5 6v7.5',
  inbox: 'M2.5 9h3l1 2h3l1-2h3M2.5 9l1.5-5.5h8L13.5 9v4.5h-11z',
  copy: 'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3',
  lock: 'M4 7.5h8v6H4zM5.5 7.5V5a2.5 2.5 0 0 1 5 0v2.5',
  personPlus: 'M6.5 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM1.5 14.5c.5-2.7 2.5-4.5 5-4.5 1.2 0 2.3.4 3.1 1M12.5 9.5v4M10.5 11.5h4',
  target: 'M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM8 11.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM8 8.6a.6.6 0 1 0 0-1.2.6.6 0 0 0 0 1.2z',
  briefcase: 'M2 5h12v8.5H2zM5.5 5V3.2h5V5M2 8.5h12M7 8.5v1.5h2V8.5',
  book: 'M2.5 3h4.2c.5 0 1 .2 1.3.6.3-.4.8-.6 1.3-.6h4.2v9.5H9.4c-.6 0-1.1.4-1.4.9-.3-.5-.8-.9-1.4-.9H2.5zM8 3.6v9.8',
  film: 'M2.5 3h11v10h-11zM5 3v10M11 3v10M2.5 5.5H5M2.5 8H5M2.5 10.5H5M11 5.5h2.5M11 8h2.5M11 10.5h2.5',
  play: 'M5 3l8 5-8 5z',
  pause: 'M5 3v10M11 3v10',
  prev: 'M4 3v10M13 3L6 8l7 5z',
  next: 'M12 3v10M3 3l7 5-7 5z',
  slack: 'M6 2.5a1.2 1.2 0 0 0 0 2.4h1.2V3.7A1.2 1.2 0 0 0 6 2.5zM2.5 6.8h4.7M8.8 2.5v4.7M13.5 9.2H8.8M7.2 13.5V8.8M10 13.5a1.2 1.2 0 0 0 0-2.4H8.8v1.2a1.2 1.2 0 0 0 1.2 1.2zM2.5 9.2h3.3M13.5 6.8h-2.7',
}

export function Icon({ name, size = 15, className = '', title, filled = false }) {
  return (
    <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 16 16" fill={filled ? 'currentColor' : 'none'} stroke="currentColor"
      strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden={title ? undefined : 'true'} role={title ? 'img' : undefined}>
      {title && <title>{title}</title>}
      <path d={P[name] || P.dots} />
    </svg>
  )
}

// The Certis mark (a C closing into a check), generated with Higgsfield and cropped; see public/brand/.
export function Logo({ size = 22 }) {
  return <img src="/brand/certis-mark.svg" width={size} height={size} alt="" aria-hidden="true" className="logo-img" />
}
