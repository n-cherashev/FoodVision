import { useState } from "react";
import { Link } from "react-router-dom";
import type { StaffPostSummary, VenueId } from "@/shared/api/contracts";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { formatDurationRu, formatVideoSeconds } from "@/shared/lib/format";
import { Badge } from "@/shared/ui/Badge";
import { DataFreshnessBanner } from "@/shared/ui/DataFreshnessBanner";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { StatStrip } from "@/shared/ui/StatCard";
import { ModulePageHead } from "@/widgets/app-shell/ModulePageHead";
import { CameraVideoPanel } from "@/widgets/camera-video/CameraVideoPanel";
import { StaffPostDrawer } from "@/widgets/drawers/StaffPostDrawer";
import { EventList } from "@/widgets/events-list/EventList";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

const STAFF_EVENT_TYPES = new Set(["Пост персонала", "Перерыв", "Телефон на посту"]);

export function StaffPage() {
  const { restaurant, period, periodLabel, dataDate, params, url, setFilter } = useRouter();
  const {
    staffPosts,
    allEvents,
    allTables,
    cameras,
    scenariosByVenue,
    videoTimes,
    setVideoTime,
    hourlyOccupancyByVenue,
    reviews,
    rules,
    openEventModal,
    openZoneEditor,
    saveReport,
  } = useAppData();

  const [roleFilter, setRoleFilter] = useState("");
  const [selectedPostKey, setSelectedPostKey] = useState<string | null>(null);

  const venueId: VenueId = restaurant === "pok" ? "pok" : "pat";
  const activeCamera =
    cameras.find((c) => c.id === params.get("camera") && c.venueId === venueId) ??
    cameras.find((c) => c.id === params.get("camera")) ??
    cameras.find((c) => c.venueId === venueId) ??
    cameras[0];

  const activeVenueId: VenueId = activeCamera?.venueId ?? venueId;
  const scenario = scenariosByVenue[activeVenueId];
  const currentTime = videoTimes[activeVenueId];
  const evaluation = scenario.evaluateAt(currentTime, rules);

  const staticVenueStaffPosts = staffPosts.filter((p) => p.venue === activeVenueId);
  const venueStaffPosts =
    scenario.cameraStatus !== "running" && evaluation.staffPosts && evaluation.staffPosts.length > 0
      ? evaluation.staffPosts
      : staticVenueStaffPosts;
  const staffOnlyPosts = venueStaffPosts.filter((p) => p.zoneType === "staff_post");
  const restZones = venueStaffPosts.filter((p) => p.zoneType === "rest_zone");
  const avgPresencePct = staffOnlyPosts.length
    ? Math.round(
        staffOnlyPosts.reduce((s, p) => s + p.presencePct, 0) / staffOnlyPosts.length
      )
    : 0;
  const totalAbsentSec = staffOnlyPosts.reduce((s, p) => s + p.absentSeconds, 0);
  const totalBreakSec = restZones.reduce((s, p) => s + p.presentSeconds, 0);
  const totalPhoneIncidents = staffOnlyPosts.reduce((s, p) => s + p.phoneIncidents, 0);

  const uniqueRoles = Array.from(new Set(venueStaffPosts.map((p) => p.role).filter(Boolean)));
  const filteredPosts = venueStaffPosts.filter((p) => {
    if (roleFilter === "staff_post") return p.zoneType === "staff_post";
    if (roleFilter === "rest_zone") return p.zoneType === "rest_zone";
    if (roleFilter) return p.role === roleFilter;
    return true;
  });

  const staffEvents = allEvents.filter(
    (e) => STAFF_EVENT_TYPES.has(e.type) && e.venue === activeVenueId
  );

  const selectedPost: StaffPostSummary | null =
    venueStaffPosts.find((p) => `${p.sessionId}:${p.zoneName}` === selectedPostKey) ?? null;

  const selectedPostEvents = selectedPost
    ? staffEvents.filter(
        (ev) =>
          ev.subject.toLowerCase().includes(selectedPost.zoneName.toLowerCase()) ||
          ev.description.toLowerCase().includes(selectedPost.zoneName.toLowerCase())
      )
    : [];

  function handleExport() {
    const report = createAndDownloadReport({
      module: "service",
      withMetrics: true,
      withEvents: true,
      scope: activeVenueId,
      period,
      periodLabel,
      dataDate,
      cameraId: activeCamera?.id ?? null,
      tables: allTables,
      hourlyOccupancy: hourlyOccupancyByVenue[activeVenueId] ?? [],
      events: staffEvents,
      reviews,
      rules,
    });
    saveReport(report);
  }

  function renderTimeline(post: StaffPostSummary) {
    if (post.zoneType === "rest_zone") {
      const limitSec = Math.max(60, rules.break * 60);
      const excessSec = Math.max(0, post.presentSeconds - limitSec);
      const withinSec = Math.min(post.presentSeconds, limitSec);
      const total = Math.max(limitSec, post.presentSeconds);
      const breakPct = Math.round((withinSec / total) * 100);
      const excessPct = Math.round((excessSec / total) * 100);
      const freePct = Math.max(0, 100 - breakPct - excessPct);
      return (
        <div>
          <div className="staff-timeline" title={`Отдых: ${formatDurationRu(post.presentSeconds)}`}>
            {breakPct > 0 ? <span className="break" style={{ width: `${breakPct}%` }} /> : null}
            {excessPct > 0 ? <span className="off" style={{ width: `${excessPct}%` }} /> : null}
            {freePct > 0 ? (
              <span style={{ width: `${freePct}%`, background: "#edf0f3" }} />
            ) : null}
          </div>
          <div className="timeline-hours">
            <span>Перерыв: {formatDurationRu(post.presentSeconds)}</span>
            <span>норма {rules.break} м</span>
          </div>
        </div>
      );
    }

    const totalSec = Math.max(1, post.presentSeconds + post.absentSeconds);
    const workPct =
      post.presentSeconds + post.absentSeconds > 0
        ? Math.round((post.presentSeconds / totalSec) * 100)
        : post.presencePct;
    const offPct = Math.max(0, 100 - workPct);
    const breakShare = Math.min(offPct, Math.round(offPct * 0.4));
    const excessShare = Math.max(0, offPct - breakShare);

    return (
      <div>
        <div
          className="staff-timeline"
          title={`На посту: ${post.presencePct}% · Отсутствие: ${formatDurationRu(post.absentSeconds)}`}
        >
          {workPct > 0 ? <span style={{ width: `${workPct}%` }} /> : null}
          {breakShare > 0 ? <span className="break" style={{ width: `${breakShare}%` }} /> : null}
          {excessShare > 0 ? <span className="off" style={{ width: `${excessShare}%` }} /> : null}
        </div>
        <div className="timeline-hours">
          <span>{post.presencePct}% на посту</span>
          <span>простой {formatDurationRu(post.absentSeconds)}</span>
        </div>
      </div>
    );
  }

  return (
    <>
      <ModulePageHead
        title="Работа персонала"
        backTo={url("staff", { camera: null })}
        cameras={cameras}
        selectedCameraId={activeCamera?.id ?? "hall-01"}
        onSelectCamera={(camId) => setFilter("camera", camId)}
        zoneMeta={`Постов: ${staffOnlyPosts.length} · Зон отдыха: ${restZones.length}`}
        extra={
          activeCamera ? (
            <button
              type="button"
              className="btn"
              onClick={() => openZoneEditor(activeCamera.venueId, activeCamera.id)}
            >
              <Icon name="camera" />
              <span>Разметить посты</span>
            </button>
          ) : null
        }
        onExport={handleExport}
      />

      <DataFreshnessBanner
        camera={activeCamera}
        dataFreshness={scenario.dataFreshness}
        qualityStatus={scenario.qualityStatus}
        qualityIssues={scenario.qualityIssues}
      />

      <StatStrip
        items={[
          {
            label: "Рабочих постов",
            value: staffOnlyPosts.length,
            sub: `На месте сейчас: ${staffOnlyPosts.filter((p) => p.presentNow).length}`,
          },
          {
            label: "Присутствие на постах",
            value: staffOnlyPosts.length ? `${avgPresencePct}%` : "—",
            sub: `Простой постов: ${formatDurationRu(totalAbsentSec)} (лимит ${rules.off} мин)`,
            tone: staffOnlyPosts.length && avgPresencePct < 70 ? "warn" : "good",
          },
          {
            label: "Перерывы (зоны отдыха)",
            value: formatDurationRu(totalBreakSec),
            sub: `Зон отдыха: ${restZones.length} · норматив ${rules.break} мин`,
          },
          {
            label: "Эпизоды телефона",
            value: totalPhoneIncidents,
            sub: `Только на стационарных постах (порог ${rules.phone} мин)`,
            tone: totalPhoneIncidents > 0 ? "critical" : "good",
          },
        ]}
      />

      <div className="module-workspace">
        <Panel
          title="Сводка по постам и ролям"
          subtitle="Без персональной идентификации и биометрии (152-ФЗ / 572-ФЗ)"
          right={
            <div className="panel-head-controls">
              <select
                className="control"
                aria-label="Фильтр по посту или роли"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
              >
                <option value="">Все посты и роли</option>
                <option value="staff_post">Только рабочие посты</option>
                <option value="rest_zone">Только зоны отдыха</option>
                {uniqueRoles.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </div>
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
                  <th>Присутствие в течение смены</th>
                  <th>Телефон</th>
                </tr>
              </thead>
              <tbody>
                {filteredPosts.length > 0 ? (
                  filteredPosts.map((p) => {
                    const key = `${p.sessionId}:${p.zoneName}`;
                    return (
                      <tr
                        key={key}
                        className="is-clickable"
                        onClick={() => setSelectedPostKey(key)}
                      >
                        <td>
                          <strong>{p.zoneName}</strong>
                          <div className="small muted">
                            {p.zoneType === "rest_zone" ? "Зона отдыха" : "Рабочий пост"}
                          </div>
                        </td>
                        <td>{p.role}</td>
                        <td>
                          {p.zoneType === "rest_zone" ? (
                            <Badge color={p.presentNow ? "amber" : "green"}>
                              {p.presentNow ? "Перерыв" : "Свободна"}
                            </Badge>
                          ) : (
                            <Badge color={p.presentNow ? "green" : "red"}>
                              {p.presentNow ? "На посту" : "Пустует"}
                            </Badge>
                          )}
                        </td>
                        <td>{renderTimeline(p)}</td>
                        <td className="num">
                          {p.zoneType === "staff_post"
                            ? p.phoneIncidents > 0
                              ? `${p.phoneIncidents} эп. (${formatDurationRu(p.phoneSeconds)})`
                              : formatDurationRu(p.phoneSeconds)
                            : "—"}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={5}>
                      Рабочие посты и зоны отдыха ещё не размечены.{" "}
                      {activeCamera ? (
                        <button
                          type="button"
                          className="text-link"
                          onClick={() =>
                            openZoneEditor(activeCamera.venueId, activeCamera.id)
                          }
                        >
                          Открыть редактор зон
                        </button>
                      ) : (
                        <Link className="text-link" to={url("settings")}>
                          Перейти в настройки
                        </Link>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="staff-timeline-legend">
            <span>
              <i />
              Рабочая зона
            </span>
            <span>
              <i className="break" />
              Перерыв
            </span>
            <span>
              <i className="off" />
              Превышение
            </span>
          </div>
        </Panel>

        <Panel
          title="Камера"
          subtitle="Посты персонала и зоны отдыха"
          note={`Текущая секунда ролика: ${formatVideoSeconds(currentTime)}`}
        >
          <div className="panel-body">
            <CameraVideoPanel
              scenario={scenario}
              currentTime={currentTime}
              onTimeChange={(sec) => setVideoTime(activeVenueId, sec)}
            />
          </div>
        </Panel>
      </div>

      <div style={{ marginTop: 22 }}>
        <Panel
          title="Эпизоды по постам и телефону"
          subtitle="Нажмите на событие, чтобы просмотреть сохранённый видеоклип и детали"
        >
          <EventList
            events={staffEvents}
            onSelectEvent={(ev) => openEventModal(ev.id)}
          />
        </Panel>
      </div>

      <StaffPostDrawer
        post={selectedPost}
        scenario={scenario}
        currentTime={currentTime}
        rules={rules}
        relatedEvents={selectedPostEvents.length > 0 ? selectedPostEvents : staffEvents}
        onTimeChange={(sec) => setVideoTime(activeVenueId, sec)}
        onSelectEvent={(eventId) => openEventModal(eventId)}
        onClose={() => setSelectedPostKey(null)}
      />
    </>
  );
}
