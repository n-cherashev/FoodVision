import { Link } from "react-router-dom";
import type { VenueId } from "@/shared/api/contracts";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { formatDurationRu } from "@/shared/lib/format";
import { getVenueName } from "@/shared/mocks/directory";
import { Badge } from "@/shared/ui/Badge";
import { DataFreshnessBanner } from "@/shared/ui/DataFreshnessBanner";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { StatStrip } from "@/shared/ui/StatCard";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { EventList } from "@/widgets/events-list/EventList";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

const STAFF_EVENT_TYPES = new Set(["Пост персонала", "Перерыв", "Телефон на посту"]);

export function StaffPage() {
  const { restaurant, period, periodLabel, dataDate, url } = useRouter();
  const {
    staffPosts,
    allEvents,
    allTables,
    cameras,
    hourlyOccupancyByVenue,
    reviews,
    rules,
    openEventModal,
    openZoneEditor,
    saveReport,
  } = useAppData();

  const staffOnlyPosts = staffPosts.filter((p) => p.zoneType === "staff_post");
  const restZones = staffPosts.filter((p) => p.zoneType === "rest_zone");
  const avgPresencePct = staffOnlyPosts.length
    ? Math.round(
        staffOnlyPosts.reduce((s, p) => s + p.presencePct, 0) / staffOnlyPosts.length
      )
    : 0;
  const totalAbsentSec = staffOnlyPosts.reduce((s, p) => s + p.absentSeconds, 0);
  const totalBreakSec = restZones.reduce((s, p) => s + p.presentSeconds, 0);
  const totalPhoneIncidents = staffOnlyPosts.reduce((s, p) => s + p.phoneIncidents, 0);

  const staffEvents = allEvents.filter((e) => STAFF_EVENT_TYPES.has(e.type));
  const fallbackVenue: VenueId = restaurant === "pok" ? "pok" : "pat";
  const primaryCam = cameras.find((c) => c.venueId === fallbackVenue) ?? cameras[0];

  function handleExport() {
    const report = createAndDownloadReport({
      module: "service",
      withMetrics: true,
      withEvents: true,
      scope: restaurant,
      period,
      periodLabel,
      dataDate,
      cameraId: primaryCam?.id ?? null,
      tables: allTables,
      hourlyOccupancy: hourlyOccupancyByVenue[fallbackVenue] ?? [],
      events: staffEvents,
      reviews,
      rules,
    });
    saveReport(report);
  }

  return (
    <>
      <PageHead
        title="Работа персонала"
        subtitle="Обезличенный контроль присутствия на стационарных постах, перерывов и использования телефона по зонам и ролям."
        extra={
          primaryCam ? (
            <button
              type="button"
              className="btn"
              onClick={() => openZoneEditor(primaryCam.venueId, primaryCam.id)}
            >
              <Icon name="camera" />
              <span>Разметить посты</span>
            </button>
          ) : null
        }
        onExport={handleExport}
      />

      <DataFreshnessBanner camera={primaryCam} />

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
            tone: totalPhoneIncidents > 0 ? "warn" : "good",
          },
        ]}
      />

      <div className="two-col">
        <Panel
          title="Сводка по постам и ролям"
          subtitle="Без персональной идентификации и биометрии (152-ФЗ / 572-ФЗ)"
          note="Эпизоды отклонений фиксируются для проверки управляющим и не являются автоматическим нарушением."
        >
          <div className="table-wrap">
            <table className="data-table compact-table">
              <thead>
                <tr>
                  <th>Зона / Пост</th>
                  <th>Роль</th>
                  <th>Ресторан</th>
                  <th>Статус</th>
                  <th>На месте</th>
                  <th>Отсутствие / Отдых</th>
                  <th>Телефон</th>
                </tr>
              </thead>
              <tbody>
                {staffPosts.length > 0 ? (
                  staffPosts.map((p) => (
                    <tr key={`${p.sessionId}:${p.zoneName}`}>
                      <td>
                        <strong>{p.zoneName}</strong>
                        <div className="small muted">
                          {p.zoneType === "rest_zone" ? "Зона отдыха" : "Рабочий пост"}
                        </div>
                      </td>
                      <td>{p.role}</td>
                      <td>{getVenueName(p.venue)}</td>
                      <td>
                        {p.zoneType === "rest_zone" ? (
                          <Badge color={p.presentNow ? "amber" : "green"}>
                            {p.presentNow ? "Перерыв" : "Свободна"}
                          </Badge>
                        ) : (
                          <Badge color={p.presentNow ? "green" : "red"}>
                            {p.presentNow ? "Сотрудник на посту" : "Пост пустует"}
                          </Badge>
                        )}
                      </td>
                      <td className="num">
                        {p.zoneType === "staff_post"
                          ? `${p.presencePct}% (${formatDurationRu(p.presentSeconds)})`
                          : "—"}
                      </td>
                      <td className="num">
                        {p.zoneType === "staff_post"
                          ? formatDurationRu(p.absentSeconds)
                          : formatDurationRu(p.presentSeconds)}
                      </td>
                      <td className="num">
                        {p.zoneType === "staff_post"
                          ? p.phoneIncidents > 0
                            ? `${p.phoneIncidents} эп. (${formatDurationRu(p.phoneSeconds)})`
                            : formatDurationRu(p.phoneSeconds)
                          : "—"}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7}>
                      Рабочие посты и зоны отдыха ещё не размечены.{" "}
                      {primaryCam ? (
                        <button
                          type="button"
                          className="text-link"
                          onClick={() => openZoneEditor(primaryCam.venueId, primaryCam.id)}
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
        </Panel>

        <Panel
          title="Эпизоды по постам и телефону (на проверку)"
          subtitle="Нажмите на событие, чтобы просмотреть сохранённый видеоклип и вынести решение"
        >
          <EventList
            events={staffEvents}
            reviews={reviews}
            onSelectEvent={(ev) => openEventModal(ev.id)}
          />
        </Panel>
      </div>
    </>
  );
}
