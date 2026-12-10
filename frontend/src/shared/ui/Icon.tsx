export type IconName =
  | "dashboard"
  | "table"
  | "service"
  | "users"
  | "staff"
  | "camera"
  | "cameraoff"
  | "clock"
  | "bell"
  | "chart"
  | "calendar"
  | "file"
  | "settings"
  | "location"
  | "chevron"
  | "back"
  | "down"
  | "close"
  | "download"
  | "search"
  | "check"
  | "alert"
  | "spark"
  | "menu"
  | "shield"
  | "phone"
  | "cup"
  | "send"
  | "view"
  | "mark"
  | "filter"
  | "grid"
  | "list"
  | "info"
  | "logout"
  | "play"
  | "up"
  | "trending";

const ICON_PATHS: Record<IconName, string> = {
  dashboard: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  table: "M5 7h14v10H5z M8 3v4m8-4v4M8 17v4m8-4v4M2 10h3m-3 4h3m14-4h3m-3 4h3",
  service: "M12 3v2m-8 9a8 8 0 0 1 16 0M3 17h18M6 21h12M2 14h20",
  users:
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M13 3.13a4 4 0 0 1 0 7.75M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  staff: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0m4 5 2 2 4-4",
  camera: "M14 8h3l5-3v14l-5-3h-3M2 6h12v12H2z",
  cameraoff: "m3 3 18 18M10 6h4v4m3 0 5-4v12l-5-4M14 14v4H2V6h4",
  clock: "M12 8v5l3 2M22 12A10 10 0 1 1 2 12a10 10 0 0 1 20 0",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4",
  chart: "M3 3v18h18M7 14l4-4 4 3 6-8",
  calendar: "M8 2v4m8-4v4M3 10h18M3 4h18v17H3zM7 14h2m3 0h2m3 0h1M7 17h2m3 0h2",
  file: "M14 2H4v20h16V8zM14 2v6h6M8 13h8m-8 4h8",
  settings:
    "M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8M9 3l1-2h4l1 2 3 2h3l2 4-2 2v3l2 2-2 4h-3l-3 2-1 2h-4l-1-2-3-2H3l-2-4 2-2v-3L1 9l2-4h3z",
  location: "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  chevron: "m9 5 7 7-7 7",
  back: "m15 19-7-7 7-7",
  down: "m6 9 6 6 6-6",
  close: "m6 6 12 12M6 18 18 6",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  search: "M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  check: "m5 12 4 4L19 6",
  alert: "m12 3 10 18H2zM12 9v4m0 3h.01",
  spark: "m12 2 2.8 7.2L22 12l-7.2 2.8L12 22l-2.8-7.2L2 12l7.2-2.8z",
  menu: "M3 6h18M3 12h18M3 18h18",
  shield: "m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6zM8 12l3 3 5-6",
  phone: "M6 2h12v20H6zM10 18h4",
  cup: "M3 8h14v7a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM17 8h2a3 3 0 0 1 0 6h-2M7 2v3m5-3v3",
  send: "m3 3 19 9-19 9 4-9zM7 12h15",
  view: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  mark: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M9 9h6v6H9z",
  filter: "M3 5h18M6 12h12M9 19h6",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  info: "M12 11v6m0-10h.01M22 12A10 10 0 1 1 2 12a10 10 0 0 1 20 0",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5m5 5H9",
  play: "M6 4l14 8-14 8z",
  up: "M12 19V5m-6 6 6-6 6 6",
  trending: "M3 17l6-6 4 4 8-8m0 0h-6m6 0v6",
};

interface IconProps {
  name: IconName;
  className?: string;
}

export function Icon({ name, className = "" }: IconProps) {
  return (
    <svg className={`icon ${className}`.trim()} viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICON_PATHS[name] ?? ICON_PATHS.chart} />
    </svg>
  );
}
