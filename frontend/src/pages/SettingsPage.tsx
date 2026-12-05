import { useEffect, useState, type FormEvent } from "react";
import type { NotificationSettings, VenueId } from "@/shared/api/contracts";
import {
  aggregateHourlyOccupancy,
  deleteCameraRemote,
  fetchNotificationSettings,
  saveNotificationSettings,
  testNotificationSettings,
  upsertCameraRemote,
} from "@/shared/api/backendClient";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { RulesForm } from "@/features/rules-editor/RulesForm";
import { Badge } from "@/shared/ui/Badge";
import { Panel } from "@/shared/ui/Panel";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

const EMPTY_NOTIFICATIONS: NotificationSettings = {
  enabled: false,
  notifySlaOverdue: true,
  notifyCleaningOverdue: true,
  notifyStaffIncidents: true,
  telegramBotToken: "",
  telegramChatId: "",
  webhookUrl: "",
};

export function SettingsPage() {
  const { restaurant, period, periodLabel, dataDate } = useRouter();
  const {
    rules,
    saveRules,
    restoreRules,
    allTables,
    cameras,
    venues,
    refreshPlatform,
    hourlyOccupancyByVenue,
    allEvents,
    reviews,
    saveReport,
    showToast,
  } = useAppData();

  const [notif, setNotif] = useState<NotificationSettings>(EMPTY_NOTIFICATIONS);
  const [notifSaving, setNotifSaving] = useState(false);

  const [camVenueId, setCamVenueId] = useState<VenueId>("pat");
  const [camId, setCamId] = useState("hall-02");
  const [camCode, setCamCode] = useState("CAM 02");
  const [camName, setCamName] = useState("Бар / Вход");
  const [camSourceType, setCamSourceType] = useState<"mp4" | "rtsp" | "http">("rtsp");
  const [camStreamUrl, setCamStreamUrl] = useState("");
  const [camFilename, setCamFilename] = useState("");
  const [camSaving, setCamSaving] = useState(false);

  useEffect(() => {
    void fetchNotificationSettings()
      .then(setNotif)
      .catch(() => {
        // fallback to defaults when backend unreachable
      });
  }, []);

  async function handleSaveNotifications(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setNotifSaving(true);
    try {
      const saved = await saveNotificationSettings(notif);
      setNotif(saved);
      showToast("Настройки уведомлений сохранены");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка сохранения уведомлений");
    } finally {
      setNotifSaving(false);
    }
  }

  async function handleTestNotification() {
    try {
      const res = await testNotificationSettings(notif);
      showToast(res.message);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Не удалось отправить тест");
    }
  }

  async function handleSaveCamera(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCamSaving(true);
    try {
      const venueName = venues.find((v) => v.id === camVenueId)?.name ?? camVenueId;
      await upsertCameraRemote({
        venueId: camVenueId,
        cameraId: camId.trim(),
        code: camCode.trim() || camId.trim().toUpperCase(),
        name: camName.trim() || camId.trim(),
        venueName,
        sourceType: camSourceType,
        streamUrl: camStreamUrl.trim(),
        videoFilename: camFilename.trim(),
      });
      await refreshPlatform();
      showToast(`Камера ${camId} сохранена в PostgreSQL`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка сохранения камеры");
    } finally {
      setCamSaving(false);
    }
  }

  async function handleDeleteCamera(venueId: VenueId, cameraId: string) {
    try {
      await deleteCameraRemote(venueId, cameraId);
      await refreshPlatform();
      showToast(`Камера ${cameraId} удалена`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Не удалось удалить камеру");
    }
  }

  function handleExport() {
    const report = createAndDownloadReport({
      module: "all",
      withMetrics: true,
      withEvents: true,
      scope: restaurant,
      period,
      periodLabel,
      dataDate,
      cameraId: null,
      tables: allTables,
      hourlyOccupancy: aggregateHourlyOccupancy(hourlyOccupancyByVenue, restaurant),
      events: allEvents,
      reviews,
      rules,
    });
    saveReport(report);
  }

  return (
    <>
      <PageHead
        title="Нормативы и настройки"
        subtitle="Правила, по которым система выделяет эпизоды для проверки."
        onExport={handleExport}
      />

      <RulesForm
        key={JSON.stringify(rules)}
        rules={rules}
        camerasCount={cameras.length}
        tablesCount={allTables.length}
        onSave={saveRules}
        onRestore={restoreRules}
      />

      <div style={{ marginTop: 22 }}>
        <Panel
          title="Оповещения в реальном времени (Telegram и Webhook)"
          subtitle="Отправка критических алертов по SLA ожидания, просроченной уборке и постам персонала"
        >
          <form className="panel-body stack" onSubmit={(e) => void handleSaveNotifications(e)}>
            <div className="row wrap">
              <label className="row small">
                <input
                  type="checkbox"
                  checked={notif.enabled}
                  onChange={(e) => setNotif((p) => ({ ...p, enabled: e.target.checked }))}
                />
                Включить внешние уведомления
              </label>
              <label className="row small">
                <input
                  type="checkbox"
                  checked={notif.notifySlaOverdue}
                  onChange={(e) => setNotif((p) => ({ ...p, notifySlaOverdue: e.target.checked }))}
                />
                Задержка первого подхода (превышение времени ожидания)
              </label>
              <label className="row small">
                <input
                  type="checkbox"
                  checked={notif.notifyCleaningOverdue}
                  onChange={(e) =>
                    setNotif((p) => ({ ...p, notifyCleaningOverdue: e.target.checked }))
                  }
                />
                Просроченная уборка стола
              </label>
              <label className="row small">
                <input
                  type="checkbox"
                  checked={notif.notifyStaffIncidents}
                  onChange={(e) =>
                    setNotif((p) => ({ ...p, notifyStaffIncidents: e.target.checked }))
                  }
                />
                Инциденты постов персонала
              </label>
            </div>

            <div className="settings-grid">
              <label className="field">
                Telegram Bot Token
                <input
                  className="control"
                  type="password"
                  placeholder="123456:ABC-DEF..."
                  value={notif.telegramBotToken}
                  onChange={(e) =>
                    setNotif((p) => ({ ...p, telegramBotToken: e.target.value }))
                  }
                />
              </label>
              <label className="field">
                Telegram Chat ID
                <input
                  className="control"
                  placeholder="-1001234567890"
                  value={notif.telegramChatId}
                  onChange={(e) =>
                    setNotif((p) => ({ ...p, telegramChatId: e.target.value }))
                  }
                />
              </label>
              <label className="field">
                Webhook URL (POST JSON)
                <input
                  className="control"
                  type="url"
                  placeholder="https://example.com/restovision-webhook"
                  value={notif.webhookUrl}
                  onChange={(e) => setNotif((p) => ({ ...p, webhookUrl: e.target.value }))}
                />
              </label>
            </div>

            <div className="row wrap">
              <button className="btn primary" type="submit" disabled={notifSaving}>
                {notifSaving ? "Сохранение…" : "Сохранить уведомления"}
              </button>
              <button
                className="btn ghost"
                type="button"
                onClick={() => void handleTestNotification()}
              >
                Отправить тест
              </button>
            </div>
          </form>
        </Panel>
      </div>

      <div style={{ marginTop: 22 }}>
        <Panel
          title="Управление камерами (RTSP / HTTP / MP4)"
          subtitle="Камеры хранятся в PostgreSQL; поддержка живых RTSP-потоков и локальных демо-файлов"
        >
          <div className="table-wrap">
            <table className="data-table compact-table">
              <thead>
                <tr>
                  <th>Ресторан</th>
                  <th>Код / ID</th>
                  <th>Название</th>
                  <th>Источник</th>
                  <th>Статус</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {cameras.map((cam) => (
                  <tr key={`${cam.venueId}:${cam.id}`}>
                    <td>{venues.find((v) => v.id === cam.venueId)?.name ?? cam.venueId}</td>
                    <td>
                      <strong>{cam.code}</strong>{" "}
                      <span className="small muted">({cam.id})</span>
                    </td>
                    <td>{cam.name}</td>
                    <td className="small">
                      {(cam.sourceType ?? "mp4").toUpperCase()} ·{" "}
                      {cam.streamUrl || cam.videoFilename || "—"}
                    </td>
                    <td>
                      <Badge color={cam.status === "running" ? "green" : "amber"}>
                        {cam.status ?? "idle"}
                      </Badge>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn ghost small-btn"
                        onClick={() => void handleDeleteCamera(cam.venueId, cam.id)}
                      >
                        Удалить
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form className="panel-body stack" onSubmit={(e) => void handleSaveCamera(e)}>
            <div className="settings-grid">
              <label className="field">
                Ресторан
                <select
                  className="control"
                  value={camVenueId}
                  onChange={(e) => setCamVenueId(e.target.value as VenueId)}
                >
                  {venues.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                ID камеры
                <input
                  className="control"
                  required
                  value={camId}
                  onChange={(e) => setCamId(e.target.value)}
                />
              </label>
              <label className="field">
                Код
                <input
                  className="control"
                  required
                  value={camCode}
                  onChange={(e) => setCamCode(e.target.value)}
                />
              </label>
              <label className="field">
                Название зоны / зала
                <input
                  className="control"
                  required
                  value={camName}
                  onChange={(e) => setCamName(e.target.value)}
                />
              </label>
              <label className="field">
                Тип источника
                <select
                  className="control"
                  value={camSourceType}
                  onChange={(e) =>
                    setCamSourceType(e.target.value as "mp4" | "rtsp" | "http")
                  }
                >
                  <option value="rtsp">RTSP поток</option>
                  <option value="http">HTTP / MJPEG поток</option>
                  <option value="mp4">Локальный MP4</option>
                </select>
              </label>
              {camSourceType === "mp4" ? (
                <label className="field">
                  Имя MP4 файла
                  <input
                    className="control"
                    placeholder="cctv_restaurant_demo.mp4"
                    value={camFilename}
                    onChange={(e) => setCamFilename(e.target.value)}
                  />
                </label>
              ) : (
                <label className="field">
                  URL потока ({camSourceType.toUpperCase()})
                  <input
                    className="control"
                    placeholder="rtsp://user:pass@192.168.1.50:554/stream1"
                    required
                    value={camStreamUrl}
                    onChange={(e) => setCamStreamUrl(e.target.value)}
                  />
                </label>
              )}
            </div>
            <div className="row">
              <button className="btn primary" type="submit" disabled={camSaving}>
                {camSaving ? "Сохранение…" : "Добавить / обновить камеру"}
              </button>
            </div>
          </form>
        </Panel>
      </div>
    </>
  );
}
