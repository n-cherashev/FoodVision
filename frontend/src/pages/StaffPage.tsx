import { useState } from "react";
import type { StaffPostSummary, VenueId } from "@/shared/api/contracts";
import { AssistantEntry } from "@/shared/ui/AssistantEntry";
import { Badge } from "@/shared/ui/Badge";
import { KpiStrip, type KpiCardData } from "@/shared/ui/KpiStrip";
import { Panel } from "@/shared/ui/Panel";
import { StatSummaryPanel, type StatItem } from "@/shared/ui/StatCard";
import { CameraPanel } from "@/widgets/camera-video/CameraPanel";
import { StaffPostDrawer } from "@/widgets/drawers/StaffPostDrawer";
import { EventList } from "@/widgets/events-list/EventList";
import { MonitoringMenu } from "@/widgets/app-shell/MonitoringMenu";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

const STAFF_EVENT_TYPES = new Set(["Пост персонала", "Перерыв", "Телефон на посту"]);

function minutes(seconds: number): string {
  return String(Math.round(seconds / 60));
}

export function StaffPage() {
  const { restaurant, params, setFilter } = useRouter();
  const {
    staffPosts,
    allEvents,
    cameras,
    scenariosByVenue,
    videoTimes,
    setVideoTime,
    summaryByVenue,
    reviews,
    rules,
    openEventModal,
    openAssistantModal,
  } = useAppData();

  const [roleFilter, setRoleFilter] = useState("staff_post");
  const [selectedPostKey, setSelectedPostKey] = useState<string | null>(null);

  const venueId: VenueId = restaurant === "pok" ? "pok" : "pat";
  const scenario = scenariosByVenue[venueId];
  const currentTime = videoTimes[venueId];
  const summary = summaryByVenue[venueId];
  const evaluation = scenario.evaluateAt(currentTime, rules);

  const venueCameras = cameras.filter((camera) => camera.venueId === venueId);
  const activeCamera =
    venueCameras.find((camera) => camera.id === params.get("camera")) ?? venueCameras[0] ?? cameras[0];

  const staticPosts = staffPosts.filter((post) => post.venue === venueId);
  const venuePosts =
    scenario.cameraStatus !== "running" && evaluation.staffPosts && evaluation.staffPosts.length > 0
      ? evaluation.staffPosts
      : staticPosts;

  const workPosts = venuePosts.filter((post) => post.zoneType === "staff_post");
  const restZones = venuePosts.filter((post) => post.zoneType === "rest_zone");

  const staffInHall = workPosts.filter((post) => post.presentNow).length;
  const staffInRest = restZones.filter((post) => post.presentNow).length;
  const breakSeconds = restZones.reduce((sum, post) => sum + post.presentSeconds, 0);
  const absentSeconds = workPosts.reduce((sum, post) => sum + post.absentSeconds, 0);
  const presenceSeconds = workPosts.reduce((sum, post) => sum + post.presentSeconds, 0);
  const exitsCount = workPosts.reduce((sum, post) => sum + post.incidentsCount, 0);
  const avgPresencePct = workPosts.length
    ? Math.round(workPosts.reduce((sum, post) => sum + post.presencePct, 0) / workPosts.length)
    : 0;

  const phoneSeconds = workPosts.reduce((sum, post) => sum + post.phoneSeconds, 0);
  const phoneEpisodes = workPosts.reduce((sum, post) => sum + post.phoneIncidents, 0);
  const avgPhoneSeconds = phoneEpisodes > 0 ? phoneSeconds / phoneEpisodes : 0;
  const phoneShare =
    presenceSeconds + phoneSeconds > 0
      ? Math.round((phoneSeconds / (presenceSeconds + phoneSeconds)) * 100)
      : 0;

  const staffEvents = allEvents.filter(
    (event) => STAFF_EVENT_TYPES.has(event.type) && event.venue === venueId
  );
  const confirmedEvents = staffEvents.filter(
    (event) => reviews[event.id]?.status === "confirmed"
  ).length;
  const confirmedShare = staffEvents.length
    ? Math.round((confirmedEvents / staffEvents.length) * 100)
    : 0;
  const qualityActions = summary.totalApproaches + summary.completedVisits;

  const uniqueRoles = Array.from(new Set(venuePosts.map((post) => post.role).filter(Boolean)));
  const filteredPosts = venuePosts.filter((post) => {
    if (roleFilter === "staff_post") return post.zoneType === "staff_post";
    if (roleFilter === "rest_zone") return post.zoneType === "rest_zone";
    if (roleFilter) return post.role === roleFilter;
    return true;
  });

  const selectedPost: StaffPostSummary | null =
    venuePosts.find((post) => `${post.sessionId}:${post.zoneName}` === selectedPostKey) ?? null;

  const selectedPostEvents = selectedPost
    ? staffEvents.filter(
        (event) =>
          event.subject.toLowerCase().includes(selectedPost.zoneName.toLowerCase()) ||
          event.description.toLowerCase().includes(selectedPost.zoneName.toLowerCase())
      )
    : [];

  const stats: StatItem[] = [
    {
      label: "Число работников в зале",
      value: staffInHall,
      sub: "Все рабочие зоны",
    },
    {
      label: "Число работников в зоне отдыха",
      value: staffInRest,
      sub: "Все зоны отдыха",
    },
    {
      label: "Длительность перерывов",
      value: minutes(breakSeconds),
      sub: "В совокупности минут за смену",
    },
    {
      label: "Отсутствие на посту",
      value: minutes(absentSeconds),
      sub: "В совокупности минут за смену",
      tone: absentSeconds / 60 > rules.off ? "critical" : "",
    },
  ];

  const presenceCards: KpiCardData[] = [
    {
      value: String(avgPresencePct),
      title: "Cоответствие норматива по количеству людей в зоне",
      unit: "%",
    },
    {
      value: String(exitsCount),
      title: "Количество уходов из зоны",
      unit: "шт.",
    },
    {
      value: minutes(presenceSeconds),
      title: "Время нахождения сотрудников в согласованных рабочих зонах",
      unit: "мин.",
    },
  ];

  const phoneCards: KpiCardData[] = [
    {
      value: minutes(phoneSeconds),
      title: "Суммарная длительность за отчетный период",
      unit: "мин.",
    },
    ...(avgPhoneSeconds !== null
      ? [
          {
            value: (Math.round((avgPhoneSeconds / 60) * 10) / 10).toFixed(1).replace(".", ","),
            title: "Средняя длительность за отчетный период",
            unit: "мин.",
          },
        ]
      : []),
    {
      value: String(phoneEpisodes),
      title: "Количество эпизодов использования телефона",
      unit: "шт.",
    },
    ...(phoneShare !== null
      ? [
          {
            value: String(phoneShare),
            title: "Доля эпизодов использования в рабочем времени",
            unit: "%",
          },
        ]
      : []),
  ];

  const actionCards: KpiCardData[] = [
    ...(confirmedShare !== null
      ? [
          {
            value: String(confirmedShare),
            title: "Доля действий с подтверждённым отклонением от стандарта",
            unit: "%",
          },
        ]
      : []),
    {
      value: String(qualityActions),
      title: "Количество качественных действий: подходы, подачи блюд, уборки",
      unit: "шт.",
    },
  ];

  return (
    <>
      <MonitoringMenu active="staff" />

      <StatSummaryPanel title="Текущая статистика по персоналу" items={stats} />

      <div className="content-columns">
        <Panel
          className="staff-panel"
          title="Сводка по постам и ролям"
          subtitle="Фактические наблюдения из PostgreSQL по часам"
          right={
            <label className="select-control is-compact">
              <span className="sr-only">Фильтр по посту или роли</span>
              <select
                value={roleFilter}
                onChange={(event) => setRoleFilter(event.target.value)}
                aria-label="Фильтр по посту или роли"
              >
                <option value="staff_post">Только рабочие посты</option>
                <option value="rest_zone">Только зоны отдыха</option>
                <option value="">Все посты и роли</option>
                {uniqueRoles.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </label>
          }
          note="Нажмите на строку поста, чтобы открыть детали, видеоэпизод и сводку по смене."
        >
          <div className="table-wrap">
            <table className="data-table compact-table">
              <thead>
                <tr>
                  <th>Зона / Пост</th>
                  <th>Роль</th>
                  <th>Статус</th>
                  <th>Присутствие</th>
                  <th>Телефон</th>
                </tr>
              </thead>
              <tbody>
                {filteredPosts.length > 0 ? (
                  filteredPosts.map((post) => {
                    const key = `${post.sessionId}:${post.zoneName}`;
                    return (
                      <tr
                        key={key}
                        className="is-clickable"
                        onClick={() => setSelectedPostKey(key)}
                      >
                        <td>
                          <strong>{post.zoneName}</strong>
                          <div className="small muted">
                            {post.zoneType === "rest_zone" ? "Зона отдыха" : "Рабочий пост"}
                          </div>
                        </td>
                        <td>{post.role}</td>
                        <td>
                          {post.zoneType === "rest_zone" ? (
                            <Badge color={post.presentNow ? "amber" : "green"}>
                              {post.presentNow ? "Перерыв" : "Свободна"}
                            </Badge>
                          ) : (
                            <Badge color={post.presentNow ? "green" : "red"}>
                              {post.presentNow ? "На посту" : "Пустует"}
                            </Badge>
                          )}
                        </td>
                        <td className="num">{post.presencePct}%</td>
                        <td className="num">
                          {post.zoneType === "staff_post" ? minutes(post.phoneSeconds) + " мин" : "—"}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={5}>Рабочие посты и зоны отдыха ещё не размечены.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>

        <CameraPanel
          cameras={venueCameras.length ? venueCameras : cameras}
          activeCameraId={activeCamera?.id ?? "hall-01"}
          subtitle={activeCamera?.zone}
          scenario={scenario}
          currentTime={currentTime}
          onTimeChange={(seconds) => setVideoTime(venueId, seconds)}
          onSelectCamera={(cameraId) => setFilter("camera", cameraId)}
        />
      </div>

      <KpiStrip
        title="Контроль наличия персонала в рабочих зонах/зонах отдыха"
        cards={presenceCards}
      />

      <KpiStrip title="Фиксация использования телефона сотрудниками" cards={phoneCards} />

      <div className="content-columns is-aside">
        <Panel
          className="events-panel"
          title="Подтвержденные эпизоды нарушений"
          subtitle="Нажмите на событие, чтобы просмотреть сохранённый видеоклип и детали"
        >
          <EventList
            events={staffEvents.slice(0, 2)}
            onSelectEvent={(event) => openEventModal(event.id)}
          />
        </Panel>

        <section className="side-panel">
          <h2 className="is-two-lines">Идентификация действий работников по ролям</h2>
          <div className="kpi-row is-stacked">
            {actionCards.map((card) => (
              <div className="kpi-card" key={card.title}>
                <div className="kpi-value-box num">{card.value}</div>
                <div className="kpi-body">
                  <p className="kpi-title">{card.title}</p>
                  <div className="kpi-chips">
                    {card.unit ? <span className="kpi-chip is-unit">{card.unit}</span> : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <StaffPostDrawer
        post={selectedPost}
        scenario={scenario}
        currentTime={currentTime}
        rules={rules}
        relatedEvents={selectedPostEvents.length > 0 ? selectedPostEvents : staffEvents}
        onTimeChange={(seconds) => setVideoTime(venueId, seconds)}
        onSelectEvent={(eventId) => openEventModal(eventId)}
        onClose={() => setSelectedPostKey(null)}
      />

      <AssistantEntry onClick={openAssistantModal} />
    </>
  );
}
