import type {
  AuthUser,
  Camera,
  ModuleId,
  ModuleMeta,
  RulesConfig,
  StaffMember,
  Venue,
  VenueScope,
} from "@/shared/api/contracts";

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
  staff: {
    id: "staff",
    name: "Работа персонала",
    icon: "staff",
    desc: "Рабочие посты, действия и перерывы",
    intro: "Присутствие на постах, разрешённые перерывы и эпизоды для проверки.",
  },
};

export const VENUES: Venue[] = [
  {
    id: "pat",
    name: "На Патриарших",
    address: "Москва · Малая Бронная, 18",
    scenarioId: "cctv_restaurant_demo",
  },
  {
    id: "pok",
    name: "На Покровке",
    address: "Москва · Покровка, 16",
    scenarioId: "waiter_lifecycle",
  },
];

export const CAMERAS: Camera[] = [
  {
    id: "hall-01",
    venueId: "pat",
    name: "Основной зал",
    code: "CAM 01",
    modules: ["tables", "service", "occupancy", "staff"],
    zone: "Столы T-01 – T-06 · 24 места",
    scenarioId: "cctv_restaurant_demo",
  },
  {
    id: "hall-01",
    venueId: "pok",
    name: "Основной зал",
    code: "CAM 01",
    modules: ["tables", "service", "occupancy", "staff"],
    zone: "Стол T-01 · 4 места",
    scenarioId: "waiter_lifecycle",
  },
];

export const STAFF_MEMBERS: StaffMember[] = [
  {
    id: "s0",
    name: "Анна Соколова",
    role: "Официант",
    initials: "АС",
    post: "Зал",
    venue: "pat",
    camera: "hall-01",
    presencePercent: 97,
    breakMinutes: 10,
    phoneMinutes: 0,
    actionsCount: 24,
    cyclesCount: 15,
  },
  {
    id: "s1",
    name: "Михаил Орлов",
    role: "Официант",
    initials: "МО",
    post: "Зал",
    venue: "pat",
    camera: "hall-01",
    presencePercent: 89,
    breakMinutes: 22,
    phoneMinutes: 0,
    actionsCount: 18,
    cyclesCount: 13,
  },
  {
    id: "s2",
    name: "Дарья Волкова",
    role: "Официант",
    initials: "ДВ",
    post: "Зал",
    venue: "pat",
    camera: "hall-01",
    presencePercent: 94,
    breakMinutes: 10,
    phoneMinutes: 5,
    actionsCount: 21,
    cyclesCount: 11,
  },
  {
    id: "s3",
    name: "Елена Морозова",
    role: "Хостес",
    initials: "ЕМ",
    post: "Вход",
    venue: "pat",
    camera: "hall-01",
    presencePercent: 97,
    breakMinutes: 10,
    phoneMinutes: 0,
    actionsCount: 24,
    cyclesCount: 15,
  },
  {
    id: "s4",
    name: "Иван Белов",
    role: "Бармен",
    initials: "ИБ",
    post: "Бар",
    venue: "pok",
    camera: "hall-01",
    presencePercent: 97,
    breakMinutes: 12,
    phoneMinutes: 0,
    actionsCount: 24,
    cyclesCount: 15,
  },
  {
    id: "s5",
    name: "Олег Ким",
    role: "Повар",
    initials: "ОК",
    post: "Кухня",
    venue: "pok",
    camera: "hall-01",
    presencePercent: 97,
    breakMinutes: 10,
    phoneMinutes: 0,
    actionsCount: 24,
    cyclesCount: 15,
  },
  {
    id: "s6",
    name: "Софья Лебедева",
    role: "Официант",
    initials: "СЛ",
    post: "Зал",
    venue: "pok",
    camera: "hall-01",
    presencePercent: 96,
    breakMinutes: 11,
    phoneMinutes: 0,
    actionsCount: 22,
    cyclesCount: 14,
  },
  {
    id: "s7",
    name: "Мария Смирнова",
    role: "Менеджер",
    initials: "МС",
    post: "Зал",
    venue: "pok",
    camera: "hall-01",
    presencePercent: 98,
    breakMinutes: 10,
    phoneMinutes: 0,
    actionsCount: 19,
    cyclesCount: 12,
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
