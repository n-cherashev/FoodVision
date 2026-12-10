import type {
  AuthUser,
  Camera,
  ModuleId,
  ModuleMeta,
  RulesConfig,
  Venue,
  VenueScope,
} from "@/shared/api/contracts";

export const NETWORK_NAME = "Листва";

export const AUTH_PRESETS: AuthUser[] = [
  {
    id: "u-koval",
    name: "Екатерина Коваль",
    initials: "ЕК",
    roleTitle: "Управляющий сетью",
    email: "koval@restovision.demo",
    defaultVenue: "all",
  },
  {
    id: "u-gromov",
    name: "Артём Громов",
    initials: "АГ",
    roleTitle: "Менеджер ресторана",
    email: "gromov@restovision.demo",
    defaultVenue: "pat",
  },
];

export const MODULES: Record<ModuleId, ModuleMeta> = {
  tables: {
    id: "tables",
    name: "Статус столов",
    icon: "table",
    desc: "Занятость, уборка и готовность к посадке",
    intro: "Какие столы заняты, какие нужно убрать и куда уже можно посадить гостей.",
  },
  service: {
    id: "service",
    name: "Обслуживание гостей",
    icon: "service",
    desc: "Время на каждом этапе обслуживания",
    intro: "От посадки до расчёта: время обслуживания и отклонения от нормативов.",
  },
  occupancy: {
    id: "occupancy",
    name: "Загрузка зала",
    icon: "users",
    desc: "Гости, загрузка и планирование смен",
    intro: "Сколько гостей в зале, как меняется поток и когда нужно усилить смену.",
  },
};

export const VENUES: Venue[] = [
  {
    id: "pat",
    name: "На Патриарших",
    address: "Москва · Малая Бронная, 18",
    scenarioId: "sample_video_1",
  },
  {
    id: "pok",
    name: "На Покровке",
    address: "Москва · Покровка, 16",
    scenarioId: "cctv_restaurant_demo",
  },
];

export const CAMERAS: Camera[] = [
  {
    id: "hall-01",
    venueId: "pat",
    name: "Основной зал",
    code: "CAM 01",
    modules: ["tables", "service", "occupancy"],
    zone: "Столы T-01 – T-05",
    scenarioId: "sample_video_1",
  },
  {
    id: "hall-01",
    venueId: "pok",
    name: "Основной зал",
    code: "CAM 01",
    modules: ["tables", "service", "occupancy"],
    zone: "Столы T-01 – T-06",
    scenarioId: "cctv_restaurant_demo",
  },
];

export const DEFAULT_RULES: RulesConfig = {
  clean: 5,
  approach: 3,
  food: 20,
  bill: 7,
  phone: 3,
  break: 15,
  off: 5,
  guests: 12,
  min: 2,
};

export function getVenueName(scope: VenueScope): string {
  if (scope === "all") return "Вся сеть";
  return VENUES.find((v) => v.id === scope)?.name ?? VENUES[0].name;
}

export function getScopeVenueIds(scope: VenueScope): ("pat" | "pok")[] {
  return scope === "all" ? VENUES.map((v) => v.id) : [scope];
}
